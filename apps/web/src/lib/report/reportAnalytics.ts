import {
  formatSolverLabel,
  NO_TIME_WINDOW_INF,
  type BestSolutionPayload,
  type Coordinate2D,
  type CustomerWindow,
  type InitEvent,
  type SolverConfig,
  type SummaryEvent,
  type TelemetryEvent,
} from "@tsptw/shared";
import { deriveGanttStops, type StopSlackSeverity } from "../gantt-schedule";
import { getReferenceLabel, getTerminology } from "../ui-labels";
import { sha256Hex } from "./sha256";

export type RouteMode = "open" | "closed";
export type HeadroomBucketId = "violated" | "critical" | "tight" | "moderate" | "healthy";
export type AuditStatus = "pass" | "fail" | "partial";
export type TerminationStatus = "FEASIBLE" | "FEASIBLE_TIMEOUT" | "INFEASIBLE" | "CANCELLED";

export interface InitialVsFinalSnapshot {
  travelCost: number;
  completionTime: number;
  waitingTime: number;
  feasible: boolean;
  iter: number;
  elapsedMs: number;
  source: string;
}

export interface InitialVsFinalComparison {
  initial: InitialVsFinalSnapshot;
  final: InitialVsFinalSnapshot;
  objectiveDelta: number;
  objectiveImprovementPct: number | null;
  makespanImprovementPct: number | null;
  improved: boolean;
}

export interface RobustnessScenario {
  delta: number;
  label: string;
  feasibleStops: number;
  violatedStops: number;
  maxViolation: number;
  returnDeadlineBreached: boolean;
  routeFeasible: boolean;
  worstTriggerSeq: number;
  worstTriggerStopId: number;
  approximate: boolean;
}

export interface SearchTrajectoryPoint {
  iter: number;
  elapsedMs: number;
  currentCost: number;
  bestCost: number;
}

export interface OperatorHighlights {
  mostSelected: { name: string; kind: "destroy" | "repair"; uses: number; selectionSharePct: number } | null;
  mostGlobalBest: { name: string; kind: "destroy" | "repair"; bestFound: number } | null;
  highestAvgReward: { name: string; kind: "destroy" | "repair"; avgReward: number } | null;
  highestFinalWeight: { name: string; kind: "destroy" | "repair"; finalWeight: number } | null;
}

export const CRITICAL_REL_MAX = 0.05;
export const APP_TIGHT_REL_MAX = 0.15;
export const MODERATE_REL_MAX = 0.5;
export const NEUTRAL_GAP_PCT = 0.05;
export const CASCADE_DELTA_STEPS = [1, 2, 5, 10, 15, 25, 50, 100, 250, 500, 1000] as const;

export interface ReportInstanceInput {
  label: string;
  n: number;
  customers: CustomerWindow[];
  coords?: Coordinate2D[];
  presetRef?: { suite: string; name: string };
  bks?: number | null;
  isAsymmetric?: boolean;
  coordinateSource?: string;
  geoMeta?: {
    distanceMetric: "osrm" | "haversine";
    routeMode: RouteMode;
    startTimeSec: number;
    speedKmh: number;
    circuity?: number;
    stopNames?: Record<number, string>;
  } | null;
}

export interface ConvergencePoint {
  seq: number;
  iter: number;
  elapsedMs: number;
  travelCost: number;
  feasible: boolean;
  source: string;
}

export interface ExplicitScheduleStop {
  customerId: number;
  opens?: number;
  closes?: number;
  service?: number;
  e?: number;
  l?: number;
  s?: number;
  earliest?: number;
  latest?: number;
  arrival: number;
  start?: number;
  finish: number;
  isSink?: boolean;
}

export interface ReportInput {
  instance: ReportInstanceInput;
  solution: BestSolutionPayload;
  solutionKind?: "best" | "snapshot";
  schedule?: ReadonlyArray<ExplicitScheduleStop> | null;
  legTravel?: ReadonlyArray<number> | null;
  snapshots?: ReadonlyArray<BestSolutionPayload>;
  telemetry?: ReadonlyArray<TelemetryEvent>;
  init?: InitEvent | null;
  summary?: SummaryEvent | null;
  config?: Partial<SolverConfig> | null;
  run?: { runId?: string | null; createdAt?: string | null; generatedAt?: string | null };
  meta?: { routeMode?: RouteMode | null; tightness?: string | null };
  geo?: {
    distanceMetric: "osrm" | "haversine";
    startTimeSec: number;
    speedKmh: number;
    totalDistanceMeters?: number | null;
    stopNames?: Record<number, string>;
    routeCoordinates?: ReadonlyArray<[number, number]> | null;
  } | null;
}

export interface ScheduleRow {
  routeIndex: number;
  seq: number;
  stopId: number;
  isSink: boolean;
  opens: number;
  closes: number;
  service: number;
  arrival: number;
  start: number;
  wait: number;
  finish: number;
  leg: number;
  buffer: number;
  windowWidth: number;
  relBuffer: number;
  severity: StopSlackSeverity;
  bucket: HeadroomBucketId;
}

export interface WindowFit {
  fitRatio: number;
  clampedPos: number;
  status: StopSlackSeverity;
  waits: boolean;
}

export interface StopTableRow {
  seq: number;
  stopId: number;
  opens: number;
  closes: number;
  arrival: number;
  wait: number;
  service: number;
  finish: number;
  buffer: number;
  status: StopSlackSeverity;
  fit: WindowFit;
}

export interface WaitTableRow extends StopTableRow {
  pctOfTotalWait: number;
}

export interface ViolationRow extends StopTableRow {
  lateness: number;
}

export interface HeadroomBucket {
  id: HeadroomBucketId;
  label: string;
  count: number;
  pct: number;
}

export interface CascadeResult {
  delta: number;
  medianWindowWidth: number;
  triggerSeq: number;
  triggerStopId: number;
  triggerItselfViolates: boolean;
  downstreamViolations: number;
  returnDeadlineBreached: boolean;
  maxNewLateness: number;
  minRemainingBuffer: number | null;
  robust: boolean;
  approximate: boolean;
}

export interface OperatorAttribution {
  name: string;
  kind: "destroy" | "repair";
  totalSaved: number;
  hitCount: number;
}

export interface WeightSeries {
  name: string;
  kind: "destroy" | "repair";
  finalWeight: number;
  highlighted: boolean;
  points: Array<{ elapsedMs: number; weight: number }>;
}

export interface ImprovementMilestone {
  seq: number;
  source: string;
  destroyOp: string | null;
  repairOp: string | null;
  elapsedMs: number;
  travelCost: number;
  delta: number | null;
}

export interface SolverOperatorRow {
  name: string;
  kind: "destroy" | "repair";
  uses: number;
  bestFound: number;
  finalWeight: number;
  totalScore: number;
  selectionSharePct: number | null;
  avgReward: number | null;
  globalBestRatePct: number | null;
}

export interface SolverAnalyticsModel {
  hasData: boolean;
  snapshotCount: number;
  improvementCount: number;
  timeToFirstImprovementMs: number | null;
  improvementsPerSec: number | null;
  twpxImprovements: number | null;
  twpxAttempts: number | null;
  elitePoolSize: number | null;
  restarts: number | null;
  topOperator: { name: string; bestFound: number; finalWeight: number } | null;
  operatorHighlights: OperatorHighlights;
  searchTrajectory: SearchTrajectoryPoint[];
  weightEvolution: {
    maxElapsedMs: number;
    minWeight: number;
    maxWeight: number;
    series: WeightSeries[];
  } | null;
  operators: SolverOperatorRow[];
  milestones: ImprovementMilestone[];
}

