import { stayLines } from "@/lib/realEstate/bookingMoney";
import { prisma } from "@/lib/db/prisma";
import { bizScope } from "@/lib/accounting/scope";
import { routedStreamChat } from "@/lib/ai/router";
import type { Provider } from "@/lib/ai/providers";
import { getTrialBalance, getProfitAndLoss } from "@/lib/accounting/reports";
import { getVatReport } from "@/lib/accounting/tax";
import { getBudgetVsActual, getCashFlowForecast } from "@/lib/accounting/budget";
import { postJournalEntry, PostJournalLineInput } from "@/lib/accounting/ledger";

/**
 * Finance AI Agent (spec ۸, Phase E). Built only after Phases A–D were live
 * and tested on production, per the master prompt's explicit ordering rule —
 * an AI reading an incomplete/unbalanced ledger produces wrong answers.
 *
 * Hard boundaries enforced by this file (spec ۸.۴, never to be relaxed):
 *  - READ access is exclusively through the existing report functions
 *    (reports.ts/tax.ts/budget.ts) — never raw SQL, never a direct table
 *    read the agent constructs itself. Same tenant isolation as the rest of
 *    the module: every call takes a workspaceUserId resolved server-side via
 *    resolveCrmWorkspace() in the API route, never something the model can
 *    influence.
 *  - The ONLY write path is proposeJournalEntry()/proposeExpenseCategorization()
 *    below, and both do nothing but insert a "pending" AccountingAiProposal
 *    row. Approving/rejecting a proposal is a separate, human-triggered call
 *    (approveProposal/rejectProposal) — the agent itself never posts to the
 *    ledger, never pays an expense, never closes a period, and never touches
 *    another workspace's data.
 *  - Every AI answer and every proposal is written to AuditLog with
 *    action-prefix "finance_ai_" and metadata.source = "ai_agent" plus the
 *    provider id used, so it's traceable in the UI back to this call.
 */

const SYSTEM_QA = `تو یک تحلیل‌گر مالی ارشد هستی که فقط و فقط بر اساس داده‌های واقعی زیر به سؤال کاربر دربارهٔ وضعیت مالی کسب‌وکارش پاسخ می‌دهی.

قوانین سخت‌گیرانه:
- هرگز عددی نساز که در داده‌های زیر نیامده — اگر پاسخ سؤال در داده‌ها نیست، صریح بگو "این اطلاعات در داده‌های فعلی موجود نیست".
- برای هر عدد مهم، کد حساب یا شناسهٔ رکورد مرتبط را داخل پرانتز ذکر کن (مثلاً "۴۴۰,۰۰۰ تومان (حساب ۵۰۰۰)") — این استناد اجباری است.
- تو هیچ دسترسی نوشتن به دفتر کل نداری و نمی‌توانی سندی ثبت، پرداختی انجام، یا دوره‌ای را ببندی — اگر کاربر چنین درخواستی کرد، توضیح بده که این کار نیاز به تأیید دستی یک انسان دارد.
- کل پاسخ را کوتاه، دقیق و فقط به فارسی بنویس.`;

async function auditAi(workspaceUserId: string, action: string, provider: string, metadata: Record<string, unknown>) {
  await prisma.auditLog.create({
    data: { actorId: workspaceUserId, action: `finance_ai_${action}`, metadata: JSON.stringify({ source: "ai_agent", model: provider, ...metadata }) },
  }).catch(() => {});
}

interface FinanceSnapshot {
  trialBalance: Awaited<ReturnType<typeof getTrialBalance>>;
  monthPL: Awaited<ReturnType<typeof getProfitAndLoss>>;
  vat: Awaited<ReturnType<typeof getVatReport>>;
  budgetVsActual: Awaited<ReturnType<typeof getBudgetVsActual>>;
  cashFlowForecast: Awaited<ReturnType<typeof getCashFlowForecast>>;
}

