import { describe, expect, it } from "vitest";
import type { CustomerWindow } from "@tsptw/shared";
import { deriveGanttStops, filterAndSortGanttStops } from "../gantt-schedule";

describe("gantt-schedule", () => {
  it("classifies normal, waiting, tight (<=15%), and violated (finish > l) stops accurately", () => {
    const customers: CustomerWindow[] = [
      // Normal feasible: window [0, 100], s=10, finish=30 -> slack=70 (70% > 15%)
      { id: 1, e: 0, l: 100, s: 10 },
      // Waiting feasible: window [100, 200], s=10, travel=20 -> arrival=50, start=100, wait=50, finish=110, slack=90
      { id: 2, e: 100, l: 200, s: 10 },
      // Tight: window [120, 220] (width 100), s=10, finish=210 -> slack=10 (10% <= 15%)
      { id: 3, e: 120, l: 220, s: 10 },
      // Violated: window [150, 230], s=10, finish=245 -> slack=-15 (< 0)
      { id: 4, e: 150, l: 230, s: 10 },
    ];

    const stops = deriveGanttStops(
      {
        route: [1, 2, 3, 4],
        finishTime: [30, 110, 210, 245],
      },
      customers,
      [20, 20, 90, 25],
    );

    expect(stops).toHaveLength(4);

    // Stop 1: Normal feasible
    expect(stops[0]).toMatchObject({
      order: 1,
      customerId: 1,
      arrivalTime: 20,
      serviceStart: 20,
      finishTime: 30,
      waitingTime: 0,
      slackToLatest: 70,
      severity: "feasible",
    });

    // Stop 2: Waiting > 0
    expect(stops[1]).toMatchObject({
      order: 2,
      customerId: 2,
      arrivalTime: 50,
      serviceStart: 100,
      finishTime: 110,
      waitingTime: 50,
      slackToLatest: 90,
      severity: "feasible",
    });

    // Stop 3: Tight (<= 15%)
    expect(stops[2]).toMatchObject({
      order: 3,
      customerId: 3,
      serviceStart: 200,
      finishTime: 210,
      slackToLatest: 10,
      severity: "tight",
    });

    // Stop 4: Violated (finish > l)
    expect(stops[3]).toMatchObject({
      order: 4,
      customerId: 4,
      serviceStart: 235,
      finishTime: 245,
      slackToLatest: -15,
      severity: "violated",
    });

    // Filters
    expect(filterAndSortGanttStops(stops, "route", "waiting").map((s) => s.customerId)).toEqual([2]);
    expect(filterAndSortGanttStops(stops, "route", "tight").map((s) => s.customerId)).toEqual([3]);
    expect(filterAndSortGanttStops(stops, "route", "violated").map((s) => s.customerId)).toEqual([4]);
    expect(filterAndSortGanttStops(stops, "route", "all", "3").map((s) => s.customerId)).toEqual([3]);

    // Sorts
    expect(filterAndSortGanttStops(stops, "slack", "all").map((s) => s.customerId)).toEqual([
      4, 3, 1, 2,
    ]);
    expect(filterAndSortGanttStops(stops, "wait", "all").map((s) => s.customerId)).toEqual([
      2, 1, 3, 4,
    ]);
    expect(filterAndSortGanttStops(stops, "id", "all").map((s) => s.customerId)).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it("derives and sorts N = 1000 stops in under 20ms", () => {
    const n = 1000;
    const customers: CustomerWindow[] = [];
    const route: number[] = [];
    const finishTime: number[] = [];

    for (let i = 1; i <= n; i++) {
      const e = i * 10;
      const l = e + 100;
      customers.push({ id: i, e, l, s: 5 });
      route.push(i);
      finishTime.push(e + (i % 120));
    }

    const start = performance.now();
    const stops = deriveGanttStops({ route, finishTime }, customers);
    const sorted = filterAndSortGanttStops(stops, "slack", "all");
    const elapsedMs = performance.now() - start;

    expect(stops).toHaveLength(n);
    expect(sorted).toHaveLength(n);
    expect(elapsedMs).toBeLessThan(20);
  });

  it("ignores trailing synthetic return sink node in closed-mode routes", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 10 },
      { id: 2, e: 10, l: 200, s: 10 },
    ];
    const stops = deriveGanttStops(
      { route: [1, 2, 3], finishTime: [25, 60, 85] },
      customers,
    );
    expect(stops).toHaveLength(2);
    expect(stops.every((s) => s.severity !== "violated")).toBe(true);
  });
});
