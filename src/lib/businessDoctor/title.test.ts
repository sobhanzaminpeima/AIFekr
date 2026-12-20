import { describe, expect, it } from "vitest";
import { reportTitle } from "./title";

describe("reportTitle", () => {
  it("uses the business name first", () => {
    expect(reportTitle("کافه نارنج", "چطور فروش را بیشتر کنم؟", "# گزارش")).toBe("کافه نارنج");
  });
  it("falls back to the question, then the report's first heading", () => {
    expect(reportTitle("", "چطور فروش را بیشتر کنم؟", "# گزارش")).toBe("چطور فروش را بیشتر کنم؟");
    expect(reportTitle("نامشخص", "", "## تحلیل SWOT فروشگاه\nمتن")).toBe("تحلیل SWOT فروشگاه");
  });
  it("never returns the old placeholder or an empty title", () => {
    expect(reportTitle(null, null, "")).toBe("گزارش تشخیص کسب‌وکار");
    expect(reportTitle("x".repeat(120), "", "").length).toBeLessThanOrEqual(80);
  });
});