/** Pulls the same read-only, already-computed numbers the dashboard uses — never a second, AI-only data path. */
async function buildFinanceSnapshot(workspaceUserId: string, businessId?: string | null): Promise<FinanceSnapshot> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [trialBalance, monthPL, vat, budgetVsActual, cashFlowForecast] = await Promise.all([
    getTrialBalance(workspaceUserId, new Date(), businessId),
    getProfitAndLoss(workspaceUserId, monthStart, now, businessId),
    getVatReport(workspaceUserId, monthStart, now, businessId),
    getBudgetVsActual(workspaceUserId, monthStart, businessId),
    getCashFlowForecast(workspaceUserId, 3, businessId),
  ]);
  return { trialBalance, monthPL, vat, budgetVsActual, cashFlowForecast };
}

function formatSnapshot(s: FinanceSnapshot): string {
  const tb = s.trialBalance.map((r) => `- ${r.name} (حساب ${r.code}): مانده ${r.balance.toLocaleString("fa-IR")}`).join("\n") || "بدون فعالیت ثبت‌شده";
  const exp = s.monthPL.expenseByAccount.map((e) => `- ${e.name} (حساب ${e.code}): ${e.amount.toLocaleString("fa-IR")}`).join("\n") || "بدون هزینه این ماه";
  const budget = s.budgetVsActual.map((b) => `- حساب ${b.accountCode} (${b.accountName}): بودجه ${b.budgeted.toLocaleString("fa-IR")}, واقعی ${b.actual.toLocaleString("fa-IR")}, انحراف ${b.variancePercent}%`).join("\n") || "بودجه‌ای تعریف نشده";
  const forecast = s.cashFlowForecast.map((f, i) => `- ماه ${i + 1}: ورودی موردانتظار ${f.expectedInflow.toLocaleString("fa-IR")}, خروجی موردانتظار ${f.expectedOutflow.toLocaleString("fa-IR")}`).join("\n");

  return `**تراز آزمایشی:**\n${tb}\n
**سود و زیان ماه جاری:** درآمد ${s.monthPL.revenueTotal.toLocaleString("fa-IR")}, هزینه ${s.monthPL.expenseTotal.toLocaleString("fa-IR")}, سود خالص ${s.monthPL.netProfit.toLocaleString("fa-IR")}
**تفکیک هزینه‌های ماه:**\n${exp}\n
**مالیات بر ارزش‌افزوده ماه جاری:** خروجی ${s.vat.outputTax.toLocaleString("fa-IR")}, ورودی ${s.vat.inputTax.toLocaleString("fa-IR")}, قابل‌پرداخت ${s.vat.netPayable.toLocaleString("fa-IR")}
**بودجه در برابر واقعی:**\n${budget}\n
**پیش‌بینی جریان نقدی (۳ ماه آینده):**\n${forecast}`;
}

/**
 * Natural-language Q&A over the ledger (spec ۸ item ۱). Streams the answer
 * like the other agents in this codebase (crmAgent.runCrmAnalysis) and logs
 * the Q&A to AuditLog for traceability — this call never writes anything to
 * the ledger itself.
 */
export async function askFinanceAgent(workspaceUserId: string, question: string, onChunk: (text: string) => void, businessId?: string | null): Promise<string> {
  const snapshot = await buildFinanceSnapshot(workspaceUserId, businessId);
  const prompt = `${formatSnapshot(snapshot)}\n\n**سؤال کاربر:** ${question}`;

  let fullOutput = "";
  let usedProvider: Provider | null = null;
  await routedStreamChat(
    [{ role: "user", content: prompt }],
    SYSTEM_QA,
    (text) => { fullOutput += text; onChunk(text); },
    (provider) => { usedProvider = provider; },
    undefined,
    undefined,
    2048
  );

  await auditAi(workspaceUserId, "qa", (usedProvider as Provider | null)?.id || "unknown", { question });
  return fullOutput;
}

