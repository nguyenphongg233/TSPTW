"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as echarts from "echarts";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  GitCompare,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import type { BestSolutionEvent, JobDetail, JobListItem, JobStatus, SolverConfig } from "@tsptw/shared";
import { ApiError, getJob, listJobs } from "../../lib/api-client";
import { useWorkbenchStore, type LoadedInstance } from "../../store/workbench-store";

export interface RunHistoryPanelProps {
  fullPage?: boolean;
  onOpenedInStudio?: () => void;
}

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "infeasible", label: "Infeasible" },
  { value: "cancelled", label: "Cancelled" },
  { value: "failed", label: "Failed" },
  { value: "running", label: "Running" },
];

const SERIES_COLORS = ["#047857", "#0891B2", "#D97706", "#DB2777"];
const RUN_LABELS = ["Run A", "Run B", "Run C", "Run D"];

interface ConfigDiffParam {
  key: keyof Pick<
    SolverConfig,
    | "solver"
    | "timeLimitSec"
    | "seed"
    | "useLocalSearch"
    | "enablePartitionCrossover"
    | "useAdaptiveWeights"
    | "useElitePool"
  >;
  label: string;
  format: (cfg: SolverConfig) => string;
}

const CONFIG_DIFF_PARAMS: ConfigDiffParam[] = [
  { key: "solver", label: "Solver", format: (c) => c.solver.toUpperCase() },
  { key: "timeLimitSec", label: "Time Limit", format: (c) => `${c.timeLimitSec}s` },
  { key: "seed", label: "Seed", format: (c) => String(c.seed) },
  { key: "useLocalSearch", label: "Local Search (VND)", format: (c) => (c.useLocalSearch ? "ON" : "OFF") },
  {
    key: "enablePartitionCrossover",
    label: "Partition Crossover (TWPX)",
    format: (c) => (c.enablePartitionCrossover ? "ON" : "OFF"),
  },
  {
    key: "useAdaptiveWeights",
    label: "Adaptive Weights",
    format: (c) => (c.useAdaptiveWeights ? "ON" : "OFF"),
  },
  { key: "useElitePool", label: "Elite Pool", format: (c) => (c.useElitePool ? "ON" : "OFF") },
];

function statusBadgeStyle(status: JobStatus): string {
  switch (status) {
    case "completed":
      return "bg-[var(--status-feasible-bg)] text-[var(--status-feasible)] border-[var(--status-feasible)]/35";
    case "infeasible":
      return "bg-[var(--status-tight-bg)] text-[var(--status-tight)] border-[var(--status-tight)]/35";
    case "running":
    case "queued":
      return "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)] border-[var(--accent-brand)]/35";
    case "cancelled":
      return "bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-strong)]";
    case "failed":
    case "timed_out":
      return "bg-[var(--status-violated-bg)] text-[var(--status-violated)] border-[var(--status-violated)]/35";
  }
}

function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return val.toLocaleString();
}

function formatCreatedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function buildLoadedInstanceFromJob(job: JobDetail): LoadedInstance {
  const isPreset = job.inputKind === "preset" && Boolean(job.suite);
  return {
    label: job.instanceLabel,
    n: job.n,
    customers: job.customers,
    coords: job.coords,
    coordinateSource: job.coordinateSource,
    presetRef: isPreset && job.suite ? { suite: job.suite, name: job.instanceLabel } : undefined,
    dirty: false,
  };
}

function extractWaitingTime(job: JobDetail): number | null {
  if (job.summary?.bestSolution) return job.summary.bestSolution.waitingTime;
  const last = job.bestSolutions[job.bestSolutions.length - 1];
  return last ? last.waitingTime : null;
}

function extractTravelCost(job: JobDetail): number | null {
  if (job.summary?.bestSolution) return job.summary.bestSolution.travelCost;
  if (job.bestCost !== null) return job.bestCost;
  const last = job.bestSolutions[job.bestSolutions.length - 1];
  return last ? last.travelCost : null;
}

function extractCompletionTime(job: JobDetail): number | null {
  if (job.summary?.bestSolution) return job.summary.bestSolution.completionTime;
  if (job.completionTime !== null) return job.completionTime;
  const last = job.bestSolutions[job.bestSolutions.length - 1];
  return last ? last.completionTime : null;
}

function extractFeasible(job: JobDetail): boolean | null {
  if (job.summary) return job.summary.feasible;
  return job.feasible;
}

interface CompareModalProps {
  jobs: JobDetail[];
  onClose: () => void;
}

