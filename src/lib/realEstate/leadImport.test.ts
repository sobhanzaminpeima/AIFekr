import { describe, expect, it } from "vitest";
import { buildLeadPreview, mapHeaders, normalizePhone, parseAmount, safeCsvCell } from "./leadImport";

describe("normalizePhone", () => {
  it("handles Persian digits and local zero", () => expect(normalizePhone("۰۹۱۲۳۴۵۶۷۸۹", "IR")).toBe("+989123456789"));
  it("keeps explicit international numbers", () => expect(normalizePhone("+90 532 111 22 33", "IR")).toBe("+905321112233"));
  it("00 prefix", () => expect(normalizePhone("0090 532 111 2233", "IR")).toBe("+905321112233"));
  it("rejects garbage", () => expect(normalizePhone("12", "IR")).toBeNull());
});

describe("parseAmount", () => {
  it("grouping separators", () => { expect(parseAmount("1,250,000")).toBe(1250000); expect(parseAmount("1.250.000")).toBe(1250000); });
  it("decimal", () => expect(parseAmount("2.5")).toBe(2.5));
  it("unknown is null not zero", () => expect(parseAmount("call me")).toBeNull());
});

describe("mapHeaders", () => {
  it("maps Persian and English aliases, reports unknown", () => {
    const { mapping, unmapped } = mapHeaders(["نام", "موبایل", "Budget", "Favourite colour"]);
    expect(mapping).toEqual({ "نام": "name", "موبایل": "phone", Budget: "budgetMax" });
    expect(unmapped).toEqual(["Favourite colour"]);
  });
});

describe("buildLeadPreview", () => {
  const mapping = { name: "name", phone: "phone", email: "email", budget: "budgetMax", currency: "currency" } as const;
  const rows = [
    { name: "Synthetic A", phone: "09120000001", email: "", budget: "", currency: "" },
    { name: "Synthetic B", phone: "+989120000001", email: "", budget: "", currency: "" }, // same as A
    { name: "Synthetic C", phone: "09120000002", email: "", budget: "", currency: "" },  // exists in CRM
    { name: "", phone: "09120000003", email: "", budget: "", currency: "" },
    { name: "Synthetic E", phone: "x", email: "", budget: "", currency: "" },
    { name: "Synthetic F", phone: "09120000006", email: "", budget: "5,000,000", currency: "" },
  ];
  const existing = [{ id: "c1", phone: "09120000002", email: null }];

  it("classifies rows and never writes", () => {
    const p = buildLeadPreview(rows, mapping, { country: "IR", onDuplicate: "skip", existing });
    expect(p.rows.map((r) => [r.action, r.reason])).toEqual([
      ["create", undefined],
      ["skip", "duplicate_in_file:2"],
      ["skip", "existing_contact"],
      ["error", "missing_name"],
      ["error", "invalid_contact"],
      ["error", "budget_without_currency"],
    ]);
    expect(p.counts).toEqual({ create: 1, update: 0, skip: 2, error: 3 });
    expect(p.rows[0].lead?.phoneOriginal).toBe("09120000001");
  });

  it("update mode targets the existing contact", () => {
    const p = buildLeadPreview(rows, mapping, { country: "IR", onDuplicate: "update", existing });
    expect(p.rows[2]).toMatchObject({ action: "update", duplicateOf: "c1" });
  });

  it("does not cross tenants: no existing list means create", () => {
    const p = buildLeadPreview([rows[2]], mapping, { country: "IR", onDuplicate: "skip", existing: [] });
    expect(p.rows[0].action).toBe("create");
  });
});

it("escapes CSV formulas", () => {
  expect(safeCsvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
  expect(safeCsvCell("Ali")).toBe("Ali");
});