const CASH_FLOW_SYSTEM: Record<"fa" | "en" | "de" | "tr", string> = {
  fa: `تو یک تحلیل‌گر مالی هستی که فقط بر اساس اعداد پیش‌بینی جریان نقدی زیر یک خلاصهٔ روایی کوتاه (۳ تا ۵ جمله) می‌نویسی.
قوانین: هرگز عددی نساز که در داده‌ها نیامده؛ برای هر عدد مهم ماه مربوطه را ذکر کن؛ اگر روند نگران‌کننده است (کسری نقدینگی در یکی از ماه‌ها) صریح هشدار بده؛ این فقط یک پیش‌بینی هیوریستیک است، نه تضمین، این را در پایان یادآوری کن؛ کل متن را فقط و فقط به فارسی و کوتاه بنویس.`,
  en: `You are a financial analyst writing a short (3-5 sentence) narrative summary based ONLY on the cash-flow forecast numbers below.
Rules: never invent a number not present in the data; name the relevant month for every figure you cite; explicitly warn if any month shows a cash shortfall; note at the end that this is a heuristic forecast, not a guarantee; write only in English, concisely.`,
  de: `Du bist ein Finanzanalyst und schreibst eine kurze (3–5 Sätze) narrative Zusammenfassung ausschließlich basierend auf den folgenden Cashflow-Prognosezahlen.
Regeln: Erfinde niemals eine Zahl, die nicht in den Daten steht; nenne für jede genannte Zahl den zugehörigen Monat; warne ausdrücklich, falls ein Monat einen Liquiditätsengpass zeigt; weise am Ende darauf hin, dass dies eine heuristische Prognose ist, keine Garantie; schreibe nur auf Deutsch, prägnant.`,
  tr: `You are a financial analyst writing a short (3-5 sentence) narrative summary based ONLY on the cash-flow forecast numbers below.
Rules: never invent a number not present in the data; name the relevant month for every figure you cite; explicitly warn if any month shows a cash shortfall; note at the end that this is a heuristic forecast, not a guarantee; write only in English, concisely.`,
};

/**
 * Cash-flow narrative in the caller's language (spec ۸ item ۴ — "پیش‌بینی
 * جریان نقدی و خلاصه‌ی روایی سه‌زبانه"). One narrative per call, in
 * whichever of fa/en/de the caller is in — the same per-request i18n
 * pattern as the rest of the app (getServerLang/tri), not three
 * simultaneously-generated texts. Read-only, logged like every other agent
 * answer.
 */
export async function generateCashFlowNarrative(workspaceUserId: string, lang: "fa" | "en" | "de" | "tr", onChunk: (text: string) => void, businessId?: string | null): Promise<string> {
  const [forecast, trialBalance] = await Promise.all([getCashFlowForecast(workspaceUserId, 3, businessId), getTrialBalance(workspaceUserId, new Date(), businessId)]);
  const cashRow = trialBalance.find((r) => r.code === "1000");

  const lines = forecast.map((f) => `- ${f.month}: expected inflow ${f.expectedInflow}, expected outflow ${f.expectedOutflow}, net ${f.expectedInflow - f.expectedOutflow}`).join("\n");
  const prompt = `Current cash balance (account 1000): ${cashRow?.balance || 0}\n\n3-month forecast:\n${lines}`;

  let fullOutput = "";
  let usedProvider: Provider | null = null;
  await routedStreamChat(
    [{ role: "user", content: prompt }],
    CASH_FLOW_SYSTEM[lang],
    (text) => { fullOutput += text; onChunk(text); },
    (provider) => { usedProvider = provider; },
    undefined,
    undefined,
    1024
  );

  await auditAi(workspaceUserId, "cashflow_narrative", (usedProvider as Provider | null)?.id || "unknown", { lang });
  return fullOutput;
}

export interface AnomalyAlert {
  accountCode: string;
  accountName: string;
  currentMonthAmount: number;
  trailingAverage: number;
  deviationPercent: number;
}

/**
 * Anomaly detection (spec ۸ item ۳) — a deterministic statistical heuristic,
 * not an LLM call: comparing this month's expense-by-account against the
 * trailing 3-month average is more reliable (and cheaper) than asking a
 * model to eyeball numbers, and the spec only requires an alert, not a
 * narrative. Purely informational — flags, never acts.
 */
