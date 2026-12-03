import crypto from "node:crypto";
import {
  buildProblemFromStructured,
  parseInpProblem,
  type Coordinate2D,
  type CoordinateSource,
  type ParsedProblem,
  type SolveRequest,
} from "@tsptw/shared";
import type { MdsCache } from "./mds-projector.js";
import type { PresetLoader } from "./preset-loader.js";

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
}

function sha256Hex(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex").slice(0, 16);
}

export function prepareSolveInput(
  request: SolveRequest,
  deps: {
    presetLoader: PresetLoader;
    mdsCache: MdsCache;
    maxN: number;
  },
): PreparedSolveInput {
  const { input } = request;

  if (input.kind === "preset") {
    const loaded = deps.presetLoader.loadPresetProblem(input.suite, input.name, deps.maxN);
    if (!loaded) {
      throw new ValidationError(
        404,
        "PRESET_NOT_FOUND",
        `Preset '${input.suite}/${input.name}' was not found or exceeds MAX_N=${deps.maxN}`,
      );
    }
    const cacheKey = `preset:${input.suite}/${input.name}`;
    const { coords } = deps.mdsCache.getOrCompute(
      cacheKey,
      loaded.problem.travelMatrix,
      loaded.problem.customers,
    );
    return {
      inputKind: "preset",
      suite: input.suite,
      instanceLabel: `${input.suite}/${input.name}`,
      instanceHash: sha256Hex(loaded.rawContent),
      problem: loaded.problem,
      coordinateSource: "mds",
      coords,
      presetFilePath: loaded.resolved.filePath,
      rawInpToWrite: null,
    };
  }

  if (input.kind === "raw_inp") {
    const parsed = parseInpProblem(input.content, { maxN: deps.maxN });
    if (!parsed.ok) {
      throw new ValidationError(400, parsed.error.code, parsed.error.message, {
        field: parsed.error.field,
      });
    }
    const hash = sha256Hex(input.content);
    const { coords } = deps.mdsCache.getOrCompute(
      `hash:${hash}`,
      parsed.problem.travelMatrix,
      parsed.problem.customers,
    );
    return {
      inputKind: "raw_inp",
      suite: null,
      instanceLabel: input.label ?? `raw_inp_n${parsed.problem.n}`,
      instanceHash: hash,
      problem: parsed.problem,
      coordinateSource: "mds",
      coords,
      presetFilePath: null,
      rawInpToWrite: input.content,
    };
  }

  const built = buildProblemFromStructured(
    input.nodes,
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
  };
}
