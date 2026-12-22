import { describe, expect, it } from "vitest";
import {
  analyzeBottlenecks,
  evaluateManualRoute,
  moveRouteStop,
} from "../what-if-route";

describe("what-if-route helpers", () => {
  it("moves a stop to a new position without mutating the input array", () => {
    const src = [1, 2, 3, 4];
    const moved = moveRouteStop(src, 3, 1);
    expect(moved).toEqual([1, 4, 2, 3]);
    expect(src).toEqual([1, 2, 3, 4]);
  });

  it("evaluates a feasible 2D route accurately", () => {
    const res = evaluateManualRoute({
      route: [1, 2],
      customers: [
        { id: 1, e: 10, l: 50, s: 5 },
        { id: 2, e: 30, l: 80, s: 5 },
      ],
      coords: [
        { id: 0, x: 0, y: 0 },
        { id: 1, x: 3, y: 4 },
        { id: 2, x: 6, y: 8 },
      ],
      coordinateSource: "explicit",
      closed: true,
    });

    expect(res.feasible).toBe(true);
    expect(res.violatedCount).toBe(0);
    expect(res.totalTravel).toBe(20);
    expect(res.stops[0]?.arrivalTime).toBe(5);
    expect(res.stops[0]?.waitingTime).toBe(5);
    expect(res.stops[0]?.finishTime).toBe(15);
    expect(res.stops[1]?.arrivalTime).toBe(20);
    expect(res.stops[1]?.waitingTime).toBe(10);
  });

  it("flags late stops as violated when reordering breaks time windows", () => {
    const res = evaluateManualRoute({
      route: [2, 1],
      customers: [
        { id: 1, e: 0, l: 10, s: 5 },
        { id: 2, e: 20, l: 40, s: 5 },
      ],
      coords: [
        { id: 0, x: 0, y: 0 },
        { id: 1, x: 5, y: 0 },
        { id: 2, x: 10, y: 0 },
      ],
      coordinateSource: "explicit",
      closed: false,
    });

    expect(res.feasible).toBe(false);
    expect(res.violatedCount).toBe(1);
    const { topWaiting, topTight } = analyzeBottlenecks(res.stops, 3);
    expect(topWaiting[0]?.customerId).toBe(2);
    expect(topTight[0]?.customerId).toBe(1);
  });
});