export interface AuditCheck {
  id: "permutation" | "depot-mode" | "time-windows" | "continuity";
  label: string;
  passed: boolean;
  status: AuditStatus;
  violationCount: number;
  maxViolation: number;
  detail: string;
}

export interface ReportModel {
  generatedAt: string | null;
  geo: {
    distanceMetric: "osrm" | "haversine";
    startTimeSec: number;
    speedKmh: number;
    totalDistanceMeters: number | null;
    stopNames: Record<number, string>;
    routeCoordinates?: ReadonlyArray<[number, number]> | null;
  } | null;
  terms: { buffer: string; wait: string; opens: string; closes: string; service: string };
  dataQuality: { arrivalsExact: boolean; warnings: string[] };

  header: {
    instanceName: string;
    instanceLabel: string;
    n: number;
    routeMode: RouteMode;
    routeModeLabel: "Open-TSPTW" | "Closed-TSPTW";
    tightness: string | null;
    feasible: boolean;
    statusLabel: "FEASIBLE" | "INFEASIBLE";
    terminationStatus: TerminationStatus;
    solutionKind: "best" | "snapshot";
    snapshotSeq: number;
    provenance: {
      runId: string | null;
      solver: string | null;
      seed: number | null;
      createdAt: string | null;
    };
  };

  kpis: {
    travelCost: number;
    completionTime: number;
    reportedWaitingTime: number;
    avgCostPerStop: number;
    minBuffer: number | null;
    healthyCount: number;
    tightCount: number;
    violatedCount: number;
    runtimeMs: number | null;
    timeToBestMs: number | null;
    iterations: number | null;
    iterationAtSolution: number;
  };

  quality: {
    referenceValue: number | null;
    referenceLabel: "Baseline" | "BKS";
    deltaVsReferencePct: number | null;
    deltaNeutral: boolean;
    improvementOverFirstFeasiblePct: number | null;
    firstFeasibleCost: number | null;
  };

  comparison: InitialVsFinalComparison;

  time: {
    totalDriving: number;
    totalService: number;
    totalWaiting: number;
    makespan: number;
    activeUtilizationPct: number;
    display: { driving: number; service: number; waiting: number; total: number; source: "schedule" | "solver-totals" };
    reconciliation: {
      scheduleSum: number;
      makespan: number;
      balanced: boolean;
      drivingVsTravelCost: number;
      waitingVsReported: number;
      completionVsReported: number;
      tolerance: number;
      warning: boolean;
    };
  };

  economics: {
    avgCostPerStop: number;
    avgWaitPerStop: number;
    longestLeg: {
      fromSeq: number;
      fromStopId: number;
      toSeq: number;
      toStopId: number;
      travel: number;
      isReturnLeg: boolean;
    } | null;
    peakWaitStop: { seq: number; stopId: number; waitTime: number; arrival: number; opens: number } | null;
    approximate: boolean;
  };

  headroom: {
    buckets: HeadroomBucket[];
    tightCount: number;
    violatedCount: number;
    workspaceTightChip: number;
    workspaceViolatedChip: number;
  };

  depotReturn: {
    arrival: number;
    closes: number;
    buffer: number;
    severity: StopSlackSeverity;
    lastCustomerFinish: number;
    returnLegTravel: number;
  } | null;
  map: {
    coords: Coordinate2D[];
    hasCoords: boolean;
    depotCoord: Coordinate2D | null;
  };
  convergence: {
    points: ConvergencePoint[];
    firstFeasible: ConvergencePoint | null;
    best: ConvergencePoint;
  };
  cascade: CascadeResult | null;
  robustnessScenarios: RobustnessScenario[];
  operators: OperatorAttribution[];
  analytics: SolverAnalyticsModel;
  audit: AuditCheck[];

  profile: {
    n: number;
    routeModeLabel: string;
    tightness: string | null;
    planningHorizon: number;
    windowWidth: { min: number; median: number; max: number } | null;
    service: { min: number; median: number; max: number } | null;
    referenceValue: number | null;
    referenceLabel: "Baseline" | "BKS";
    matrixType: "Asymmetric" | "Symmetric" | null;
    coordinateSource: string | null;
  };

  sequence: {
    pi: number[];
    piText: string;
    outLine1: string;
    outLine2: string;
    checksum: string;
    checksumShort: string;
    includesSink: boolean;
  };

  solver: {
    solver: string | null;
    timeLimitSec: number | null;
    seed: number | null;
    iterations: number | null;
    restarts: number | null;
    elitePoolSize: number | null;
    flags: { label: string; enabled: boolean | null }[];
  };

  tables: {
    tightest: StopTableRow[];
    longestWaits: WaitTableRow[];
    zeroWait: boolean;
    waitsApproximate: boolean;
    violations: ViolationRow[];
  };

