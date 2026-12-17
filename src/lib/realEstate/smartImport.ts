/**
 * Real Estate OS — Smart Import, deterministic first stage (spec §5). Pure and persistence-free.
 *  - sniffUpload: validates size and magic bytes against the declared type; supported formats only.
 *  - sourceHash: SHA-256 of the raw artifact (dedup / "reprocess only changed files").
 *  - extractFromText: pasted text / forwarded messages → candidate units with per-field evidence (line + offsets),
 *    confidence and issues. Unknown stays null; availability only from an explicit marker; nothing is inferred.
 * The text is treated strictly as data: embedded URLs are never fetched and instruction-like text is only flagged.
 * No OCR, AI or network calls here; candidates are reviewed by a human before anything is created.
 */
import { createHash } from "node:crypto";
import { parseCurrency, UNIT_STATUSES, type UnitCategory, type UnitStatus } from "./catalog";
import { parseAmount, toAsciiDigits } from "./leadImport";

export const SMART_IMPORT_PARSER_VERSION = "text-v1";
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_TEXT_CHARS = 50_000;

export type UploadKind = "pdf" | "png" | "jpeg" | "webp" | "xlsx" | "docx" | "csv" | "text";
const MIME_KIND: Record<string, UploadKind> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/csv": "csv",
  "text/plain": "text",
};

export type SniffResult = { ok: true; kind: UploadKind } | { ok: false; code: "empty" | "too_large" | "unsupported_type" | "type_mismatch" };

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

/** Detects the real format from magic bytes; never trusts the declared MIME type or file name alone. */
function detect(b: Uint8Array): UploadKind | "zip" | null {
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return "webp";
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return "zip";
  const head = b.subarray(0, 4096);
  if (head.includes(0)) return null; // binary of an unknown kind
  return "text";
}

export function sniffUpload(bytes: Uint8Array, declaredMime: string): SniffResult {
  if (bytes.length === 0) return { ok: false, code: "empty" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, code: "too_large" };
  const declared = MIME_KIND[declaredMime.split(";")[0].trim().toLowerCase()];
  if (!declared) return { ok: false, code: "unsupported_type" };
  const actual = detect(bytes);
  if (actual === null) return { ok: false, code: "type_mismatch" };
  if (actual === "zip") return declared === "xlsx" || declared === "docx" ? { ok: true, kind: declared } : { ok: false, code: "type_mismatch" };
  if (actual === "text") return declared === "csv" || declared === "text" ? { ok: true, kind: declared } : { ok: false, code: "type_mismatch" };
  return actual === declared ? { ok: true, kind: actual } : { ok: false, code: "type_mismatch" };
}

export function sourceHash(input: Uint8Array | string): string {
  return createHash("sha256").update(input).digest("hex");
}

// ---------- text extraction ----------

export interface Evidence { line: number; start: number; end: number; snippet: string }
export interface Field<T> { value: T; confidence: "high" | "medium"; evidence: Evidence }
export interface CandidateUnit {
  block: number;
  unitKey: Field<string> | null;
  category: Field<UnitCategory> | null;
  bedrooms: Field<number> | null;
  area: Field<number> | null;
  price: Field<string> | null;
  currency: Field<string> | null;
  status: Field<UnitStatus> | null;
  issues: string[];
}
export type BlockClass = "unit" | "price_list" | "unrelated";
export interface TextExtraction {
  parserVersion: string;
  sourceHash: string;
  blocks: { index: number; class: BlockClass; firstLine: number }[];
  candidates: CandidateUnit[];
  warnings: string[];
}

