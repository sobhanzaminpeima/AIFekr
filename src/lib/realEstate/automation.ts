/**
 * Real Estate OS P3 — automation templates (spec §13). Rule-based, no model call, no cost.
 * Every template only creates an internal CrmTask (optionally with a static draft for the agent to
 * review); nothing is ever sent. Rules reuse CrmAutomationRule with `re.*` triggers, scoped by businessId,
 * and RealEstateAutomationRun guarantees one task per (rule, subject).
 */
import { prisma } from "@/lib/db/prisma";
import { isRealEstateFlagEnabled } from "./flags";
import { latestPriceChanges } from "./priceHistory";

export const RE_TEMPLATES = {
  "re.viewing_followup": { unit: "hours", def: 24, min: 1, max: 720 },
  "re.lead_first_contact": { unit: "hours", def: 4, min: 1, max: 720 },
  "re.stale_listing": { unit: "days", def: 30, min: 7, max: 365 },
  "re.deal_no_activity": { unit: "days", def: 7, min: 1, max: 365 },
  // Waits `delay` hours after a price edit (time to fix a typo) and only looks back 7 days past that.
  "re.price_changed": { unit: "hours", def: 2, min: 1, max: 72 },
} as const;
export type ReTemplate = keyof typeof RE_TEMPLATES;

export function isReTemplate(v: unknown): v is ReTemplate {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(RE_TEMPLATES, v);
}