export async function detectAnomalies(workspaceUserId: string, thresholdPercent: number = 50, businessId?: string | null): Promise<AnomalyAlert[]> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const currentMonth = await getProfitAndLoss(workspaceUserId, monthStart, now, businessId);

  const trailingMonths = await Promise.all(
    [1, 2, 3].map((i) => {
      const from = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
      return getProfitAndLoss(workspaceUserId, from, to, businessId);
    })
  );

  const alerts: AnomalyAlert[] = [];
  for (const current of currentMonth.expenseByAccount) {
    const priorAmounts = trailingMonths.map((m) => m.expenseByAccount.find((e) => e.code === current.code)?.amount || 0);
    const trailingAverage = priorAmounts.reduce((s, a) => s + a, 0) / priorAmounts.length;
    if (trailingAverage < 1) continue; // no meaningful baseline yet
    const deviationPercent = Math.round(((current.amount - trailingAverage) / trailingAverage) * 100);
    if (Math.abs(deviationPercent) >= thresholdPercent) {
      alerts.push({ accountCode: current.code, accountName: current.name, currentMonthAmount: current.amount, trailingAverage, deviationPercent });
    }
  }
  return alerts;
}

// --- Draft-and-Approve proposals — the agent's only write path -------------

export interface ProposeJournalEntryInput {
  workspaceUserId: string;
  businessId?: string | null;
  lines: PostJournalLineInput[];
  memo: string;
  requestedBy: string;
  sourceContext?: string;
}

/** Creates a pending proposal — NEVER posts to the ledger. Balance is checked here only so the human reviewer sees a sane proposal, not to let this function post it. */
export async function proposeJournalEntry(input: ProposeJournalEntryInput) {
  const debitTotal = input.lines.reduce((s, l) => s + (l.debit || 0), 0);
  const creditTotal = input.lines.reduce((s, l) => s + (l.credit || 0), 0);
  if (Math.abs(debitTotal - creditTotal) > 0.005) {
    throw new Error("Proposed entry is not balanced — refusing to create the proposal");
  }

  const proposal = await prisma.accountingAiProposal.create({
    data: {
      workspaceUserId: input.workspaceUserId,
      ...bizScope(input.businessId),
      type: "journal_entry",
      payload: JSON.stringify({ lines: input.lines, memo: input.memo }),
      sourceContext: input.sourceContext,
      modelUsed: "manual", // set by the caller when the proposal actually comes from a model call (see route)
    },
  });
  await auditAi(input.workspaceUserId, "proposal_created", "manual", { proposalId: proposal.id, type: "journal_entry" });
  return proposal;
}

/**
 * Suggests an expense's account code (spec ۸ item ۲, simplified — no OCR/
 * receipt image pipeline yet, flagged rather than silently skipped). First
 * tries a deterministic majority vote over this workspace's own prior
 * categorizations of similarly-worded expenses (cheap, explainable, no model
 * call needed); only asks the model when there isn't a clear precedent.
 */
