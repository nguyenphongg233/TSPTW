import { describe, expect, it } from "vitest";
import {
  buildProblemFromStructured,
  parseInpProblem,
  serializeProblemToInp,
  SolverEventSchema,
} from "../src/index.js";

const VALID_N2_INP = `2
0 50 5
10 60 5
0 10 20
10 0 15
20 15 0
`;

describe("problem-parser & shared schemas", () => {
  it("parses and round-trips a valid .inp problem", () => {
    const res = parseInpProblem(VALID_N2_INP);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.problem.n).toBe(2);
    expect(res.problem.customers).toEqual([
      { id: 1, e: 0, l: 50, s: 5 },
      { id: 2, e: 10, l: 60, s: 5 },
    ]);
    expect(res.problem.travelMatrix).toEqual([0, 10, 20, 10, 0, 15, 20, 15, 0]);

    const serialized = serializeProblemToInp(res.problem);
    const reparsed = parseInpProblem(serialized);
    expect(reparsed).toEqual(res);
  });

  it("rejects N = 0, N = 1001, truncated matrices, negative times, and e + s > l", () => {
    expect(parseInpProblem("0\n0\n").ok).toBe(false);
    expect(parseInpProblem("1001\n").ok).toBe(false);
    expect(parseInpProblem("2\n0 50 5\n10 60 5\n0 10\n").ok).toBe(false);
    expect(parseInpProblem("1\n0 50 -1\n0 5\n5 0\n").ok).toBe(false);
    expect(parseInpProblem("1\n0 50 5\n0 -5\n5 0\n").ok).toBe(false);
    const badTw = parseInpProblem("1\n40 42 5\n0 5\n5 0\n");
    expect(badTw.ok).toBe(false);
    if (!badTw.ok) {
      expect(badTw.error.code).toBe("INVALID_TIME_WINDOW");
    }
  });

  it("builds Euclidean structured input and validates SolverEventSchema", () => {
    const built = buildProblemFromStructured(
      [
        { id: 0, e: 0, l: 0, s: 0, x: 0, y: 0 },
        { id: 1, e: 0, l: 100, s: 5, x: 3, y: 4 },
        { id: 2, e: 10, l: 120, s: 5, x: 6, y: 8 },
      ],
      "euclidean",
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.problem.travelMatrix[1]).toBe(5);
    expect(built.coords?.length).toBe(3);

    const parsedEv = SolverEventSchema.safeParse({
      v: 1,
      type: "best_solution",
      seq: 1,
      iter: 0,
      elapsedMs: 1.5,
      travelCost: 10,
      completionTime: 20,
      waitingTime: 0,
      feasible: true,
      source: "initial_heuristic",
      destroyOp: null,
      repairOp: null,
      route: [1, 2],
      finishTime: [10, 20],
    });
    expect(parsedEv.success).toBe(true);
  });
});
