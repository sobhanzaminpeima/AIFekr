import { describe, expect, it } from "vitest";
import { isStale } from "./freshness";

describe("trade data freshness", () => {
  it("keeps the current and just-closed hourly bar", () => {
    expect(isStale(30, "1h")).toBe(false);
    expect(isStale(130, "1h")).toBe(false);
  });
  it("marks 4700-minute-old data stale", () => expect(isStale(4700, "1h")).toBe(true));
  it("treats missing data as stale", () => expect(isStale(null, "15min")).toBe(true));
  it("scales with the interval", () => {
    expect(isStale(400, "4h")).toBe(false);
    expect(isStale(600, "15min")).toBe(true);
  });
});
