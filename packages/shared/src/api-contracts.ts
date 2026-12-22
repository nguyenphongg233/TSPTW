import { z } from "zod";
import {
  BestSolutionPayloadSchema,
  InitEventSchema,
  SolverEngineSchema,
  SummaryEventSchema,
  TelemetryEventSchema,
} from "./solver-events.js";

export const PRESET_SUITE_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const PRESET_NAME_REGEX = /^[A-Za-z0-9._-]{1,128}$/;
export const NO_TIME_WINDOW_INF = 10_000_000;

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

export const CoordinateSourceSchema = z.enum(["mds", "explicit", "geo"]);

export const GeoOptionsSchema = z.object({
  startTimeSec: z.number().int().min(0).max(86399).default(28800),
  speedKmh: z.number().min(5).max(120).default(30),
  circuity: z.number().min(1.0).max(2.5).default(1.3),
  routeMode: z.enum(["open", "closed"]).default("open"),
});

export const RoutingMetaSchema = z.object({
  provider: z.enum(["osrm", "haversine", "haversine_fallback"]),
  fallbackReason: z.string().optional(),
  unit: z.enum(["seconds", "abstract"]),
});

export const CustomerWindowSchema = z.object({
  id: z.number().int().positive(),
  e: z.number().int().nonnegative(),
  l: z.number().int().nonnegative(),
  s: z.number().int().nonnegative(),
});

export const StructuredNodeSchema = z.object({
  id: z.number().int().nonnegative(),
  name: z.string().max(120).optional(),
  e: z.number().int().nonnegative().default(0),
  l: z.number().int().nonnegative().default(0),
  s: z.number().int().nonnegative().default(0),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
});

export const SolverConfigSchema = z
  .object({
    solver: SolverEngineSchema.default("alns"),
    ignoreTimeWindows: z.boolean().default(false),
    timeLimitSec: z.number().min(0.1).max(60).default(5.0),
    seed: z.number().int().min(0).max(0xffffffff).default(42),
    telemetryMs: z.number().int().min(20).max(5000).default(100),
    elitePoolSize: z.number().int().min(1).max(200).default(20),
    candidateListSize: z.number().int().min(4).max(128).default(24),
    initialTemp: z.number().min(1).max(100000).default(1000),
    coolingRate: z.number().min(0.9).max(0.99999).default(0.9995),
    minDestroyRatio: z.number().min(0.01).max(0.5).default(0.02),
    maxDestroyRatio: z.number().min(0.02).max(0.6).default(0.15),
    eliteRestartProb: z.number().min(0).max(1).default(0.3),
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
  })
  .refine((cfg) => cfg.minDestroyRatio <= cfg.maxDestroyRatio, {
    message: "minDestroyRatio must be <= maxDestroyRatio",
    path: ["minDestroyRatio"],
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
  distanceMetric: z.enum(["euclidean", "matrix", "osrm", "haversine"]).default("euclidean"),
  travelMatrix: z.array(z.array(z.number().int().nonnegative())).optional(),
  geoOptions: GeoOptionsSchema.optional(),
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
      return;
    }

    const isGeoMetric = val.distanceMetric === "osrm" || val.distanceMetric === "haversine";
    for (let i = 0; i < val.nodes.length; i++) {
      const node = val.nodes[i];
      if (!node || node.x === undefined || node.y === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Node ${node?.id ?? i} must have x and y coordinates when distanceMetric is '${val.distanceMetric}'`,
          path: ["nodes", i],
        });
        break;
      }
      if (isGeoMetric && (node.x < -180 || node.x > 180 || node.y < -90 || node.y > 90)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Node ${node.id} coordinates (${node.x}, ${node.y}) are outside valid WGS84 bounds`,
          path: ["nodes", i],
        });
        break;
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
  routingMeta: RoutingMetaSchema.optional(),
});

