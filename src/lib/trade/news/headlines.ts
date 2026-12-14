import { searchWeb } from "@/lib/search/tavily";
import { UNIVERSE } from "../data/twelveData";

export type Headline = { title: string; url: string; source: string };

const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; items: Headline[] }>();

/** Recent headlines for one symbol, shared by all users for 10 minutes (one search per symbol). Titles are untrusted text: shown as-is, never executed. */
export async function headlinesFor(symbol: string, now = Date.now(), search: typeof searchWeb = searchWeb): Promise<Headline[]> {
  const hit = cache.get(symbol);
  if (hit && now - hit.at < TTL) return hit.items;
  const meta = UNIVERSE.find((u) => u.symbol === symbol);
  if (!meta) return [];
  const res = await search(`${meta.vendor} ${meta.class === "stock" ? "stock" : "price"} news today`, 6).catch(() => null);
  const items = (res?.results ?? []).map((r) => {
    let source = "";
    try { source = new URL(r.url).hostname.replace(/^www\./, ""); } catch { /* keep empty */ }
    return { title: r.title.slice(0, 200), url: r.url, source };
  }).filter((h) => /^https?:\/\//.test(h.url));
  cache.set(symbol, { at: now, items });
  return items;
}
