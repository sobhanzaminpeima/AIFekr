import { SITE_URL } from "./site";

/**
 * IndexNow (https://www.indexnow.org/documentation): tells participating engines (Bing, Yandex,
 * Seznam, Naver...) that public URLs changed. The key is public by design and is served from the
 * site root as /<key>.txt (public/), which authorises every URL on the host. Google does not use
 * IndexNow; it reads sitemap.xml. An accepted submission is not a promise of indexing.
 */
export const INDEXNOW_KEY = "6535f5c89e9c09adf8f8d0a2a9684c9f";
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
export const INDEXNOW_MAX_URLS = 10_000;

/** Only https URLs on AIFekr's own host, no query/fragment, deduplicated and bounded. */
export function indexNowUrls(urls: string[]): { accepted: string[]; rejected: string[] } {
  const host = new URL(SITE_URL).host;
  const accepted = new Set<string>(), rejected: string[] = [];
  for (const raw of urls) {
    let u: URL;
    try { u = new URL(raw); } catch { rejected.push(raw); continue; }
    if (u.protocol !== "https:" || u.host !== host || u.search || u.hash || u.username || u.password) { rejected.push(raw); continue; }
    accepted.add(u.toString());
  }
  return { accepted: [...accepted].slice(0, INDEXNOW_MAX_URLS), rejected };
}

export function indexNowPayload(urls: string[]) {
  const host = new URL(SITE_URL).host;
  return { host, key: INDEXNOW_KEY, keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`, urlList: urls };
}

export type IndexNowResult = { status: number; attempts: number; ok: boolean; meaning: string };
const MEANING: Record<number, string> = { 200: "accepted", 202: "accepted, key check pending", 400: "bad request", 403: "key not valid", 422: "urls do not match host or key", 429: "too many requests" };

/** POSTs once, retrying only 429/5xx/network errors with exponential backoff (max 3 attempts). */
export async function submitIndexNow(urls: string[], fetchImpl: typeof fetch = fetch, sleep = (ms: number) => new Promise(r => setTimeout(r, ms))): Promise<IndexNowResult> {
  let attempts = 0, status = 0;
  while (attempts < 3) {
    attempts++;
    try {
      const res = await fetchImpl(INDEXNOW_ENDPOINT, { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(indexNowPayload(urls)), signal: AbortSignal.timeout(15_000) });
      status = res.status;
      if (status !== 429 && status < 500) break;
    } catch { status = 0; }
    if (attempts < 3) await sleep(1000 * 2 ** attempts);
  }
  return { status, attempts, ok: status === 200 || status === 202, meaning: MEANING[status] ?? (status === 0 ? "network error" : "unexpected status") };
}