export const JobListItemSchema = z.object({
  id: z.string(),
  status: JobStatusSchema,
  solver: SolverEngineSchema,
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
  config: SolverConfigSchema.optional(),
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

export const DeleteJobResponseSchema = z.object({
  ok: z.boolean(),
  jobId: z.string(),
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

export const ServerLimitsSchema = z.object({
  maxConcurrentJobs: z.number().int().positive(),
  maxQueueDepth: z.number().int().positive(),
  maxN: z.number().int().positive(),
  maxTimeLimitSec: z.number().positive(),
  solveRateLimitMax: z.number().int().positive(),
  solveRateLimitWindowMs: z.number().int().positive(),
});

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  solverBinaryAvailable: z.boolean(),
  activeJobs: z.number().int().nonnegative(),
  queuedJobs: z.number().int().nonnegative(),
  limits: ServerLimitsSchema.optional(),
});

export const GeoPresetNodeSchema = z.object({
  id: z.number().int().nonnegative(),
  name: z.string(),
  e: z.number().int().nonnegative(),
  l: z.number().int().nonnegative(),
  s: z.number().int().nonnegative(),
  x: z.number().finite(),
  y: z.number().finite(),
});

export const GeoPresetSummarySchema = z.object({
  name: z.string(),
  title: z.string(),
  city: z.string(),
  description: z.string(),
  n: z.number().int().positive(),
  routeMode: z.enum(["open", "closed"]),
  startTimeSec: z.number().int().min(0).max(86399),
  center: z.tuple([z.number().finite(), z.number().finite()]),
  zoom: z.number().finite(),
});

export const GeoPresetDetailSchema = GeoPresetSummarySchema.extend({
  defaultSpeedKmh: z.number().min(5).max(120).optional(),
  defaultCircuity: z.number().min(1.0).max(2.5).optional(),
  nodes: z.array(GeoPresetNodeSchema),
});

export const GeoPresetListResponseSchema = z.object({
  presets: z.array(GeoPresetSummarySchema),
});

export const GeoRouteRequestSchema = z.object({
  coords: z
    .array(
      z.object({
        x: z.number().finite().min(-180).max(180),
        y: z.number().finite().min(-90).max(90),
      }),
    )
    .min(2)
    .max(1001),
  profile: z.enum(["driving"]).default("driving"),
});

export const GeoRouteResponseSchema = z.object({
  provider: z.enum(["osrm", "straight"]),
  fallbackReason: z.string().optional(),
  distanceMeters: z.number().int().nonnegative(),
  durationSeconds: z.number().int().nonnegative(),
  geometry: z.object({
    type: z.literal("LineString"),
    coordinates: z.array(z.tuple([z.number().finite(), z.number().finite()])),
  }),
});

export const GeoSearchResultSchema = z.object({
  displayName: z.string(),
  shortName: z.string(),
  lng: z.number().finite(),
  lat: z.number().finite(),
  type: z.string().optional(),
});

export const GeoSearchResponseSchema = z.object({
  query: z.string(),
  provider: z.enum(["nominatim", "fallback"]),
  results: z.array(GeoSearchResultSchema),
});

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
export type Coordinate2D = z.infer<typeof Coordinate2DSchema>;
export type CoordinateSource = z.infer<typeof CoordinateSourceSchema>;
export type GeoOptions = z.infer<typeof GeoOptionsSchema>;
export type RoutingMeta = z.infer<typeof RoutingMetaSchema>;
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
export type DeleteJobResponse = z.infer<typeof DeleteJobResponseSchema>;
export type PresetSummary = z.infer<typeof PresetSummarySchema>;
export type PresetCatalogResponse = z.infer<typeof PresetCatalogResponseSchema>;
export type PresetDetailResponse = z.infer<typeof PresetDetailResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type ServerLimits = z.infer<typeof ServerLimitsSchema>;
export type GeoPresetNode = z.infer<typeof GeoPresetNodeSchema>;
export type GeoPresetSummary = z.infer<typeof GeoPresetSummarySchema>;
export type GeoPresetDetail = z.infer<typeof GeoPresetDetailSchema>;
export type GeoPresetListResponse = z.infer<typeof GeoPresetListResponseSchema>;
export type GeoRouteRequest = z.infer<typeof GeoRouteRequestSchema>;
export type GeoRouteResponse = z.infer<typeof GeoRouteResponseSchema>;
export type GeoSearchResult = z.infer<typeof GeoSearchResultSchema>;
export type GeoSearchResponse = z.infer<typeof GeoSearchResponseSchema>;
