import { describe, expect, it } from "vitest";
import { parseCsv, parsePayoutCsv, readBookingMoney, stayLines } from "./bookingMoney";

describe("readBookingMoney", () => {
  it("accepts amounts, clears with null and leaves absent keys alone", () => {
    const r = readBookingMoney({ grossAmount: "1,200.5", platformFee: 0, cleaningFee: null, currency: "usd" });
    expect(r).toEqual({ ok: true, data: { grossAmount: 1200.5, platformFee: 0, cleaningFee: null, currency: "USD" } });
  });
  it("rejects negative, non-numeric and unknown currencies", () => {
    expect(readBookingMoney({ grossAmount: -1 })).toEqual({ ok: false, field: "grossAmount" });
    expect(readBookingMoney({ payoutAmount: "abc" })).toEqual({ ok: false, field: "payoutAmount" });
    expect(readBookingMoney({ currency: "XYZ" })).toEqual({ ok: false, field: "currency" });
  });
});

describe("stayLines", () => {
  it("splits recorded money by the nights inside the month and keeps tax/deposit out", () => {
    const lines = stayLines({ grossAmount: 1000, platformFee: 150, cleaningFee: 100, payoutAmount: 950 }, 2, 4, 999);
    expect(lines).toEqual([
      { kind: "income", what: "stay", amount: 500 },
      { kind: "income", what: "cleaning", amount: 50 },
      { kind: "expense", what: "platform_fee", amount: 75 },
    ]);
  });
  it("uses the net payout when gross is unknown, and the nightly estimate when nothing is recorded", () => {
    expect(stayLines({ grossAmount: null, platformFee: null, cleaningFee: null, payoutAmount: 800 }, 4, 4, 1)).toEqual([{ kind: "income", what: "net_payout", amount: 800 }]);
    expect(stayLines({ grossAmount: null, platformFee: null, cleaningFee: null, payoutAmount: null }, 3, 3, 200)).toEqual([{ kind: "income", what: "estimate", amount: 600 }]);
  });
});

describe("payout exports", () => {
  it("parses quoted CSV with commas and newlines inside cells", () => {
    expect(parseCsv('a,b\n"x, y","line1\nline2"\n')).toEqual([["a", "b"], ["x, y", "line1\nline2"]]);
  });
  it("reads an Airbnb transaction history, skipping payout rows", () => {
    const csv = [
      "Date,Type,Confirmation Code,Start Date,Nights,Guest,Listing,Details,Reference,Currency,Amount,Paid Out,Service Fee,Cleaning Fee,Gross Earnings,Occupancy Taxes",
      '12/01/2026,Reservation,HMABC123,12/03/2026,3,Sara K,"Sea view flat",,,EUR,"612.00",,"18.00","50.00","680.00","12.00"',
      "12/02/2026,Payout,,,,,,Transfer,,EUR,,612.00,,,,",
    ].join("\n");
    const r = parsePayoutCsv(csv);
    expect(r.platform).toBe("airbnb");
    expect(r.skipped).toEqual([{ row: 3, reason: "type:payout" }]);
    expect(r.stays).toHaveLength(1);
    const s = r.stays[0];
    expect(s).toMatchObject({ externalRef: "HMABC123", guestName: "Sara K", grossAmount: 630, cleaningFee: 50, platformFee: 18, taxAmount: 12, payoutAmount: 612, currency: "EUR", cancelled: false });
    expect(s.checkIn.toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(s.checkOut.toISOString().slice(0, 10)).toBe("2026-12-06");
  });
  it("reads a Booking.com reservations export with European numbers and cancellations", () => {
    const csv = ["Book number;Check-in;Check-out;Guest name(s);Status;Price;Commission amount;Currency", "4455;2026-12-10;2026-12-12;Ali R;ok;1.234,50;185,20;EUR", "4456;2026-12-20;2026-12-22;Bo T;cancelled_by_guest;300;45;EUR"].join("\n");
    const r = parsePayoutCsv(csv);
    expect(r.platform).toBe("booking");
    expect(r.stays[0]).toMatchObject({ externalRef: "4455", grossAmount: 1234.5, platformFee: 185.2, cancelled: false });
    expect(r.stays[1].cancelled).toBe(true);
  });
  it("reports rows with unreadable dates instead of guessing", () => {
    const r = parsePayoutCsv("Confirmation Code,Start Date,End Date,Amount\nX1,soon,later,10\n");
    expect(r.stays).toHaveLength(0);
    expect(r.skipped).toEqual([{ row: 2, reason: "dates" }]);
  });
});