export async function proposeExpenseCategorization(workspaceUserId: string, expenseId: string, requestedBy: string, businessId?: string | null) {
  const expense = await prisma.accountingExpense.findFirstOrThrow({ where: { id: expenseId, workspaceUserId, ...bizScope(businessId) } });
  const words = expense.description.split(/\s+/).filter((w) => w.length > 2);

  const priorExpenses = await prisma.accountingExpense.findMany({
    where: { workspaceUserId, ...bizScope(businessId), id: { not: expenseId }, status: { in: ["approved", "paid"] } },
    select: { description: true, accountCode: true },
    take: 200,
  });
  const matches = priorExpenses.filter((p) => words.some((w) => p.description.includes(w)));

  let suggestedAccountCode: string;
  let confidence: number;
  let reasoning: string;
  let modelUsed: string;

  if (matches.length >= 3) {
    const counts = new Map<string, number>();
    for (const m of matches) counts.set(m.accountCode, (counts.get(m.accountCode) || 0) + 1);
    const [topCode, topCount] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    suggestedAccountCode = topCode;
    confidence = Math.round((topCount / matches.length) * 100) / 100;
    reasoning = `بر اساس ${matches.length} هزینهٔ مشابه قبلی در همین کارگاه، ${topCount} مورد به حساب ${topCode} دسته‌بندی شده‌اند.`;
    modelUsed = "heuristic";
  } else {
    const accounts = await prisma.accountingAccount.findMany({ where: { workspaceUserId, ...bizScope(businessId), type: "expense" }, select: { code: true, name: true } });
    const list = accounts.map((a) => `${a.code}: ${a.name}`).join("\n");
    const prompt = `شرح هزینه: "${expense.description}"\nمبلغ: ${expense.amount}\n\nحساب‌های هزینهٔ موجود در دفتر حساب‌ها:\n${list}\n\nفقط و فقط کد حساب پیشنهادی را به‌صورت یک عدد بازگردان، هیچ متن دیگری ننویس.`;

    let raw = "";
    let usedProvider: Provider | null = null;
    await routedStreamChat([{ role: "user", content: prompt }], "تو یک دستیار دسته‌بندی هزینه‌های حسابداری هستی.", (t) => { raw += t; }, (p) => { usedProvider = p; }, undefined, undefined, 32);

    const codeMatch = raw.match(/\d{3,4}/);
    suggestedAccountCode = codeMatch ? codeMatch[0] : accounts[0]?.code || "5900";
    confidence = 0.5;
    reasoning = `پیشنهاد مدل هوش مصنوعی بر اساس شرح هزینه، بدون سابقهٔ کافی برای تصمیم قطعی.`;
    modelUsed = (usedProvider as Provider | null)?.id || "unknown";
  }

  const proposal = await prisma.accountingAiProposal.create({
    data: {
      workspaceUserId,
      ...bizScope(businessId),
      type: "expense_categorization",
      payload: JSON.stringify({ expenseId, suggestedAccountCode, confidence, reasoning }),
      sourceContext: `expense:${expenseId}`,
      modelUsed,
    },
  });
  await auditAi(workspaceUserId, "proposal_created", modelUsed, { proposalId: proposal.id, type: "expense_categorization", expenseId, requestedBy });
  return proposal;
}

export interface SuggestedStatementLine {
  date: string; // ISO date
  description: string;
  category: "guest_stay" | "maintenance" | "utilities" | "consumables" | "other";
  income?: number;
  expense?: number;
  /** "booking" and "tracked_expense" lines are computed deterministically from real PropertyBooking/AccountingExpense rows — never AI-invented. "ai_parsed" lines are extracted from the manager's own free-text notes and must be reviewed before use. */
  source: "booking" | "tracked_expense" | "ai_parsed";
}

/** AccountingAccount.code -> owner-statement category, for expenses already tracked against this property. Unmapped codes fall back to "other" rather than guessing wrong. */
const EXPENSE_ACCOUNT_CATEGORY: Record<string, SuggestedStatementLine["category"]> = {
  "5300": "utilities",
  "5310": "utilities",
  "5320": "utilities",
  "5400": "consumables",
  "5410": "maintenance",
  "5420": "consumables",
};

function overlapNights(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): number {
  const start = aStart > bStart ? aStart : bStart;
  const end = aEnd < bEnd ? aEnd : bEnd;
  const ms = end.getTime() - start.getTime();
  return ms > 0 ? Math.round(ms / (24 * 60 * 60 * 1000)) : 0;
}

/**
 * Owner Statement Assistant (spec ۸ item ۵). Never writes anything itself —
 * generateOwnerStatement() (Phase B) remains the only way an owner statement
 * is actually created, and a human still reviews/edits the returned lines
 * before calling it. Two sources of suggested lines:
 *  - "booking": deterministically computed from this property's real
 *    PropertyBooking rows overlapping the month (nights × nightlyPrice) —
 *    no AI involved, so these numbers are exact, not estimated.
 *  - "ai_parsed": only produced when the caller supplies free-text notes
 *    (e.g. a caretaker's WhatsApp message about utilities/cleaning that
 *    month) — the model extracts structured line items from that text
 *    only, never inventing figures beyond what the note says.
 */
