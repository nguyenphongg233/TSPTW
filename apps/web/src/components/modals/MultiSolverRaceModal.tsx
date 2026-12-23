"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Loader2,
  Lock,
  Play,
  Square,
  Trophy,
  X,
} from "lucide-react";
import {
  DEFAULT_GEO_DEPOT_COORD,
  formatSolverLabel,
  type BestSolutionEvent,
  type JobDetail,
  type JobStatus,
  type SolveRequest,
  type SolverConfig,
  type SolverEngine,
  type StructuredNode,
} from "@tsptw/shared";
import { cancelJob, getJob, submitSolve } from "../../lib/api-client";
import { formatObjective, getObjectiveUnit } from "../../lib/chart-format";
import { JobSseStream } from "../../lib/sse-stream";
import { useAuthStore } from "../../store/auth-store";
import {
  useWorkbenchStore,
  type LoadedInstance,
} from "../../store/workbench-store";

export interface MultiSolverRaceModalProps {
  open: boolean;
  onClose: () => void;
}

const RACE_SOLVERS: readonly SolverEngine[] = [
  "alns",
  "heuristic",
  "ortools_gls",
  "ortools_cpsat",
];

const SOLVER_COLOR_MAP: Record<SolverEngine, string> = {
  alns: "var(--series-1)",
  heuristic: "var(--series-2)",
  ortools_gls: "var(--series-3)",
  ortools_cpsat: "var(--series-4)",
};

type RaceSolverStatus = "pending" | JobStatus;

interface ConvergencePoint {
  elapsedMs: number;
  cost: number;
}

interface SolverRaceEntry {
  solver: SolverEngine;
  status: RaceSolverStatus;
  jobId: string | null;
  bestCost: number | null;
  feasible: boolean | null;
  ttbMs: number | null;
  totalIters: number | null;
  error: string | null;
  points: ConvergencePoint[];
}

function buildSolveRequest(
  instance: LoadedInstance,
  config: SolverConfig,
): SolveRequest {
  if (instance.coordinateSource === "geo") {
    const geoMeta = instance.geoMeta ?? {
      startTimeSec: 28800,
      distanceMetric: "osrm" as const,
      speedKmh: 30,
      circuity: 1.3,
      routeMode: "closed" as const,
    };
    const isClosed = geoMeta.routeMode === "closed";
    const lastCust = instance.customers[instance.customers.length - 1];
    const hasTrailingSink =
      isClosed &&
      Boolean(lastCust) &&
      lastCust!.s === 0 &&
      !geoMeta.stopNames?.[lastCust!.id] &&
      instance.n === lastCust!.id;
    const realCustomers = hasTrailingSink
      ? instance.customers.slice(0, -1)
      : instance.customers;
    const coordMap = new Map(instance.coords.map((pt) => [pt.id, pt]));
    const depotCoord = coordMap.get(0) ?? DEFAULT_GEO_DEPOT_COORD;

    const nodes: StructuredNode[] = [
      {
        id: 0,
        name: geoMeta.stopNames?.[0] ?? "Depot #0",
        e: 0,
        l: 0,
        s: 0,
        x: depotCoord.x,
        y: depotCoord.y,
      },
      ...realCustomers.map((c) => {
        const pt = coordMap.get(c.id) ?? depotCoord;
        return {
          id: c.id,
          name: geoMeta.stopNames?.[c.id],
          e: c.e,
          l: c.l,
          s: c.s,
          x: pt.x,
          y: pt.y,
        };
      }),
    ];

    return {
      input: {
        kind: "structured",
        label: instance.label,
        nodes,
        distanceMetric: geoMeta.distanceMetric,
        geoOptions: {
          startTimeSec: geoMeta.startTimeSec,
          speedKmh: geoMeta.speedKmh,
          circuity: geoMeta.circuity,
          routeMode: geoMeta.routeMode,
        },
      },
      config,
    };
  }

  if (instance.presetRef && !instance.dirty) {
    return {
      input: {
        kind: "preset",
        suite: instance.presetRef.suite,
        name: instance.presetRef.name,
      },
      config,
    };
  }

  if (instance.rawInp && !instance.dirty) {
    return {
      input: {
        kind: "raw_inp",
        label: instance.label,
        content: instance.rawInp,
      },
      config,
    };
  }

  const coordMap = new Map(instance.coords.map((pt) => [pt.id, pt]));
  const depotCoord = coordMap.get(0) ?? { id: 0, x: 500, y: 500 };

  const nodes: StructuredNode[] = [
    {
      id: 0,
      e: 0,
      l: 0,
      s: 0,
      x: depotCoord.x,
      y: depotCoord.y,
    },
    ...instance.customers.map((c) => {
      const pt = coordMap.get(c.id) ?? { id: c.id, x: 500, y: 500 };
      return {
        id: c.id,
        e: c.e,
        l: c.l,
        s: c.s,
        x: pt.x,
        y: pt.y,
      };
    }),
  ];

  return {
    input: {
      kind: "structured",
      label: instance.label,
      nodes,
      distanceMetric: "euclidean",
    },
    config,
  };
}

