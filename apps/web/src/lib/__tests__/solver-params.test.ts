import { describe, expect, it } from "vitest";
import { SolverConfigSchema } from "@tsptw/shared";
import {
  buildConfigApiPayload,
  DEFAULT_CONFIG,
  getModifiedParams,
  PARAM_SCHEMA,
  SOLVER_PRESETS,
  validateSingleParam,
  validateSolverConfig,
} from "../solver-params";

describe("PARAM_SCHEMA and solver config validation", () => {
  it("validates every PARAM_SCHEMA default value against its own min/max rules", () => {
    expect(PARAM_SCHEMA.length).toBeGreaterThanOrEqual(20);
    for (const entry of PARAM_SCHEMA) {
      expect(validateSingleParam(entry, entry.defaultValue)).toBeNull();
      if (entry.type === "number" || entry.type === "integer") {
        if (entry.min !== undefined) {
          expect(validateSingleParam(entry, entry.min)).toBeNull();
          expect(validateSingleParam(entry, entry.min - 1)).not.toBeNull();
        }
        if (entry.max !== undefined) {
          expect(validateSingleParam(entry, entry.max)).toBeNull();
          expect(validateSingleParam(entry, entry.max + 1)).not.toBeNull();
        }
      }
      if (entry.type === "integer") {
        expect(validateSingleParam(entry, 1.5)).not.toBeNull();
      }
    }
  });

  it("round-trips every backendSupported parameter through SolverConfigSchema and API payload", () => {
    const tweaked = {
      ...DEFAULT_CONFIG,
      timeLimitSec: 12,
      seed: 99,
      elitePoolSize: 32,
      candidateListSize: 40,
      initialTemp: 2500,
      coolingRate: 0.9997,
      minDestroyRatio: 0.04,
      maxDestroyRatio: 0.22,
      eliteRestartProb: 0.45,
      telemetryMs: 250,
    };

    const parsed = SolverConfigSchema.parse(tweaked);
    const payload = buildConfigApiPayload(parsed);
    const reparsed = SolverConfigSchema.parse(payload);
    expect(reparsed).toEqual(parsed);

    for (const entry of PARAM_SCHEMA) {
      if (entry.backendSupported) {
        expect(payload).toHaveProperty(entry.key);
      } else {
        expect(payload).not.toHaveProperty(entry.key);
      }
    }
  });

  it("catches cross-field errors and operator exhaustion", () => {
    const badRange = {
      ...DEFAULT_CONFIG,
      minDestroyRatio: 0.3,
      maxDestroyRatio: 0.1,
    };
    const rangeErrors = validateSolverConfig(badRange);
    expect(rangeErrors.minDestroyRatio).toBeTruthy();

    const noDestroy = {
      ...DEFAULT_CONFIG,
      enableRandomRemoval: false,
      enableSegmentRemoval: false,
      enableRelatedRemoval: false,
      enableEliteEdgeRemoval: false,
    };
    expect(validateSolverConfig(noDestroy).enableRandomRemoval).toBeTruthy();
  });

  it("computes modified params accurately for presets", () => {
    expect(getModifiedParams(DEFAULT_CONFIG)).toHaveLength(0);
    const fast = SolverConfigSchema.parse(SOLVER_PRESETS[0]!.patch);
    const mods = getModifiedParams(fast);
    expect(mods.some((m) => m.entry.key === "elitePoolSize" && m.value === 10)).toBe(true);
  });

  it("supports all four solver engines and disables ALNS-only options outside ALNS v2", () => {
    const engines = ["alns", "heuristic", "ortools_gls", "ortools_cpsat"] as const;
    const solverEntry = PARAM_SCHEMA.find((e) => e.key === "solver");
    const eliteEntry = PARAM_SCHEMA.find((e) => e.key === "useElitePool");
    expect(solverEntry?.options?.map((o) => o.value)).toEqual([...engines]);

    for (const solver of engines) {
      const parsed = SolverConfigSchema.parse({ ...DEFAULT_CONFIG, solver });
      const payload = buildConfigApiPayload(parsed);
      expect(payload.solver).toBe(solver);
      if (solver === "alns") {
        expect(eliteEntry?.disabledWhen?.(parsed)).toBeNull();
      } else {
        expect(eliteEntry?.disabledWhen?.(parsed)).toBeTruthy();
      }
    }
  });
});
