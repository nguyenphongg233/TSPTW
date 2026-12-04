import { describe, expect, it } from "vitest";
// @ts-expect-error ESM script without declaration file
import { runContrastAudit } from "../../../scripts/check-contrast.mjs";

describe("Contrast Budget token audit", () => {
  it("passes all T1/T2/T3/T4/RULE-1 contrast checks for Light and Dark themes", () => {
    const result = runContrastAudit();
    expect(result.failures).toEqual([]);
    expect(result.passed).toBe(true);
    expect(result.rows.length).toBeGreaterThan(40);
  });
});
