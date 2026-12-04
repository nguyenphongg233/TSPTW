import { SolverConfigSchema, type SolverConfig } from "@tsptw/shared";

export type ParamGroupId =
  | "search"
  | "population"
  | "acceptance"
  | "operators"
  | "adaptive"
  | "local_search"
  | "telemetry";

export type ParamValueType = "integer" | "number" | "boolean" | "enum";

export interface ParamEnumOption {
  value: string;
  label: string;
}

export interface ParamSchemaEntry {
  key: string;
  group: ParamGroupId;
  label: string;
  type: ParamValueType;
  defaultValue: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  slider?: boolean;
  options?: ReadonlyArray<ParamEnumOption>;
  helperText?: string;
  simpleHelp: string;
  advancedHelp: string;
  backendSupported: boolean;
  disabledWhen?: (config: SolverConfig) => string | null;
}

export const PARAM_GROUPS: ReadonlyArray<{ id: ParamGroupId; title: string; defaultOpen?: boolean }> = [
  { id: "search", title: "Search", defaultOpen: true },
  { id: "population", title: "Population & elite pool", defaultOpen: true },
  { id: "acceptance", title: "Acceptance", defaultOpen: false },
  { id: "operators", title: "Destroy & repair operators", defaultOpen: false },
  { id: "adaptive", title: "Adaptive weights", defaultOpen: false },
  { id: "local_search", title: "Local search", defaultOpen: false },
  { id: "telemetry", title: "Telemetry", defaultOpen: false },
];

