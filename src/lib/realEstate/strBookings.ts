/**
 * Short-term rental (Airbnb-style) host helpers: booking income math and a
 * minimal iCal parser for the one-way calendar export Airbnb/Booking.com give
 * hosts. Pure functions — no DB access — so they're unit-testable.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export function nightsBetween(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime();
  return ms > 0 ? Math.round(ms / DAY_MS) : 0;
}

export function overlapNights(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): number {
  const start = aStart > bStart ? aStart : bStart;
  const end = aEnd < bEnd ? aEnd : bEnd;
  return nightsBetween(start, end);
}

export interface IcalEvent {
  uid: string;
  start: Date;
  end: Date;
  summary: string;
  description: string;
}

function parseIcalDate(value: string): Date | null {
  const v = value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/);
  if (!m) return null;
  // Stays are whole nights: keep only the calendar date, at UTC midnight.
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}

/** Parse VEVENTs out of an .ics body (handles folded lines and DATE / DATE-TIME values). */
export function parseIcal(text: string): IcalEvent[] {
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const events: IcalEvent[] = [];
  let cur: Partial<IcalEvent> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = { summary: "", description: "" }; continue; }
    if (line === "END:VEVENT") {
      if (cur?.start && cur.end && cur.end > cur.start) {
        events.push({ uid: cur.uid || `${cur.start.toISOString()}_${cur.end.toISOString()}`, start: cur.start, end: cur.end, summary: cur.summary || "", description: cur.description || "" });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).split(";")[0].toUpperCase();
    const val = line.slice(idx + 1);
    if (key === "UID") cur.uid = val.trim();
    else if (key === "DTSTART") cur.start = parseIcalDate(val) ?? undefined;
    else if (key === "DTEND") cur.end = parseIcalDate(val) ?? undefined;
    else if (key === "SUMMARY") cur.summary = val.replace(/\\,/g, ",").replace(/\\n/g, "\n").trim();
    else if (key === "DESCRIPTION") cur.description = val.replace(/\\,/g, ",").replace(/\\n/g, "\n").trim();
  }
  return events;
}

/** Airbnb exports "Reserved" for real stays and "Airbnb (Not available)" for host blocks. */
export function isHostBlock(e: IcalEvent): boolean {
  return /not available|blocked|unavailable/i.test(e.summary);
}

/** Only fetch calendar exports from the platforms hosts actually use — never arbitrary hosts (SSRF). */
export function isAllowedIcalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    const roots = ["airbnb.com", "airbnb.co.uk", "airbnb.ca", "airbnb.de", "airbnb.fr", "airbnb.it", "airbnb.es", "airbnb.ae", "airbnb.com.tr", "airbnb.com.au", "booking.com", "vrbo.com"];
    return roots.some((r) => h === r || h.endsWith("." + r));
  } catch {
    return false;
  }
}
