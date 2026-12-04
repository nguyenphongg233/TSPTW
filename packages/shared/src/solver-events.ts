import { z } from "zod";

export const SolverEngineSchema = z.enum(["alns", "heuristic", "ortools_gls", "ortools_cpsat"]);
export type SolverEngine = z.infer<typeof SolverEngineSchema>;

export function formatSolverLabel(solver: string): string {
  switch (solver) {
    case "alns":
      return "ALNS v2";
    case "heuristic":
      return "Heuristic";
    case "ortools_gls":
      return "OR-Tools GLS";
    case "ortools_cpsat":
      return "OR-Tools CP-SAT";
    default:
      return solver;
  }
}

export const OperatorStatSchema = z.object({
  name: z.string(),
  uses: z.number().int().nonnegative(),
  bestFound: z.number().int().nonnegative(),
  totalScore: z.number(),
  finalWeight: z.number(),
});

export const BestSolutionSourceSchema = z.enum([
  "initial_heuristic",
  "initial_heuristic_vnd",
  "partial_init_repair",
  "tw_px_restart",
  "perturbation_restart",
  "feasibility_restoration",
  "alns_tw_px",
  "alns_destroy_repair",
]);

export const BestSolutionPayloadSchema = z.object({
  seq: z.number().int().positive(),
  iter: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
  travelCost: z.number().int(),
  completionTime: z.number().int(),
  waitingTime: z.number().int(),
  feasible: z.boolean(),
  source: z.string(),
  destroyOp: z.string().nullable(),
  repairOp: z.string().nullable(),
  route: z.array(z.number().int().positive()),
  finishTime: z.array(z.number().int()),
});

export const InitEventSchema = z.object({
  v: z.literal(1),
  type: z.literal("init"),
  solver: SolverEngineSchema,
  n: z.number().int().nonnegative(),
  seed: z.number().int().nonnegative(),
  timeLimitSec: z.number().positive(),
  telemetryMs: z.number().int().positive(),
  destroyOperators: z.array(z.string()),
  repairOperators: z.array(z.string()),
  config: z.object({
    useLocalSearch: z.boolean(),
    useAdaptiveWeights: z.boolean(),
    useElitePool: z.boolean(),
    enablePartitionCrossover: z.boolean(),
  }),
});

export const BestSolutionEventSchema = BestSolutionPayloadSchema.extend({
  v: z.literal(1),
  type: z.literal("best_solution"),
});

export const TelemetryEventSchema = z.object({
  v: z.literal(1),
  type: z.literal("telemetry"),
  iter: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
  currentCost: z.number().int(),
  bestCost: z.number().int(),
  temp: z.number(),
  uninsertedCount: z.number().int().nonnegative(),
  elitePoolSize: z.number().int().nonnegative(),
  destroyWeights: z.array(z.number()),
  repairWeights: z.array(z.number()),
  twpxStats: z.object({
    attempts: z.number().int().nonnegative(),
    improvements: z.number().int().nonnegative(),
  }),
});

export const SummaryEventSchema = z.object({
  v: z.literal(1),
  type: z.literal("summary"),
  status: z.enum(["completed", "cancelled", "infeasible"]),
  totalIters: z.number().int().nonnegative(),
  totalMs: z.number().nonnegative(),
  timeToBestMs: z.number().nonnegative(),
  bestIter: z.number().int().nonnegative(),
  feasible: z.boolean(),
  restarts: z.number().int().nonnegative(),
  eliteRestarts: z.number().int().nonnegative(),
  elitePoolSize: z.number().int().nonnegative(),
  destroyStats: z.array(OperatorStatSchema),
  repairStats: z.array(OperatorStatSchema),
  bestSolution: BestSolutionPayloadSchema.nullable(),
});

export const SolverEventSchema = z.discriminatedUnion("type", [
  InitEventSchema,
  BestSolutionEventSchema,
  TelemetryEventSchema,
  SummaryEventSchema,
]);

export type OperatorStat = z.infer<typeof OperatorStatSchema>;
export type BestSolutionPayload = z.infer<typeof BestSolutionPayloadSchema>;
export type InitEvent = z.infer<typeof InitEventSchema>;
export type BestSolutionEvent = z.infer<typeof BestSolutionEventSchema>;
export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;
export type SummaryEvent = z.infer<typeof SummaryEventSchema>;
export type SolverEvent = z.infer<typeof SolverEventSchema>;