function MultiRunCompareView({ jobs, onClose }: CompareModalProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const [yAxisScale, setYAxisScale] = useState<"value" | "log">("value");
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);

  const baselineCost = useMemo(() => {
    const first = jobs[0];
    return first ? extractTravelCost(first) : null;
  }, [jobs]);

  const differingConfigParams = useMemo(() => {
    return CONFIG_DIFF_PARAMS.filter((param) => {
      const values = new Set(jobs.map((j) => String(j.config[param.key])));
      return values.size > 1;
    });
  }, [jobs]);

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;

    const chart = echarts.init(el);
    chartInstanceRef.current = chart;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart) return;

    const isDark = theme === "dark";
    const textColor = isDark ? "#A8A29E" : "#57534E";
    const gridBorder = isDark ? "#2E2D2B" : "#E7E5E4";
    const tooltipBg = isDark ? "#191817" : "#FFFFFF";
    const tooltipBorder = isDark ? "#44403C" : "#D6D3D1";

    let hasNonPositiveCost = false;

    const series: echarts.SeriesOption[] = jobs.map((job, idx) => {
      const label = `${RUN_LABELS[idx] ?? `Run ${idx + 1}`}: ${job.instanceLabel} (${job.solver})`;
      const points: Array<[number, number]> = [];

      if (job.bestSolutions.length > 0) {
        const sorted = [...job.bestSolutions].sort((a, b) => a.elapsedMs - b.elapsedMs);
        for (const sol of sorted) {
          if (sol.travelCost <= 0) hasNonPositiveCost = true;
          points.push([Number(sol.elapsedMs.toFixed(1)), sol.travelCost]);
        }
        const last = sorted[sorted.length - 1];
        if (last && job.totalMs !== null && job.totalMs > last.elapsedMs) {
          points.push([Number(job.totalMs.toFixed(1)), last.travelCost]);
        }
      } else if (job.telemetry.length > 0) {
        for (const t of job.telemetry) {
          if (t.bestCost <= 0) hasNonPositiveCost = true;
          points.push([Number(t.elapsedMs.toFixed(1)), t.bestCost]);
        }
      }

      const filteredPoints =
        yAxisScale === "log" ? points.filter(([, y]) => y > 0) : points;

      return {
        name: label,
        type: "line",
        step: "end",
        showSymbol: filteredPoints.length <= 24,
        symbolSize: 5,
        lineStyle: {
          width: 2,
          color: SERIES_COLORS[idx % SERIES_COLORS.length],
        },
        itemStyle: {
          color: SERIES_COLORS[idx % SERIES_COLORS.length],
        },
        data: filteredPoints,
      };
    });

    const effectiveYAxisType = yAxisScale === "log" && !hasNonPositiveCost ? "log" : yAxisScale === "log" ? "log" : "value";

    const option: echarts.EChartsOption = {
      animation: false,
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: isDark ? "#FAFAF9" : "#1C1917", fontSize: 12 },
      },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: textColor, fontSize: 11 },
      },
      grid: {
        top: 38,
        right: 20,
        bottom: 36,
        left: 64,
      },
      xAxis: {
        type: "value",
        name: "Elapsed (ms)",
        nameLocation: "middle",
        nameGap: 22,
        nameTextStyle: { color: textColor, fontSize: 11 },
        axisLabel: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: gridBorder } },
        splitLine: { lineStyle: { color: gridBorder, type: "dashed" } },
      },
      yAxis: {
        type: effectiveYAxisType,
        scale: true,
        name: "Best Cost",
        nameTextStyle: { color: textColor, fontSize: 11 },
        axisLabel: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: gridBorder } },
        splitLine: { lineStyle: { color: gridBorder, type: "dashed" } },
      },
      series,
    };

    chart.setOption(option, true);
  }, [jobs, theme, yAxisScale]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Multi-Run Comparison View"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-workbench)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <GitCompare className="h-4 w-4 text-[var(--accent-brand)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Multi-Run Comparison ({jobs.length} runs)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="Close comparison view"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* SolverConfig Diff Strip */}
          <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <div className="mb-2.5 flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                SolverConfig Diff Strip
              </h3>
            </div>
            {differingConfigParams.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                All selected runs share identical solver configuration parameters.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {differingConfigParams.map((param) => (
                  <div
                    key={param.key}
                    className="rounded-md border border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] px-3 py-2"
                  >
                    <div className="text-xs font-medium text-[var(--status-tight)]">{param.label}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
                      {jobs.map((job, idx) => (
                        <span
                          key={job.id}
                          className="inline-flex items-center gap-1 rounded bg-[var(--bg-workbench)] px-1.5 py-0.5 text-[var(--text-primary)]"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                          />
                          <span className="text-xs text-[var(--text-muted)]">
                            {RUN_LABELS[idx]?.replace("Run ", "")}:
                          </span>
                          <span>{param.format(job.config)}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* KPI Delta Table */}
          <section className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="px-3.5 py-2.5 font-semibold">Metric</th>
                  {jobs.map((job, idx) => (
                    <th key={job.id} className="px-3.5 py-2.5 font-semibold">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-[var(--text-primary)]">
                            {RUN_LABELS[idx] ?? `Run ${idx + 1}`}
                            {idx === 0 ? " (Baseline)" : ""}
                          </div>
                          <div className="truncate text-xs font-normal normal-case text-[var(--text-muted)]">
                            {job.instanceLabel} · N={job.n}
                          </div>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
                {/* Travel Cost + Delta */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Travel Cost
                  </td>
                  {jobs.map((job, idx) => {
                    const cost = extractTravelCost(job);
                    let deltaEl: React.ReactNode = null;
                    if (idx > 0 && cost !== null && baselineCost !== null) {
                      const diff = cost - baselineCost;
                      const pct = baselineCost !== 0 ? (diff / baselineCost) * 100 : 0;
                      const sign = diff > 0 ? "+" : "";
                      const colorClass =
                        diff < 0
                          ? "text-[var(--status-feasible)]"
                          : diff > 0
                            ? "text-[var(--status-violated)]"
                            : "text-[var(--text-muted)]";
                      deltaEl = (
                        <span className={`ml-2 text-[11px] ${colorClass}`}>
                          ({sign}
                          {diff.toLocaleString()} / {sign}
                          {pct.toFixed(2)}%)
                        </span>
                      );
                    }
                    return (
                      <td key={job.id} className="px-3.5 py-2.5 text-[var(--text-primary)]">
                        <span className="font-semibold">{formatNumber(cost)}</span>
                        {deltaEl}
                      </td>
                    );
                  })}
                </tr>

                {/* Completion */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Completion
                  </td>
                  {jobs.map((job) => (
                    <td key={job.id} className="px-3.5 py-2.5 text-[var(--text-primary)]">
                      {formatNumber(extractCompletionTime(job))}
                    </td>
                  ))}
                </tr>

                {/* Waiting */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Waiting
                  </td>
                  {jobs.map((job) => (
                    <td key={job.id} className="px-3.5 py-2.5 text-[var(--text-primary)]">
                      {formatNumber(extractWaitingTime(job))}
                    </td>
                  ))}
                </tr>

                {/* Time-to-Best */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Time-to-Best
                  </td>
                  {jobs.map((job) => (
                    <td key={job.id} className="px-3.5 py-2.5 text-[var(--text-primary)]">
                      {formatMs(job.summary?.timeToBestMs ?? job.timeToBestMs)}
                    </td>
                  ))}
                </tr>

                {/* Iterations */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Iterations
                  </td>
                  {jobs.map((job) => (
                    <td key={job.id} className="px-3.5 py-2.5 text-[var(--text-primary)]">
                      {formatNumber(job.summary?.totalIters ?? job.totalIters)}
                    </td>
                  ))}
                </tr>

                {/* Runtime */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Runtime
                  </td>
                  {jobs.map((job) => (
                    <td key={job.id} className="px-3.5 py-2.5 text-[var(--text-primary)]">
                      {formatMs(job.summary?.totalMs ?? job.totalMs)}
                    </td>
                  ))}
                </tr>

                {/* Feasible */}
                <tr>
                  <td className="px-3.5 py-2.5 font-sans font-medium text-[var(--text-secondary)]">
                    Feasible
                  </td>
                  {jobs.map((job) => {
                    const feas = extractFeasible(job);
                    return (
                      <td key={job.id} className="px-3.5 py-2.5 font-sans">
                        {feas === true ? (
                          <span className="inline-flex items-center gap-1 text-[var(--status-feasible)]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Yes
                          </span>
                        ) : feas === false ? (
                          <span className="inline-flex items-center gap-1 text-[var(--status-violated)]">
                            <XCircle className="h-3.5 w-3.5" />
                            No
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </section>

          {/* Overlaid Convergence Curves */}
          <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Overlaid Convergence Curves (bestCost vs elapsedMs)
              </h3>
              <div className="inline-flex overflow-hidden rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] text-xs">
                <button
                  type="button"
                  onClick={() => setYAxisScale("value")}
                  className={`px-2.5 py-1 font-medium transition-colors ${
                    yAxisScale === "value"
                      ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Linear
                </button>
                <button
                  type="button"
                  onClick={() => setYAxisScale("log")}
                  className={`px-2.5 py-1 font-medium transition-colors ${
                    yAxisScale === "log"
                      ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Log
                </button>
              </div>
            </div>
            <div ref={chartContainerRef} className="h-72 w-full" />
          </section>
        </div>
      </div>
    </div>
  );
}

export function RunHistoryPanel({ fullPage = false, onOpenedInStudio }: RunHistoryPanelProps) {
  const router = useRouter();
  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const startJobSession = useWorkbenchStore((s) => s.startJobSession);
  const applyStreamBatch = useWorkbenchStore((s) => s.applyStreamBatch);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const pageSize = fullPage ? 20 : 10;
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [suiteFilter, setSuiteFilter] = useState<string>("");
  const [offset, setOffset] = useState<number>(0);

  const [items, setItems] = useState<JobListItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [comparingLoading, setComparingLoading] = useState<boolean>(false);
  const [comparedJobs, setComparedJobs] = useState<JobDetail[] | null>(null);

  const fetchRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listJobs({
        limit: pageSize,
        offset,
        status: statusFilter || undefined,
        suite: suiteFilter.trim() || undefined,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to load run history";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [offset, pageSize, statusFilter, suiteFilter]);

  useEffect(() => {
    void fetchRuns();
  }, [fetchRuns]);

  const handleStatusChange = (nextStatus: string) => {
    setStatusFilter(nextStatus);
    setOffset(0);
  };

  const toggleSelect = (jobId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(jobId)) {
        return prev.filter((id) => id !== jobId);
      }
      if (prev.length >= 4) {
        return prev;
      }
      return [...prev, jobId];
    });
  };

  const handleOpenInStudio = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      const job = await getJob(jobId);
      const loadedInstance = buildLoadedInstanceFromJob(job);
      const snapshots: BestSolutionEvent[] = job.bestSolutions.map((s) => ({
        ...s,
        v: 1 as const,
        type: "best_solution" as const,
      }));

      setInstance(loadedInstance, null);
      updateConfig(job.config);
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
        text: `Loaded run ${job.instanceLabel} (${job.solver.toUpperCase()}) in Studio`,
      });

      if (onOpenedInStudio) {
        onOpenedInStudio();
      } else if (fullPage) {
        router.push("/");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load run details";
      setError(msg);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleRerunConfig = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      const job = await getJob(jobId);
      const loadedInstance = buildLoadedInstanceFromJob(job);
      setInstance(loadedInstance, null);
      updateConfig(job.config);

      setToast({
        kind: "info",
        text: `Loaded config & instance from ${job.instanceLabel} — ready to re-run`,
      });

      if (onOpenedInStudio) {
        onOpenedInStudio();
      } else if (fullPage) {
        router.push("/");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load run config";
      setError(msg);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCompareSelected = async () => {
    if (selectedIds.length < 2 || selectedIds.length > 4) return;
    setComparingLoading(true);
    setError(null);
    try {
      const details = await Promise.all(selectedIds.map((id) => getJob(id)));
      setComparedJobs(details);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load runs for comparison";
      setError(msg);
    } finally {
      setComparingLoading(false);
    }
  };

  const canPrev = offset > 0;
  const canNext = offset + pageSize < total;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + items.length, total);

  return (
    <div className={`flex h-full flex-col ${fullPage ? "gap-4" : "gap-2.5"}`}>
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter runs by status"
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {fullPage && (
            <input
              type="text"
              value={suiteFilter}
              onChange={(e) => {
                setSuiteFilter(e.target.value);
                setOffset(0);
              }}
              placeholder="Filter suite..."
              aria-label="Filter runs by suite"
              className="w-36 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-brand)] focus:outline-none"
            />
          )}

          <button
            type="button"
            onClick={() => void fetchRuns()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div className="flex items-center gap-2">
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Clear ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCompareSelected()}
            disabled={selectedIds.length < 2 || selectedIds.length > 4 || comparingLoading}
            title={
              selectedIds.length < 2
                ? "Select 2 to 4 runs to compare"
                : `Compare ${selectedIds.length} selected runs`
            }
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--cta-primary)] px-3 py-1.5 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {comparingLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <GitCompare className="h-3.5 w-3.5" />
            )}
            Compare Selected ({selectedIds.length})
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center gap-2 rounded-md border border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] px-3 py-2 text-xs text-[var(--status-violated)]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {/* Runs List */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && items.length === 0 ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading run history...
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] p-6 text-center">
            <Clock className="mb-2 h-5 w-5 text-[var(--text-muted)]" />
            <p className="text-xs font-medium text-[var(--text-secondary)]">No solver runs found</p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Run an instance in the Studio or adjust your status filter.
            </p>
          </div>
        ) : fullPage ? (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-workbench)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="w-10 px-3 py-2.5 text-center">Cmp</th>
                  <th className="px-3 py-2.5">Instance</th>
                  <th className="px-3 py-2.5">N</th>
                  <th className="px-3 py-2.5">Solver</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Best Cost</th>
                  <th className="px-3 py-2.5 text-right">Runtime</th>
                  <th className="px-3 py-2.5 text-right">Seed / Limit</th>
                  <th className="px-3 py-2.5">Created</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {items.map((item) => {
                  const checked = selectedIds.includes(item.id);
                  const disableCheckbox = !checked && selectedIds.length >= 4;
                  const isBusy = busyJobId === item.id;
                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors hover:bg-[var(--bg-hover)]/50 ${
                        checked ? "bg-[var(--accent-brand)]/8" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disableCheckbox}
                          title={disableCheckbox ? "Compare up to 4 runs" : "Select run for comparison"}
                          onChange={() => toggleSelect(item.id)}
                          className="h-3.5 w-3.5 cursor-pointer accent-[var(--accent-brand)] disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                        <div className="max-w-[220px] truncate" title={item.instanceLabel}>
                          {item.instanceLabel}
                        </div>
                        {item.suite && (
                          <div className="text-xs text-[var(--text-muted)]">{item.suite}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono-tabular text-[var(--text-secondary)]">
                        {item.n}
                      </td>
                      <td className="px-3 py-2.5 font-mono-tabular uppercase text-[var(--text-secondary)]">
                        {item.solver}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${statusBadgeStyle(
                            item.status,
                          )}`}
                        >
                          {item.status.replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-[var(--text-primary)]">
                        {formatNumber(item.bestCost)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-[var(--text-secondary)]">
                        {formatMs(item.totalMs)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-[var(--text-muted)]">
                        #{item.seed} · {item.timeLimitSec}s
                      </td>
                      <td className="px-3 py-2.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                        {formatCreatedAt(item.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleOpenInStudio(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ExternalLink className="h-3 w-3" />
                            )}
                            Open in Studio
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRerunConfig(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-transparent px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Re-run Config
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item) => {
              const checked = selectedIds.includes(item.id);
              const disableCheckbox = !checked && selectedIds.length >= 4;
              const isBusy = busyJobId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-lg border p-2.5 transition-colors ${
                    checked
                      ? "border-[var(--accent-brand)]/60 bg-[var(--accent-brand)]/8"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label
                      className="flex min-w-0 cursor-pointer items-start gap-2"
                      title={disableCheckbox ? "Compare up to 4 runs" : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disableCheckbox}
                        title={disableCheckbox ? "Compare up to 4 runs" : "Select run for comparison"}
                        onChange={() => toggleSelect(item.id)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[var(--accent-brand)] disabled:cursor-not-allowed disabled:opacity-40"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {item.instanceLabel}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          <span>N={item.n}</span>
                          <span className="uppercase">{item.solver}</span>
                          <span>seed={item.seed}</span>
                          <span>{item.timeLimitSec}s</span>
                        </div>
                      </div>
                    </label>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${statusBadgeStyle(
                        item.status,
                      )}`}
                    >
                      {item.status.replace("_", " ")}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 font-mono-tabular text-xs">
                    <div className="flex items-center gap-3">
                      <span className="text-[var(--text-secondary)]">
                        Cost:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {formatNumber(item.bestCost)}
                        </strong>
                      </span>
                      <span className="text-[var(--text-muted)]">{formatMs(item.totalMs)}</span>
                    </div>
                    <span className="text-xs text-[var(--text-muted)]">
                      {formatCreatedAt(item.createdAt)}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenInStudio(item.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3 w-3" />
                      )}
                      Open in Studio
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRerunConfig(item.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-[var(--border-subtle)] bg-transparent px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Re-run Config
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-xs text-[var(--text-secondary)]">
        <span className="font-mono-tabular text-[11px]">
          {total === 0 ? "0 runs" : `${pageStart}–${pageEnd} of ${total}`}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canPrev || loading}
            onClick={() => setOffset((prev) => Math.max(0, prev - pageSize))}
            className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </button>
          <button
            type="button"
            disabled={!canNext || loading}
            onClick={() => setOffset((prev) => prev + pageSize)}
            className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Multi-Run Comparison Modal */}
      {comparedJobs && (
        <MultiRunCompareView jobs={comparedJobs} onClose={() => setComparedJobs(null)} />
      )}
    </div>
  );
}