  schedule: ScheduleRow[];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function minMedMax(values: number[]): { min: number; median: number; max: number } | null {
  if (values.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, median: median(values), max };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function resolveRouteMode(input: Pick<ReportInput, "instance" | "meta">): RouteMode {
  if (input.meta?.routeMode) return input.meta.routeMode;
  if (input.instance.geoMeta?.routeMode) return input.instance.geoMeta.routeMode;
  return input.instance.presetRef?.suite.toLowerCase().includes("closed") ? "closed" : "open";
}

export function deriveTightnessFromName(name: string): string | null {
  if (name.includes("_tight_")) return "tight";
  if (name.includes("_med_")) return "med";
  if (name.includes("_wide_")) return "wide";
  const m = name.match(/w(\d+)/i);
  return m ? `w${m[1]}` : null;
}

export function snapCascadeDelta(medianWidth: number): number {
  const raw = Math.max(0, medianWidth) * 0.1;
  let best: number = CASCADE_DELTA_STEPS[0];
  let bestDist = Infinity;
  for (const step of CASCADE_DELTA_STEPS) {
    const d = Math.abs(step - raw);
    if (d < bestDist) {
      bestDist = d;
      best = step;
    }
  }
  return Math.max(1, best);
}

export function classifyBucket(severity: StopSlackSeverity, relBuffer: number): HeadroomBucketId {
  if (severity === "violated") return "violated";
  if (severity === "tight") return relBuffer <= CRITICAL_REL_MAX ? "critical" : "tight";
  return relBuffer <= MODERATE_REL_MAX ? "moderate" : "healthy";
}

export function computeWindowFit(row: Pick<ScheduleRow, "finish" | "opens" | "closes" | "severity" | "wait">): WindowFit {
  const fitRatio = (row.finish - row.opens) / Math.max(1, row.closes - row.opens);
  return {
    fitRatio,
    clampedPos: clamp(fitRatio, 0, 1),
    status: row.severity,
    waits: row.wait > 0,
  };
}

function computeSeverity(buffer: number, windowWidth: number): StopSlackSeverity {
  if (buffer < 0) return "violated";
  if (buffer / windowWidth <= APP_TIGHT_REL_MAX) return "tight";
  return "feasible";
}

export function buildScheduleRows(
  solution: Pick<BestSolutionPayload, "route" | "finishTime" | "waitingTime">,
  customers: CustomerWindow[],
  sinkId: number | null,
  legTravel?: ReadonlyArray<number> | null,
  explicitSchedule?: ReadonlyArray<ExplicitScheduleStop> | null,
): { rows: ScheduleRow[]; arrivalsExact: boolean } {
  if (explicitSchedule && explicitSchedule.length > 0) {
    const customerMap = new Map<number, CustomerWindow>();
    for (const c of customers) customerMap.set(c.id, c);

    const rows: ScheduleRow[] = [];
    let prevFinish = 0;
    let customerSeq = 0;

    for (let i = 0; i < explicitSchedule.length; i++) {
      const s = explicitSchedule[i]!;
      const fallback = customerMap.get(s.customerId);
      const opens = s.opens ?? s.e ?? s.earliest ?? fallback?.e ?? 0;
      const closes = s.closes ?? s.l ?? s.latest ?? fallback?.l ?? 0;
      const service = s.service ?? s.s ?? fallback?.s ?? 0;
      const arrival = s.arrival;
      const finish = s.finish;
      const start = s.start ?? finish - service;
      const wait = Math.max(0, opens - arrival);
      const leg = Math.max(0, arrival - prevFinish);
      const buffer = closes - finish;
      const windowWidth = Math.max(1, closes - opens);
      const relBuffer = buffer / windowWidth;
      const severity = computeSeverity(buffer, windowWidth);
      const isSink = s.isSink ?? (sinkId !== null && s.customerId === sinkId);
      if (!isSink) customerSeq += 1;

      rows.push({
        routeIndex: i,
        seq: isSink ? customerSeq + 1 : customerSeq,
        stopId: s.customerId,
        isSink,
        opens,
        closes,
        service,
        arrival,
        start,
        wait,
        finish,
        leg,
        buffer,
        windowWidth,
        relBuffer,
        severity,
        bucket: classifyBucket(severity, relBuffer),
      });
      prevFinish = finish;
    }

    return { rows, arrivalsExact: true };
  }

  const hasLegTravel = Boolean(
    legTravel &&
      legTravel.length === solution.route.length &&
      legTravel.every((v) => Number.isFinite(v) && v >= 0),
  );
  const gantt = deriveGanttStops(solution, customers, hasLegTravel ? [...legTravel!] : undefined);
  const rows: ScheduleRow[] = [];
  let prevFinish = 0;
  let customerSeq = 0;
  let reconstructedWaitSum = 0;
  for (let i = 0; i < gantt.length; i++) {
    const g = gantt[i]!;
    const isSink = sinkId !== null && g.customerId === sinkId;
    if (!isSink) customerSeq += 1;
    const relBuffer = g.slackToLatest / g.windowWidth;
    const wait = Math.max(0, g.earliest - g.arrivalTime, g.waitingTime);
    reconstructedWaitSum += wait;
    rows.push({
      routeIndex: i,
      seq: isSink ? customerSeq + 1 : customerSeq,
      stopId: g.customerId,
      isSink,
      opens: g.earliest,
      closes: g.latest,
      service: g.service,
      arrival: g.arrivalTime,
      start: g.serviceStart,
      wait,
      finish: g.finishTime,
      leg: Math.max(0, g.arrivalTime - prevFinish),
      buffer: g.slackToLatest,
      windowWidth: g.windowWidth,
      relBuffer,
      severity: g.severity,
      bucket: classifyBucket(g.severity, relBuffer),
    });
    prevFinish = g.finishTime;
  }
  const zeroWaitExact = solution.waitingTime === 0 && reconstructedWaitSum === 0;
  return { rows, arrivalsExact: hasLegTravel || zeroWaitExact };
}

export function runCascadeCheck(
  rows: ScheduleRow[],
  delta: number,
  medianWindowWidth: number,
  approximate: boolean,
): CascadeResult | null {
  const customerRows = rows.filter((r) => !r.isSink);
  const sinkRow = rows.find((r) => r.isSink) ?? null;
  const m = customerRows.length;
  if (m === 0) return null;
  let worst: (CascadeResult & { score: number; triggerBuffer: number }) | null = null;
  let anyBreach = false;

  for (let idx = 0; idx < m; idx++) {
    const trig = customerRows[idx]!;
    let prevShiftedFinish = 0;
    let triggerViolates = false;
    let downstream = 0;
    let returnBreached = false;
    let maxNewLateness = 0;
    let minRemBuffer = Infinity;
    let stoppedEarly = false;

    for (let k = idx; k < m; k++) {
      const r = customerRows[k]!;
      const shiftedArrival = k === idx ? r.arrival + delta : prevShiftedFinish + r.leg;
      const shiftedStart = Math.max(r.opens, shiftedArrival);
      const shiftedFinish = shiftedStart + r.service;
      if (shiftedFinish <= r.finish) {
        stoppedEarly = true;
        break;
      }
      const remBuf = r.closes - shiftedFinish;
      if (remBuf < minRemBuffer) minRemBuffer = remBuf;
      if (r.finish <= r.closes && shiftedFinish > r.closes) {
        const lateness = shiftedFinish - r.closes;
        if (lateness > maxNewLateness) maxNewLateness = lateness;
        if (k === idx) triggerViolates = true;
        else downstream += 1;
      }
      prevShiftedFinish = shiftedFinish;
    }

    if (!stoppedEarly && sinkRow) {
      const sinkShiftedArrival = prevShiftedFinish + sinkRow.leg;
      const sinkShiftedFinish = Math.max(sinkRow.opens, sinkShiftedArrival) + sinkRow.service;
      if (sinkRow.finish <= sinkRow.closes && sinkShiftedFinish > sinkRow.closes) {
        returnBreached = true;
      }
    }

    const score = downstream + (triggerViolates ? 1 : 0);
    if (score > 0) anyBreach = true;
    const better =
      worst === null ||
      score > worst.score ||
      (score === worst.score && maxNewLateness > worst.maxNewLateness) ||
      (score === worst.score &&
        maxNewLateness === worst.maxNewLateness &&
        trig.buffer < worst.triggerBuffer);
    if (better) {
      worst = {
        delta,
        medianWindowWidth,
        triggerSeq: trig.seq,
        triggerStopId: trig.stopId,
        triggerItselfViolates: triggerViolates,
        downstreamViolations: downstream,
        returnDeadlineBreached: returnBreached,
        maxNewLateness,
        minRemainingBuffer: Number.isFinite(minRemBuffer) ? minRemBuffer : null,
        robust: false,
        approximate,
        score,
        triggerBuffer: trig.buffer,
      };
    }
  }

  if (!worst) return null;
  const { score: _score, triggerBuffer: _tb, ...result } = worst;
  return { ...result, robust: !anyBreach };
}

export function computeOperatorAttribution(
  snapshots: ReadonlyArray<BestSolutionPayload>,
  uptoSeq: number,
): OperatorAttribution[] {
  const sorted = [...snapshots].filter((s) => s.seq <= uptoSeq).sort((a, b) => a.seq - b.seq);
  const map = new Map<string, OperatorAttribution>();
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (!prev.feasible || !cur.feasible) continue;
    const delta = cur.travelCost - prev.travelCost;
    if (delta >= 0) continue;
    const credits: Array<[string | null, "destroy" | "repair"]> = [
      [cur.destroyOp, "destroy"],
      [cur.repairOp, "repair"],
    ];
    for (const [name, kind] of credits) {
      if (!name) continue;
      const key = `${kind}:${name}`;
      const entry = map.get(key) ?? { name, kind, totalSaved: 0, hitCount: 0 };
      entry.totalSaved += -delta;
      entry.hitCount += 1;
      map.set(key, entry);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.totalSaved - a.totalSaved || b.hitCount - a.hitCount || a.name.localeCompare(b.name))
    .slice(0, 3);
}

function smoothAndDownsampleSeries(
  rawPoints: Array<{ elapsedMs: number; weight: number }>,
  windowSize = 5,
  maxPoints = 100,
): Array<{ elapsedMs: number; weight: number }> {
  if (rawPoints.length === 0) return [];
  const smoothed: Array<{ elapsedMs: number; weight: number }> = [];
  let runningSum = 0;
  for (let i = 0; i < rawPoints.length; i++) {
    runningSum += rawPoints[i]!.weight;
    if (i >= windowSize) {
      runningSum -= rawPoints[i - windowSize]!.weight;
    }
    const count = Math.min(i + 1, windowSize);
    smoothed.push({
      elapsedMs: rawPoints[i]!.elapsedMs,
      weight: runningSum / count,
    });
  }
  if (smoothed.length <= maxPoints) return smoothed;
  const downsampled: Array<{ elapsedMs: number; weight: number }> = [];
  const lastIdx = smoothed.length - 1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round((i * lastIdx) / (maxPoints - 1));
    downsampled.push(smoothed[idx]!);
  }
  return downsampled;
}

function buildSolverAnalytics(
  orderedSnaps: ReadonlyArray<BestSolutionPayload>,
  telemetry: ReadonlyArray<TelemetryEvent> | undefined,
  init: InitEvent | null,
  summary: SummaryEvent | null,
): SolverAnalyticsModel {
  const totalDestroyUses = (summary?.destroyStats ?? []).reduce((acc, s) => acc + s.uses, 0);
  const totalRepairUses = (summary?.repairStats ?? []).reduce((acc, s) => acc + s.uses, 0);

  const analyticsOperators: SolverOperatorRow[] = [
    ...(summary?.destroyStats ?? []).map((s) => ({
      name: s.name,
      kind: "destroy" as const,
      uses: s.uses,
      bestFound: s.bestFound,
      finalWeight: s.finalWeight,
      totalScore: s.totalScore,
      selectionSharePct: totalDestroyUses > 0 ? (s.uses / totalDestroyUses) * 100 : null,
      avgReward: s.uses > 0 ? s.totalScore / s.uses : null,
      globalBestRatePct: s.uses > 0 ? (s.bestFound / s.uses) * 100 : null,
    })),
    ...(summary?.repairStats ?? []).map((s) => ({
      name: s.name,
      kind: "repair" as const,
      uses: s.uses,
      bestFound: s.bestFound,
      finalWeight: s.finalWeight,
      totalScore: s.totalScore,
      selectionSharePct: totalRepairUses > 0 ? (s.uses / totalRepairUses) * 100 : null,
      avgReward: s.uses > 0 ? s.totalScore / s.uses : null,
      globalBestRatePct: s.uses > 0 ? (s.bestFound / s.uses) * 100 : null,
    })),
  ].sort(
    (a, b) =>
      b.bestFound - a.bestFound ||
      b.finalWeight - a.finalWeight ||
      b.totalScore - a.totalScore ||
      a.name.localeCompare(b.name),
  );

  const topOp = analyticsOperators[0];
  const topOperator =
    topOp && topOp.bestFound > 0
      ? { name: topOp.name, bestFound: topOp.bestFound, finalWeight: topOp.finalWeight }
      : null;

  const opsWithUses = analyticsOperators.filter((o) => o.uses > 0);
  const mostSelectedOp =
    opsWithUses.length > 0
      ? [...opsWithUses].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))[0]!
      : null;
  const opsWithWins = analyticsOperators.filter((o) => o.bestFound > 0);
  const mostGlobalBestOp =
    opsWithWins.length > 0
      ? [...opsWithWins].sort(
          (a, b) => b.bestFound - a.bestFound || b.totalScore - a.totalScore || a.name.localeCompare(b.name),
        )[0]!
      : null;
  const opsWithReward = analyticsOperators.filter(
    (o) => o.avgReward !== null && o.avgReward > 0,
  );
  const highestAvgRewardOp =
    opsWithReward.length > 0
      ? [...opsWithReward].sort(
          (a, b) => (b.avgReward ?? 0) - (a.avgReward ?? 0) || a.name.localeCompare(b.name),
        )[0]!
      : null;
  let highestFinalWeight: OperatorHighlights["highestFinalWeight"] = null;
  if (analyticsOperators.length >= 2) {
    const weights = analyticsOperators.map((o) => o.finalWeight);
    const minW = Math.min(...weights);
    const maxW = Math.max(...weights);
    if (maxW - minW > 1e-4) {
      const bestW = [...analyticsOperators].sort(
        (a, b) => b.finalWeight - a.finalWeight || a.name.localeCompare(b.name),
      )[0]!;
      highestFinalWeight = {
        name: bestW.name,
        kind: bestW.kind,
        finalWeight: bestW.finalWeight,
      };
    }
  }
  const operatorHighlights: OperatorHighlights = {
    mostSelected:
      mostSelectedOp && mostSelectedOp.selectionSharePct !== null
        ? {
            name: mostSelectedOp.name,
            kind: mostSelectedOp.kind,
            uses: mostSelectedOp.uses,
            selectionSharePct: mostSelectedOp.selectionSharePct,
          }
        : null,
    mostGlobalBest: mostGlobalBestOp
      ? {
          name: mostGlobalBestOp.name,
          kind: mostGlobalBestOp.kind,
          bestFound: mostGlobalBestOp.bestFound,
        }
      : null,
    highestAvgReward:
      highestAvgRewardOp && highestAvgRewardOp.avgReward !== null
        ? {
            name: highestAvgRewardOp.name,
            kind: highestAvgRewardOp.kind,
            avgReward: highestAvgRewardOp.avgReward,
          }
        : null,
    highestFinalWeight,
  };

  let improvementCount = 0;
  let timeToFirstImprovementMs: number | null = null;
  for (let i = 1; i < orderedSnaps.length; i++) {
    const prev = orderedSnaps[i - 1]!;
    const cur = orderedSnaps[i]!;
    if (prev.feasible && cur.feasible && cur.travelCost < prev.travelCost) {
      improvementCount += 1;
      if (timeToFirstImprovementMs === null) {
        timeToFirstImprovementMs = cur.elapsedMs;
      }
    }
  }
  const improvementsPerSec =
    summary && summary.totalMs > 0 && improvementCount > 0
      ? improvementCount / (summary.totalMs / 1000)
      : null;

  const sortedTelemetry =
    telemetry && telemetry.length > 0
      ? [...telemetry].sort((a, b) => a.elapsedMs - b.elapsedMs || a.iter - b.iter)
      : [];
  const latestTelemetry =
    sortedTelemetry.length > 0 ? sortedTelemetry[sortedTelemetry.length - 1]! : null;

  const rawTrajectory: SearchTrajectoryPoint[] = [];
  let runningBest = Infinity;
  for (const ev of sortedTelemetry) {
    if (!Number.isFinite(ev.bestCost) || !Number.isFinite(ev.currentCost)) continue;
    runningBest = Math.min(runningBest, ev.bestCost);
    rawTrajectory.push({
      iter: ev.iter,
      elapsedMs: ev.elapsedMs,
      currentCost: ev.currentCost,
      bestCost: runningBest,
    });
  }
  let searchTrajectory: SearchTrajectoryPoint[] = rawTrajectory;
  if (rawTrajectory.length > 100) {
    const lastIdx = rawTrajectory.length - 1;
    searchTrajectory = Array.from({ length: 100 }, (_, i) => {
      const idx = Math.round((i * lastIdx) / 99);
      return rawTrajectory[idx]!;
    });
  }

  const twpxImprovements = latestTelemetry ? latestTelemetry.twpxStats.improvements : null;
  const twpxAttempts = latestTelemetry ? latestTelemetry.twpxStats.attempts : null;
  const elitePoolSize = summary?.elitePoolSize ?? latestTelemetry?.elitePoolSize ?? null;
  const restarts = summary?.restarts ?? null;

  const milestones: ImprovementMilestone[] = orderedSnaps
    .map((s, i) => {
      const prev = i > 0 ? orderedSnaps[i - 1]! : null;
      const delta = prev && prev.feasible && s.feasible ? s.travelCost - prev.travelCost : null;
      return {
        seq: s.seq,
        source: s.source,
        destroyOp: s.destroyOp,
        repairOp: s.repairOp,
        elapsedMs: s.elapsedMs,
        travelCost: s.travelCost,
        delta,
      };
    })
    .reverse()
    .slice(0, 8);

  let weightEvolution: SolverAnalyticsModel["weightEvolution"] = null;
  if (sortedTelemetry.length >= 2) {
    const destroyCount = sortedTelemetry.reduce(
      (max, ev) => Math.max(max, ev.destroyWeights.length),
      0,
    );
    const repairCount = sortedTelemetry.reduce(
      (max, ev) => Math.max(max, ev.repairWeights.length),
      0,
    );

    const draftSeries: WeightSeries[] = [];
    for (let idx = 0; idx < destroyCount; idx++) {
      const rawPoints: Array<{ elapsedMs: number; weight: number }> = [];
      for (const ev of sortedTelemetry) {
        const w = ev.destroyWeights[idx];
        if (typeof w === "number" && Number.isFinite(w)) {
          rawPoints.push({ elapsedMs: ev.elapsedMs, weight: w });
        }
      }
      if (rawPoints.length < 2) continue;
      const points = smoothAndDownsampleSeries(rawPoints, 5, 100);
      const name =
        init?.destroyOperators[idx] ??
        summary?.destroyStats[idx]?.name ??
        `Destroy ${idx + 1}`;
      draftSeries.push({
        name,
        kind: "destroy",
        finalWeight: points[points.length - 1]!.weight,
        highlighted: false,
        points,
      });
    }

    for (let idx = 0; idx < repairCount; idx++) {
      const rawPoints: Array<{ elapsedMs: number; weight: number }> = [];
      for (const ev of sortedTelemetry) {
        const w = ev.repairWeights[idx];
        if (typeof w === "number" && Number.isFinite(w)) {
          rawPoints.push({ elapsedMs: ev.elapsedMs, weight: w });
        }
      }
      if (rawPoints.length < 2) continue;
      const points = smoothAndDownsampleSeries(rawPoints, 5, 100);
      const name =
        init?.repairOperators[idx] ??
        summary?.repairStats[idx]?.name ??
        `Repair ${idx + 1}`;
      draftSeries.push({
        name,
        kind: "repair",
        finalWeight: points[points.length - 1]!.weight,
        highlighted: false,
        points,
      });
    }

    if (draftSeries.length > 0) {
      const rankedIndices = draftSeries
        .map((s, idx) => ({ idx, finalWeight: s.finalWeight }))
        .sort((a, b) => b.finalWeight - a.finalWeight || a.idx - b.idx)
        .slice(0, 3)
        .map((r) => r.idx);
      const highlightedSet = new Set(rankedIndices);

      let maxElapsedMs = 0;
      let minWeight = Infinity;
      let maxWeight = -Infinity;
      const series = draftSeries.map((s, idx) => {
        for (const pt of s.points) {
          if (pt.elapsedMs > maxElapsedMs) maxElapsedMs = pt.elapsedMs;
          if (pt.weight < minWeight) minWeight = pt.weight;
          if (pt.weight > maxWeight) maxWeight = pt.weight;
        }
        return { ...s, highlighted: highlightedSet.has(idx) };
      });

      if (Number.isFinite(minWeight) && Number.isFinite(maxWeight)) {
        weightEvolution = {
          maxElapsedMs,
          minWeight,
          maxWeight,
          series,
        };
      }
    }
  }

  const hasData = Boolean(
    analyticsOperators.length > 0 ||
      weightEvolution !== null ||
      orderedSnaps.length >= 2 ||
      twpxAttempts !== null,
  );

  return {
    hasData,
    snapshotCount: orderedSnaps.length,
    improvementCount,
    timeToFirstImprovementMs,
    improvementsPerSec,
    twpxImprovements,
    twpxAttempts,
    elitePoolSize,
    restarts,
    topOperator,
    operatorHighlights,
    searchTrajectory,
    weightEvolution,
    operators: analyticsOperators,
    milestones,
  };
}