export const PARAM_SCHEMA: ReadonlyArray<ParamSchemaEntry> = [
  {
    key: "solver",
    group: "search",
    label: "Engine",
    type: "enum",
    defaultValue: "alns",
    options: [
      { value: "alns", label: "ALNS v2" },
      { value: "heuristic", label: "Heuristic" },
      { value: "ortools_gls", label: "OR-Tools GLS" },
      { value: "ortools_cpsat", label: "OR-Tools CP-SAT" },
    ],
    simpleHelp: "Choose the optimization engine: ALNS v2, fast Heuristic, OR-Tools GLS, or OR-Tools CP-SAT.",
    advancedHelp:
      "ALNS v2 (C++20 7-ops + 4-VND + TW-PX), Heuristic (construction + VND), OR-Tools Routing GLS, or OR-Tools exact CP-SAT.",
    backendSupported: true,
  },
  {
    key: "ignoreTimeWindows",
    group: "search",
    label: "No time windows (Pure TSP)",
    type: "boolean",
    defaultValue: false,
    helperText: "Sets s = 0, e = 0, l = ∞ for every stop",
    simpleHelp: "Ignore delivery hours and service times (s = 0, e = 0, l = ∞) to minimize pure travel distance/time.",
    advancedHelp: "Relaxes all vertices to s = 0, e = 0, l = 10,000,000 (Pure TSP mode).",
    backendSupported: true,
  },
  {
    key: "timeLimitSec",
    group: "search",
    label: "Time limit",
    type: "number",
    defaultValue: 5.0,
    min: 0.1,
    max: 60.0,
    step: 0.5,
    unit: "s",
    slider: true,
    simpleHelp: "How long the solver spends looking for a better route.",
    advancedHelp: "Wall-clock optimization budget in seconds (0.1–60 s).",
    backendSupported: true,
  },
  {
    key: "seed",
    group: "search",
    label: "Random seed",
    type: "integer",
    defaultValue: 42,
    min: 0,
    max: 4294967295,
    step: 1,
    simpleHelp: "Fix this number to reproduce the exact same search trajectory.",
    advancedHelp: "32-bit PRNG seed controlling randomized destruction and SA acceptance.",
    backendSupported: true,
  },
  {
    key: "maxIterations",
    group: "search",
    label: "Iteration limit",
    type: "integer",
    defaultValue: 0,
    min: 0,
    max: 10000000,
    step: 1000,
    unit: "iters",
    simpleHelp: "Maximum search iterations before stopping (0 = time-bounded only).",
    advancedHelp: "Iteration cap override (Needs backend support: solver is currently time-bounded).",
    backendSupported: false,
  },

  {
    key: "useElitePool",
    group: "population",
    label: "Elite pool",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Keep a library of diverse top routes to restart from and combine.",
    advancedHelp: "Maintains a diverse ElitePool for restarts, TW-PX crossover, and edge memory.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "elitePoolSize",
    group: "population",
    label: "Elite pool size",
    type: "integer",
    defaultValue: 20,
    min: 1,
    max: 200,
    step: 1,
    unit: "routes",
    slider: true,
    helperText: "How many diverse top routes are kept for crossover and guidance",
    simpleHelp: "How many diverse top routes are kept for crossover and guidance.",
    advancedHelp: "Maximum capacity of the ElitePool archive (1–200 routes).",
    backendSupported: true,
    disabledWhen: (cfg) => {
      if (cfg.solver !== "alns") return "Available in ALNS v2 mode only";
      if (!cfg.useElitePool) return "Enable Elite Pool to adjust pool size";
      return null;
    },
  },
  {
    key: "eliteRestartProb",
    group: "population",
    label: "Elite restart probability",
    type: "number",
    defaultValue: 0.3,
    min: 0,
    max: 1,
    step: 0.05,
    slider: true,
    simpleHelp: "Chance of resuming search from a stored top route instead of best-so-far.",
    advancedHelp: "Probability of sampling an ElitePool solution upon stagnation restart (0–1).",
    backendSupported: true,
    disabledWhen: (cfg) => {
      if (cfg.solver !== "alns") return "Available in ALNS v2 mode only";
      if (!cfg.useElitePool) return "Requires Elite Pool enabled";
      return null;
    },
  },
  {
    key: "enablePartitionCrossover",
    group: "population",
    label: "Route combine (TW-PX)",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Recombine shared sub-paths between top routes when search stagnates.",
    advancedHelp: "Time-Window Partition Crossover (TW-PX) combining best solution with ElitePool peers.",
    backendSupported: true,
    disabledWhen: (cfg) => {
      if (cfg.solver !== "alns") return "Available in ALNS v2 mode only";
      if (!cfg.useElitePool) return "Requires Elite Pool enabled";
      return null;
    },
  },
  {
    key: "stagnationLimit",
    group: "population",
    label: "Restart threshold",
    type: "integer",
    defaultValue: 1000,
    min: 100,
    max: 10000,
    step: 50,
    unit: "iters",
    simpleHelp: "Iterations without improvement before triggering a diversification restart.",
    advancedHelp: "Stagnation trigger in ALNS (Needs backend support: currently auto-scaled from N).",
    backendSupported: false,
  },
  {
    key: "crossoverFrequency",
    group: "population",
    label: "Crossover cadence",
    type: "integer",
    defaultValue: 10,
    min: 1,
    max: 100,
    step: 1,
    unit: "iters",
    simpleHelp: "How often route recombination is attempted.",
    advancedHelp: "Iterations between TW-PX probes (Needs backend support).",
    backendSupported: false,
  },

  {
    key: "initialTemp",
    group: "acceptance",
    label: "SA initial temperature",
    type: "number",
    defaultValue: 1000,
    min: 1,
    max: 100000,
    step: 50,
    slider: true,
    simpleHelp: "Higher starting temperature lets early search accept uphill detours to escape local traps.",
    advancedHelp: "Simulated Annealing initial temperature T0 (1–100,000).",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "coolingRate",
    group: "acceptance",
    label: "SA cooling rate",
    type: "number",
    defaultValue: 0.9995,
    min: 0.9,
    max: 0.99999,
    step: 0.0005,
    slider: true,
    simpleHelp: "Controls how rapidly the search shifts from exploration to strict hill-climbing.",
    advancedHelp: "Multiplicative SA cooling factor per iteration (0.90–0.99999).",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "minTemp",
    group: "acceptance",
    label: "SA minimum temperature",
    type: "number",
    defaultValue: 0.2,
    min: 0.001,
    max: 100,
    step: 0.1,
    simpleHelp: "Lower bound for Simulated Annealing temperature.",
    advancedHelp: "Temperature floor (Needs backend support: hardcoded to 0.2 in ALNS).",
    backendSupported: false,
  },

  {
    key: "minDestroyRatio",
    group: "operators",
    label: "Min destroy ratio",
    type: "number",
    defaultValue: 0.02,
    min: 0.01,
    max: 0.5,
    step: 0.01,
    slider: true,
    simpleHelp: "Smallest fraction of stops removed in each destroy step.",
    advancedHelp: "Lower bound for randomized ruin size q = ratio * N (0.01–0.50).",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "maxDestroyRatio",
    group: "operators",
    label: "Max destroy ratio",
    type: "number",
    defaultValue: 0.15,
    min: 0.02,
    max: 0.6,
    step: 0.01,
    slider: true,
    simpleHelp: "Largest fraction of stops removed in each destroy step.",
    advancedHelp: "Upper bound for randomized ruin size q = ratio * N (0.02–0.60).",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "enableRandomRemoval",
    group: "operators",
    label: "Random removal",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Pick unrelated stops at random to re-insert.",
    advancedHelp: "Destroy operator: uniform random customer removal.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "enableSegmentRemoval",
    group: "operators",
    label: "Segment removal",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Remove a contiguous stretch of consecutive stops.",
    advancedHelp: "Destroy operator: contiguous sub-route block removal.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "enableRelatedRemoval",
    group: "operators",
    label: "Related removal",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Remove clusters of nearby stops with overlapping time windows.",
    advancedHelp: "Destroy operator: Shaw spatio-temporal relatedness removal.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "enableEliteEdgeRemoval",
    group: "operators",
    label: "Elite edge removal",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Target stops connected by weak edges rarely seen in top routes.",
    advancedHelp: "Destroy operator: inverse elite-consensus edge disruption.",
    backendSupported: true,
    disabledWhen: (cfg) => {
      if (cfg.solver !== "alns") return "Available in ALNS v2 mode only";
      if (!cfg.useElitePool) return "Requires Elite Pool enabled";
      return null;
    },
  },
  {
    key: "enableGreedyInsertion",
    group: "operators",
    label: "Greedy insertion",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Insert each removed stop into its lowest-cost valid slot.",
    advancedHelp: "Repair operator: minimum delta-cost feasible insertion.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "enableTwoRegret",
    group: "operators",
    label: "Two-regret insertion",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Prioritize stops whose second-best slot is much worse than the best.",
    advancedHelp: "Repair operator: 2-regret lookahead insertion.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "enableThreeRegret",
    group: "operators",
    label: "Three-regret insertion",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Prioritize stops across their top three insertion options.",
    advancedHelp: "Repair operator: 3-regret lookahead insertion.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "initialOperatorWeight",
    group: "operators",
    label: "Initial operator weight",
    type: "number",
    defaultValue: 1.0,
    min: 0.1,
    max: 10.0,
    step: 0.1,
    simpleHelp: "Starting roulette weight assigned to each enabled operator.",
    advancedHelp: "Uniform initial weight before adaptive updates (Needs backend support).",
    backendSupported: false,
  },

  {
    key: "useAdaptiveWeights",
    group: "adaptive",
    label: "Adaptive roulette",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Automatically favor destroy and repair strategies that produce wins.",
    advancedHelp: "Updates operator selection probabilities per segment via exponential smoothing.",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "reactionFactor",
    group: "adaptive",
    label: "Reaction factor",
    type: "number",
    defaultValue: 0.2,
    min: 0.01,
    max: 1.0,
    step: 0.05,
    simpleHelp: "How fast weights adapt to recent operator performance.",
    advancedHelp: "Exponential weight smoothing rate rho (Needs backend support: fixed at 0.2).",
    backendSupported: false,
  },
  {
    key: "segmentLength",
    group: "adaptive",
    label: "Segment length",
    type: "integer",
    defaultValue: 50,
    min: 10,
    max: 1000,
    step: 10,
    unit: "iters",
    simpleHelp: "Number of iterations between adaptive weight updates.",
    advancedHelp: "ALNS roulette segment length (Needs backend support: fixed at 50).",
    backendSupported: false,
  },
  {
    key: "rewardBest",
    group: "adaptive",
    label: "Reward (new best)",
    type: "number",
    defaultValue: 20,
    min: 1,
    max: 100,
    step: 1,
    simpleHelp: "Score awarded when an operator discovers a new global best.",
    advancedHelp: "Sigma_1 reward score (Needs backend support: fixed at 20).",
    backendSupported: false,
  },
  {
    key: "rewardImprove",
    group: "adaptive",
    label: "Reward (improve)",
    type: "number",
    defaultValue: 8,
    min: 1,
    max: 100,
    step: 1,
    simpleHelp: "Score awarded when an operator improves the current route.",
    advancedHelp: "Sigma_2 reward score (Needs backend support: fixed at 8).",
    backendSupported: false,
  },
  {
    key: "rewardAccept",
    group: "adaptive",
    label: "Reward (accept)",
    type: "number",
    defaultValue: 1,
    min: 0,
    max: 50,
    step: 1,
    simpleHelp: "Score awarded when an operator finds an accepted candidate.",
    advancedHelp: "Sigma_3 reward score (Needs backend support: fixed at 1).",
    backendSupported: false,
  },

  {
    key: "useLocalSearch",
    group: "local_search",
    label: "Local search (4-VND)",
    type: "boolean",
    defaultValue: true,
    simpleHelp: "Polish improved routes using fast neighborhood moves.",
    advancedHelp: "Selective DLB 4-VND local search (relocate, swap, 2-opt, or-opt).",
    backendSupported: true,
    disabledWhen: (cfg) => (cfg.solver !== "alns" ? "Available in ALNS v2 mode only" : null),
  },
  {
    key: "candidateListSize",
    group: "local_search",
    label: "Candidate list size",
    type: "integer",
    defaultValue: 24,
    min: 4,
    max: 128,
    step: 2,
    unit: "neighbors",
    slider: true,
    simpleHelp: "Number of nearest compatible stops considered during local polish.",
    advancedHelp: "K-nearest spatio-temporal neighbors pruned per customer in VND (4–128).",
    backendSupported: true,
    disabledWhen: (cfg) => {
      if (cfg.solver !== "alns") return "Available in ALNS v2 mode only";
      if (!cfg.useLocalSearch) return "Enable Local Search (4-VND) to edit candidate size";
      return null;
    },
  },
  {
    key: "vndNeighborhoods",
    group: "local_search",
    label: "VND neighborhoods",
    type: "enum",
    defaultValue: "all",
    options: [
      { value: "all", label: "All 4" },
      { value: "fast", label: "Fast" },
    ],
    simpleHelp: "Which local-search move neighborhoods are active.",
    advancedHelp: "Relocate, Or-opt, Swap, 2-opt selection (Needs backend support: fixed 4-VND).",
    backendSupported: false,
  },
  {
    key: "vndMaxPasses",
    group: "local_search",
    label: "VND max passes",
    type: "integer",
    defaultValue: 0,
    min: 0,
    max: 100,
    step: 1,
    simpleHelp: "Pass cap per local search call (0 = until local optimum).",
    advancedHelp: "Max VND descent passes (Needs backend support: runs to local optimum).",
    backendSupported: false,
  },

  {
    key: "telemetryMs",
    group: "telemetry",
    label: "Telemetry interval",
    type: "integer",
    defaultValue: 100,
    min: 20,
    max: 5000,
    step: 20,
    unit: "ms",
    slider: true,
    simpleHelp: "How often charts and live metrics refresh while solving.",
    advancedHelp: "SSE progress/weight sampling cadence in milliseconds (20–5000 ms).",
    backendSupported: true,
  },
];

