import { z } from "zod";
import {
  BestSolutionPayloadSchema,
  InitEventSchema,
  SummaryEventSchema,
  TelemetryEventSchema,
} from "./solver-events.js";

export const PRESET_SUITE_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const PRESET_NAME_REGEX = /^[A-Za-z0-9._-]{1,128}$/;

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export const Coordinate2DSchema = z.object({
  id: z.number().int().nonnegative(),
  x: z.number().finite(),
  y: z.number().finite(),
});

export const CoordinateSourceSchema = z.enum(["mds", "explicit"]);

export const CustomerWindowSchema = z.object({
  id: z.number().int().positive(),
  e: z.number().int().nonnegative(),
  l: z.number().int().nonnegative(),
  s: z.number().int().nonnegative(),
});

export const StructuredNodeSchema = z.object({
  id: z.number().int().nonnegative(),
  e: z.number().int().nonnegative().default(0),
  l: z.number().int().nonnegative().default(0),
  s: z.number().int().nonnegative().default(0),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
});

export const SolverConfigSchema = z.object({
  solver: z.enum(["alns", "heuristic"]).default("alns"),
  timeLimitSec: z.number().min(0.1).max(60).default(5.0),
  seed: z.number().int().min(0).max(0xffffffff).default(42),
  telemetryMs: z.number().int().min(20).max(5000).default(100),
  useLocalSearch: z.boolean().default(true),
  useAdaptiveWeights: z.boolean().default(true),
  useElitePool: z.boolean().default(true),
  enablePartitionCrossover: z.boolean().default(true),
  enableRandomRemoval: z.boolean().default(true),
  enableSegmentRemoval: z.boolean().default(true),
  enableRelatedRemoval: z.boolean().default(true),
  enableEliteEdgeRemoval: z.boolean().default(true),
  enableGreedyInsertion: z.boolean().default(true),
  enableTwoRegret: z.boolean().default(true),
  enableThreeRegret: z.boolean().default(true),
});

export const PresetInputSchema = z.object({
  kind: z.literal("preset"),
  suite: z.string().regex(PRESET_SUITE_REGEX, "Invalid preset suite identifier"),
  name: z.string().regex(PRESET_NAME_REGEX, "Invalid preset name identifier"),
});

export const RawInpInputSchema = z.object({
  kind: z.literal("raw_inp"),
  label: z.string().min(1).max(128).optional(),
  content: z.string().min(1).max(16 * 1024 * 1024),
});

export const StructuredInputSchema = z.object({
  kind: z.literal("structured"),
  label: z.string().min(1).max(128).optional(),
  nodes: z.array(StructuredNodeSchema).min(2).max(1001),
  distanceMetric: z.enum(["euclidean", "matrix"]).default("euclidean"),
  travelMatrix: z.array(z.array(z.number().int().nonnegative())).optional(),
});

export const SolveInputSchema = z
  .discriminatedUnion("kind", [
    PresetInputSchema,
    RawInpInputSchema,
    StructuredInputSchema,
  ])
  .superRefine((val, ctx) => {
    if (val.kind !== "structured") return;
    if (val.distanceMetric === "matrix") {
      if (!val.travelMatrix || val.travelMatrix.length !== val.nodes.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "travelMatrix must be provided with (N+1) rows when distanceMetric is 'matrix'",
          path: ["travelMatrix"],
        });
      }
    } else {
      for (let i = 0; i < val.nodes.length; i++) {
        const node = val.nodes[i];
        if (node && (node.x === undefined || node.y === undefined)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Node ${node.id} must have x and y coordinates when distanceMetric is 'euclidean'`,
            path: ["nodes", i],
          });
          break;
        }
      }
    }
  });

export const SolveRequestSchema = z.object({
  input: SolveInputSchema,
  config: SolverConfigSchema.optional(),
});

export const JobStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "infeasible",
  "cancelled",
  "failed",
  "timed_out",
]);

export const SolveResponseSchema = z.object({
  jobId: z.string(),
  status: JobStatusSchema,
  streamUrl: z.string(),
  instanceLabel: z.string(),
  n: z.number().int().positive(),
  coordinateSource: CoordinateSourceSchema,
  coords: z.array(Coordinate2DSchema),
});

export const JobListItemSchema = z.object({
  id: z.string(),
  status: JobStatusSchema,
  solver: z.enum(["alns", "heuristic"]),
  inputKind: z.enum(["preset", "raw_inp", "structured"]),
  suite: z.string().nullable(),
  instanceLabel: z.string(),
  instanceHash: z.string(),
  n: z.number().int().positive(),
  seed: z.number().int().nonnegative(),
  timeLimitSec: z.number(),
  coordinateSource: CoordinateSourceSchema,
  feasible: z.boolean().nullable(),
  bestCost: z.number().int().nullable(),
  completionTime: z.number().int().nullable(),
  totalIters: z.number().int().nullable(),
  totalMs: z.number().nullable(),
  timeToBestMs: z.number().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
});

export const JobDetailSchema = JobListItemSchema.extend({
  config: SolverConfigSchema,
  customers: z.array(CustomerWindowSchema),
  coords: z.array(Coordinate2DSchema),
  initEvent: InitEventSchema.nullable(),
  bestSolutions: z.array(BestSolutionPayloadSchema),
  telemetry: z.array(TelemetryEventSchema),
  summary: SummaryEventSchema.nullable(),
});

export const JobListResponseSchema = z.object({
  items: z.array(JobListItemSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const CancelJobResponseSchema = z.object({
  jobId: z.string(),
  status: JobStatusSchema,
});

export const PresetSummarySchema = z.object({
  suite: z.string(),
  name: z.string(),
  n: z.number().int().positive(),
  bks: z.number().int().nullable(),
  tightness: z.string().nullable(),
  routeMode: z.enum(["open", "closed"]),
});

export const PresetCatalogResponseSchema = z.object({
  suites: z.array(
    z.object({
      suite: z.string(),
      count: z.number().int().nonnegative(),
      instances: z.array(PresetSummarySchema),
    }),
  ),
  totalInstances: z.number().int().nonnegative(),
});

export const PresetDetailResponseSchema = PresetSummarySchema.extend({
  customers: z.array(CustomerWindowSchema),
  coordinateSource: CoordinateSourceSchema,
  coords: z.array(Coordinate2DSchema),
});

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  solverBinaryAvailable: z.boolean(),
  activeJobs: z.number().int().nonnegative(),
  queuedJobs: z.number().int().nonnegative(),
});

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
export type Coordinate2D = z.infer<typeof Coordinate2DSchema>;
export type CoordinateSource = z.infer<typeof CoordinateSourceSchema>;
export type CustomerWindow = z.infer<typeof CustomerWindowSchema>;
export type StructuredNode = z.infer<typeof StructuredNodeSchema>;
export type SolverConfig = z.infer<typeof SolverConfigSchema>;
export type SolveRequest = z.infer<typeof SolveRequestSchema>;
export type JobStatus = z.infer<typeof JobStatusSchema>;
export type SolveResponse = z.infer<typeof SolveResponseSchema>;
export type JobListItem = z.infer<typeof JobListItemSchema>;
export type JobDetail = z.infer<typeof JobDetailSchema>;
export type JobListResponse = z.infer<typeof JobListResponseSchema>;
export type CancelJobResponse = z.infer<typeof CancelJobResponseSchema>;
export type PresetSummary = z.infer<typeof PresetSummarySchema>;
export type PresetCatalogResponse = z.infer<typeof PresetCatalogResponseSchema>;
export type PresetDetailResponse = z.infer<typeof PresetDetailResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