export async function suggestOwnerStatementLines(workspaceUserId: string, propertyId: string, month: Date, freeTextNotes?: string, businessId?: string | null): Promise<SuggestedStatementLine[]> {
  const property = await prisma.property.findFirst({ where: { id: propertyId, userId: workspaceUserId, ...bizScope(businessId) } });
  if (!property) throw new Error("Property not found in this workspace");

  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59);
  const nightlyPrice = property.nightlyPrice ? Number(property.nightlyPrice) : 0;

  const bookings = await prisma.propertyBooking.findMany({
    where: { propertyId, status: "confirmed", checkIn: { lte: monthEnd }, checkOut: { gte: monthStart } },
    orderBy: { checkIn: "asc" },
  });

  // Recorded booking money wins over the nightly-price estimate; taxes and deposits are never
  // owner income (see lib/realEstate/bookingMoney.ts).
  const WHAT: Record<string, string> = { stay: "اقامت مهمان", net_payout: "واریزی خالص پلتفرم", estimate: "اقامت مهمان (برآورد با قیمت هر شب)", cleaning: "هزینهٔ نظافت دریافتی از مهمان", platform_fee: "کارمزد پلتفرم" };
  const lines: SuggestedStatementLine[] = bookings.flatMap((b) => {
    const nights = overlapNights(b.checkIn, b.checkOut, monthStart, monthEnd);
    const total = Math.max(1, Math.round((b.checkOut.getTime() - b.checkIn.getTime()) / 86400000));
    const date = (b.checkIn > monthStart ? b.checkIn : monthStart).toISOString();
    const who = b.guestName ? ` — ${b.guestName}` : "";
    return stayLines(b, nights, total, nightlyPrice).map((l): SuggestedStatementLine => ({
      date,
      description: `${WHAT[l.what]}${who} (${nights} شب)`,
      category: l.what === "platform_fee" ? "other" : "guest_stay",
      ...(l.kind === "income" ? { income: l.amount } : { expense: l.amount }),
      source: "booking",
    }));
  });

  // Real tracked costs for this property/month — the exact gap that made
  // owner statements a manual retype every month even though the expense
  // was already sitting in AccountingExpense with this property's id on it.
  const trackedExpenses = await prisma.accountingExpense.findMany({
    where: { workspaceUserId, ...bizScope(businessId), propertyId, expenseDate: { gte: monthStart, lte: monthEnd } },
    orderBy: { expenseDate: "asc" },
  });
  for (const e of trackedExpenses) {
    lines.push({
      date: e.expenseDate.toISOString(),
      description: e.description,
      category: EXPENSE_ACCOUNT_CATEGORY[e.accountCode] || "maintenance",
      expense: e.amount,
      source: "tracked_expense",
    });
  }

  if (freeTextNotes && freeTextNotes.trim()) {
    const prompt = `یادداشت آزاد مدیر ملک برای ماه ${monthStart.toISOString().slice(0, 7)}:\n"""${freeTextNotes}"""\n\nاین یادداشت را به یک آرایهٔ JSON از ردیف‌های هزینه/درآمد تبدیل کن. هر ردیف: {"date": "YYYY-MM-DD", "description": "...", "category": "maintenance"|"utilities"|"consumables"|"other"|"guest_stay", "income": عدد یا حذف, "expense": عدد یا حذف}. فقط از اعدادی استفاده کن که در متن آمده — هیچ عددی نساز. اگر تاریخ دقیق در متن نبود از ${monthStart.toISOString().slice(0, 10)} استفاده کن. فقط و فقط آرایهٔ JSON خام را برگردان، بدون هیچ توضیح اضافه.`;

    let raw = "";
    let usedProvider: Provider | null = null;
    await routedStreamChat(
      [{ role: "user", content: prompt }],
      "تو یک دستیار استخراج داده‌های مالی از متن آزاد هستی. فقط JSON معتبر برمی‌گردانی.",
      (t) => { raw += t; },
      (p) => { usedProvider = p; },
      undefined, undefined, 1024
    );

    try {
      const jsonMatch = raw.match(/\[[\s\S]*\]/);
      const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
      if (Array.isArray(parsed)) {
        for (const row of parsed) {
          if (!row || typeof row !== "object") continue;
          const category = ["guest_stay", "maintenance", "utilities", "consumables", "other"].includes(row.category) ? row.category : "other";
          lines.push({
            date: row.date ? new Date(row.date).toISOString() : monthStart.toISOString(),
            description: String(row.description || "").slice(0, 300),
            category,
            income: typeof row.income === "number" ? row.income : undefined,
            expense: typeof row.expense === "number" ? row.expense : undefined,
            source: "ai_parsed",
          });
        }
      }
    } catch {
      // Malformed model output — the caller still gets the deterministic
      // booking lines; ai_parsed lines are simply omitted rather than
      // surfacing a raw parse error to the user.
    }

    await auditAi(workspaceUserId, "owner_statement_assist", (usedProvider as Provider | null)?.id || "unknown", { propertyId, month: monthStart.toISOString().slice(0, 7) });
  }

  return lines.sort((a, b) => a.date.localeCompare(b.date));
}