export const PARAM_BY_KEY: Record<string, ParamSchemaEntry> = Object.fromEntries(
  PARAM_SCHEMA.map((entry) => [entry.key, entry]),
);

export const DEFAULT_CONFIG: SolverConfig = SolverConfigSchema.parse({});

export interface SolverPreset {
  id: "fast" | "balanced" | "thorough";
  label: string;
  description: string;
  patch: Partial<SolverConfig>;
}

export const SOLVER_PRESETS: ReadonlyArray<SolverPreset> = [
  {
    id: "fast",
    label: "Fast",
    description: "2s search, compact pool (10), tight candidate list (16)",
    patch: {
      solver: "alns",
      timeLimitSec: 2,
      elitePoolSize: 10,
      candidateListSize: 16,
      telemetryMs: 100,
      useLocalSearch: true,
      useElitePool: true,
      enablePartitionCrossover: true,
    },
  },
  {
    id: "balanced",
    label: "Balanced",
    description: "Standard 5s ALNS v2 defaults",
    patch: { ...DEFAULT_CONFIG },
  },
  {
    id: "thorough",
    label: "Thorough",
    description: "15s search, pool size 32, slower cooling, wider destroy range",
    patch: {
      solver: "alns",
      timeLimitSec: 15,
      elitePoolSize: 32,
      candidateListSize: 36,
      coolingRate: 0.9998,
      minDestroyRatio: 0.02,
      maxDestroyRatio: 0.25,
      useLocalSearch: true,
      useElitePool: true,
      enablePartitionCrossover: true,
    },
  },
];