function buildLoadedInstanceFromJob(
  job: JobDetail,
  currentInstance: LoadedInstance | null,
): LoadedInstance {
  const isPreset = job.inputKind === "preset" && Boolean(job.suite);
  const preserveGeoMeta =
    job.coordinateSource === "geo" &&
    currentInstance?.coordinateSource === "geo" &&
    currentInstance.label === job.instanceLabel
      ? currentInstance.geoMeta
      : undefined;

  return {
    label: job.instanceLabel,
    n: job.n,
    customers: job.customers,
    coords: job.coords,
    coordinateSource: job.coordinateSource,
    presetRef:
      isPreset && job.suite ? { suite: job.suite, name: job.instanceLabel } : undefined,
    dirty: false,
    geoMeta: preserveGeoMeta,
  };
}

function appendConvergencePoints(
  existing: ConvergencePoint[],
  incoming: ConvergencePoint[],
): ConvergencePoint[] {
  if (incoming.length === 0) return existing;
  const merged = [...existing, ...incoming]
    .filter((pt) => Number.isFinite(pt.elapsedMs) && Number.isFinite(pt.cost))
    .sort((a, b) => a.elapsedMs - b.elapsedMs);

  const deduped: ConvergencePoint[] = [];
  for (const pt of merged) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.elapsedMs === pt.elapsedMs && prev.cost === pt.cost) {
      continue;
    }
    deduped.push(pt);
  }
  return deduped.length > 600 ? deduped.slice(-600) : deduped;
}

function compareEntriesForRanking(a: SolverRaceEntry, b: SolverRaceEntry): number {
  const aHasCost = a.bestCost !== null;
  const bHasCost = b.bestCost !== null;
  const aFeas = a.feasible === true && aHasCost;
  const bFeas = b.feasible === true && bHasCost;

  if (aFeas !== bFeas) return aFeas ? -1 : 1;
  if (aHasCost && bHasCost) {
    if (a.bestCost! !== b.bestCost!) return a.bestCost! - b.bestCost!;
    const aTtb = a.ttbMs ?? Number.POSITIVE_INFINITY;
    const bTtb = b.ttbMs ?? Number.POSITIVE_INFINITY;
    return aTtb - bTtb;
  }
  if (aHasCost !== bHasCost) return aHasCost ? -1 : 1;

  const statusOrder: Record<RaceSolverStatus, number> = {
    running: 1,
    queued: 2,
    pending: 3,
    completed: 4,
    infeasible: 5,
    timed_out: 6,
    cancelled: 7,
    failed: 8,
  };
  return statusOrder[a.status] - statusOrder[b.status];
}

function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatStatusLabel(status: RaceSolverStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "infeasible":
      return "Infeasible";
    case "cancelled":
      return "Cancelled";
    case "timed_out":
      return "Timed out";
    case "failed":
      return "Failed";
  }
}

