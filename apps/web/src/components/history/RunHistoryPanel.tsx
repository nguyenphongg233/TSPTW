"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as echarts from "echarts";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  GitCompare,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  formatSolverLabel,
  type BestSolutionEvent,
  type JobDetail,
  type JobListItem,
  type JobStatus,
  type SolverConfig,
} from "@tsptw/shared";
import {
  Checkbox,
  PageHeader,
  PageShell,
  SelectListbox,
  ToggleSwitch,
} from "@/components/ui/primitives";
import { ApiError, deleteJob, getJob, listJobs } from "../../lib/api-client";
import { formatObjective, getObjectiveUnit } from "../../lib/chart-format";
import { getModifiedParams } from "../../lib/solver-params";
import { formatReferenceGap, getReferenceTooltip } from "../../lib/ui-labels";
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

const SERIES_COLORS = ["#C8102E", "#0891B2", "#D97706", "#DB2777"];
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
  { key: "solver", label: "Solver", format: (c) => formatSolverLabel(c.solver) },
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

function parseInstanceDisplay(item: JobListItem): {
  shortName: string;
  suiteTag: string | null;
  groupKey: string;
} {
  const rawLabel = item.instanceLabel.trim();
  const explicitSuite = item.suite?.trim() || null;

  if (explicitSuite && rawLabel.startsWith(`${explicitSuite}/`)) {
    const shortName = rawLabel.slice(explicitSuite.length + 1);
    return {
      shortName: shortName || rawLabel,
      suiteTag: explicitSuite,
      groupKey: `${explicitSuite}/${shortName || rawLabel}`,
    };
  }

  const slashIdx = rawLabel.indexOf("/");
  if (slashIdx > 0 && slashIdx < rawLabel.length - 1) {
    const prefix = rawLabel.slice(0, slashIdx);
    const shortName = rawLabel.slice(slashIdx + 1);
    const suiteTag = explicitSuite ?? prefix;
    return {
      shortName,
      suiteTag,
      groupKey: `${suiteTag}/${shortName}`,
    };
  }

  return {
    shortName: rawLabel,
    suiteTag: explicitSuite,
    groupKey: explicitSuite ? `${explicitSuite}/${rawLabel}` : rawLabel,
  };
}

function renderStatusDot(status: JobStatus): React.ReactNode {
  switch (status) {
    case "completed":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]" />
          <span>Completed</span>
        </span>
      );
    case "cancelled":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--warning)]" />
          <span>Cancelled</span>
        </span>
      );
    case "running":
    case "queued":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]" />
          <span className="capitalize">{status}</span>
        </span>
      );
    case "infeasible":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--danger)]" />
          <span>Infeasible</span>
        </span>
      );
    case "failed":
    case "timed_out":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--danger)]" />
          <span>{status === "timed_out" ? "Timed out" : "Failed"}</span>
        </span>
      );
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

function formatCreatedAt(iso: string): { label: string; full: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { label: iso, full: iso };
  const full = d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const diffMs = Date.now() - d.getTime();
  if (diffMs >= 0 && diffMs < 24 * 60 * 60 * 1000) {
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) return { label: "Just now", full };
    if (mins < 60) return { label: `${mins}m ago`, full };
    const hours = Math.floor(mins / 60);
    return { label: `${hours}h ago`, full };
  }
  const shortDate = d.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return { label: shortDate, full };
}

function getGapBadge(gap: ReturnType<typeof formatReferenceGap>): {
  text: string;
  titleText: string;
  className: string;
} | null {
  if (!gap) return null;
  if (Math.abs(gap.gapPct) < 0.05) {
    return {
      text: "≈ 0%",
      titleText: gap.fullText,
      className: "bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)]",
    };
  }
  const absText = Math.abs(gap.gapPct).toFixed(1);
  if (gap.tone === "better") {
    return {
      text: `−${absText}%`,
      titleText: gap.fullText,
      className: "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]",
    };
  }
  return {
    text: `+${absText}%`,
    titleText: gap.fullText,
    className: "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]",
  };
}

