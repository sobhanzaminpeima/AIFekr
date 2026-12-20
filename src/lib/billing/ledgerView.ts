// Display-only view of the credit ledger. The ledger itself stays append-only
// and untouched; this just decides how rows are shown to the user.
//
// Voice Studio reserves an estimate, then settles: the unused part comes back
// as a REFUND pointing at the same usage log. Shown raw that reads as a charge
// and a refund (−100, +50) for one generation, which looks like a failure. The
// user sees one net line per generation instead (−50).

export interface LedgerRow {
  id: string;
  type: string;
  delta: number;
  balanceAfter: number | null;
  module: string | null;
  usageLogId?: string | null;
  createdAt: Date | string;
}

const SETTLED_MODULES = new Set(["voice_studio"]);

export function netSettledCharges<T extends LedgerRow>(rows: T[]): (Omit<T, "usageLogId"> & { settled?: true })[] {
  const refunds = new Map<string, T[]>();
  for (const r of rows) {
    if (r.type === "REFUND" && r.usageLogId && r.module && SETTLED_MODULES.has(r.module)) {
      refunds.set(r.usageLogId, [...(refunds.get(r.usageLogId) ?? []), r]);
    }
  }
  const absorbed = new Set<string>();
  const out: (Omit<T, "usageLogId"> & { settled?: true })[] = [];
  // Rows are newest first: a charge comes after its refund in the list, so the
  // net line is placed where the charge is and carries the final balance.
  for (const r of rows) {
    if (absorbed.has(r.id)) continue;
    const back = r.type === "SPEND" && r.usageLogId ? refunds.get(r.usageLogId) : undefined;
    const { usageLogId: _drop, ...rest } = r;
    void _drop;
    if (!back?.length) {
      if (r.type === "REFUND" && r.usageLogId && refunds.has(r.usageLogId) && rows.some((s) => s.type === "SPEND" && s.usageLogId === r.usageLogId)) continue;
      out.push(rest);
      continue;
    }
    back.forEach((b) => absorbed.add(b.id));
    const newest = back.reduce((a, b) => (+new Date(b.createdAt) > +new Date(a.createdAt) ? b : a));
    out.push({ ...rest, delta: r.delta + back.reduce((s, b) => s + b.delta, 0), balanceAfter: newest.balanceAfter, settled: true });
  }
  return out;
}