function RaceConvergenceChart({
  entries,
  objectiveUnit,
}: {
  entries: SolverRaceEntry[];
  objectiveUnit: "distance" | "duration";
}) {
  const series = entries.filter((e) => e.points.length > 0);
  const width = 680;
  const height = 220;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const { maxElapsedMs, minCost, maxCost } = useMemo(() => {
    let maxT = 1000;
    let minC = Number.POSITIVE_INFINITY;
    let maxC = Number.NEGATIVE_INFINITY;
    for (const entry of series) {
      for (const pt of entry.points) {
        if (pt.elapsedMs > maxT) maxT = pt.elapsedMs;
        if (pt.cost < minC) minC = pt.cost;
        if (pt.cost > maxC) maxC = pt.cost;
      }
    }
    if (!Number.isFinite(minC) || !Number.isFinite(maxC)) {
      return { maxElapsedMs: 1000, minCost: 0, maxCost: 100 };
    }
    if (minC === maxC) {
      const pad = Math.max(10, Math.abs(minC) * 0.1);
      return { maxElapsedMs: maxT, minCost: Math.max(0, minC - pad), maxCost: maxC + pad };
    }
    const span = maxC - minC;
    return {
      maxElapsedMs: maxT,
      minCost: Math.max(0, minC - span * 0.08),
      maxCost: maxC + span * 0.08,
    };
  }, [series]);

  const toX = (elapsedMs: number) => padLeft + (elapsedMs / Math.max(1, maxElapsedMs)) * plotW;
  const toY = (cost: number) =>
    padTop + plotH - ((cost - minCost) / Math.max(1, maxCost - minCost)) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => minCost + (maxCost - minCost) * frac);
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => maxElapsedMs * frac);

  if (series.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
        Start a race to compare live convergence curves across solvers.
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">
          Overlaid Convergence Curves
        </span>
        <div className="flex flex-wrap items-center gap-3">
          {series.map((entry) => (
            <span
              key={entry.solver}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: SOLVER_COLOR_MAP[entry.solver] }}
              />
              <span className="font-medium text-[var(--text-primary)]">
                {formatSolverLabel(entry.solver)}
              </span>
              {entry.bestCost !== null && (
                <span className="tabular-nums">
                  ({formatObjective(entry.bestCost, objectiveUnit, "axis")})
                </span>
              )}
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[220px] w-full overflow-visible"
        role="img"
        aria-label="Multi-solver convergence chart"
      >
        {yTicks.map((val, idx) => {
          const y = toY(val);
          return (
            <g key={`y-${idx}`}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="12"
                fill="var(--text-secondary)"
              >
                {formatObjective(val, objectiveUnit, "axis")}
              </text>
            </g>
          );
        })}

        {xTicks.map((val, idx) => {
          const x = toX(val);
          return (
            <g key={`x-${idx}`}>
              <line
                x1={x}
                x2={x}
                y1={padTop}
                y2={padTop + plotH}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
              <text
                x={x}
                y={height - 10}
                textAnchor="middle"
                fontSize="12"
                fill="var(--text-secondary)"
              >
                {(val / 1000).toFixed(1)}s
              </text>
            </g>
          );
        })}

        <line
          x1={padLeft}
          x2={width - padRight}
          y1={padTop + plotH}
          y2={padTop + plotH}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <line
          x1={padLeft}
          x2={padLeft}
          y1={padTop}
          y2={padTop + plotH}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />

        {series.map((entry) => {
          const first = entry.points[0]!;
          let d = `M ${toX(first.elapsedMs).toFixed(1)} ${toY(first.cost).toFixed(1)}`;
          let prevY = toY(first.cost);
          for (let i = 1; i < entry.points.length; i++) {
            const pt = entry.points[i]!;
            const px = toX(pt.elapsedMs);
            const py = toY(pt.cost);
            d += ` L ${px.toFixed(1)} ${prevY.toFixed(1)} L ${px.toFixed(1)} ${py.toFixed(1)}`;
            prevY = py;
          }
          const last = entry.points[entry.points.length - 1]!;
          const lx = toX(last.elapsedMs);
          const ly = toY(last.cost);
          const color = SOLVER_COLOR_MAP[entry.solver];
          return (
            <g key={entry.solver}>
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth="2.25"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle cx={lx} cy={ly} r="3.5" fill={color} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function MultiSolverRaceModal({ open, onClose }: MultiSolverRaceModalProps) {
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const startJobSession = useWorkbenchStore((s) => s.startJobSession);
  const applyStreamBatch = useWorkbenchStore((s) => s.applyStreamBatch);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const plan = useAuthStore((s) => s.plan);
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === "admin";

  const maxAllowedTimeSec = isAdmin ? 60 : plan.maxTimeLimitSec;
  const defaultBudgetSec = Math.min(3, maxAllowedTimeSec);

  const allowedSolvers = useMemo(
    () =>
      RACE_SOLVERS.filter(
        (solver) => isAdmin || plan.allowedSolvers.includes(solver),
      ),
    [isAdmin, plan.allowedSolvers],
  );

  const [selectedSolvers, setSelectedSolvers] = useState<SolverEngine[]>([]);
  const [timeBudgetSec, setTimeBudgetSec] = useState<number>(defaultBudgetSec);
  const [entries, setEntries] = useState<SolverRaceEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [loadingWinner, setLoadingWinner] = useState(false);
  const [raceError, setRaceError] = useState<string | null>(null);

  const activeStreamRef = useRef<JobSseStream | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const abortedRef = useRef(false);
  const resolveActiveSolverRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);

  const stopActiveRun = useCallback((cancelRemote: boolean) => {
    abortedRef.current = true;
    const jobId = activeJobIdRef.current;
    if (activeStreamRef.current) {
      activeStreamRef.current.close();
      activeStreamRef.current = null;
    }
    if (cancelRemote && jobId) {
      void cancelJob(jobId).catch(() => undefined);
    }
    activeJobIdRef.current = null;
    if (resolveActiveSolverRef.current) {
      const done = resolveActiveSolverRef.current;
      resolveActiveSolverRef.current = null;
      done();
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopActiveRun(true);
    };
  }, [stopActiveRun]);

  useEffect(() => {
    if (!open) {
      stopActiveRun(true);
      setIsRunning(false);
      return;
    }

    setSelectedSolvers((prev) => {
      const stillValid = prev.filter((s) => allowedSolvers.includes(s));
      if (stillValid.length > 0) return stillValid;
      return allowedSolvers.length > 0 ? [...allowedSolvers] : ["alns"];
    });
    setTimeBudgetSec((prev) =>
      Math.max(0.5, Math.min(prev || defaultBudgetSec, maxAllowedTimeSec)),
    );
    setRaceError(null);
  }, [open, allowedSolvers, defaultBudgetSec, maxAllowedTimeSec, stopActiveRun]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        stopActiveRun(true);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, stopActiveRun]);

  const updateEntry = useCallback(
    (solver: SolverEngine, updater: (prev: SolverRaceEntry) => SolverRaceEntry) => {
      if (!mountedRef.current) return;
      setEntries((prev) =>
        prev.map((entry) => (entry.solver === solver ? updater(entry) : entry)),
      );
    },
    [],
  );

  const toggleSolver = (solver: SolverEngine) => {
    if (isRunning) return;
    if (!isAdmin && !plan.allowedSolvers.includes(solver)) return;
    setSelectedSolvers((prev) =>
      prev.includes(solver) ? prev.filter((s) => s !== solver) : [...prev, solver],
    );
  };

  const handleStartRace = async () => {
    if (!instance || selectedSolvers.length === 0 || isRunning) return;
    const effectiveBudget = Math.max(
      0.5,
      Math.min(Number.isFinite(timeBudgetSec) ? timeBudgetSec : defaultBudgetSec, maxAllowedTimeSec),
    );
    setTimeBudgetSec(effectiveBudget);
    setRaceError(null);
    abortedRef.current = false;
    setIsRunning(true);

    const orderedSolvers = RACE_SOLVERS.filter((s) => selectedSolvers.includes(s));
    setEntries(
      orderedSolvers.map((solver) => ({
        solver,
        status: "pending",
        jobId: null,
        bestCost: null,
        feasible: null,
        ttbMs: null,
        totalIters: null,
        error: null,
        points: [],
      })),
    );

    try {
      for (const solver of orderedSolvers) {
        if (abortedRef.current || !mountedRef.current) {
          updateEntry(solver, (prev) => ({
            ...prev,
            status: prev.status === "pending" ? "cancelled" : prev.status,
          }));
          continue;
        }

        updateEntry(solver, (prev) => ({ ...prev, status: "queued", error: null }));

        const raceConfig: SolverConfig = {
          ...config,
          solver,
          timeLimitSec: effectiveBudget,
        };

        let jobId: string;
        let problemN: number;
        try {
          const resp = await submitSolve(buildSolveRequest(instance, raceConfig));
          jobId = resp.jobId;
          problemN = resp.n;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to submit solve job";
          updateEntry(solver, (prev) => ({ ...prev, status: "failed", error: msg }));
          continue;
        }

        if (abortedRef.current || !mountedRef.current) {
          void cancelJob(jobId).catch(() => undefined);
          updateEntry(solver, (prev) => ({ ...prev, jobId, status: "cancelled" }));
          continue;
        }

        activeJobIdRef.current = jobId;
        updateEntry(solver, (prev) => ({ ...prev, jobId, status: "running" }));

        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (activeStreamRef.current) {
              activeStreamRef.current.close();
              activeStreamRef.current = null;
            }
            if (activeJobIdRef.current === jobId) {
              activeJobIdRef.current = null;
            }
            if (resolveActiveSolverRef.current === finish) {
              resolveActiveSolverRef.current = null;
            }
            resolve();
          };
          resolveActiveSolverRef.current = finish;

          const stream = new JobSseStream(jobId, problemN, {
            onBatch: (batch) => {
              updateEntry(solver, (prev) => {
                const incomingPoints: ConvergencePoint[] = [];
                let bestCost = prev.bestCost;
                let feasible = prev.feasible;
                let ttbMs = prev.ttbMs;
                let totalIters = prev.totalIters;
                let status: RaceSolverStatus = prev.status;
                let error = prev.error;

                if (batch.init && status === "queued") {
                  status = "running";
                }
                if (batch.snapshots && batch.snapshots.length > 0) {
                  for (const snap of batch.snapshots) {
                    incomingPoints.push({
                      elapsedMs: snap.elapsedMs,
                      cost: snap.travelCost,
                    });
                    if (bestCost === null || snap.travelCost <= bestCost || (snap.feasible && !feasible)) {
                      bestCost = snap.travelCost;
                      feasible = snap.feasible;
                      ttbMs = snap.elapsedMs;
                    }
                    totalIters = snap.iter;
                  }
                }
                if (batch.telemetry && batch.telemetry.length > 0) {
                  for (const tel of batch.telemetry) {
                    if (tel.bestCost > 0) {
                      incomingPoints.push({
                        elapsedMs: tel.elapsedMs,
                        cost: tel.bestCost,
                      });
                    }
                    totalIters = tel.iter;
                  }
                }
                if (batch.summary) {
                  totalIters = batch.summary.totalIters;
                  ttbMs = batch.summary.timeToBestMs;
                  feasible = batch.summary.feasible;
                  if (batch.summary.bestSolution) {
                    bestCost = batch.summary.bestSolution.travelCost;
                    incomingPoints.push({
                      elapsedMs: batch.summary.timeToBestMs,
                      cost: batch.summary.bestSolution.travelCost,
                    });
                  }
                  status =
                    batch.summary.status === "cancelled"
                      ? "cancelled"
                      : batch.summary.feasible
                        ? "completed"
                        : "infeasible";
                }
                if (batch.terminalStatus && batch.terminalStatus !== "idle") {
                  status = batch.terminalStatus;
                }
                if (batch.errorMessage) {
                  error = batch.errorMessage;
                }

                return {
                  ...prev,
                  status,
                  bestCost,
                  feasible,
                  ttbMs,
                  totalIters,
                  error,
                  points: appendConvergencePoints(prev.points, incomingPoints),
                };
              });

              if (batch.summary || batch.terminalStatus) {
                finish();
              }
            },
            onFatalError: (message) => {
              updateEntry(solver, (prev) => ({ ...prev, error: message }));
            },
          });

          activeStreamRef.current = stream;
          stream.start();
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        setRaceError(err instanceof Error ? err.message : "Multi-solver race failed");
      }
    } finally {
      if (mountedRef.current) {
        setIsRunning(false);
      }
    }
  };

  const rankedEntries = useMemo(() => {
    return [...entries].sort(compareEntriesForRanking);
  }, [entries]);

  const winner = useMemo(() => {
    const first = rankedEntries[0];
    if (!first || !first.jobId || first.bestCost === null) return null;
    return first;
  }, [rankedEntries]);

  const handleLoadWinner = async () => {
    if (!winner?.jobId || isRunning || loadingWinner) return;
    setLoadingWinner(true);
    setRaceError(null);
    try {
      const job = await getJob(winner.jobId);
      const loadedInstance = buildLoadedInstanceFromJob(job, instance);
      const snapshots: BestSolutionEvent[] = job.bestSolutions.map((s) => ({
        ...s,
        v: 1 as const,
        type: "best_solution" as const,
      }));
      setInstance(loadedInstance, null);
      updateConfig(job.config, { commitImmediately: true });
      startJobSession({
        jobId: job.id,
        status: job.status,
        coords: job.coords,
        coordinateSource: job.coordinateSource,
      });
      applyStreamBatch({
        init: job.initEvent,
        snapshots,
        telemetry: job.telemetry,
        summary: job.summary,
        terminalStatus: job.status,
        errorMessage: job.errorMessage ?? undefined,
      });
      setToast({
        kind: "info",
        text: `Loaded winner ${formatSolverLabel(job.solver)} into workbench`,
      });
      onClose();
    } catch (err) {
      setRaceError(
        err instanceof Error ? err.message : "Failed to load winner run",
      );
    } finally {
      if (mountedRef.current) {
        setLoadingWinner(false);
      }
    }
  };

  if (!open || typeof document === "undefined") return null;

  const objectiveUnit = getObjectiveUnit(instance?.coordinateSource);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopActiveRun(true);
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Multi-Solver Race"
        data-testid="multi-solver-race-modal"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <Trophy className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Multi-Solver Race
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Benchmark solvers sequentially on{" "}
                <span className="font-medium text-[var(--text-primary)]">
                  {instance?.label ?? "no loaded instance"}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopActiveRun(true);
              onClose();
            }}
            aria-label="Close multi-solver race modal"
            className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!instance && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--status-tight-bg)] px-3.5 py-2.5 text-xs text-[var(--status-tight)]">
              Load an instance or add stops on the map before starting a solver race.
            </div>
          )}

          {raceError && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]">
              {raceError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 sm:grid-cols-[1fr_auto]">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Select Solvers
              </div>
              <div className="flex flex-wrap gap-2">
                {RACE_SOLVERS.map((solver) => {
                  const allowed = isAdmin || plan.allowedSolvers.includes(solver);
                  const selected = selectedSolvers.includes(solver);
                  return (
                    <button
                      key={solver}
                      type="button"
                      disabled={!allowed || isRunning}
                      onClick={() => toggleSolver(solver)}
                      data-testid={`race-solver-toggle-${solver}`}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected && allowed
                          ? "border-[var(--accent-solid)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                          : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: SOLVER_COLOR_MAP[solver] }}
                      />
                      <span>{formatSolverLabel(solver)}</span>
                      {!allowed && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--status-tight-bg)] px-1.5 py-0.5 text-xs text-[var(--status-tight)]">
                          <Lock className="h-3 w-3" />
                          <span>Locked</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 sm:w-44">
              <label
                htmlFor="race-time-budget"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Time Budget (sec)
              </label>
              <input
                id="race-time-budget"
                type="number"
                min={0.5}
                max={maxAllowedTimeSec}
                step={0.5}
                disabled={isRunning}
                value={timeBudgetSec}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value);
                  if (Number.isNaN(val)) {
                    setTimeBudgetSec(defaultBudgetSec);
                    return;
                  }
                  setTimeBudgetSec(Math.min(Math.max(0.5, val), maxAllowedTimeSec));
                }}
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] tabular-nums disabled:opacity-50"
              />
              <p className="text-xs text-[var(--text-secondary)]">
                Max {maxAllowedTimeSec}s per solver
              </p>
            </div>
          </div>

          <RaceConvergenceChart entries={entries} objectiveUnit={objectiveUnit} />

          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="px-3 py-2 font-semibold">Rank</th>
                  <th className="px-3 py-2 font-semibold">Solver</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Feasible</th>
                  <th className="px-3 py-2 text-right font-semibold">Best Cost</th>
                  <th className="px-3 py-2 text-right font-semibold">TTB</th>
                  <th className="px-3 py-2 text-right font-semibold">Iterations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rankedEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center text-xs text-[var(--text-secondary)]"
                    >
                      No race results yet. Select solvers and click Start Race.
                    </td>
                  </tr>
                ) : (
                  rankedEntries.map((entry, idx) => {
                    const isWinnerRow = winner?.solver === entry.solver;
                    return (
                      <tr
                        key={entry.solver}
                        className={isWinnerRow ? "bg-[var(--status-feasible-bg)]" : undefined}
                      >
                        <td className="px-3 py-2.5 font-semibold tabular-nums text-[var(--text-primary)]">
                          {isWinnerRow ? (
                            <span className="inline-flex items-center gap-1 text-[var(--status-feasible)]">
                              <Trophy className="h-3.5 w-3.5" />
                              <span>#1</span>
                            </span>
                          ) : (
                            `#${idx + 1}`
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: SOLVER_COLOR_MAP[entry.solver] }}
                            />
                            <span className="font-medium text-[var(--text-primary)]">
                              {formatSolverLabel(entry.solver)}
                            </span>
                          </div>
                          {entry.error && (
                            <div className="mt-0.5 text-xs text-[var(--danger-soft-text)]">
                              {entry.error}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-primary)]">
                            {(entry.status === "running" || entry.status === "queued") && (
                              <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-solid)]" />
                            )}
                            <span>{formatStatusLabel(entry.status)}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {entry.feasible === null ? (
                            <span className="text-[var(--text-secondary)]">—</span>
                          ) : entry.feasible ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[var(--status-feasible-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-feasible)]">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Yes</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded bg-[var(--status-violated-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-violated)]">
                              No
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatObjective(entry.bestCost, objectiveUnit, "table")}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                          {formatDurationMs(entry.ttbMs)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                          {entry.totalIters !== null
                            ? new Intl.NumberFormat("en-US").format(entry.totalIters)
                            : "—"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <div className="text-xs text-[var(--text-secondary)]">
            {isRunning
              ? "Running solvers sequentially on the active instance..."
              : winner
                ? `Winner: ${formatSolverLabel(winner.solver)} (${formatObjective(winner.bestCost, objectiveUnit, "table")})`
                : "Ready to benchmark"}
          </div>
          <div className="flex items-center gap-2">
            {winner && !isRunning && (
              <button
                type="button"
                data-testid="race-load-winner-btn"
                disabled={loadingWinner}
                onClick={handleLoadWinner}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--status-feasible)] bg-[var(--status-feasible-bg)] px-3 py-1.5 text-xs font-medium text-[var(--status-feasible)] transition-colors hover:opacity-90 disabled:opacity-50"
              >
                {loadingWinner ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trophy className="h-3.5 w-3.5" />
                )}
                <span>Load Winner</span>
              </button>
            )}
            {isRunning ? (
              <button
                type="button"
                data-testid="race-stop-btn"
                onClick={() => stopActiveRun(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--danger-soft-text)] bg-[var(--danger-soft-bg)] px-3 py-1.5 text-xs font-medium text-[var(--danger-soft-text)] transition-colors hover:opacity-90"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop Race</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="race-start-btn"
                disabled={!instance || selectedSolvers.length === 0}
                onClick={handleStartRace}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-solid)] px-3 py-1.5 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start Race</span>
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
