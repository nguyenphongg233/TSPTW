import type { Coordinate2D, CustomerWindow, StructuredNode } from "./api-contracts.js";

export interface ParsedProblem {
  n: number;
  customers: CustomerWindow[];
  travelMatrix: number[];
}

export interface ProblemParseError {
  code: string;
  message: string;
  field?: string;
}

export type ParseProblemResult =
  | { ok: true; problem: ParsedProblem }
  | { ok: false; error: ProblemParseError };

export interface ParseOptions {
  maxN?: number;
}

function parseStrictNonNegativeInt(token: string): number | null {
  if (!/^\d+$/.test(token)) return null;
  const val = Number(token);
  if (!Number.isSafeInteger(val) || val < 0) return null;
  return val;
}

export function parseInpProblem(content: string, options: ParseOptions = {}): ParseProblemResult {
  const maxN = options.maxN ?? 1000;
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: { code: "EMPTY_INPUT", message: "Input .inp content is empty" } };
  }

  const tokens = trimmed.split(/\s+/);
  const firstToken = tokens[0];
  if (firstToken === undefined) {
    return { ok: false, error: { code: "EMPTY_INPUT", message: "Missing customer count N" } };
  }

  const n = parseStrictNonNegativeInt(firstToken);
  if (n === null || n < 1 || n > maxN) {
    return {
      ok: false,
      error: {
        code: "INVALID_N",
        message: `Customer count N must be an integer between 1 and ${maxN} (got '${firstToken}')`,
        field: "n",
      },
    };
  }

  const totalNodes = n + 1;
  const expectedTokens = 1 + 3 * n + totalNodes * totalNodes;
  if (tokens.length !== expectedTokens) {
    return {
      ok: false,
      error: {
        code: "TOKEN_COUNT_MISMATCH",
        message: `Expected exactly ${expectedTokens} tokens for N=${n}, but found ${tokens.length}`,
      },
    };
  }

  const customers: CustomerWindow[] = [];
  let cursor = 1;
  for (let i = 1; i <= n; i++) {
    const eTok = tokens[cursor++]!;
    const lTok = tokens[cursor++]!;
    const sTok = tokens[cursor++]!;
    const e = parseStrictNonNegativeInt(eTok);
    const l = parseStrictNonNegativeInt(lTok);
    const s = parseStrictNonNegativeInt(sTok);

    if (e === null || l === null || s === null) {
      return {
        ok: false,
        error: {
          code: "INVALID_CUSTOMER_WINDOW",
          message: `Customer ${i} has non-integer or negative (e, l, s) values: (${eTok}, ${lTok}, ${sTok})`,
          field: `customers[${i}]`,
        },
      };
    }

    if (e + s > l) {
      return {
        ok: false,
        error: {
          code: "INVALID_TIME_WINDOW",
          message: `Customer ${i} violates e + s <= l (${e} + ${s} > ${l})`,
          field: `customers[${i}]`,
        },
      };
    }

    customers.push({ id: i, e, l, s });
  }

  const travelMatrix = new Array<number>(totalNodes * totalNodes);
  for (let i = 0; i < totalNodes; i++) {
    for (let j = 0; j < totalNodes; j++) {
      const tok = tokens[cursor++]!;
      const d = parseStrictNonNegativeInt(tok);
      if (d === null) {
        return {
          ok: false,
          error: {
            code: "INVALID_TRAVEL_TIME",
            message: `Invalid travel time at matrix[${i}][${j}]: '${tok}' (must be non-negative integer)`,
            field: `travelMatrix[${i}][${j}]`,
          },
        };
      }
      travelMatrix[i * totalNodes + j] = d;
    }
  }

  return { ok: true, problem: { n, customers, travelMatrix } };
}

export function serializeProblemToInp(problem: ParsedProblem): string {
  const lines: string[] = [String(problem.n)];
  for (const c of problem.customers) {
    lines.push(`${c.e} ${c.l} ${c.s}`);
  }
  const totalNodes = problem.n + 1;
  for (let i = 0; i < totalNodes; i++) {
    const row: string[] = new Array<string>(totalNodes);
    const offset = i * totalNodes;
    for (let j = 0; j < totalNodes; j++) {
      row[j] = String(problem.travelMatrix[offset + j] ?? 0);
    }
    lines.push(row.join(" "));
  }
  return `${lines.join("\n")}\n`;
}

