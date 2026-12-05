/** Validates the optional money/guest fields a host types on a booking. */
export function readBookingMoney(body: Record<string, unknown>): { data: Record<string, number | string | null> } | { error: string } {
  const data: Record<string, number | string | null> = {};
  for (const key of ["totalAmount", "platformFee", "cleaningFee"] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    if (v === null || v === "") { data[key] = null; continue; }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return { error: key };
    data[key] = n;
  }
  if ("guestCount" in body) {
    const v = body.guestCount;
    if (v === null || v === "") data.guestCount = null;
    else {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 100) return { error: "guestCount" };
      data.guestCount = n;
    }
  }
  if ("guestPhone" in body) {
    const v = body.guestPhone;
    data.guestPhone = typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : null;
  }
  return { data };
}