const CUR = "(€|\\$|£|₺|eur|euro|usd|dollar|gbp|try|tl|aed|یورو|دلار|لیر|درهم)";
const NUM = "(\\d[\\d.,٬،]*(?:\\s?(?:k|m|میلیون|هزار))?)";
const PRICE_RE = [new RegExp(`${CUR}\\s?${NUM}`, "iu"), new RegExp(`${NUM}\\s?${CUR}(?![a-z])`, "iu")];
const AREA_RE = /(\d[\d.,]*)\s?(m²|m2|sqm|متر(?:\s?مربع)?|metrekare)/iu;
const BED_RE = [/\b(\d)\s?\+\s?1\b/u, /(?<!\d)(\d)\s?(?:bed(?:room)?s?|br|خوابه|خواب)/iu];
const UNIT_RE = /(?<![a-z])(?:unit|apt|واحد|daire\s?no|no)[\s.:#-]*([a-z]?\s?-?\d{1,4}[a-z]?)/iu;
const CATEGORY_RE: [RegExp, UnitCategory][] = [
  [/\b(apartment|flat|daire)\b|آپارتمان/iu, "apartment"],
  [/\bvilla\b|ویلا/iu, "villa"],
  [/\b(land|arsa|plot)\b|زمین/iu, "land"],
  [/\b(shop|office|commercial|dükkan)\b|تجاری|مغازه/iu, "commercial"],
];
/** Only explicit markers; "available" is never assumed from the absence of "sold". */
const STATUS_RE: [RegExp, UnitStatus][] = [
  [/\bsold\b|فروخته\s?شد|فروش\s?رفت|satıldı/iu, "sold"],
  [/\breserved\b|رزرو|rezerve/iu, "reserved"],
  [/\bavailable\b|موجود|müsait/iu, "available"],
];
const INSTRUCTION_RE = /(ignore|disregard)\s+(all\s+|the\s+)?(previous|above|prior)\s+instructions|system\s*prompt|you are (now )?an? (ai|assistant)/iu;
const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+/iu;
const MSG_HEADER_RE = /^\[?\d{1,2}[/.]\d{1,2}[/.]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\]?\s*(?:-\s*)?[^:]{1,40}:\s?/u;

function scale(n: number, raw: string): number {
  const s = raw.toLowerCase();
  if (/(m|میلیون)$/.test(s)) return n * 1_000_000;
  if (/(k|هزار)$/.test(s)) return n * 1_000;
  return n;
}

function amountOf(raw: string): number | null {
  const n = parseAmount(raw.replace(/\s?(k|m|میلیون|هزار)$/i, ""));
  return n === null || !(n > 0) ? null : scale(n, raw.trim());
}

function ev(lineNo: number, line: string, m: RegExpExecArray): Evidence {
  return { line: lineNo, start: m.index, end: m.index + m[0].length, snippet: line.slice(m.index, m.index + m[0].length) };
}

function first<T>(lines: { no: number; text: string }[], re: RegExp, map: (m: RegExpExecArray) => T | null, confidence: "high" | "medium"): Field<T> | null {
  for (const l of lines) {
    const m = re.exec(l.text);
    if (!m) continue;
    const value = map(m);
    if (value !== null) return { value, confidence, evidence: ev(l.no, l.text, m) };
  }
  return null;
}

function splitBlocks(lines: string[]): { no: number; text: string }[][] {
  const blocks: { no: number; text: string }[][] = [];
  let cur: { no: number; text: string }[] = [];
  lines.forEach((raw, i) => {
    const header = MSG_HEADER_RE.exec(raw);
    const text = header ? raw.slice(header[0].length) : raw;
    if ((header || !text.trim()) && cur.length) { blocks.push(cur); cur = []; }
    // Instruction-like lines are kept out of field extraction entirely (flagged in warnings, never interpreted).
    if (text.trim() && !INSTRUCTION_RE.test(text)) cur.push({ no: i + 1, text });
  });
  if (cur.length) blocks.push(cur);
  return blocks;
}

function parseUnitLines(block: number, lines: { no: number; text: string }[]): CandidateUnit {
  const issues: string[] = [];
  let price: Field<string> | null = null, currency: Field<string> | null = null;
  const currencies = new Set<string>();
  for (const l of lines) {
    for (const [i, re] of PRICE_RE.entries()) {
      const g = new RegExp(re.source, "giu");
      for (let m = g.exec(l.text); m; m = g.exec(l.text)) {
        const [curRaw, numRaw] = i === 0 ? [m[1], m[2]] : [m[2], m[1]];
        const cur = parseCurrency(curRaw === "درهم" ? "aed" : curRaw);
        const n = amountOf(numRaw);
        if (!cur || n === null) continue;
        currencies.add(cur);
        if (!price) {
          price = { value: String(n), confidence: "high", evidence: ev(l.no, l.text, m) };
          currency = { value: cur, confidence: "high", evidence: ev(l.no, l.text, m) };
        }
      }
    }
  }
  if (currencies.size > 1) { issues.push("multi_currency"); price = null; currency = null; }

  const area = first(lines, AREA_RE, (m) => amountOf(m[1]), "high");
  const bedrooms = first(lines, BED_RE[0], (m) => Number(m[1]), "high") ?? first(lines, BED_RE[1], (m) => Number(m[1]), "high");
  const unitKey = first(lines, UNIT_RE, (m) => m[1].replace(/\s/g, "").toUpperCase(), "medium");
  let category: Field<UnitCategory> | null = null;
  for (const [re, v] of CATEGORY_RE) { category = first(lines, re, () => v, "medium"); if (category) break; }
  const statusHits = STATUS_RE.map(([re, v]) => first(lines, re, () => v, "high")).filter((f): f is Field<UnitStatus> => !!f);
  let status: Field<UnitStatus> | null = statusHits[0] ?? null;
  if (statusHits.length > 1) { issues.push("conflicting_status"); status = null; }
  if (status && !(UNIT_STATUSES as readonly string[]).includes(status.value)) status = null;

  if (!unitKey) issues.push("unit_key_missing");
  if (!price) issues.push("price_unknown");
  if (!status) issues.push("status_unknown");
  return { block, unitKey, category, bedrooms, area, price, currency, status, issues };
}

const hasSignal = (c: CandidateUnit) => !!(c.price || c.area || c.bedrooms || c.unitKey || issuesHave(c, "multi_currency"));
const issuesHave = (c: CandidateUnit, code: string) => c.issues.includes(code);

/**
 * Splits pasted text into blocks (blank lines or chat message headers), classifies each and extracts candidates.
 * A block whose lines each carry their own unit key + price is treated as a price list (one candidate per line).
 */
export function extractFromText(input: string): TextExtraction {
  const warnings: string[] = [];
  let text = input;
  if (text.length > MAX_TEXT_CHARS) { text = text.slice(0, MAX_TEXT_CHARS); warnings.push("truncated"); }
  const hash = sourceHash(input);
  if (INSTRUCTION_RE.test(text)) warnings.push("instruction_like_text_ignored");
  if (URL_RE.test(text)) warnings.push("embedded_url_not_fetched");

  const lines = toAsciiDigits(text.replace(/\r\n?/g, "\n")).split("\n");
  const blocks: TextExtraction["blocks"] = [];
  const candidates: CandidateUnit[] = [];
  splitBlocks(lines).forEach((bl, index) => {
    const perLine = bl.map((l) => parseUnitLines(index, [l]));
    const rows = perLine.filter((c) => c.unitKey && c.price);
    if (rows.length >= 3) {
      blocks.push({ index, class: "price_list", firstLine: bl[0].no });
      candidates.push(...rows);
      return;
    }
    const c = parseUnitLines(index, bl);
    if (hasSignal(c)) { blocks.push({ index, class: "unit", firstLine: bl[0].no }); candidates.push(c); }
    else blocks.push({ index, class: "unrelated", firstLine: bl[0].no });
  });
  return { parserVersion: SMART_IMPORT_PARSER_VERSION, sourceHash: hash, blocks, candidates, warnings };
}

/** Maps a reviewed candidate to the catalog's raw row shape (normalizeUnit applies the canonical rules). */
export function candidateToRawRow(c: CandidateUnit): Record<string, unknown> {
  return {
    unitKey: c.unitKey?.value,
    category: c.category?.value,
    bedrooms: c.bedrooms?.value,
    area: c.area?.value,
    areaUnit: c.area ? "sqm" : undefined,
    price: c.price?.value,
    currency: c.currency?.value,
    status: c.status?.value,
  };
}