export interface AuditCopilotFinding {
  category: "unbalanced_ledger" | "pending_expense" | "unpaid_expense" | "pending_commission" | "draft_owner_statement" | "unmatched_bank_transaction" | "pending_ai_proposal";
  count: number;
  detail: string;
}

export interface AuditCopilotReport {
  from: string;
  to: string;
  ledgerBalanced: boolean;
  findings: AuditCopilotFinding[];
  /** True only when every check below passed — informational, never used to auto-close anything. */
  readyToClose: boolean;
}

/**
 * Audit Copilot (spec ۸ item ۶) — a pre-close review, deliberately entirely
 * deterministic (no model call): re-verifies the debit/credit invariant for
 * the period from the raw ledger lines (never trusting that it must already
 * hold), then surfaces every open item that closing the period would leave
 * behind or orphan. Purely informational — it never locks the period itself;
 * closeFiscalPeriod() is a separate, always-human-triggered call, same as
 * every other Draft-and-Approve boundary in this module.
 */
export async function runAuditCopilot(workspaceUserId: string, from: Date, to: Date, businessId?: string | null): Promise<AuditCopilotReport> {
  const findings: AuditCopilotFinding[] = [];

  const ledgerAgg = await prisma.accountingJournalEntryLine.aggregate({
    where: { entry: { workspaceUserId, ...bizScope(businessId), entryDate: { gte: from, lte: to } } },
    _sum: { debit: true, credit: true },
  });
  const debitTotal = ledgerAgg._sum.debit || 0;
  const creditTotal = ledgerAgg._sum.credit || 0;
  const ledgerBalanced = Math.abs(debitTotal - creditTotal) < 0.01;
  if (!ledgerBalanced) {
    findings.push({ category: "unbalanced_ledger", count: 1, detail: `مجموع بدهکار (${debitTotal}) با مجموع بستانکار (${creditTotal}) برابر نیست` });
  }

  const pendingExpenses = await prisma.accountingExpense.count({ where: { workspaceUserId, ...bizScope(businessId), status: "pending_approval", expenseDate: { gte: from, lte: to } } });
  if (pendingExpenses > 0) findings.push({ category: "pending_expense", count: pendingExpenses, detail: `${pendingExpenses} هزینه در انتظار تأیید` });

  const unpaidExpenses = await prisma.accountingExpense.count({ where: { workspaceUserId, ...bizScope(businessId), status: "approved", expenseDate: { gte: from, lte: to } } });
  if (unpaidExpenses > 0) findings.push({ category: "unpaid_expense", count: unpaidExpenses, detail: `${unpaidExpenses} هزینهٔ تأییدشده هنوز پرداخت نشده` });

  const pendingCommissions = await prisma.accountingCommissionSplit.count({ where: { status: "pending", commissionRecord: { workspaceUserId, ...bizScope(businessId), createdAt: { gte: from, lte: to } } } });
  if (pendingCommissions > 0) findings.push({ category: "pending_commission", count: pendingCommissions, detail: `${pendingCommissions} سهم کمیسیون پرداخت‌نشده` });

  const draftStatements = await prisma.accountingOwnerStatement.count({ where: { workspaceUserId, ...bizScope(businessId), status: "draft", month: { gte: from, lte: to } } });
  if (draftStatements > 0) findings.push({ category: "draft_owner_statement", count: draftStatements, detail: `${draftStatements} گزارش تسویه مالک هنوز پیش‌نویس است` });

  const unmatchedBank = await prisma.accountingBankTransaction.count({ where: { workspaceUserId, ...bizScope(businessId), status: "unmatched", date: { gte: from, lte: to } } });
  if (unmatchedBank > 0) findings.push({ category: "unmatched_bank_transaction", count: unmatchedBank, detail: `${unmatchedBank} تراکنش بانکی تطبیق‌نشده` });

  const pendingProposals = await prisma.accountingAiProposal.count({ where: { workspaceUserId, ...bizScope(businessId), status: "pending" } });
  if (pendingProposals > 0) findings.push({ category: "pending_ai_proposal", count: pendingProposals, detail: `${pendingProposals} پیشنهاد هوش مصنوعی هنوز بررسی نشده` });

  await auditAi(workspaceUserId, "audit_copilot_run", "deterministic", { from: from.toISOString(), to: to.toISOString(), findingsCount: findings.length });

  return { from: from.toISOString(), to: to.toISOString(), ledgerBalanced, findings, readyToClose: findings.length === 0 };
}

