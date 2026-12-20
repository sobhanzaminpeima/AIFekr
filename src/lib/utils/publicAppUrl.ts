/**
 * The one public origin for every absolute link the server builds: DM and
 * email links, invoices, share links, payment and OAuth callbacks, webhooks.
 *
 * Production must never inherit a localhost URL baked into a build. A real
 * Comment-to-DM message went out with http://localhost:3070/... because a
 * route read NEXT_PUBLIC_APP_URL directly. Read the origin only from here.
 */
const PRODUCTION_ORIGIN = "https://aifekr.com";
let reported = false;

function reportBadConfig(value: string | undefined) {
  if (reported) return;
  reported = true;
  const message = value
    ? `APP_URL/NEXT_PUBLIC_APP_URL is "${value}", which is not a public https origin; links use ${PRODUCTION_ORIGIN} instead.`
    : `APP_URL/NEXT_PUBLIC_APP_URL is not set; links use ${PRODUCTION_ORIGIN}.`;
  // Loaded lazily so importing this helper never pulls Prisma into a bundle.
  void import("@/lib/logging/errorLog")
    .then((m) => m.logError({ source: "config:public-app-url", level: "error", error: new Error(message) }))
    .catch(() => console.error(`[config:public-app-url] ${message}`));
}

export function publicAppUrl(): string {
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  const production = process.env.NODE_ENV === "production";
  if (configured) {
    try {
      const url = new URL(configured);
      const loopback = ["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"].includes(url.hostname) || url.hostname.endsWith(".localhost");
      if (["http:", "https:"].includes(url.protocol) && (!production || (!loopback && url.protocol === "https:"))) return url.origin;
    } catch {
      /* falls through to the safe default */
    }
  }
  if (!production) return "http://localhost:3000";
  reportBadConfig(configured);
  return PRODUCTION_ORIGIN;
}
