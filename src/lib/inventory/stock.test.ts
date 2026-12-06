import { describe, expect, it } from "vitest";
import { averageCost, invoiceStockDeltas, isLowStock, ledgerLinesFor, PO_TRANSITIONS } from "./stock";
import { billGroups, normalizePoItems, poTotal } from "./purchases";

describe("inventory maths", () => {
  it("weighted average cost", () => {
    expect(averageCost(0, 0, 10, 5)).toBe(5);
    expect(averageCost(10, 5, 10, 7)).toBe(6);
    expect(averageCost(-2, 9, 4, 3)).toBe(3); // negative stock takes the new cost
  });
  it("invoice deltas move only the difference", () => {
    const items = [{ productId: "a", quantity: 2 }, { productId: "a", quantity: 1 }, { productId: null, quantity: 9 }];
    expect([...invoiceStockDeltas(items, true, new Map())]).toEqual([["a", -3]]);
    expect([...invoiceStockDeltas(items, true, new Map([["a", -3]]))]).toEqual([]);
    expect([...invoiceStockDeltas([{ productId: "a", quantity: 1 }], true, new Map([["a", -3]]))]).toEqual([["a", 2]]);
    expect([...invoiceStockDeltas(items, false, new Map([["a", -3], ["b", -1]]))]).toEqual([["a", 3], ["b", 1]]);
  });
  it("low stock", () => {
    expect(isLowStock({ trackStock: true, stockQty: 2, reorderLevel: 2 })).toBe(true);
    expect(isLowStock({ trackStock: true, stockQty: 3, reorderLevel: 2 })).toBe(false);
    expect(isLowStock({ trackStock: false, stockQty: 0, reorderLevel: 2 })).toBe(false);
    expect(isLowStock({ trackStock: true, stockQty: 0, reorderLevel: null })).toBe(false);
  });
  it("ledger lines per movement type", () => {
    expect(ledgerLinesFor({ id: "1", productId: "a", quantity: -2, unitCost: 5, type: "sale" })).toEqual([{ accountCode: "5050", debit: 10 }, { accountCode: "1300", credit: 10 }]);
    expect(ledgerLinesFor({ id: "1", productId: "a", quantity: 2, unitCost: 5, type: "sale" })).toEqual([{ accountCode: "1300", debit: 10 }, { accountCode: "5050", credit: 10 }]);
    expect(ledgerLinesFor({ id: "1", productId: "a", quantity: 4, unitCost: 2.5, type: "opening" })?.[1]).toEqual({ accountCode: "3000", credit: 10 });
    expect(ledgerLinesFor({ id: "1", productId: "a", quantity: -1, unitCost: 3, type: "adjust" })?.[0]).toEqual({ accountCode: "5900", debit: 3 });
    expect(ledgerLinesFor({ id: "1", productId: "a", quantity: 5, unitCost: 3, type: "purchase" })).toBeNull(); // via the paid bill
    expect(ledgerLinesFor({ id: "1", productId: "a", quantity: -5, unitCost: 0, type: "sale" })).toBeNull();
  });
  it("purchase order lines and bills", () => {
    const lines = normalizePoItems([{ description: "Towels", quantity: 3, unitCost: 4.333 }, { productId: "p", description: "Soap", quantity: 10, unitCost: 1.2 }]);
    expect(lines[0].lineTotal).toBe(13);
    expect(poTotal(lines)).toBe(25);
    expect(() => normalizePoItems([])).toThrow();
    expect(() => normalizePoItems([{ description: "x", quantity: 0, unitCost: 1 }])).toThrow();
    expect(() => normalizePoItems([{ description: "", quantity: 1, unitCost: 1 }])).toThrow();
    expect(billGroups([{ lineTotal: 10, tracked: true }, { lineTotal: 5, tracked: false }, { lineTotal: 2, tracked: true }], "5420")).toEqual([{ accountCode: "1300", amount: 12 }, { accountCode: "5420", amount: 5 }]);
    expect(PO_TRANSITIONS.received).toEqual([]);
  });
});
