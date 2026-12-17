import type { Prisma } from "@prisma/client";

/**
 * Price/availability history for private listings (PropertyPriceRevision).
 * A revision is appended only when price, currency or availability actually changes;
 * rows are never updated in place. The first recorded change also stores a "baseline"
 * revision of the previous state so the change can be compared later (price-change alerts).
 */

export type PriceState = { price: bigint; currency: string; status: string };

/** Property.status (available | pending | sold | rented) → revision availability. Unknown values stay "unknown". */
export function availabilityFromStatus(status: string | null | undefined): string {
  switch (status) {
    case "available": return "available";
    case "pending": return "reserved";
    case "sold": return "sold";
    case "rented": return "unavailable";
    default: return "unknown";
  }
}

export type PriceChange = { priceChanged: boolean; currencyChanged: boolean; availabilityChanged: boolean };

/** null when nothing the history tracks changed (e.g. only the title or photos were edited). */
export function diffPriceState(before: PriceState, after: PriceState): PriceChange | null {
  const change = {
    priceChanged: before.price !== after.price,
    currencyChanged: before.currency !== after.currency,
    availabilityChanged: availabilityFromStatus(before.status) !== availabilityFromStatus(after.status),
  };
  return change.priceChanged || change.currencyChanged || change.availabilityChanged ? change : null;
}

type Tx = Pick<Prisma.TransactionClient, "propertyPriceRevision">;

export type RecordInput = {
  propertyId: string;
  businessId: string | null;
  before: PriceState & { updatedAt: Date };
  after: PriceState;
  actorId: string;
  source: "manual" | "import" | "catalog_sync";
  sourceRef?: string | null;
  now?: Date;
};

/** Call inside the same transaction as the property update. Returns the number of revisions written (0, 1 or 2). */
export async function recordPriceChange(tx: Tx, input: RecordInput): Promise<number> {
  if (!diffPriceState(input.before, input.after)) return 0;
  const now = input.now ?? new Date();
  let written = 0;
  const existing = await tx.propertyPriceRevision.count({ where: { propertyId: input.propertyId } });
  if (existing === 0) {
    // Legacy listing with no history yet: keep what it was before this edit, dated when it was last saved.
    await tx.propertyPriceRevision.create({
      data: {
        propertyId: input.propertyId, businessId: input.businessId, price: input.before.price, currency: input.before.currency,
        availability: availabilityFromStatus(input.before.status), source: "manual", sourceRef: "baseline", actorId: null,
        observedAt: input.before.updatedAt < now ? input.before.updatedAt : new Date(now.getTime() - 1),
      },
    });
    written++;
  }
  await tx.propertyPriceRevision.create({
    data: {
      propertyId: input.propertyId, businessId: input.businessId, price: input.after.price, currency: input.after.currency,
      availability: availabilityFromStatus(input.after.status), source: input.source, sourceRef: input.sourceRef ?? null,
      actorId: input.actorId, observedAt: now,
    },
  });
  return written + 1;
}

export type RevisionRow = { id: string; propertyId: string; price: bigint | null; currency: string | null; observedAt: Date; createdAt: Date; sourceRef: string | null };
export type PriceChangeEvent = { revisionId: string; propertyId: string; from: { price: bigint; currency: string }; to: { price: bigint; currency: string }; observedAt: Date };

/**
 * For each property, the latest revision observed in [from, to) whose price or currency differs from the
 * revision just before it (availability-only changes and baselines are not price changes). Unknown prices
 * (null) on either side are never reported. A property whose newest price change is at/after `to` (still
 * settling) is skipped. Rows may come in any order.
 */
export function latestPriceChanges(rows: RevisionRow[], from: Date, to: Date): PriceChangeEvent[] {
  const byProperty = new Map<string, RevisionRow[]>();
  for (const r of rows) byProperty.set(r.propertyId, [...(byProperty.get(r.propertyId) ?? []), r]);
  const out: PriceChangeEvent[] = [];
  for (const list of byProperty.values()) {
    list.sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    for (let i = list.length - 1; i > 0; i--) {
      const cur = list[i], prev = list[i - 1];
      if (cur.sourceRef === "baseline" || cur.price === null || prev.price === null || !cur.currency || !prev.currency) continue;
      if (cur.price === prev.price && cur.currency === prev.currency) continue;
      // A newer price change still inside the settle delay: wait and report only the final price later.
      if (cur.observedAt >= to) break;
      if (cur.observedAt < from) break;
      out.push({ revisionId: cur.id, propertyId: cur.propertyId, from: { price: prev.price, currency: prev.currency }, to: { price: cur.price, currency: cur.currency }, observedAt: cur.observedAt });
      break;
    }
  }
  return out;
}