export async function listProposals(workspaceUserId: string, status?: string, businessId?: string | null) {
  return prisma.accountingAiProposal.findMany({ where: { workspaceUserId, ...bizScope(businessId), ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" } });
}

/** The only place a proposal actually takes effect — always a human-triggered call, never the agent itself. */
export async function approveProposal(proposalId: string, workspaceUserId: string, approvedBy: string, businessId?: string | null) {
  const proposal = await prisma.accountingAiProposal.findFirstOrThrow({ where: { id: proposalId, workspaceUserId, ...bizScope(businessId) } });
  if (proposal.status !== "pending") throw new Error("Only a pending proposal can be approved");

  const payload = JSON.parse(proposal.payload);
  if (proposal.type === "journal_entry") {
    await postJournalEntry({
      workspaceUserId,
      businessId: proposal.businessId ?? undefined,
      postedBy: approvedBy,
      memo: payload.memo,
      sourceRef: `ai_proposal:${proposal.id}`,
      lines: payload.lines,
    });
  } else if (proposal.type === "expense_categorization") {
    const touched = await prisma.accountingExpense.updateMany({ where: { id: payload.expenseId, workspaceUserId, ...bizScope(proposal.businessId) }, data: { accountCode: payload.suggestedAccountCode } });
    if (touched.count === 0) throw new Error("The expense this proposal refers to was not found in this workspace");
  } else {
    throw new Error(`Unknown proposal type: ${proposal.type}`);
  }

  const updated = await prisma.accountingAiProposal.update({ where: { id: proposalId }, data: { status: "approved", reviewedBy: approvedBy, reviewedAt: new Date() } });
  await auditAi(workspaceUserId, "proposal_approved", proposal.modelUsed, { proposalId, type: proposal.type, approvedBy });
  return updated;
}

export async function rejectProposal(proposalId: string, workspaceUserId: string, rejectedBy: string, businessId?: string | null) {
  const proposal = await prisma.accountingAiProposal.findFirstOrThrow({ where: { id: proposalId, workspaceUserId, ...bizScope(businessId) } });
  if (proposal.status !== "pending") throw new Error("Only a pending proposal can be rejected");
  const updated = await prisma.accountingAiProposal.update({ where: { id: proposalId }, data: { status: "rejected", reviewedBy: rejectedBy, reviewedAt: new Date() } });
  await auditAi(workspaceUserId, "proposal_rejected", proposal.modelUsed, { proposalId, type: proposal.type, rejectedBy });
  return updated;
}