function toTableRow(r: ScheduleRow): StopTableRow {
  return {
    seq: r.seq,
    stopId: r.stopId,
    opens: r.opens,
    closes: r.closes,
    arrival: r.arrival,
    wait: r.wait,
    service: r.service,
    finish: r.finish,
    buffer: r.buffer,
    status: r.severity,
    fit: computeWindowFit(r),
  };
}

function solverLabel(init: InitEvent | null | undefined): string | null {
  if (!init) return null;
  return formatSolverLabel(init.solver);
}

export function buildReportModel(input: ReportInput): ReportModel {
  const { instance, solution } = input;
  const t = getTerminology();
  const routeMode = resolveRouteMode(input);
  const lastRouteId = solution.route.length > 0 ? solution.route[solution.route.length - 1]! : null;
  const hasSyntheticSink =
    routeMode === "closed" &&
    lastRouteId !== null &&
    lastRouteId === instance.n + 1 &&
    !instance.customers.some((c) => c.id === lastRouteId);
  const sinkId =
    routeMode === "closed"
      ? hasSyntheticSink
        ? lastRouteId
        : instance.customers.some((c) => c.id === instance.n)
          ? instance.n
          : null
      : null;
  const effectiveCustomers = hasSyntheticSink
    ? [...instance.customers, { id: lastRouteId, e: 0, l: 1_000_000, s: 0 }]
    : instance.customers;
  const warnings: string[] = [];

  const { rows, arrivalsExact } = buildScheduleRows(
    solution,
    effectiveCustomers,
    sinkId,
    input.legTravel,
    input.schedule,
  );
  const customers = rows.filter((r) => !r.isSink);
  const sinkRow = rows.find((r) => r.isSink) ?? null;
  const N = customers.length;
  const expectedCustomerIds = instance.customers.filter((c) => c.id !== sinkId).map((c) => c.id);
  const nReport = expectedCustomerIds.length;

  const allInteger = rows.every(
    (r) => Number.isInteger(r.arrival) && Number.isInteger(r.finish) && Number.isInteger(r.service),
  );
  const legCount = rows.length;
  const tolerance = allInteger ? 0.5 * Math.max(1, legCount) : 1e-3;

  const totalDriving = rows.reduce((acc, r) => acc + r.leg, 0);
  const totalService = customers.reduce((acc, r) => acc + r.service, 0);
  const totalWaiting = customers.reduce((acc, r) => acc + r.wait, 0);
  const sinkExtra = sinkRow ? sinkRow.wait + sinkRow.service : 0;
  const makespan = rows.length > 0 ? rows[rows.length - 1]!.finish : 0;
  const scheduleSum = totalDriving + totalService + totalWaiting + sinkExtra;
  const balanced = Math.abs(scheduleSum - makespan) <= tolerance;
  const drivingVsTravelCost = totalDriving - solution.travelCost;
  const waitingVsReported = totalWaiting + (sinkRow?.wait ?? 0) - solution.waitingTime;
  const completionVsReported = makespan - solution.completionTime;
  const reconWarning =
    !balanced ||
    Math.abs(completionVsReported) > tolerance ||
    (arrivalsExact &&
      (Math.abs(drivingVsTravelCost) > tolerance || Math.abs(waitingVsReported) > tolerance));
  if (reconWarning) {
    warnings.push(
      `Schedule reconciliation mismatch (driving Δ ${drivingVsTravelCost}, waiting Δ ${waitingVsReported}, completion Δ ${completionVsReported}).`,
    );
  }
  if (!arrivalsExact) {
    warnings.push(
      "Per-leg travel times were not available; arrivals are reconstructed from finish times, so per-stop wait, leg and cascade figures are approximate.",
    );
  }

  const displayDriving = totalDriving;
  const displayWaiting = totalWaiting;
  const displayTotal = totalDriving + totalService + totalWaiting;
  const activeUtilizationPct = ((totalDriving + totalService) / Math.max(1, makespan)) * 100;

  const violatedCustomers = customers.filter((r) => r.severity === "violated");
  const tightCustomers = customers.filter((r) => r.severity === "tight");
  const returnViolated = sinkRow?.severity === "violated";
  const violatedCount = violatedCustomers.length;
  const feasible = violatedCount === 0 && !returnViolated;
  if (feasible !== solution.feasible) {
    warnings.push(
      `Solver feasibility flag (${solution.feasible}) differs from the schedule audit (${feasible}); the report follows the schedule audit like the Workspace.`,
    );
  }

  const bucketLabels: Record<HeadroomBucketId, string> = {
    violated: "Violated",
    critical: "Critical",
    tight: "Tight",
    moderate: "Moderate",
    healthy: "Comfortable",
  };
  const bucketOrder: HeadroomBucketId[] = ["violated", "critical", "tight", "moderate", "healthy"];
  const bucketCounts = new Map<HeadroomBucketId, number>(bucketOrder.map((id) => [id, 0]));
  for (const r of customers) bucketCounts.set(r.bucket, (bucketCounts.get(r.bucket) ?? 0) + 1);
  const buckets: HeadroomBucket[] = bucketOrder.map((id) => ({
    id,
    label: bucketLabels[id],
    count: bucketCounts.get(id) ?? 0,
    pct: ((bucketCounts.get(id) ?? 0) / Math.max(1, N)) * 100,
  }));
  const tightCount = (bucketCounts.get("critical") ?? 0) + (bucketCounts.get("tight") ?? 0);

  const refRaw = instance.bks;
  const referenceValue = typeof refRaw === "number" && Number.isFinite(refRaw) && refRaw > 0 ? refRaw : null;
  const referenceLabel = getReferenceLabel(instance);
  const deltaVsReferencePct =
    feasible && referenceValue !== null
      ? ((solution.travelCost - referenceValue) / referenceValue) * 100
      : null;

  const snapshots = input.snapshots ?? [];
  const orderedSnaps = [...snapshots]
    .filter((s) => s.seq <= solution.seq)
    .sort((a, b) => a.seq - b.seq);
  if (orderedSnaps.length === 0 || orderedSnaps[orderedSnaps.length - 1]!.seq !== solution.seq) {
    orderedSnaps.push(solution);
  }
  const convergencePoints: ConvergencePoint[] = orderedSnaps.map((s) => ({
    seq: s.seq,
    iter: s.iter,
    elapsedMs: s.elapsedMs,
    travelCost: s.travelCost,
    feasible: s.feasible,
    source: s.source,
  }));
  const firstFeasiblePoint = convergencePoints.find((p) => p.feasible) ?? null;
  const bestPoint: ConvergencePoint = {
    seq: solution.seq,
    iter: solution.iter,
    elapsedMs: solution.elapsedMs,
    travelCost: solution.travelCost,
    feasible: feasible,
    source: solution.source,
  };

  let improvementOverFirstFeasiblePct: number | null = null;
  let firstFeasibleCost: number | null = null;
  if (snapshots.length >= 2) {
    const earlier = orderedSnaps.filter((s) => s.feasible && s.seq < solution.seq);
    const first = earlier[0];
    if (first) {
      firstFeasibleCost = first.travelCost;
      improvementOverFirstFeasiblePct =
        ((solution.travelCost - first.travelCost) / Math.max(1, first.travelCost)) * 100;
    }
  }

  const rawCoords = instance.coords ?? [];
  const depotCoord = rawCoords.find((c) => c.id === 0) ?? null;

  let longestLeg: ReportModel["economics"]["longestLeg"] = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (longestLeg === null || r.leg > longestLeg.travel) {
      const prev = i > 0 ? rows[i - 1]! : null;
      longestLeg = {
        fromSeq: prev ? prev.seq : 0,
        fromStopId: prev ? prev.stopId : 0,
        toSeq: r.seq,
        toStopId: r.isSink ? 0 : r.stopId,
        travel: r.leg,
        isReturnLeg: r.isSink,
      };
    }
  }
  let peakWaitStop: ReportModel["economics"]["peakWaitStop"] = null;
  for (const r of customers) {
    if (r.wait > 0 && (peakWaitStop === null || r.wait > peakWaitStop.waitTime)) {
      peakWaitStop = { seq: r.seq, stopId: r.stopId, waitTime: r.wait, arrival: r.arrival, opens: r.opens };
    }
  }

  const widths = customers.map((r) => r.closes - r.opens);
  const medianWindowWidth = median(widths);
  const isGeo = instance.coordinateSource === "geo";
  const hasBoundedWindows = widths.some((w) => w < NO_TIME_WINDOW_INF / 2);
  const cascade = feasible
    ? runCascadeCheck(rows, snapCascadeDelta(medianWindowWidth), medianWindowWidth, !arrivalsExact)
    : null;

  const robustnessScenarios: RobustnessScenario[] = [];
  if (feasible && customers.length > 0 && hasBoundedWindows) {
    const scenarioDefs: Array<{ delta: number; label: string }> = isGeo
      ? [
          { delta: 300, label: "+5m" },
          { delta: 600, label: "+10m" },
          { delta: 900, label: "+15m" },
          { delta: 1200, label: "+20m" },
        ]
      : medianWindowWidth <= 200
        ? [
            { delta: 5, label: "+5" },
            { delta: 10, label: "+10" },
            { delta: 15, label: "+15" },
            { delta: 20, label: "+20" },
          ]
        : [0.05, 0.1, 0.15, 0.2].map((frac) => {
            const delta = Math.max(1, Math.round(medianWindowWidth * frac));
            return { delta, label: `+${delta} (${Math.round(frac * 100)}%)` };
          });
    for (const def of scenarioDefs) {
      const res = runCascadeCheck(rows, def.delta, medianWindowWidth, !arrivalsExact);
      if (!res) continue;
      const violatedStops = res.downstreamViolations + (res.triggerItselfViolates ? 1 : 0);
      robustnessScenarios.push({
        delta: def.delta,
        label: def.label,
        feasibleStops: Math.max(0, N - violatedStops),
        violatedStops,
        maxViolation: res.maxNewLateness,
        returnDeadlineBreached: res.returnDeadlineBreached,
        routeFeasible: res.robust && !res.returnDeadlineBreached,
        worstTriggerSeq: res.triggerSeq,
        worstTriggerStopId: res.triggerStopId,
        approximate: res.approximate,
      });
    }
  }

  const operators = computeOperatorAttribution(snapshots, solution.seq);

  const audit: AuditCheck[] = [];
  {
    const seen = new Set<number>();
    const duplicates: number[] = [];
    for (const r of customers) {
      if (seen.has(r.stopId)) duplicates.push(r.stopId);
      seen.add(r.stopId);
    }
    const missing = expectedCustomerIds.filter((id) => !seen.has(id));
    const expected = new Set(expectedCustomerIds);
    const extraneous = [...seen].filter((id) => !expected.has(id));
    const permutationViolations = duplicates.length + missing.length + extraneous.length;
    const ok = permutationViolations === 0 && N === nReport;
    const parts = [`${seen.size} of ${nReport} customer stops visited once`];
    if (!ok) {
      if (duplicates.length) parts.push(`duplicates: ${duplicates.slice(0, 5).join(", ")}`);
      if (missing.length) parts.push(`missing: ${missing.slice(0, 5).join(", ")}`);
      if (extraneous.length) parts.push(`unknown: ${extraneous.slice(0, 5).join(", ")}`);
    }
    audit.push({
      id: "permutation",
      label: "Permutation",
      passed: ok,
      status: ok ? "pass" : "fail",
      violationCount: permutationViolations,
      maxViolation: permutationViolations > 0 ? 1 : 0,
      detail: parts.join(" · "),
    });
  }
  {
    const lengthsOk = solution.route.length === solution.finishTime.length && solution.route.length > 0;
    const startOk = rows.length > 0 && rows[0]!.arrival >= 0;
    let modeOk: boolean;
    let detail: string;
    if (routeMode === "closed") {
      const sinkCount = rows.filter((r) => r.isSink).length;
      const sinkLast = rows.length > 0 && rows[rows.length - 1]!.isSink;
      modeOk = sinkId !== null && sinkCount === 1 && sinkLast;
      detail = modeOk
        ? `Departs depot at t = 0; returns to depot on final leg (cost ${rows[rows.length - 1]!.leg})`
        : "Departs depot at t = 0; final return leg missing or invalid";
    } else {
      modeOk = true;
      detail = "Departs depot at t = 0; ends at final customer stop";
    }
    const ok = lengthsOk && startOk && modeOk;
    if (!lengthsOk) {
      detail = `${detail}; route/finish length mismatch`;
    }
    audit.push({
      id: "depot-mode",
      label: "Depot & Mode",
      passed: ok,
      status: ok ? "pass" : "fail",
      violationCount: ok ? 0 : 1,
      maxViolation: ok ? 0 : 1,
      detail,
    });
  }
  {
    const lateCount = violatedCount + (returnViolated ? 1 : 0);
    const maxTwViolation = Math.max(
      0,
      ...violatedCustomers.map((r) => r.finish - r.closes),
      sinkRow && sinkRow.finish > sinkRow.closes ? sinkRow.finish - sinkRow.closes : 0,
    );
    audit.push({
      id: "time-windows",
      label: "Time Windows",
      passed: lateCount === 0,
      status: lateCount === 0 ? "pass" : "fail",
      violationCount: lateCount,
      maxViolation: maxTwViolation,
      detail:
        lateCount === 0
          ? `All ${N} stops finish within closing time (finish ≤ closes)`
          : `${violatedCount} stop${violatedCount === 1 ? "" : "s"} exceed closing time${returnViolated ? "; depot return deadline missed" : ""}`,
    });
  }
  {
    let structuralBreaks = 0;
    let maxStructuralGap = 0;
    let prevFinish = 0;
    for (const r of rows) {
      if (r.arrival < prevFinish - 1e-9) {
        structuralBreaks += 1;
        maxStructuralGap = Math.max(maxStructuralGap, prevFinish - r.arrival);
      } else if (r.start < r.opens - 1e-9) {
        structuralBreaks += 1;
        maxStructuralGap = Math.max(maxStructuralGap, r.opens - r.start);
      } else if (r.start < r.arrival - 1e-9) {
        structuralBreaks += 1;
        maxStructuralGap = Math.max(maxStructuralGap, r.arrival - r.start);
      } else if (Math.abs(r.finish - (r.start + r.service)) > 1e-9) {
        structuralBreaks += 1;
        maxStructuralGap = Math.max(maxStructuralGap, Math.abs(r.finish - (r.start + r.service)));
      }
      prevFinish = r.finish;
    }
    const structuralOk = structuralBreaks === 0;
    let status: AuditStatus;
    let detail: string;
    let violationCount = structuralBreaks;
    let maxViolation = maxStructuralGap;
    if (!structuralOk) {
      status = "fail";
      detail = `${structuralBreaks} row${structuralBreaks === 1 ? "" : "s"} break arrival ≥ previous finish, start ≥ opens or finish = start + service`;
    } else if (arrivalsExact) {
      const costOk = Math.abs(drivingVsTravelCost) <= tolerance;
      status = costOk ? "pass" : "fail";
      if (!costOk) {
        violationCount = 1;
        maxViolation = Math.abs(drivingVsTravelCost);
      }
      detail = costOk
        ? `Σ leg travel ${totalDriving.toLocaleString("en-US")} = reported cost ${solution.travelCost.toLocaleString("en-US")}${allInteger && drivingVsTravelCost !== 0 ? " (within rounding)" : ""}`
        : `Σ leg travel ${totalDriving.toLocaleString("en-US")} ≠ reported cost ${solution.travelCost.toLocaleString("en-US")} (Δ ${drivingVsTravelCost})`;
    } else {
      status = "partial";
      detail = "Row continuity verified; exact per-leg travel times unavailable";
    }
    audit.push({
      id: "continuity",
      label: "Cost Continuity",
      passed: status === "pass",
      status,
      violationCount,
      maxViolation,
      detail,
    });
  }

  const tightness = input.meta?.tightness ?? deriveTightnessFromName(instance.presetRef?.name ?? instance.label);
  const routeModeLabel = routeMode === "closed" ? "Closed-TSPTW" : "Open-TSPTW";

  const pi = customers.map((r) => r.stopId);
  const piText = pi.join(" ");
  const outLine2 = solution.route.join(" ");
  const checksum = sha256Hex(piText);

  const init = input.init ?? null;
  const summary = input.summary ?? null;
  const cfg = input.config ?? null;
  const analytics = buildSolverAnalytics(orderedSnaps, input.telemetry, init, summary);
  const flagValue = (fromInit: boolean | undefined, fromCfg: boolean | undefined): boolean | null =>
    fromInit !== undefined ? fromInit : fromCfg !== undefined ? fromCfg : null;

  const solutionKind = input.solutionKind ?? "best";
  const timeToBestMs =
    solutionKind === "best" ? (summary?.timeToBestMs ?? solution.elapsedMs) : solution.elapsedMs;

  const tightestRows = [...customers]
    .sort((a, b) => a.buffer - b.buffer || a.seq - b.seq)
    .slice(0, 8)
    .map(toTableRow);
  const waitRows = customers.filter((r) => r.wait > 0);
  const waitSum = waitRows.reduce((acc, r) => acc + r.wait, 0);
  const longestWaits: WaitTableRow[] = [...waitRows]
    .sort((a, b) => b.wait - a.wait || a.seq - b.seq)
    .slice(0, 8)
    .map((r) => ({ ...toTableRow(r), pctOfTotalWait: (r.wait / Math.max(1, waitSum)) * 100 }));
  const violations: ViolationRow[] = [...violatedCustomers]
    .sort((a, b) => b.finish - b.closes - (a.finish - a.closes) || a.seq - b.seq)
    .slice(0, 5)
    .map((r) => ({ ...toTableRow(r), lateness: r.finish - r.closes }));

  const minBuffer = customers.length > 0 ? Math.min(...customers.map((r) => r.buffer)) : null;

  const terminationStatus: TerminationStatus =
    summary?.status === "cancelled"
      ? "CANCELLED"
      : !feasible
        ? "INFEASIBLE"
        : summary && init && init.timeLimitSec > 0 && summary.totalMs >= init.timeLimitSec * 1000 * 0.98
          ? "FEASIBLE_TIMEOUT"
          : "FEASIBLE";

  const initialSnap = orderedSnaps[0] ?? solution;
  const comparison: InitialVsFinalComparison = {
    initial: {
      travelCost: initialSnap.travelCost,
      completionTime: initialSnap.completionTime,
      waitingTime: initialSnap.waitingTime,
      feasible: initialSnap.feasible,
      iter: initialSnap.iter,
      elapsedMs: initialSnap.elapsedMs,
      source: initialSnap.source,
    },
    final: {
      travelCost: solution.travelCost,
      completionTime: makespan,
      waitingTime: solution.waitingTime,
      feasible,
      iter: solution.iter,
      elapsedMs: solution.elapsedMs,
      source: solution.source,
    },
    objectiveDelta: initialSnap.travelCost - solution.travelCost,
    objectiveImprovementPct:
      initialSnap.feasible && feasible && initialSnap.travelCost > 0
        ? ((initialSnap.travelCost - solution.travelCost) / initialSnap.travelCost) * 100
        : null,
    makespanImprovementPct:
      initialSnap.feasible && feasible && initialSnap.completionTime > 0
        ? ((initialSnap.completionTime - makespan) / initialSnap.completionTime) * 100
        : null,
    improved: Boolean(initialSnap.feasible && feasible && solution.travelCost < initialSnap.travelCost),
  };

  const lastCustomerFinish =
    customers.length > 0 ? customers[customers.length - 1]!.finish : 0;

  const geoModel: ReportModel["geo"] = isGeo
    ? {
        distanceMetric: input.geo?.distanceMetric ?? instance.geoMeta?.distanceMetric ?? "osrm",
        startTimeSec: input.geo?.startTimeSec ?? instance.geoMeta?.startTimeSec ?? 28800,
        speedKmh: input.geo?.speedKmh ?? instance.geoMeta?.speedKmh ?? 30,
        totalDistanceMeters: input.geo?.totalDistanceMeters ?? null,
        stopNames: input.geo?.stopNames ?? instance.geoMeta?.stopNames ?? {},
        routeCoordinates: input.geo?.routeCoordinates ?? null,
      }
    : null;

  return {
    generatedAt: input.run?.generatedAt ?? null,
    geo: geoModel,
    terms: { buffer: t.slack, wait: t.waiting, opens: t.earliest, closes: t.latest, service: t.service },
    dataQuality: { arrivalsExact, warnings },

    header: {
      instanceName: instance.presetRef?.name ?? instance.label,
      instanceLabel: instance.label,
      n: N,
      routeMode,
      routeModeLabel,
      tightness,
      feasible,
      statusLabel: feasible ? "FEASIBLE" : "INFEASIBLE",
      terminationStatus,
      solutionKind,
      snapshotSeq: solution.seq,
      provenance: {
        runId: input.run?.runId ?? null,
        solver: solverLabel(init),
        seed: init?.seed ?? null,
        createdAt: input.run?.createdAt ?? null,
      },
    },

    kpis: {
      travelCost: solution.travelCost,
      completionTime: solution.completionTime,
      reportedWaitingTime: solution.waitingTime,
      avgCostPerStop: solution.travelCost / Math.max(1, N),
      minBuffer,
      healthyCount: N - tightCount - violatedCount,
      tightCount,
      violatedCount,
      runtimeMs: summary?.totalMs ?? null,
      timeToBestMs,
      iterations: summary?.totalIters ?? null,
      iterationAtSolution: solution.iter,
    },

    quality: {
      referenceValue,
      referenceLabel,
      deltaVsReferencePct,
      deltaNeutral: deltaVsReferencePct !== null && Math.abs(deltaVsReferencePct) < NEUTRAL_GAP_PCT,
      improvementOverFirstFeasiblePct,
      firstFeasibleCost,
    },

    comparison,

    time: {
      totalDriving,
      totalService,
      totalWaiting,
      makespan,
      activeUtilizationPct,
      display: {
        driving: displayDriving,
        service: totalService,
        waiting: displayWaiting,
        total: displayTotal,
        source: arrivalsExact ? "schedule" : "solver-totals",
      },
      reconciliation: {
        scheduleSum,
        makespan,
        balanced,
        drivingVsTravelCost,
        waitingVsReported,
        completionVsReported,
        tolerance,
        warning: reconWarning,
      },
    },

    economics: {
      avgCostPerStop: solution.travelCost / Math.max(1, N),
      avgWaitPerStop: displayWaiting / Math.max(1, N),
      longestLeg,
      peakWaitStop,
      approximate: !arrivalsExact,
    },

    headroom: {
      buckets,
      tightCount,
      violatedCount,
      workspaceTightChip: tightCount + (sinkRow?.severity === "tight" ? 1 : 0),
      workspaceViolatedChip: violatedCount + (returnViolated ? 1 : 0),
    },

    depotReturn: sinkRow
      ? {
          arrival: sinkRow.arrival,
          closes: sinkRow.closes,
          buffer: sinkRow.buffer,
          severity: sinkRow.severity,
          lastCustomerFinish,
          returnLegTravel: sinkRow.leg,
        }
      : null,
    map: {
      coords: rawCoords,
      hasCoords: rawCoords.length > 0,
      depotCoord,
    },
    convergence: {
      points: convergencePoints,
      firstFeasible: firstFeasiblePoint,
      best: bestPoint,
    },
    cascade,
    robustnessScenarios,
    operators,
    analytics,
    audit,

    profile: {
      n: nReport,
      routeModeLabel,
      tightness,
      planningHorizon: makespan,
      windowWidth: minMedMax(widths),
      service: minMedMax(customers.map((r) => r.service)),
      referenceValue,
      referenceLabel,
      matrixType: instance.isAsymmetric === true ? "Asymmetric" : instance.isAsymmetric === false ? "Symmetric" : null,
      coordinateSource: instance.coordinateSource ?? null,
    },

    sequence: {
      pi,
      piText,
      outLine1: String(solution.route.length),
      outLine2,
      checksum,
      checksumShort: checksum.slice(0, 16),
      includesSink: sinkRow !== null,
    },

    solver: {
      solver: solverLabel(init),
      timeLimitSec: init?.timeLimitSec ?? null,
      seed: init?.seed ?? null,
      iterations: summary?.totalIters ?? null,
      restarts: summary?.restarts ?? null,
      elitePoolSize: summary?.elitePoolSize ?? null,
      flags: [
        { label: "Local search (VND)", enabled: flagValue(init?.config.useLocalSearch, cfg?.useLocalSearch) },
        { label: "Adaptive operator weights", enabled: flagValue(init?.config.useAdaptiveWeights, cfg?.useAdaptiveWeights) },
        { label: "Elite pool", enabled: flagValue(init?.config.useElitePool, cfg?.useElitePool) },
        { label: "TW partition crossover", enabled: flagValue(init?.config.enablePartitionCrossover, cfg?.enablePartitionCrossover) },
      ],
    },

    tables: {
      tightest: tightestRows,
      longestWaits,
      zeroWait: waitRows.length === 0,
      waitsApproximate: !arrivalsExact,
      violations,
    },

    schedule: rows,
  };
}