export interface StructuredBuildResult {
  ok: true;
  problem: ParsedProblem;
  inpContent: string;
  coords: Coordinate2D[] | null;
}

export type BuildStructuredResult =
  | StructuredBuildResult
  | { ok: false; error: ProblemParseError };

export function buildProblemFromStructured(
  nodes: StructuredNode[],
  distanceMetric: "euclidean" | "matrix",
  travelMatrix2D?: number[][],
  options: ParseOptions = {},
): BuildStructuredResult {
  const maxN = options.maxN ?? 1000;
  const n = nodes.length - 1;
  if (n < 1 || n > maxN) {
    return {
      ok: false,
      error: {
        code: "INVALID_N",
        message: `Structured input must contain 1 depot + 1..${maxN} customers (got N=${n})`,
        field: "nodes",
      },
    };
  }

  const sorted = [...nodes].sort((a, b) => a.id - b.id);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i]!.id !== i) {
      return {
        ok: false,
        error: {
          code: "INVALID_NODE_IDS",
          message: `Node IDs must be contiguous 0..${n} (expected ${i}, got ${sorted[i]!.id})`,
          field: "nodes",
        },
      };
    }
  }

  const customers: CustomerWindow[] = [];
  for (let i = 1; i <= n; i++) {
    const node = sorted[i]!;
    if (node.e + node.s > node.l) {
      return {
        ok: false,
        error: {
          code: "INVALID_TIME_WINDOW",
          message: `Customer ${i} violates e + s <= l (${node.e} + ${node.s} > ${node.l})`,
          field: `nodes[${i}]`,
        },
      };
    }
    customers.push({ id: i, e: node.e, l: node.l, s: node.s });
  }

  const totalNodes = n + 1;
  const flatMatrix = new Array<number>(totalNodes * totalNodes);
  let explicitCoords: Coordinate2D[] | null = null;
  const allHaveCoords = sorted.every((node) => node.x !== undefined && node.y !== undefined);
  if (allHaveCoords) {
    explicitCoords = sorted.map((node) => ({ id: node.id, x: node.x!, y: node.y! }));
  }

  if (distanceMetric === "matrix") {
    if (!travelMatrix2D || travelMatrix2D.length !== totalNodes) {
      return {
        ok: false,
        error: {
          code: "INVALID_MATRIX",
          message: `travelMatrix must have ${totalNodes} rows`,
          field: "travelMatrix",
        },
      };
    }
    for (let i = 0; i < totalNodes; i++) {
      const row = travelMatrix2D[i];
      if (!row || row.length !== totalNodes) {
        return {
          ok: false,
          error: {
            code: "INVALID_MATRIX",
            message: `travelMatrix row ${i} must have ${totalNodes} columns`,
            field: `travelMatrix[${i}]`,
          },
        };
      }
      for (let j = 0; j < totalNodes; j++) {
        const val = row[j]!;
        if (!Number.isInteger(val) || val < 0) {
          return {
            ok: false,
            error: {
              code: "INVALID_TRAVEL_TIME",
              message: `travelMatrix[${i}][${j}] must be a non-negative integer`,
              field: `travelMatrix[${i}][${j}]`,
            },
          };
        }
        flatMatrix[i * totalNodes + j] = val;
      }
    }
  } else {
    if (!explicitCoords) {
      return {
        ok: false,
        error: {
          code: "MISSING_COORDINATES",
          message: "All nodes must specify finite x and y coordinates for euclidean distanceMetric",
          field: "nodes",
        },
      };
    }
    for (let i = 0; i < totalNodes; i++) {
      const a = explicitCoords[i]!;
      for (let j = 0; j < totalNodes; j++) {
        if (i === j) {
          flatMatrix[i * totalNodes + j] = 0;
        } else {
          const b = explicitCoords[j]!;
          flatMatrix[i * totalNodes + j] = Math.round(Math.hypot(a.x - b.x, a.y - b.y));
        }
      }
    }
  }

  const problem: ParsedProblem = { n, customers, travelMatrix: flatMatrix };
  return {
    ok: true,
    problem,
    inpContent: serializeProblemToInp(problem),
    coords: explicitCoords,
  };
}
