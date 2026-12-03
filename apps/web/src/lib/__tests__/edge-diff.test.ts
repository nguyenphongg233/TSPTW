import { describe, expect, it } from "vitest";
import { computeEdgeDiff } from "../edge-diff";

describe("computeEdgeDiff", () => {
  it("returns zero added and removed edges for identical routes", () => {
    const route = [1, 2, 3, 4, 5];
    const diff = computeEdgeDiff(route, [...route], 5);

    expect(diff.addedCount).toBe(0);
    expect(diff.removedCount).toBe(0);
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
    expect(diff.removedPairs).toEqual([]);
    expect(diff.addedSet.size).toBe(0);
    expect(diff.unchanged).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
    ]);
  });

  it("detects added and removed directed arcs for a 2-opt segment reversal", () => {
    const prev = [1, 2, 3, 4, 5];
    const curr = [1, 4, 3, 2, 5];
    const diff = computeEdgeDiff(prev, curr, 5);

    expect(diff.unchanged).toEqual([[0, 1]]);
    expect(diff.added).toEqual([
      [1, 4],
      [4, 3],
      [3, 2],
      [2, 5],
    ]);
    expect(diff.removed).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
    ]);
    expect(diff.removedPairs).toEqual(diff.removed);
    expect(diff.addedCount).toBe(4);
    expect(diff.removedCount).toBe(4);
    expect(diff.addedSet).toEqual(new Set(["1->4", "4->3", "3->2", "2->5"]));
  });

  it("detects exact 3-edge delta for a single-node relocation", () => {
    const prev = [1, 2, 3, 4, 5];
    const curr = [1, 3, 4, 2, 5];
    const diff = computeEdgeDiff(prev, curr, 5);

    expect(diff.unchanged).toEqual([
      [0, 1],
      [3, 4],
    ]);
    expect(diff.added).toEqual([
      [1, 3],
      [4, 2],
      [2, 5],
    ]);
    expect(diff.removed).toEqual([
      [1, 2],
      [2, 3],
      [4, 5],
    ]);
    expect(diff.addedCount).toBe(3);
    expect(diff.removedCount).toBe(3);
    expect(diff.addedSet).toEqual(new Set(["1->3", "4->2", "2->5"]));
  });

  it("treats all edges as unchanged for a baseline snapshot (prevRoute === null)", () => {
    const curr = [3, 1, 2];
    const diff = computeEdgeDiff(null, curr, 3);

    expect(diff.addedCount).toBe(0);
    expect(diff.removedCount).toBe(0);
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
    expect(diff.removedPairs).toEqual([]);
    expect(diff.addedSet.size).toBe(0);
    expect(diff.unchanged).toEqual([
      [0, 3],
      [3, 1],
      [1, 2],
    ]);
  });

  it("computes edge diff for N = 1000 in under 10ms", () => {
    const n = 1000;
    const prev = Array.from({ length: n }, (_, i) => i + 1);
    const curr = [...prev];
    // Reverse subsegment [200..299] (100 nodes)
    const reversed = curr.slice(200, 300).reverse();
    curr.splice(200, 100, ...reversed);

    const start = performance.now();
    const diff = computeEdgeDiff(prev, curr, n);
    const elapsedMs = performance.now() - start;

    expect(diff.addedCount).toBe(101);
    expect(diff.removedCount).toBe(101);
    expect(diff.unchanged).toHaveLength(n - 101);
    expect(diff.addedSet.size).toBe(101);
    expect(elapsedMs).toBeLessThan(10);
  });
});