function pluralizeRuns(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "run" : "runs"}`;
}

interface HistoryConfigBadge {
  key: string;
  label: string;
  full: string;
}

const REDUNDANT_CONFIG_KEYS = new Set(["solver", "timeLimitSec", "seed"]);

function formatHistoryConfigBadges(
  config: Partial<SolverConfig> | null | undefined,
): HistoryConfigBadge[] {
  const modified = getModifiedParams(config).filter(
    (m) => !REDUNDANT_CONFIG_KEYS.has(m.entry.key),
  );
  return modified.map((m) => {
    const full = `${m.entry.label}: ${m.formatted}`;
    let label = full;
    if (m.entry.key === "ignoreTimeWindows") {
      label = m.value ? "Pure TSP" : "With TW";
    } else if (m.entry.key === "useLocalSearch" && !m.value) {
      label = "No VND";
    } else if (m.entry.key === "useElitePool" && !m.value) {
      label = "No Elite";
    } else if (m.entry.key === "enablePartitionCrossover" && !m.value) {
      label = "No TW-PX";
    } else if (m.entry.key === "useAdaptiveWeights" && !m.value) {
      label = "Static weights";
    }
    return {
      key: m.entry.key,
      label,
      full,
    };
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
    const textColor = isDark ? "#94A3B8" : "#475569";
    const gridBorder = isDark ? "#1E293B" : "#E2E8F0";
    const tooltipBg = isDark ? "#111827" : "#FFFFFF";
    const tooltipBorder = isDark ? "#475569" : "#CBD5E1";

    let hasNonPositiveCost = false;

    const series: echarts.SeriesOption[] = jobs.map((job, idx) => {
      const label = `${RUN_LABELS[idx] ?? `Run ${idx + 1}`}: ${job.instanceLabel} (${formatSolverLabel(job.solver)})`;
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

    const effectiveYAxisType =
      yAxisScale === "log" && !hasNonPositiveCost ? "log" : yAxisScale === "log" ? "log" : "value";

    const option: echarts.EChartsOption = {
      animation: false,
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: isDark ? "#F8FAFC" : "#0F172A", fontSize: 12 },
      },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: textColor, fontSize: 12 },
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
        nameTextStyle: { color: textColor, fontSize: 12 },
        axisLabel: { color: textColor, fontSize: 12 },
        axisLine: { lineStyle: { color: gridBorder } },
        splitLine: { lineStyle: { color: gridBorder, type: "dashed" } },
      },
      yAxis: {
        type: effectiveYAxisType,
        scale: true,
        name: "Best Cost",
        nameTextStyle: { color: textColor, fontSize: 12 },
        axisLabel: { color: textColor, fontSize: 12 },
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
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <GitCompare className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Multi-Run Comparison ({pluralizeRuns(jobs.length)})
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
          <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5">
            <div className="mb-2.5 flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                SolverConfig Diff Strip
              </h3>
            </div>
            {differingConfigParams.length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)]">
                All selected runs share identical solver configuration parameters.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {differingConfigParams.map((param) => (
                  <div
                    key={param.key}
                    className="rounded-md border border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] px-3 py-2"
                  >
                    <div className="text-xs font-medium text-[var(--status-tight)]">
                      {param.label}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
                      {jobs.map((job, idx) => (
                        <span
                          key={job.id}
                          className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-primary)]"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                          />
                          <span className="text-xs text-[var(--text-tertiary)]">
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
          <section className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-semibold text-[var(--text-secondary)]">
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
                            {idx === 0 ? " (Reference)" : ""}
                          </div>
                          <div className="truncate text-xs font-normal text-[var(--text-tertiary)]">
                            {job.instanceLabel} · N={job.n}
                          </div>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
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
                            : "text-[var(--text-tertiary)]";
                      deltaEl = (
                        <span className={`ml-2 text-xs ${colorClass}`}>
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
                          <span className="text-[var(--text-tertiary)]">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </section>

          {/* Overlaid Convergence Curves */}
          <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Overlaid Convergence Curves (bestCost vs elapsedMs)
              </h3>
              <div className="inline-flex overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setYAxisScale("value")}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    yAxisScale === "value"
                      ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Linear
                </button>
                <button
                  type="button"
                  onClick={() => setYAxisScale("log")}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    yAxisScale === "log"
                      ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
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

interface InstanceRunGroup {
  groupKey: string;
  shortName: string;
  suiteTag: string | null;
  n: number;
  bestCost: number | null;
  refCost: number | null;
  latestCreatedAt: string;
  runs: JobListItem[];
}

export function RunHistoryPanel({ fullPage = false, onOpenedInStudio }: RunHistoryPanelProps) {
  const router = useRouter();
  const presetCatalog = useWorkbenchStore((s) => s.presetCatalog);
  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const startJobSession = useWorkbenchStore((s) => s.startJobSession);
  const applyStreamBatch = useWorkbenchStore((s) => s.applyStreamBatch);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const pageSize = fullPage ? 20 : 10;
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [suiteFilter, setSuiteFilter] = useState<string>("");
  const [showCancelled, setShowCancelled] = useState<boolean>(false);
  const [groupByInstance, setGroupByInstance] = useState<boolean>(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [offset, setOffset] = useState<number>(0);

  const [items, setItems] = useState<JobListItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [comparingLoading, setComparingLoading] = useState<boolean>(false);
  const [comparedJobs, setComparedJobs] = useState<JobDetail[] | null>(null);

  const refCostLookup = useMemo(() => {
    const byKey = new Map<string, number>();
    const byName = new Map<string, number>();
    if (!presetCatalog) return { byKey, byName };
    for (const suiteGroup of presetCatalog.suites) {
      for (const inst of suiteGroup.instances) {
        if (inst.bks !== null) {
          byKey.set(`${inst.suite}/${inst.name}`, inst.bks);
          if (!byName.has(inst.name)) {
            byName.set(inst.name, inst.bks);
          }
        }
      }
    }
    return { byKey, byName };
  }, [presetCatalog]);

  const lookupRefCost = useCallback(
    (item: JobListItem): number | null => {
      const { shortName, suiteTag } = parseInstanceDisplay(item);
      if (suiteTag) {
        const exact = refCostLookup.byKey.get(`${suiteTag}/${shortName}`);
        if (exact !== undefined) return exact;
      }
      const fallback = refCostLookup.byName.get(shortName);
      return fallback !== undefined ? fallback : null;
    },
    [refCostLookup],
  );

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

  const hiddenCancelledCount = useMemo(() => {
    if (statusFilter === "cancelled" || showCancelled) return 0;
    return items.filter((item) => item.status === "cancelled").length;
  }, [items, statusFilter, showCancelled]);

  const visibleItems = useMemo(() => {
    if (statusFilter === "cancelled" || showCancelled) return items;
    return items.filter((item) => item.status !== "cancelled");
  }, [items, statusFilter, showCancelled]);

  const prevCostByJobId = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < visibleItems.length; i++) {
      const current = visibleItems[i];
      if (!current || current.bestCost === null) continue;
      const currentKey = parseInstanceDisplay(current).groupKey;
      for (let j = i + 1; j < visibleItems.length; j++) {
        const older = visibleItems[j];
        if (!older || older.bestCost === null) continue;
        if (parseInstanceDisplay(older).groupKey === currentKey) {
          map.set(current.id, older.bestCost);
          break;
        }
      }
    }
    return map;
  }, [visibleItems]);

  const groupedRuns = useMemo<InstanceRunGroup[]>(() => {
    if (!groupByInstance) return [];
    const groups = new Map<string, InstanceRunGroup>();
    for (const item of visibleItems) {
      const { shortName, suiteTag, groupKey } = parseInstanceDisplay(item);
      const existing = groups.get(groupKey);
      if (!existing) {
        groups.set(groupKey, {
          groupKey,
          shortName,
          suiteTag,
          n: item.n,
          bestCost: item.bestCost,
          refCost: lookupRefCost(item),
          latestCreatedAt: item.createdAt,
          runs: [item],
        });
      } else {
        existing.runs.push(item);
        if (
          item.bestCost !== null &&
          (existing.bestCost === null || item.bestCost < existing.bestCost)
        ) {
          existing.bestCost = item.bestCost;
        }
      }
    }
    return Array.from(groups.values());
  }, [groupByInstance, visibleItems, lookupRefCost]);

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupKey]: !(prev[groupKey] ?? false),
    }));
  };

  const handleStatusChange = (nextStatus: string) => {
    setStatusFilter(nextStatus);
    if (nextStatus === "cancelled") {
      setShowCancelled(true);
    }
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
        text: `Loaded run ${job.instanceLabel} (${formatSolverLabel(job.solver)}) in Studio`,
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
      updateConfig(job.config, { commitImmediately: true });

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

  const handleDeleteJob = async (item: JobListItem) => {
    if (confirmDeleteId !== item.id) {
      setConfirmDeleteId(item.id);
      return;
    }
    setDeletingJobId(item.id);
    setError(null);
    try {
      await deleteJob(item.id);
      setItems((prev) => prev.filter((row) => row.id !== item.id));
      setTotal((prev) => Math.max(0, prev - 1));
      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
      setConfirmDeleteId(null);
      setToast({
        kind: "info",
        text: `Deleted run ${item.instanceLabel}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete run";
      setError(msg);
    } finally {
      setDeletingJobId(null);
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

  const renderCostCell = (item: JobListItem) => {
    const { suiteTag } = parseInstanceDisplay(item);
    const unit = getObjectiveUnit(item.coordinateSource);
    const refCost = lookupRefCost(item);
    const gap = formatReferenceGap(item.bestCost, refCost, suiteTag ?? "generated");
    const badge = getGapBadge(gap);

    return (
      <div className="inline-flex items-center justify-end gap-1.5">
        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
          {formatObjective(item.bestCost, unit, "table")}
        </span>
        {badge && (
          <span
            className={`font-mono-tabular rounded-full px-1.5 py-0.5 text-xs font-medium ${badge.className}`}
            title={`${badge.titleText} — ${getReferenceTooltip(suiteTag ?? "generated")}`}
          >
            {badge.text}
          </span>
        )}
      </div>
    );
  };

  const renderDeltaPrevCell = (item: JobListItem) => {
    const prevCost = prevCostByJobId.get(item.id);
    const deltaPrev =
      item.bestCost !== null && prevCost !== undefined ? item.bestCost - prevCost : null;

    if (deltaPrev === null || deltaPrev === 0) {
      return <span className="font-mono-tabular text-xs text-[var(--text-tertiary)]">&mdash;</span>;
    }

    const unit = getObjectiveUnit(item.coordinateSource);
    const isBetter = deltaPrev < 0;
    return (
      <span
        title={`Cost change vs previous run (${formatObjective(prevCost, unit, "table")})`}
        className={`font-mono-tabular text-xs font-medium ${
          isBetter ? "text-[var(--success-soft-text)]" : "text-[var(--danger-soft-text)]"
        }`}
      >
        {formatObjective(deltaPrev, unit, "delta")}
      </span>
    );
  };

  const renderTableRow = (item: JobListItem, indented = false) => {
    const checked = selectedIds.includes(item.id);
    const disableCheckbox = !checked && selectedIds.length >= 4;
    const isBusy = busyJobId === item.id;
    const { shortName, suiteTag } = parseInstanceDisplay(item);
    const created = formatCreatedAt(item.createdAt);
    const configBadges = formatHistoryConfigBadges(item.config);

    return (
      <tr
        key={item.id}
        className={`group h-11 transition-colors hover:bg-[var(--bg-hover)] ${
          checked ? "bg-[var(--accent-soft-bg)]" : ""
        }`}
      >
        <td className="w-10 px-2 py-2.5 text-center">
          <div className="flex items-center justify-center">
            <Checkbox
              checked={checked}
              disabled={disableCheckbox}
              ariaLabel={`Select ${shortName} for comparison`}
              title={disableCheckbox ? "Compare up to 4 runs" : "Select run for comparison"}
              onChange={() => toggleSelect(item.id)}
            />
          </div>
        </td>
        <td className={`max-w-0 px-2.5 py-2.5 ${indented ? "pl-7" : ""}`}>
          <div
            className="font-mono-tabular truncate font-medium text-[var(--text-primary)]"
            title={item.instanceLabel}
          >
            {shortName}
          </div>
          {suiteTag && <div className="truncate text-xs text-[var(--text-secondary)]">{suiteTag}</div>}
        </td>
        <td className="font-mono-tabular whitespace-nowrap px-2 py-2.5 text-right text-[var(--text-secondary)]">
          {item.n}
        </td>
        <td className="whitespace-nowrap px-2 py-2.5 font-medium text-[var(--text-secondary)]">
          {formatSolverLabel(item.solver)}
        </td>
        <td className="whitespace-nowrap px-2 py-2.5">{renderStatusDot(item.status)}</td>
        <td className="whitespace-nowrap px-2 py-2.5 text-right">{renderCostCell(item)}</td>
        <td className="whitespace-nowrap px-2 py-2.5 text-right">{renderDeltaPrevCell(item)}</td>
        <td className="font-mono-tabular whitespace-nowrap px-2 py-2.5 text-right text-[var(--text-secondary)]">
          {formatMs(item.totalMs)}
        </td>
        <td className="font-mono-tabular whitespace-nowrap px-2 py-2.5 text-right text-xs text-[var(--text-secondary)]">
          <div>
            #{item.seed} · {item.timeLimitSec}s
          </div>
          {configBadges.length > 0 && (
            <div
              className="mt-1 flex items-center justify-end gap-1"
              title={configBadges.map((b) => b.full).join(" • ")}
            >
              {configBadges.slice(0, 1).map((b) => (
                <span
                  key={b.key}
                  className="whitespace-nowrap rounded bg-[var(--neutral-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]"
                >
                  {b.label}
                </span>
              ))}
              {configBadges.length > 1 && (
                <span className="whitespace-nowrap rounded bg-[var(--neutral-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                  +{configBadges.length - 1}
                </span>
              )}
            </div>
          )}
        </td>
        <td className="whitespace-nowrap px-2 py-2.5 text-xs text-[var(--text-secondary)]">
          <span title={created.full}>{created.label}</span>
        </td>
        <td className="whitespace-nowrap px-2 py-2.5 text-right">
          <div className="inline-flex items-center justify-end gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleOpenInStudio(item.id)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] group-hover:border-[var(--border-accent)] group-hover:bg-[var(--accent-soft-bg)] group-hover:text-[var(--accent-soft-text)] disabled:opacity-50"
            >
              {isBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ExternalLink className="h-3 w-3" />
              )}
              <span>Open</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleRerunConfig(item.id)}
              aria-label="Re-run with this config"
              title="Re-run with this config"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isBusy || deletingJobId === item.id}
              onClick={() => void handleDeleteJob(item)}
              onBlur={() => {
                if (confirmDeleteId === item.id) setConfirmDeleteId(null);
              }}
              aria-label={
                confirmDeleteId === item.id
                  ? `Confirm delete ${shortName}`
                  : `Delete ${shortName}`
              }
              title={
                confirmDeleteId === item.id
                  ? "Click again to permanently delete"
                  : "Delete run"
              }
              className={`inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                confirmDeleteId === item.id
                  ? "border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                  : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--danger-soft-bg)] hover:text-[var(--danger-soft-text)]"
              }`}
            >
              {deletingJobId === item.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              {confirmDeleteId === item.id && <span>Confirm</span>}
            </button>
          </div>
        </td>
      </tr>
    );
  };

  const canPrev = offset > 0;
  const canNext = offset + pageSize < total;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + items.length, total);
  const canCompare = selectedIds.length >= 2 && selectedIds.length <= 4;

  const toolbarRow = (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <SelectListbox
          value={statusFilter}
          options={STATUS_OPTIONS}
          onChange={handleStatusChange}
          ariaLabel="Filter runs by status"
          className="w-36"
        />

        {fullPage && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              type="text"
              data-shortcut-search="true"
              value={suiteFilter}
              onChange={(e) => {
                setSuiteFilter(e.target.value);
                setOffset(0);
              }}
              placeholder="Filter suite..."
              aria-label="Filter runs by suite"
              className="h-8 w-44 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}

        <div className="inline-flex h-8 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] select-none">
          <ToggleSwitch
            id={fullPage ? "runs-show-cancelled-full" : "runs-show-cancelled-compact"}
            checked={showCancelled}
            onChange={setShowCancelled}
            ariaLabel="Show cancelled runs"
          />
          <label
            htmlFor={fullPage ? "runs-show-cancelled-full" : "runs-show-cancelled-compact"}
            className="cursor-pointer hover:text-[var(--text-primary)]"
          >
            Show cancelled
            {hiddenCancelledCount > 0 && (
              <span className="font-mono-tabular ml-1 text-[var(--text-tertiary)]">
                ({hiddenCancelledCount})
              </span>
            )}
          </label>
        </div>

        {fullPage && (
          <button
            type="button"
            onClick={() => setGroupByInstance((v) => !v)}
            aria-pressed={groupByInstance}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              groupByInstance
                ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Group by instance</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void fetchRuns()}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            Clear ({selectedIds.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleCompareSelected()}
          disabled={!canCompare || comparingLoading}
          title={
            selectedIds.length < 2
              ? "Select 2 or more runs to compare"
              : `Compare ${pluralizeRuns(selectedIds.length)}`
          }
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
            canCompare
              ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)] hover:border-[var(--accent)]"
              : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] disabled:opacity-65"
          }`}
        >
          {comparingLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <GitCompare className="h-3.5 w-3.5" />
          )}
          <span>
            Compare selected{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
          </span>
        </button>
      </div>
    </div>
  );

  const errorBanner = error ? (
    <div className="flex items-center gap-2 rounded-lg border border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] px-3 py-2 text-xs text-[var(--status-violated)]">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{error}</span>
    </div>
  ) : null;

  const paginationFooter = (
    <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
      <span className="font-mono-tabular">
        {total === 0 ? "0 runs" : `${pageStart.toLocaleString()}–${pageEnd.toLocaleString()} of ${total.toLocaleString()}`}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!canPrev || loading}
          onClick={() => setOffset((prev) => Math.max(0, prev - pageSize))}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={!canNext || loading}
          onClick={() => setOffset((prev) => prev + pageSize)}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  if (fullPage) {
    return (
      <PageShell maxWidthClassName="max-w-[1520px]">
        <PageHeader
          title="History"
          description="Inspect past optimization runs, compare convergence curves, and replay saved configurations."
        />

        <div className="space-y-4">
          {toolbarRow}
          {errorBanner}

          {loading && items.length === 0 ? (
            <div className="flex h-44 items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-tertiary)] shadow-[var(--shadow-xs)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              Loading run history...
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-xs)]">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-tertiary)]">
                <Clock className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {items.length === 0 ? "No solver runs yet" : "No visible runs"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
                {items.length === 0
                  ? "Run a solve from the Workspace to record solutions, compare convergence curves, and inspect history."
                  : 'All runs on this page are cancelled. Enable "Show cancelled" above to view them.'}
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]">
              <div className="max-h-[68vh] overflow-auto">
                <table className="w-full min-w-[920px] border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                    <tr className="border-b border-[var(--border-subtle)] bg-transparent text-xs font-medium text-[var(--text-secondary)]">
                      <th
                        className="w-10 px-2 py-2.5 text-center font-medium"
                        title="Select 2–4 runs to compare"
                      >
                        <GitCompare
                          className="mx-auto h-3.5 w-3.5 text-[var(--text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="sr-only">Compare</span>
                      </th>
                      <th className="w-full whitespace-nowrap px-2.5 py-2.5 font-medium">
                        Instance
                      </th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right font-medium">N</th>
                      <th className="whitespace-nowrap px-2 py-2.5 font-medium">Solver</th>
                      <th className="whitespace-nowrap px-2 py-2.5 font-medium">Status</th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right font-medium">
                        Best Cost
                      </th>
                      <th
                        className="whitespace-nowrap px-2 py-2.5 text-right font-medium"
                        title="Cost change compared to the previous run on the same instance"
                      >
                        Δ vs prev
                      </th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right font-medium">
                        Runtime
                      </th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right font-medium">
                        Config
                      </th>
                      <th className="whitespace-nowrap px-2 py-2.5 font-medium">Created</th>
                      <th className="whitespace-nowrap px-2 py-2.5 text-right font-medium">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)] text-[13px]">
                    {groupByInstance
                      ? groupedRuns.map((group) => {
                          const isExpanded = expandedGroups[group.groupKey] ?? false;
                          const groupGap = formatReferenceGap(
                            group.bestCost,
                            group.refCost,
                            group.suiteTag ?? "generated",
                          );
                          const groupBadge = getGapBadge(groupGap);
                          const groupCreated = formatCreatedAt(group.latestCreatedAt);
                          const groupUnit = getObjectiveUnit(group.runs[0]?.coordinateSource);
                          return (
                            <React.Fragment key={group.groupKey}>
                              <tr
                                onClick={() => toggleGroup(group.groupKey)}
                                className="h-11 cursor-pointer bg-[var(--bg-subtle)] transition-colors hover:bg-[var(--bg-hover)]"
                              >
                                <td className="w-10 px-2 py-2.5 text-center text-[var(--text-tertiary)]">
                                  {isExpanded ? (
                                    <ChevronDown className="mx-auto h-4 w-4" />
                                  ) : (
                                    <ChevronRight className="mx-auto h-4 w-4" />
                                  )}
                                </td>
                                <td className="max-w-0 px-2.5 py-2.5">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className="font-mono-tabular truncate font-medium text-[var(--text-primary)]"
                                      title={group.shortName}
                                    >
                                      {group.shortName}
                                    </span>
                                    <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--neutral-soft-bg)] px-2 py-0.5 text-xs text-[var(--neutral-soft-text)]">
                                      {pluralizeRuns(group.runs.length)}
                                    </span>
                                  </div>
                                  {group.suiteTag && (
                                    <div className="truncate text-xs text-[var(--text-secondary)]">
                                      {group.suiteTag}
                                    </div>
                                  )}
                                </td>
                                <td className="font-mono-tabular whitespace-nowrap px-2 py-2.5 text-right text-[var(--text-secondary)]">
                                  {group.n}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-[var(--text-tertiary)]">
                                  &mdash;
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-xs text-[var(--text-secondary)]">
                                  Best of {group.runs.length}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-right">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                                      {formatObjective(group.bestCost, groupUnit, "table")}
                                    </span>
                                    {groupBadge && (
                                      <span
                                        className={`font-mono-tabular rounded-full px-1.5 py-0.5 text-xs font-medium ${groupBadge.className}`}
                                        title={groupBadge.titleText}
                                      >
                                        {groupBadge.text}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="font-mono-tabular whitespace-nowrap px-2 py-2.5 text-right text-xs text-[var(--text-tertiary)]">
                                  &mdash;
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-right text-[var(--text-tertiary)]">
                                  &mdash;
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-right text-[var(--text-tertiary)]">
                                  &mdash;
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-xs text-[var(--text-secondary)]">
                                  <span title={groupCreated.full}>{groupCreated.label}</span>
                                </td>
                                <td className="whitespace-nowrap px-2 py-2.5 text-right text-xs text-[var(--text-secondary)]">
                                  {isExpanded ? "Hide" : "Expand"}
                                </td>
                              </tr>
                              {isExpanded && group.runs.map((run) => renderTableRow(run, true))}
                            </React.Fragment>
                          );
                        })
                      : visibleItems.map((item) => renderTableRow(item, false))}
                  </tbody>
                </table>
              </div>

              {paginationFooter}
            </div>
          )}
        </div>

        {/* Multi-Run Comparison Modal */}
        {comparedJobs && (
          <MultiRunCompareView jobs={comparedJobs} onClose={() => setComparedJobs(null)} />
        )}
      </PageShell>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2.5 bg-[var(--bg-app)]">
      {toolbarRow}
      {errorBanner}

      {/* Runs List (Compact Mode) */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-12">
        {loading && items.length === 0 ? (
          <div className="flex h-44 items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-tertiary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            Loading run history...
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-tertiary)]">
              <Clock className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {items.length === 0 ? "No solver runs yet" : "No visible runs"}
            </p>
            <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
              {items.length === 0
                ? "Run a solve from the Workspace to record solutions, compare convergence curves, and inspect history."
                : 'All runs on this page are cancelled. Enable "Show cancelled" above to view them.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleItems.map((item) => {
              const checked = selectedIds.includes(item.id);
              const disableCheckbox = !checked && selectedIds.length >= 4;
              const isBusy = busyJobId === item.id;
              const { shortName, suiteTag } = parseInstanceDisplay(item);
              const refCost = lookupRefCost(item);
              const gap = formatReferenceGap(item.bestCost, refCost, suiteTag ?? "generated");
              const badge = getGapBadge(gap);
              const created = formatCreatedAt(item.createdAt);

              return (
                <div
                  key={item.id}
                  className={`group rounded-xl border bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-xs)] transition-colors ${
                    checked
                      ? "border-[var(--border-accent)]"
                      : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      onClick={() => {
                        if (!disableCheckbox) toggleSelect(item.id);
                      }}
                      className="flex min-w-0 cursor-pointer items-start gap-2"
                      title={disableCheckbox ? "Compare up to 4 runs" : undefined}
                    >
                      <div className="mt-0.5">
                        <Checkbox
                          checked={checked}
                          disabled={disableCheckbox}
                          ariaLabel={`Select ${shortName} for comparison`}
                          title={
                            disableCheckbox ? "Compare up to 4 runs" : "Select run for comparison"
                          }
                          onChange={() => toggleSelect(item.id)}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="font-mono-tabular truncate text-xs font-semibold text-[var(--text-primary)]">
                          {shortName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tabular text-xs text-[var(--text-tertiary)]">
                          {suiteTag && <span>{suiteTag}</span>}
                          <span>N={item.n}</span>
                          <span>{formatSolverLabel(item.solver)}</span>
                          <span>
                            #{item.seed} · {item.timeLimitSec}s
                          </span>
                        </div>
                        {formatHistoryConfigBadges(item.config).length > 0 && (
                          <div
                            className="mt-1 flex flex-wrap gap-1"
                            title={formatHistoryConfigBadges(item.config)
                              .map((b) => b.full)
                              .join(" • ")}
                          >
                            {formatHistoryConfigBadges(item.config)
                              .slice(0, 2)
                              .map((b) => (
                                <span
                                  key={b.key}
                                  className="font-mono-tabular rounded bg-[var(--neutral-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]"
                                >
                                  {b.label}
                                </span>
                              ))}
                            {formatHistoryConfigBadges(item.config).length > 2 && (
                              <span className="font-mono-tabular rounded bg-[var(--neutral-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                                +{formatHistoryConfigBadges(item.config).length - 2}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0">{renderStatusDot(item.status)}</div>
                  </div>

                  <div className="mt-2 flex items-center justify-between border-t border-[var(--border-row)] pt-2 font-mono-tabular text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {formatObjective(item.bestCost, getObjectiveUnit(item.coordinateSource), "table")}
                      </span>
                      {badge && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-xs font-medium ${badge.className}`}
                        >
                          {badge.text}
                        </span>
                      )}
                      <span className="text-[var(--text-tertiary)]">{formatMs(item.totalMs)}</span>
                    </div>
                    <span className="text-xs text-[var(--text-tertiary)]" title={created.full}>
                      {created.label}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenInStudio(item.id)}
                      className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3 w-3" />
                      )}
                      <span>Open</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRerunConfig(item.id)}
                      aria-label="Re-run with this config"
                      title="Re-run with this config"
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-strong)] bg-transparent text-[var(--text-secondary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || deletingJobId === item.id}
                      onClick={() => void handleDeleteJob(item)}
                      onBlur={() => {
                        if (confirmDeleteId === item.id) setConfirmDeleteId(null);
                      }}
                      aria-label={
                        confirmDeleteId === item.id
                          ? `Confirm delete ${shortName}`
                          : `Delete ${shortName}`
                      }
                      title={
                        confirmDeleteId === item.id
                          ? "Click again to permanently delete"
                          : "Delete run"
                      }
                      className={`inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                        confirmDeleteId === item.id
                          ? "border-[var(--border-accent)] bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                          : "border-[var(--border-strong)] bg-transparent text-[var(--text-secondary)] hover:border-[var(--border-accent)] hover:bg-[var(--danger-soft-bg)] hover:text-[var(--danger-soft-text)]"
                      }`}
                    >
                      {deletingJobId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      {confirmDeleteId === item.id && <span>Confirm</span>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination Footer (Compact Mode) */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {paginationFooter}
      </div>

      {/* Multi-Run Comparison Modal */}
      {comparedJobs && (
        <MultiRunCompareView jobs={comparedJobs} onClose={() => setComparedJobs(null)} />
      )}
    </div>
  );
}
