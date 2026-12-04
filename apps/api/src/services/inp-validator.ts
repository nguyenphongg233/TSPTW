import crypto from "node:crypto";
import {
  buildProblemFromStructured,
  NO_TIME_WINDOW_INF,
  parseInpProblem,
  serializeProblemToInp,
  type Coordinate2D,
  type CoordinateSource,
  type CustomerWindow,
  type ParsedProblem,
  type RoutingMeta,
  type SolveRequest,
} from "@tsptw/shared";
import type { GeoRoutingService } from "./geo-routing.js";
import type { MdsCache } from "./mds-projector.js";
import type { PresetLoader } from "./preset-loader.js";

const CLOSED_RETURN_SENTINEL = 1_000_000;

export class ValidationError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

export interface PreparedSolveInput {
  inputKind: "preset" | "raw_inp" | "structured";
  suite: string | null;
  instanceLabel: string;
  instanceHash: string;
  problem: ParsedProblem;
  coordinateSource: CoordinateSource;
  coords: Coordinate2D[];
  presetFilePath: string | null;
  rawInpToWrite: string | null;
  routingMeta?: RoutingMeta;
}

function sha256Hex(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex").slice(0, 16);
}

export async function prepareSolveInput(
  request: SolveRequest,
  deps: {
    presetLoader: PresetLoader;
    mdsCache: MdsCache;
    geoRouting?: GeoRoutingService;
    maxN: number;
  },
): Promise<PreparedSolveInput> {
  const { input } = request;
  const relaxTW = Boolean(request.config?.ignoreTimeWindows);

  if (input.kind === "preset") {
    const loaded = deps.presetLoader.loadPresetProblem(input.suite, input.name, deps.maxN);
    if (!loaded) {
      throw new ValidationError(
        404,
        "PRESET_NOT_FOUND",
        `Preset '${input.suite}/${input.name}' was not found or exceeds MAX_N=${deps.maxN}`,
      );
    }
    const effectiveProblem: ParsedProblem = relaxTW
      ? {
          n: loaded.problem.n,
          travelMatrix: loaded.problem.travelMatrix,
          customers: loaded.problem.customers.map((c) => ({
            id: c.id,
            e: 0,
            l: NO_TIME_WINDOW_INF,
            s: 0,
          })),
        }
      : loaded.problem;
    const rawRelaxed = relaxTW ? serializeProblemToInp(effectiveProblem) : null;
    const cacheKey = `preset:${input.suite}/${input.name}`;
    const { coords } = deps.mdsCache.getOrCompute(
      cacheKey,
      effectiveProblem.travelMatrix,
      effectiveProblem.customers,
    );
    return {
      inputKind: "preset",
      suite: input.suite,
      instanceLabel: `${input.suite}/${input.name}`,
      instanceHash: sha256Hex(rawRelaxed ?? loaded.rawContent),
      problem: effectiveProblem,
      coordinateSource: "mds",
      coords,
      presetFilePath: relaxTW ? null : loaded.resolved.filePath,
      rawInpToWrite: rawRelaxed,
    };
  }

  if (input.kind === "raw_inp") {
    const parsed = parseInpProblem(input.content, { maxN: deps.maxN });
    if (!parsed.ok) {
      throw new ValidationError(400, parsed.error.code, parsed.error.message, {
        field: parsed.error.field,
      });
    }
    const effectiveProblem: ParsedProblem = relaxTW
      ? {
          n: parsed.problem.n,
          travelMatrix: parsed.problem.travelMatrix,
          customers: parsed.problem.customers.map((c) => ({
            id: c.id,
            e: 0,
            l: NO_TIME_WINDOW_INF,
            s: 0,
          })),
        }
      : parsed.problem;
    const effectiveContent = relaxTW ? serializeProblemToInp(effectiveProblem) : input.content;
    const hash = sha256Hex(effectiveContent);
    const { coords } = deps.mdsCache.getOrCompute(
      `hash:${hash}`,
      effectiveProblem.travelMatrix,
      effectiveProblem.customers,
    );
    return {
      inputKind: "raw_inp",
      suite: null,
      instanceLabel: input.label ?? `raw_inp_n${effectiveProblem.n}`,
      instanceHash: hash,
      problem: effectiveProblem,
      coordinateSource: "mds",
      coords,
      presetFilePath: null,
      rawInpToWrite: effectiveContent,
    };
  }

  if (input.distanceMetric === "osrm" || input.distanceMetric === "haversine") {
    if (!deps.geoRouting) {
      throw new ValidationError(500, "GEO_ROUTING_UNAVAILABLE", "Geo routing service is not configured");
    }

    const sorted = [...input.nodes].sort((a, b) => a.id - b.id);
    const nCustomers = sorted.length - 1;
    const isClosed = input.geoOptions?.routeMode === "closed";
    const solverN = isClosed ? nCustomers + 1 : nCustomers;

    if (nCustomers < 1 || solverN > deps.maxN) {
      throw new ValidationError(
        400,
        "INVALID_N",
        `Geo input must contain 1 depot + 1..${isClosed ? deps.maxN - 1 : deps.maxN} stops (got N=${nCustomers})`,
        { field: "nodes" },
      );
    }

    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i]!.id !== i) {
        throw new ValidationError(
          400,
          "INVALID_NODE_IDS",
          `Node IDs must be contiguous 0..${nCustomers} (expected ${i}, got ${sorted[i]!.id})`,
          { field: "nodes" },
        );
      }
      const node = sorted[i]!;
      if (i > 0 && !relaxTW && node.e + node.s > node.l) {
        throw new ValidationError(
          400,
          "INVALID_TIME_WINDOW",
          `Stop ${i} violates e + s <= l (${node.e} + ${node.s} > ${node.l})`,
          { field: `nodes[${i}]` },
        );
      }
      if (node.x === undefined || node.y === undefined) {
        throw new ValidationError(
          400,
          "MISSING_COORDINATES",
          `Node ${i} must specify lng (x) and lat (y)`,
          { field: `nodes[${i}]` },
        );
      }
    }

    const baseCoords: Coordinate2D[] = sorted.map((node) => ({
      id: node.id,
      x: node.x!,
      y: node.y!,
    }));

    const routeResult = await deps.geoRouting.computeTravelMatrix(
      baseCoords,
      input.distanceMetric,
      {
        speedKmh: input.geoOptions?.speedKmh ?? 30,
        circuity: input.geoOptions?.circuity ?? 1.3,
      },
    );

    const customers: CustomerWindow[] = sorted.slice(1).map((node) => ({
      id: node.id,
      e: relaxTW ? 0 : node.e,
      l: relaxTW ? NO_TIME_WINDOW_INF : node.l,
      s: relaxTW ? 0 : node.s,
    }));

    const depotNode = sorted[0]!;
    const coords: Coordinate2D[] = [...baseCoords];

    const baseSize = baseCoords.length;
    const totalSolverNodes = solverN + 1;
    const flatMatrix = new Array<number>(totalSolverNodes * totalSolverNodes).fill(0);

    for (let i = 0; i < baseSize; i++) {
      for (let j = 0; j < baseSize; j++) {
        flatMatrix[i * totalSolverNodes + j] = routeResult.matrix[i]![j]!;
      }
    }

    if (isClosed) {
      const sinkId = nCustomers + 1;
      const maxL = customers.reduce((acc, c) => Math.max(acc, c.l), 0);
      const depotL = relaxTW
        ? NO_TIME_WINDOW_INF
        : depotNode.l > 0
          ? depotNode.l
          : Math.max(86400, maxL + 14400);
      customers.push({ id: sinkId, e: 0, l: depotL, s: 0 });
      coords.push({ id: sinkId, x: depotNode.x!, y: depotNode.y! });

      for (let i = 0; i < baseSize; i++) {
        flatMatrix[i * totalSolverNodes + sinkId] = routeResult.matrix[i]![0]!;
      }
      for (let j = 0; j < totalSolverNodes; j++) {
        flatMatrix[sinkId * totalSolverNodes + j] = j === sinkId ? 0 : CLOSED_RETURN_SENTINEL;
      }
    }

    const problem: ParsedProblem = {
      n: solverN,
      customers,
      travelMatrix: flatMatrix,
    };
    const inpContent = serializeProblemToInp(problem);

    return {
      inputKind: "structured",
      suite: null,
      instanceLabel: input.label ?? `geo_n${nCustomers}`,
      instanceHash: sha256Hex(inpContent),
      problem,
      coordinateSource: "geo",
      coords,
      presetFilePath: null,
      rawInpToWrite: inpContent,
      routingMeta: {
        provider: routeResult.provider,
        ...(routeResult.fallbackReason ? { fallbackReason: routeResult.fallbackReason } : {}),
        unit: "seconds",
      },
    };
  }

  const effectiveNodes = relaxTW
    ? input.nodes.map((node) =>
        node.id === 0 ? node : { ...node, e: 0, s: 0, l: NO_TIME_WINDOW_INF },
      )
    : input.nodes;

  const built = buildProblemFromStructured(
    effectiveNodes,
    input.distanceMetric,
    input.travelMatrix,
    { maxN: deps.maxN },
  );
  if (!built.ok) {
    throw new ValidationError(400, built.error.code, built.error.message, {
      field: built.error.field,
    });
  }
  const hash = sha256Hex(built.inpContent);
  let coords: Coordinate2D[];
  let coordinateSource: CoordinateSource;
  if (built.coords) {
    coords = built.coords;
    coordinateSource = "explicit";
  } else {
    coords = deps.mdsCache.getOrCompute(
      `hash:${hash}`,
      built.problem.travelMatrix,
      built.problem.customers,
    ).coords;
    coordinateSource = "mds";
  }

  return {
    inputKind: "structured",
    suite: null,
    instanceLabel: input.label ?? `custom_n${built.problem.n}`,
    instanceHash: hash,
    problem: built.problem,
    coordinateSource,
    coords,
    presetFilePath: null,
    rawInpToWrite: built.inpContent,
    routingMeta: {
      provider: "haversine",
      unit: "abstract",
    },
  };
}