export function validateSingleParam(
  entry: ParamSchemaEntry,
  rawVal: unknown,
): string | null {
  if (entry.type === "boolean") {
    return typeof rawVal === "boolean" ? null : `${entry.label} must be boolean`;
  }
  if (entry.type === "enum") {
    const valid = entry.options?.some((o) => o.value === rawVal);
    return valid ? null : `${entry.label} has invalid option`;
  }
  if (typeof rawVal !== "number" || !Number.isFinite(rawVal)) {
    return `${entry.label} must be a valid number`;
  }
  if (entry.type === "integer" && !Number.isInteger(rawVal)) {
    return `${entry.label} must be an integer`;
  }
  if (entry.min !== undefined && rawVal < entry.min) {
    return `${entry.label} must be >= ${entry.min}${entry.unit ? ` ${entry.unit}` : ""}`;
  }
  if (entry.max !== undefined && rawVal > entry.max) {
    return `${entry.label} must be <= ${entry.max}${entry.unit ? ` ${entry.unit}` : ""}`;
  }
  return null;
}

export function validateSolverConfig(config: SolverConfig): Record<string, string> {
  const errors: Record<string, string> = {};

  for (const entry of PARAM_SCHEMA) {
    if (!entry.backendSupported) continue;
    const val = (config as Record<string, unknown>)[entry.key];
    const err = validateSingleParam(entry, val);
    if (err) {
      errors[entry.key] = err;
    }
  }

  if (config.minDestroyRatio > config.maxDestroyRatio) {
    errors.minDestroyRatio = "Min destroy ratio must be <= Max destroy ratio";
    errors.maxDestroyRatio = "Max destroy ratio must be >= Min destroy ratio";
  }

  if (config.solver === "alns") {
    const hasDestroy =
      config.enableRandomRemoval ||
      config.enableSegmentRemoval ||
      config.enableRelatedRemoval ||
      config.enableEliteEdgeRemoval;
    if (!hasDestroy) {
      errors.enableRandomRemoval = "Enable at least one destroy operator";
    }
    const hasRepair =
      config.enableGreedyInsertion ||
      config.enableTwoRegret ||
      config.enableThreeRegret;
    if (!hasRepair) {
      errors.enableGreedyInsertion = "Enable at least one repair operator";
    }
  }

  return errors;
}

