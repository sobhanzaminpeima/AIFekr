import { describe, it, expect } from "vitest";
import { bookingIncomeInPeriod, parseIcal, isHostBlock, isAllowedIcalUrl } from "./strBookings";

const d = (s: string) => new Date(s + "T00:00:00Z");

describe("bookingIncomeInPeriod", () => {
  it("uses the real paid amount minus platform fee", () => {
    const r = bookingIncomeInPeriod({ checkIn: d("2026-12-03"), checkOut: d("2026-12-07"), totalAmount: 400, platformFee: 12 }, d("2026-12-01"), d("2027-01-01"), 50);
    expect(r).toEqual({ nights: 4, gross: 400, fee: 12, net: 388, estimated: false });
  });
  it("splits a stay that crosses months by nights", () => {
    const b = { checkIn: d("2026-12-30"), checkOut: d("2027-01-03"), totalAmount: 400, platformFee: 40 };
    expect(bookingIncomeInPeriod(b, d("2026-12-01"), d("2027-01-01"), 0).net).toBe(180);
    expect(bookingIncomeInPeriod(b, d("2027-01-01"), d("2027-02-01"), 0).net).toBe(180);
  });
  it("falls back to nightly price and flags it as estimated", () => {
    const r = bookingIncomeInPeriod({ checkIn: d("2026-12-03"), checkOut: d("2026-12-05") }, d("2026-12-01"), d("2027-01-01"), 70);
    expect(r).toMatchObject({ nights: 2, net: 140, estimated: true });
  });
});

describe("parseIcal", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20261210",
    "DTEND;VALUE=DATE:20261214",
    "UID:abc@airbnb.com",
    "SUMMARY:Reserved",
    "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/HM123\\nPhone",
    "  Number (Last 4 Digits): 1234",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20261220",
    "DTEND;VALUE=DATE:20261222",
    "UID:def@airbnb.com",
    "SUMMARY:Airbnb (Not available)",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  it("reads events, dates and folded lines", () => {
    const ev = parseIcal(ics);
    expect(ev).toHaveLength(2);
    expect(ev[0].uid).toBe("abc@airbnb.com");
    expect(ev[0].start.toISOString().slice(0, 10)).toBe("2026-12-10");
    expect(ev[0].description).toContain("Number (Last 4 Digits): 1234");
    expect(isHostBlock(ev[0])).toBe(false);
    expect(isHostBlock(ev[1])).toBe(true);
  });
});

describe("isAllowedIcalUrl", () => {
  it("only allows https platform hosts", () => {
    expect(isAllowedIcalUrl("https://www.airbnb.com/calendar/ical/1455573956054841586.ics?s=x")).toBe(true);
    expect(isAllowedIcalUrl("https://admin.booking.com/hotel/ical.ics")).toBe(true);
    expect(isAllowedIcalUrl("http://www.airbnb.com/x.ics")).toBe(false);
    expect(isAllowedIcalUrl("https://169.254.169.254/latest")).toBe(false);
    expect(isAllowedIcalUrl("https://airbnb.com.evil.io/x")).toBe(false);
  });
});
