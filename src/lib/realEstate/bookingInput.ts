/** Validates the optional guest fields a host types on a booking (money lives in realEstate/bookingMoney). */
export function readGuestFields(body: Record<string, unknown>): { ok: true; data: { guestPhone?: string | null; guestCount?: number | null } } | { ok: false } {
  const data: { guestPhone?: string | null; guestCount?: number | null } = {};
  if ("guestCount" in body) {
    const v = body.guestCount;
    if (v === null || v === "") data.guestCount = null;
    else {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 100) return { ok: false };
      data.guestCount = n;
    }
  }
  if ("guestPhone" in body) {
    const v = body.guestPhone;
    data.guestPhone = typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : null;
  }
  return { ok: true, data };
}
