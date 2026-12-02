import { prisma } from "@/lib/db/prisma";

/** Real Estate OS feature flags. All default OFF; enabled per organization via OrganizationFeatureFlag. */
export const REAL_ESTATE_FLAGS = [
  "realestate.portal",
  "realestate.catalog",
  "realestate.import",
  "realestate.site",
  "realestate.inbox",
  "realestate.agent_auto",
  "realestate.broker_network",
] as const;
export type RealEstateFlag = (typeof REAL_ESTATE_FLAGS)[number];

/** Flags that only make sense when the portal itself is on. */
const REQUIRES_PORTAL = new Set<RealEstateFlag>(REAL_ESTATE_FLAGS.filter((f) => f !== "realestate.portal"));

export const REAL_ESTATE_TYPES = ["INDEPENDENT_AGENT", "AGENCY", "DEVELOPER"] as const;
export type RealEstateType = (typeof REAL_ESTATE_TYPES)[number];

export function isRealEstateType(v: unknown): v is RealEstateType {
  return typeof v === "string" && (REAL_ESTATE_TYPES as readonly string[]).includes(v);
}

/** Pure decision: unknown keys and missing rows are OFF; dependent flags need the portal flag. Global kill switch wins. */
export function resolveRealEstateFlag(
  key: string,
  enabled: ReadonlyMap<string, boolean>,
  globalKill = process.env.REAL_ESTATE_KILL_SWITCH === "1",
): boolean {
  if (globalKill) return false;
  if (!(REAL_ESTATE_FLAGS as readonly string[]).includes(key)) return false;
  if (enabled.get(key) !== true) return false;
  if (REQUIRES_PORTAL.has(key as RealEstateFlag) && enabled.get("realestate.portal") !== true) return false;
  return true;
}

/** Server-side check scoped to an organization derived from verified membership (never from client input). */
export async function isRealEstateFlagEnabled(organizationId: string, key: RealEstateFlag): Promise<boolean> {
  if (!organizationId) return false;
  const rows = await prisma.organizationFeatureFlag.findMany({
    where: { organizationId, key: { in: [key, "realestate.portal"] } },
    select: { key: true, enabled: true },
  });
  return resolveRealEstateFlag(key, new Map(rows.map((r) => [r.key, r.enabled])));
}
