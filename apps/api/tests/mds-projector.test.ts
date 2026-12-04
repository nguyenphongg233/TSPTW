import { describe, expect, it } from "vitest";
import type { CustomerWindow } from "@tsptw/shared";
import { MdsCache, projectCircular, projectMds } from "../src/services/mds-projector.js";

describe("Circular & Classical MDS 2D projector", () => {
  it("places small matrix-only instances (N <= 60) evenly on a virtual circle", () => {
    const customers: CustomerWindow[] = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      e: 0,
      l: 200,
      s: 5,
    }));
    const size = 11;
    const matrix = new Array<number>(size * size).fill(10);

    const coords = projectMds(matrix, customers);
    expect(coords).toEqual(projectCircular(10));
    expect(coords.length).toBe(11);
    expect(coords[0]).toEqual({ id: 0, x: 0.5, y: 0.1 });
    for (const p of coords) {
      const dist = Math.hypot(p.x - 0.5, p.y - 0.5);
      expect(dist).toBeCloseTo(0.4, 4);
    }
  });

  it("produces deterministic, aspect-preserving MDS coordinates bounded in [0.05, 0.95]", () => {
    const pts = [
      [0, 0],
      [100, 0],
      [100, 80],
      [0, 80],
      [50, 40],
    ];
    const size = pts.length;
    const matrix = new Array<number>(size * size).fill(0);
    for (let i = 0; i < size; i++) {
      for (let j = 0; j < size; j++) {
        matrix[i * size + j] = Math.round(
          Math.hypot(pts[i]![0]! - pts[j]![0]!, pts[i]![1]! - pts[j]![1]!),
        );
      }
    }
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 200, s: 5 },
      { id: 2, e: 20, l: 250, s: 5 },
      { id: 3, e: 40, l: 300, s: 5 },
      { id: 4, e: 60, l: 350, s: 5 },
    ];

    const run1 = projectMds(matrix, customers, { forceMds: true });
    const run2 = projectMds(matrix, customers, { forceMds: true });
    expect(run1).toEqual(run2);
    expect(run1.length).toBe(5);
    for (const p of run1) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0.05);
      expect(p.x).toBeLessThanOrEqual(0.95);
      expect(p.y).toBeGreaterThanOrEqual(0.05);
      expect(p.y).toBeLessThanOrEqual(0.95);
    }
  });

  it("handles collinear / asymmetric degenerate matrices without NaN and caches hits", () => {
    const size = 4;
    const matrix = [
      0, 10, 20, 30,
      12, 0, 10, 20,
      25, 11, 0, 10,
      35, 22, 12, 0,
    ];
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 50, s: 5 },
      { id: 2, e: 30, l: 90, s: 5 },
      { id: 3, e: 70, l: 150, s: 5 },
    ];

    const cache = new MdsCache(8);
    const first = cache.getOrCompute("collinear", matrix, customers);
    const second = cache.getOrCompute("collinear", matrix, customers);
    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(first.coords).toEqual(second.coords);
    for (const p of first.coords) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it("ignores Big-M sentinel distances on closed-TSPTW dummy return depots", () => {
    const pts = [
      [0, 0],
      [100, 0],
      [100, 80],
      [0, 80],
      [50, 40],
      [25, 60],
      [75, 20],
    ];
    const realCount = pts.length;
    const size = realCount + 1;
    const BIG_M = 1_000_000;
    const matrix = new Array<number>(size * size).fill(0);

    for (let i = 0; i < realCount; i++) {
      for (let j = 0; j < realCount; j++) {
        matrix[i * size + j] = Math.round(
          Math.hypot(pts[i]![0]! - pts[j]![0]!, pts[i]![1]! - pts[j]![1]!),
        );
      }
      matrix[i * size + realCount] = i === 0 ? BIG_M : matrix[i * size + 0]!;
      matrix[realCount * size + i] = i === 0 ? 0 : BIG_M;
    }

    const customers: CustomerWindow[] = Array.from({ length: size - 1 }, (_, i) => ({
      id: i + 1,
      e: 0,
      l: 500,
      s: 0,
    }));

    const coords = projectMds(matrix, customers, { forceMds: true });
    const realXs = coords.slice(0, realCount).map((p) => p.x);
    const realYs = coords.slice(0, realCount).map((p) => p.y);
    const realSpanX = Math.max(...realXs) - Math.min(...realXs);
    const realSpanY = Math.max(...realYs) - Math.min(...realYs);

    expect(realSpanX).toBeGreaterThan(0.5);
    expect(realSpanY).toBeGreaterThan(0.4);
    expect(Math.hypot(coords[realCount]!.x - coords[0]!.x, coords[realCount]!.y - coords[0]!.y)).toBeLessThan(0.05);
  });
});
