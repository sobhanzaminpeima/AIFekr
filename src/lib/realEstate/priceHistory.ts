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