export function formatParamValue(entry: ParamSchemaEntry, value: unknown): string {
  if (entry.type === "boolean") return value ? "On" : "Off";
  if (entry.type === "enum") {
    return entry.options?.find((o) => o.value === value)?.label ?? String(value);
  }
  if (typeof value === "number") {
    const numStr = entry.type === "integer"
      ? String(Math.round(value))
      : Number(value.toFixed(5)).toString();
    return entry.unit ? `${numStr} ${entry.unit}` : numStr;
  }
  return String(value);
}

export interface ModifiedParamItem {
  entry: ParamSchemaEntry;
  value: unknown;
  formatted: string;
}

export function getModifiedParams(config: Partial<SolverConfig> | null | undefined): ModifiedParamItem[] {
  if (!config) return [];
  const modified: ModifiedParamItem[] = [];
  for (const entry of PARAM_SCHEMA) {
    if (!entry.backendSupported) continue;
    const val = (config as Record<string, unknown>)[entry.key];
    if (val === undefined) continue;
    const differs =
      typeof val === "number" && typeof entry.defaultValue === "number"
        ? Math.abs(val - entry.defaultValue) > 1e-9
        : val !== entry.defaultValue;
    if (differs) {
      modified.push({
        entry,
        value: val,
        formatted: formatParamValue(entry, val),
      });
    }
  }
  return modified;
}

export function buildConfigApiPayload(config: SolverConfig): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const entry of PARAM_SCHEMA) {
    if (!entry.backendSupported) continue;
    const val = (config as Record<string, unknown>)[entry.key];
    if (val !== undefined) {
      payload[entry.key] = val;
    }
  }
  return payload;
}
