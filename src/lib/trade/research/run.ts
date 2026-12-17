import { TRADE_DISCLAIMER_FA } from "../disclaimer";
import { AGENT_PROMPTS, JUDGE_SYSTEM, type AgentId } from "./agents";
import { evidenceTable, type Evidence } from "./evidence";
import { guard } from "./guard";

/** Any text model: (system prompt, user message) -> reply. Injected so tests and providers can swap. */
export type Llm = (system: string, user: string) => Promise<string>;

export type Scenario = { name: string; likelihood: string; why: string; invalidation: string };

export type AgentSection = { id: AgentId; title: string; text: string; status: "ok" | "withheld" };

export type ResearchReport = {
  symbol: string;
  question: string;
  sections: AgentSection[];
  summary: string;
  scenarios: Scenario[];
  stance: string;
  evidence: Evidence[];
  disclaimer: string;
  createdAt: string;
};

const WITHHELD = "این بخش حذف شد چون شامل عددی بود که در داده‌ها وجود نداشت یا ادعای غیرمجاز داشت.";

/** Ask once; if the guard rejects the reply, ask again with the reason; if it still fails, withhold it. */
async function guarded(llm: Llm, system: string, user: string, evidence: readonly Evidence[]): Promise<{ text: string; ok: boolean }> {
  let text = await llm(system, user);
  let g = guard(text, evidence);
  if (g.ok) return { text, ok: true };
  const why = [g.unsupported.length ? `این اعداد در شواهد نیستند: ${g.unsupported.join("، ")}` : "", g.banned ? `عبارت ممنوع: ${g.banned}` : ""].filter(Boolean).join(". ");
  text = await llm(system, `${user}\n\nپاسخ قبلی رد شد. ${why}. دوباره بنویس و فقط از اعداد شواهد استفاده کن.`);
  g = guard(text, evidence);
  return { text, ok: g.ok };
}

function parseJudge(raw: string): { summary: string; scenarios: Scenario[]; stance: string } | null {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    if (typeof j.summary !== "string" || !Array.isArray(j.scenarios) || j.scenarios.length !== 3) return null;
    const scenarios = j.scenarios.map((s: Record<string, unknown>) => ({ name: String(s.name ?? ""), likelihood: String(s.likelihood ?? ""), why: String(s.why ?? ""), invalidation: String(s.invalidation ?? "") }));
    return { summary: j.summary, scenarios, stance: String(j.stance ?? "صبر") };
  } catch {
    return null;
  }
}

export async function runResearch(args: { symbol: string; question: string; evidence: Evidence[]; llm: Llm; now?: Date }): Promise<ResearchReport> {
  const { symbol, question, evidence, llm } = args;
  const brief = `نماد: ${symbol}\nسؤال کاربر: ${question}\n\nشواهد:\n${evidenceTable(evidence)}`;
  const ids = Object.keys(AGENT_PROMPTS) as AgentId[];
  const sections: AgentSection[] = await Promise.all(
    ids.map(async (id) => {
      const { title, system } = AGENT_PROMPTS[id];
      try {
        const r = await guarded(llm, system, brief, evidence);
        return { id, title, text: r.ok ? r.text : WITHHELD, status: r.ok ? "ok" : "withheld" } as AgentSection;
      } catch {
        return { id, title, text: "این تحلیلگر الان در دسترس نیست.", status: "withheld" } as AgentSection;
      }
    }),
  );
  const judgeInput = `${brief}\n\nگزارش تحلیلگران:\n${sections.filter((s) => s.status === "ok").map((s) => `## ${s.title}\n${s.text}`).join("\n\n")}`;
  let verdict: ReturnType<typeof parseJudge> = null;
  for (let attempt = 0; attempt < 2 && !verdict; attempt++) {
    const raw = await llm(JUDGE_SYSTEM, attempt ? `${judgeInput}\n\nفقط JSON معتبر با سه سناریو و بدون عدد ساختگی.` : judgeInput).catch(() => "");
    const parsed = parseJudge(raw);
    if (parsed && guard(JSON.stringify(parsed), evidence).ok) verdict = parsed;
  }
  return {
    symbol,
    question,
    sections,
    summary: verdict?.summary ?? "داور نتوانست جمع‌بندی معتبری بسازد؛ بخش‌های بالا را جداگانه بخوانید.",
    scenarios: verdict?.scenarios ?? [],
    stance: verdict?.stance ?? "صبر",
    evidence,
    disclaimer: TRADE_DISCLAIMER_FA,
    createdAt: (args.now ?? new Date()).toISOString(),
  };
}
