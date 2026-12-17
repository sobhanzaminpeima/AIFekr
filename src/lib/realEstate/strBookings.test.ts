import { describe, it, expect } from "vitest";
import { parseIcal, isHostBlock, isAllowedIcalUrl } from "./strBookings";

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
