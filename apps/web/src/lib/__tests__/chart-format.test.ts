import { describe, expect, it } from "vitest";
import type { TelemetryEvent } from "@tsptw/shared";
import {
  adaptiveSmoothAndBucket,
  formatCompactCount,
  formatObjective,
  formatRuntimeMs,
  getOperatorColorCss,
  niceDurationTicks,
  niceRuntimeTicks,
  niceTicks,
  resolveOperatorHex,
} from "../chart-format";

describe("chart-format utilities", () => {
  it("generates unique 4-6 niceTicks without duplicate labels", () => {
    const tight = niceTicks(0.72, 1.48, 5);
    expect(tight.ticks.length).toBeGreaterThanOrEqual(4);
    expect(tight.ticks.length).toBeLessThanOrEqual(6);
    const tightLabels = tight.ticks.map((t) => t.label);
    expect(new Set(tightLabels).size).toBe(tightLabels.length);

    const flat = niceTicks(1.11, 1.31, 5);
    const flatLabels = flat.ticks.map((t) => t.label);
    expect(new Set(flatLabels).size).toBe(flatLabels.length);

    const wide = niceTicks(25116, 25600, 5);
    const wideLabels = wide.ticks.map((t) => t.label);
    expect(new Set(wideLabels).size).toBe(wideLabels.length);
  });

  it("formats duration objectives consistently across kpi, table, tooltip, axis, and delta", () => {
    expect(formatObjective(5032, "duration", "kpi")).toBe("1h 23m 52s");
    expect(formatObjective(5032, "duration", "table")).toBe("1h 23m 52s");
    expect(formatObjective(5032, "duration", "tooltip")).toBe("1h 23m 52s");
    expect(formatObjective(5032, "duration", "axis")).toBe("1:23");
    expect(formatObjective(-72, "duration", "delta")).toBe("−1m 12s");
    expect(formatObjective(0, "duration", "delta")).toBe("0s");
  });

  it("formats distance objectives cleanly without signed negative zero", () => {
    expect(formatObjective(25370, "distance", "kpi")).toBe("25,370");
    expect(formatObjective(-1240, "distance", "delta")).toBe("−1,240");
    expect(formatObjective(-0.00001, "distance", "delta")).toBe("0");
  });

  it("generates time-nice duration ticks without duplicate labels", () => {
    const res = niceDurationTicks(4800, 5400, 5);
    expect(res.ticks.length).toBeGreaterThanOrEqual(3);
    const labels = res.ticks.map((t) => t.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("keeps runtime ticks tight to last event and avoids empty 70s overhang", () => {
    const res = niceRuntimeTicks(5100, 5);
    expect(res.domainMax).toBeLessThanOrEqual(10000);
    expect(res.domainMax).toBeGreaterThanOrEqual(5100);
    expect(res.ticks[0]?.label).toBe("0");
    expect(formatRuntimeMs(6)).toBe("6 ms");
    expect(formatRuntimeMs(1250)).toBe("1.3 s");
    expect(formatCompactCount(5229)).toBe("5.2k");
    expect(formatCompactCount(256011)).toBe("256k");
  });

  it("maps every operator to a consistent CSS token and hex without emerald/amber/rose", () => {
    expect(getOperatorColorCss("Random Removal")).toBe("var(--series-1)");
    expect(getOperatorColorCss("Three Regret Insertion")).toBe("var(--series-7)");
    expect(resolveOperatorHex("Segment Removal", "light")).toBe("#0284C7");
    expect(resolveOperatorHex("Segment Removal", "dark")).toBe("#38BDF8");
  });

  it("smooths using adaptive window and buckets down to <= 120 points", () => {
    const samples: TelemetryEvent[] = Array.from({ length: 1000 }, (_, i) => ({
      v: 1,
      type: "telemetry",
      iter: (i + 1) * 250,
      elapsedMs: i * 5,
      currentCost: 1000,
      bestCost: 900,
      temp: 100,
      uninsertedCount: 0,
      elitePoolSize: 20,
      destroyWeights: [1, 1.2, 0.8, 1.5],
      repairWeights: [1, 1.1, 0.9],
      twpxStats: { attempts: 10, improvements: 2 },
    }));
    const res = adaptiveSmoothAndBucket(samples, 120);
    expect(res.window).toBe(Math.max(5, Math.ceil(1000 / 40)));
    expect(res.points.length).toBeLessThanOrEqual(120);
    expect(res.points[0]?.elapsedMs).toBe(0);
    expect(res.points[res.points.length - 1]?.elapsedMs).toBe(4995);
  });
});