/** Clamps the delay to the template's allowed range; returns null if not a finite number. */
export function normaliseDelay(t: ReTemplate, v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  const { min, max } = RE_TEMPLATES[t];
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function delayMs(t: ReTemplate, delay: number) {
  return delay * (RE_TEMPLATES[t].unit === "hours" ? 3_600_000 : 86_400_000);
}

const FOLLOWUP_DRAFT = "سلام، ممنون که برای بازدید وقت گذاشتید. نظرتان درباره ملک چه بود؟ اگر سؤالی دارید یا ملک مشابه دیگری می‌خواهید ببینید، خوشحال می‌شوم کمک کنم.";

const fmtPrice = (p: bigint, c: string) => `${p.toLocaleString("en-US")} ${c}`;
const PRICE_DRAFT = (title: string) => `سلام، قیمت ملک «${title}» که به آن علاقه داشتید به‌روز شد. اگر مایلید جزئیات جدید را بفرستم یا بازدید هماهنگ کنیم، خبرم کنید.`;

interface Subject { id: string; contactId: string | null; title: string; draft?: string }

async function subjectsFor(rule: { trigger: string; userId: string; businessId: string }, cutoff: Date): Promise<Subject[]> {
  const scope = { userId: rule.userId, businessId: rule.businessId };
  switch (rule.trigger as ReTemplate) {
    case "re.viewing_followup": {
      const rows = await prisma.propertyViewing.findMany({
        where: { ...scope, status: { in: ["scheduled", "completed"] }, scheduledAt: { lt: cutoff, gt: new Date(cutoff.getTime() - 30 * 86_400_000) }, contactId: { not: null } },
        select: { id: true, contactId: true, property: { select: { title: true } } }, take: 200,
      });
      return rows.map((r) => ({ id: r.id, contactId: r.contactId, title: `پیگیری بعد از بازدید «${r.property?.title ?? ""}»`, draft: FOLLOWUP_DRAFT }));
    }
    case "re.lead_first_contact": {
      const rows = await prisma.crmContact.findMany({
        where: { ...scope, status: "lead", createdAt: { lt: cutoff, gt: new Date(cutoff.getTime() - 14 * 86_400_000) }, activities: { none: {} } },
        select: { id: true, name: true }, take: 200,
      });
      return rows.map((r) => ({ id: r.id, contactId: r.id, title: `اولین تماس با لید «${r.name}»` }));
    }
    case "re.stale_listing": {
      const rows = await prisma.property.findMany({
        where: { ...scope, lifecycle: "published", status: "available", updatedAt: { lt: cutoff } },
        select: { id: true, title: true }, take: 200,
      });
      return rows.map((r) => ({ id: r.id, contactId: null, title: `به‌روزرسانی آگهی «${r.title}» (قیمت، عکس، وضعیت)` }));
    }
    case "re.deal_no_activity": {
      const rows = await prisma.crmDeal.findMany({
        where: { ...scope, status: "open", updatedAt: { lt: cutoff } },
        select: { id: true, title: true, contactId: true }, take: 200,
      });
      return rows.map((r) => ({ id: r.id, contactId: r.contactId, title: `پیگیری معامله «${r.title}»` }));
    }
    case "re.price_changed": {
      // Subject = the price revision, so every later price change gets its own task; only listings still on the market.
      const from = new Date(cutoff.getTime() - 7 * 86_400_000);
      const recent = await prisma.propertyPriceRevision.findMany({
        where: { observedAt: { gte: from, lt: cutoff }, property: { ...scope, lifecycle: "published", status: { in: ["available", "pending"] } } },
        select: { propertyId: true }, distinct: ["propertyId"], take: 200,
      });
      if (!recent.length) return [];
      const ids = recent.map((r) => r.propertyId);
      const [rows, props] = await Promise.all([
        prisma.propertyPriceRevision.findMany({
          where: { propertyId: { in: ids } },
          select: { id: true, propertyId: true, price: true, currency: true, observedAt: true, createdAt: true, sourceRef: true },
        }),
        prisma.property.findMany({ where: { id: { in: ids }, ...scope }, select: { id: true, title: true } }),
      ]);
      const titles = new Map(props.map((p) => [p.id, p.title]));
      return latestPriceChanges(rows, from, cutoff).filter((e) => titles.has(e.propertyId)).map((e) => {
        const title = titles.get(e.propertyId)!;
        const dir = e.from.currency === e.to.currency ? (e.to.price < e.from.price ? "کاهش" : "افزایش") : "تغییر";
        return { id: e.revisionId, contactId: null, title: `${dir} قیمت «${title}»: ${fmtPrice(e.from.price, e.from.currency)} → ${fmtPrice(e.to.price, e.to.currency)} — به لیدهای علاقه‌مند خبر دهید`, draft: PRICE_DRAFT(title) };
      });
    }
    default:
      return [];
  }
}

/** Evaluates active `re.*` rules. Idempotent: the unique (ruleId, subjectId) run row is claimed before the task is created. */
export async function runRealEstateAutomations(now = new Date()) {
  const rules = await prisma.crmAutomationRule.findMany({
    where: { isActive: true, trigger: { startsWith: "re." }, action: "create_task", businessId: { not: null } },
  });
  let created = 0;
  const errors: string[] = [];
  const enabled = new Map<string, boolean>();
  for (const rule of rules) {
    if (!isReTemplate(rule.trigger) || !rule.businessId) continue;
    try {
      // A business whose portal flag is off (or killed globally) gets nothing, even with active rules.
      if (!enabled.has(rule.businessId)) {
        const biz = await prisma.businessWorkspace.findUnique({ where: { id: rule.businessId }, select: { organizationId: true } });
        enabled.set(rule.businessId, !!biz && await isRealEstateFlagEnabled(biz.organizationId, "realestate.portal"));
      }
      if (!enabled.get(rule.businessId)) continue;
      let delay: number | null = null;
      try { delay = normaliseDelay(rule.trigger, JSON.parse(rule.condition || "{}").delay); } catch { /* invalid JSON */ }
      const d = delay ?? RE_TEMPLATES[rule.trigger].def;
      const subjects = await subjectsFor({ trigger: rule.trigger, userId: rule.userId, businessId: rule.businessId }, new Date(now.getTime() - delayMs(rule.trigger, d)));
      if (!subjects.length) continue;
      const done = new Set((await prisma.realEstateAutomationRun.findMany({
        where: { ruleId: rule.id, subjectId: { in: subjects.map((s) => s.id) } }, select: { subjectId: true },
      })).map((r) => r.subjectId));
      for (const s of subjects) {
        if (done.has(s.id)) continue;
        await prisma.$transaction(async (tx) => {
          // A concurrent run that already claimed this subject makes the unique insert fail: skip, never duplicate.
          const claimed = await tx.realEstateAutomationRun.create({ data: { ruleId: rule.id, businessId: rule.businessId!, subjectId: s.id } }).then(() => true, () => false);
          if (!claimed) return;
          const task = await tx.crmTask.create({
            data: { userId: rule.userId, businessId: rule.businessId, contactId: s.contactId, title: `[${rule.name}] ${s.title}`, autoGenerated: true, dueDate: now, draftMessage: s.draft ?? null },
          });
          await tx.realEstateAutomationRun.update({ where: { ruleId_subjectId: { ruleId: rule.id, subjectId: s.id } }, data: { taskId: task.id } });
          created++;
        });
      }
    } catch (err) {
      errors.push(`rule ${rule.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { rulesEvaluated: rules.length, tasksCreated: created, errors };
}
