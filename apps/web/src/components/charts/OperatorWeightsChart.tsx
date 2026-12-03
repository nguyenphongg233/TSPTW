"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Info,
  Layers,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import type { OperatorStat, TelemetryEvent } from "@tsptw/shared";
import { useWorkbenchStore } from "@/store/workbench-store";

type OperatorFilter = "destroy" | "repair" | "all";
type SortColumn = "name" | "uses" | "bestFound" | "finalWeight" | "totalScore";
type SortDirection = "asc" | "desc";

const MAX_TELEMETRY_POINTS = 1000;

const DEFAULT_DESTROY_OPS = ["Random", "Segment", "Related", "Elite Edge"] as const;
const DEFAULT_REPAIR_OPS = ["Greedy", "Two Regret", "Three Regret"] as const;

const DESTROY_PALETTE_DARK = ["#38BDF8", "#F59E0B", "#A855F7", "#FB7185"] as const;
const DESTROY_PALETTE_LIGHT = ["#0284C7", "#D97706", "#7C3AED", "#E11D48"] as const;

const REPAIR_PALETTE_DARK = ["#10B981", "#22D3EE", "#F97316"] as const;
const REPAIR_PALETTE_LIGHT = ["#059669", "#0891B2", "#EA580C"] as const;

interface OperatorRow {
  id: string;
  rawName: string;
  label: string;
  kind: "destroy" | "repair";
  color: string;
  uses: number;
  bestFound: number;
  finalWeight: number;
  totalScore: number;
  hasLiveUses: boolean;
}

function normalizeOpKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function formatOpName(raw: string): string {
  const key = normalizeOpKey(raw);
  if (key === "random" || key === "randomremoval") return "Random";
  if (key === "segment" || key === "segmentremoval" || key === "shawsegment") return "Segment";
  if (key === "related" || key === "relatedremoval" || key === "shaw" || key === "shawremoval") {
    return "Related";
  }
  if (key === "eliteedge" || key === "eliteedgeremoval" || key === "history" || key === "historyremoval") {
    return "Elite Edge";
  }
  if (key === "greedy" || key === "greedyinsertion") return "Greedy";
  if (key === "tworegret" || key === "regret2" || key === "2regret" || key === "regret2insertion") {
    return "Two Regret";
  }
  if (key === "threeregret" || key === "regret3" || key === "3regret" || key === "regret3insertion") {
    return "Three Regret";
  }
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function decimateTelemetry(items: readonly TelemetryEvent[], maxPoints: number): TelemetryEvent[] {
  if (items.length <= maxPoints) return items.slice();
  const stride = items.length / maxPoints;
  const out: TelemetryEvent[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.min(items.length - 1, Math.floor(i * stride));
    out.push(items[idx]);
  }
  if (out[out.length - 1] !== items[items.length - 1]) {
    out[out.length - 1] = items[items.length - 1];
  }
  return out;
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatInt(val: number): string {
  if (!Number.isFinite(val)) return "0";
  return Math.round(val).toLocaleString();
}

export function OperatorWeightsChart() {
  const initEvent = useWorkbenchStore((s) => s.initEvent);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const config = useWorkbenchStore((s) => s.config);
  const theme = useWorkbenchStore((s) => s.theme);

  const [filter, setFilter] = useState<OperatorFilter>("all");
  const [sortCol, setSortCol] = useState<SortColumn>("bestFound");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);

  const isHeuristicOnly =
    initEvent?.solver === "heuristic" ||
    (!initEvent && telemetry.length === 0 && !summary && config.solver === "heuristic");

  const hasAlnsData =
    !isHeuristicOnly &&
    (initEvent?.solver === "alns" || telemetry.length > 0 || summary !== null);

  const adaptiveWeightsDisabled = Boolean(initEvent && !initEvent.config.useAdaptiveWeights);

  const destroyOpNames = useMemo(() => {
    if (initEvent?.destroyOperators && initEvent.destroyOperators.length > 0) {
      return initEvent.destroyOperators;
    }
    if (summary?.destroyStats && summary.destroyStats.length > 0) {
      return summary.destroyStats.map((s) => s.name);
    }
    return [...DEFAULT_DESTROY_OPS];
  }, [initEvent, summary]);

  const repairOpNames = useMemo(() => {
    if (initEvent?.repairOperators && initEvent.repairOperators.length > 0) {
      return initEvent.repairOperators;
    }
    if (summary?.repairStats && summary.repairStats.length > 0) {
      return summary.repairStats.map((s) => s.name);
    }
    return [...DEFAULT_REPAIR_OPS];
  }, [initEvent, summary]);

  const latestTelemetry = telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;

  const stripMetrics = useMemo(() => {
    const vndEnabled = initEvent ? initEvent.config.useLocalSearch : config.useLocalSearch;
    const vndCount = snapshots.filter(
      (s) =>
        s.source === "initial_heuristic_vnd" ||
        (vndEnabled &&
          (s.source === "alns_destroy_repair" ||
            s.source === "alns_tw_px" ||
            s.source === "tw_px_restart")),
    ).length;

    const twpxAttempts = latestTelemetry?.twpxStats.attempts ?? 0;
    const twpxSnapshotWins = snapshots.filter(
      (s) => s.source === "alns_tw_px" || s.source === "tw_px_restart",
    ).length;
    const twpxImprovements = Math.max(
      latestTelemetry?.twpxStats.improvements ?? 0,
      twpxSnapshotWins,
    );

    const restarts =
      summary?.restarts ??
      snapshots.filter(
        (s) => s.source === "perturbation_restart" || s.source === "tw_px_restart",
      ).length;
    const eliteRestarts =
      summary?.eliteRestarts ??
      snapshots.filter((s) => s.source === "tw_px_restart").length;

    const elitePoolEnabled = initEvent ? initEvent.config.useElitePool : config.useElitePool;
    const elitePoolSize = summary?.elitePoolSize ?? latestTelemetry?.elitePoolSize ?? 0;

    return {
      vndEnabled,
      vndCount,
      twpxAttempts,
      twpxImprovements,
      restarts,
      eliteRestarts,
      elitePoolEnabled,
      elitePoolSize,
    };
  }, [initEvent, config, snapshots, latestTelemetry, summary]);

  const decimatedPoints = useMemo(
    () => decimateTelemetry(telemetry, MAX_TELEMETRY_POINTS),
    [telemetry],
  );

  const operatorRows = useMemo((): OperatorRow[] => {
    const isDark = theme === "dark";
    const destroyColors = isDark ? DESTROY_PALETTE_DARK : DESTROY_PALETTE_LIGHT;
    const repairColors = isDark ? REPAIR_PALETTE_DARK : REPAIR_PALETTE_LIGHT;

    const snapshotDestroyWins = new Map<string, number>();
    const snapshotRepairWins = new Map<string, number>();
    for (const snap of snapshots) {
      if (snap.destroyOp) {
        const key = normalizeOpKey(snap.destroyOp);
        snapshotDestroyWins.set(key, (snapshotDestroyWins.get(key) ?? 0) + 1);
      }
      if (snap.repairOp) {
        const key = normalizeOpKey(snap.repairOp);
        snapshotRepairWins.set(key, (snapshotRepairWins.get(key) ?? 0) + 1);
      }
    }

    const summaryDestroyMap = new Map<string, OperatorStat>();
    for (const stat of summary?.destroyStats ?? []) {
      summaryDestroyMap.set(normalizeOpKey(stat.name), stat);
    }
    const summaryRepairMap = new Map<string, OperatorStat>();
    for (const stat of summary?.repairStats ?? []) {
      summaryRepairMap.set(normalizeOpKey(stat.name), stat);
    }

    const rows: OperatorRow[] = [];

    destroyOpNames.forEach((rawName, idx) => {
      const key = normalizeOpKey(rawName);
      const stat = summaryDestroyMap.get(key);
      const liveWeight = latestTelemetry?.destroyWeights[idx] ?? 1;
      const liveBest = snapshotDestroyWins.get(key) ?? 0;

      rows.push({
        id: `destroy-${idx}-${key}`,
        rawName,
        label: formatOpName(rawName),
        kind: "destroy",
        color: destroyColors[idx % destroyColors.length],
        uses: stat ? stat.uses : 0,
        bestFound: stat ? stat.bestFound : liveBest,
        finalWeight: stat ? stat.finalWeight : liveWeight,
        totalScore: stat ? stat.totalScore : 0,
        hasLiveUses: Boolean(stat),
      });
    });

    repairOpNames.forEach((rawName, idx) => {
      const key = normalizeOpKey(rawName);
      const stat = summaryRepairMap.get(key);
      const liveWeight = latestTelemetry?.repairWeights[idx] ?? 1;
      const liveBest = snapshotRepairWins.get(key) ?? 0;

      rows.push({
        id: `repair-${idx}-${key}`,
        rawName,
        label: formatOpName(rawName),
        kind: "repair",
        color: repairColors[idx % repairColors.length],
        uses: stat ? stat.uses : 0,
        bestFound: stat ? stat.bestFound : liveBest,
        finalWeight: stat ? stat.finalWeight : liveWeight,
        totalScore: stat ? stat.totalScore : 0,
        hasLiveUses: Boolean(stat),
      });
    });

    return rows;
  }, [theme, destroyOpNames, repairOpNames, snapshots, summary, latestTelemetry]);

  const sortedRows = useMemo(() => {
    const list = operatorRows.slice();
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case "name":
          cmp = a.label.localeCompare(b.label);
          break;
        case "uses":
          cmp = a.uses - b.uses;
          break;
        case "bestFound":
          cmp = a.bestFound - b.bestFound;
          break;
        case "finalWeight":
          cmp = a.finalWeight - b.finalWeight;
          break;
        case "totalScore":
          cmp = a.totalScore - b.totalScore;
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [operatorRows, sortCol, sortDir]);

  const maxBestFound = useMemo(
    () => Math.max(1, ...operatorRows.map((r) => r.bestFound)),
    [operatorRows],
  );
  const maxUses = useMemo(
    () => Math.max(1, ...operatorRows.map((r) => r.uses)),
    [operatorRows],
  );

  const handleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortCol(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  };

  const hasChartTelemetry = hasAlnsData && decimatedPoints.length > 0;

  useEffect(() => {
    if (!hasChartTelemetry || !chartContainerRef.current) {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.dispose();
        chartInstanceRef.current = null;
      }
      return;
    }

    const container = chartContainerRef.current;
    let chart = chartInstanceRef.current;
    if (!chart) {
      chart = echarts.init(container, undefined, { renderer: "canvas" });
      chartInstanceRef.current = chart;
    }

    const observer = new ResizeObserver(() => {
      chart?.resize();
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
    };
  }, [hasChartTelemetry]);

  useEffect(() => {
    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.dispose();
        chartInstanceRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart || !hasChartTelemetry) return;

    const isDark = theme === "dark";
    const textMuted = isDark ? "#A8A29E" : "#57534E";
    const textPrimary = isDark ? "#FAFAF9" : "#1C1917";
    const gridColor = isDark ? "rgba(168, 162, 158, 0.12)" : "rgba(28, 25, 23, 0.08)";
    const axisColor = isDark ? "#44403C" : "#D6D3D1";
    const tooltipBg = isDark ? "rgba(25, 24, 23, 0.96)" : "rgba(255, 255, 255, 0.96)";
    const tooltipBorder = isDark ? "#44403C" : "#D6D3D1";
    const destroyColors = isDark ? DESTROY_PALETTE_DARK : DESTROY_PALETTE_LIGHT;
    const repairColors = isDark ? REPAIR_PALETTE_DARK : REPAIR_PALETTE_LIGHT;

    const series: echarts.SeriesOption[] = [];

    if (filter === "destroy" || filter === "all") {
      destroyOpNames.forEach((rawName, idx) => {
        const color = destroyColors[idx % destroyColors.length];
        series.push({
          name: formatOpName(rawName),
          type: "line",
          showSymbol: false,
          smooth: false,
          lineStyle: { width: 1.8, color },
          itemStyle: { color },
          data: decimatedPoints
            .filter((pt) => idx < pt.destroyWeights.length)
            .map((pt) => [pt.elapsedMs, pt.destroyWeights[idx]]),
          animation: false,
        });
      });
    }

    if (filter === "repair" || filter === "all") {
      repairOpNames.forEach((rawName, idx) => {
        const color = repairColors[idx % repairColors.length];
        series.push({
          name: formatOpName(rawName),
          type: "line",
          showSymbol: false,
          smooth: false,
          lineStyle: {
            width: 1.8,
            type: filter === "all" ? "dashed" : "solid",
            color,
          },
          itemStyle: { color },
          data: decimatedPoints
            .filter((pt) => idx < pt.repairWeights.length)
            .map((pt) => [pt.elapsedMs, pt.repairWeights[idx]]),
          animation: false,
        });
      });
    }

    const option: echarts.EChartsOption = {
      backgroundColor: "transparent",
      animation: false,
      grid: {
        top: 12,
        left: 38,
        right: 12,
        bottom: 26,
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        textStyle: {
          color: textPrimary,
          fontSize: 11,
          fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          if (list.length === 0) return "";
          const first = list[0] as { value?: [number, number] };
          const ms = Array.isArray(first.value) ? first.value[0] : 0;
          const lines = [
            `<div style="font-variant-numeric:tabular-nums;line-height:1.45;">`,
            `<div style="color:${textMuted};margin-bottom:2px;">t = ${formatMs(ms)}</div>`,
          ];
          for (const item of list) {
            const p = item as {
              marker?: string;
              seriesName?: string;
              value?: [number, number];
            };
            const val = Array.isArray(p.value) ? p.value[1] : 0;
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;"><span>${p.marker ?? ""}${p.seriesName ?? ""}</span><b>${val.toFixed(3)}</b></div>`,
            );
          }
          lines.push(`</div>`);
          return lines.join("");
        },
      },
      xAxis: {
        type: "value",
        axisLine: { lineStyle: { color: axisColor } },
        axisTick: { lineStyle: { color: axisColor } },
        axisLabel: {
          color: textMuted,
          fontSize: 11,
          fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
          formatter: (val: number) =>
            val >= 1000 ? `${(val / 1000).toFixed(1)}s` : `${Math.round(val)}ms`,
        },
        splitLine: { lineStyle: { color: gridColor } },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: textMuted,
          fontSize: 11,
          fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
          formatter: (val: number) => val.toFixed(1),
        },
        splitLine: { lineStyle: { color: gridColor } },
      },
      series,
    };

    chart.setOption(option, true);
  }, [hasChartTelemetry, theme, filter, destroyOpNames, repairOpNames, decimatedPoints]);

  if (isHeuristicOnly) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-5 py-10 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
          <SlidersHorizontal className="h-5 w-5" />
        </div>
        <p className="text-xs font-medium text-[var(--text-primary)]">
          Operator telemetry is available for ALNS runs
        </p>
        <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed text-[var(--text-muted)]">
          Switch the solver mode to ALNS to inspect adaptive destroy/repair weights, TW-PX intensification, and operator scorecards.
        </p>
      </div>
    );
  }

  if (!hasAlnsData) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-5 py-10 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
          <SlidersHorizontal className="h-5 w-5" />
        </div>
        <p className="text-xs font-medium text-[var(--text-primary)]">
          No operator telemetry yet
        </p>
        <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed text-[var(--text-muted)]">
          Start an ALNS solve to track live adaptive weights, elite pool restarts, and operator contributions.
        </p>
      </div>
    );
  }

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="h-2.5 w-2.5 opacity-40" />;
    }
    return sortDir === "desc" ? (
      <ArrowDown className="h-2.5 w-2.5 text-[var(--accent-brand)]" />
    ) : (
      <ArrowUp className="h-2.5 w-2.5 text-[var(--accent-brand)]" />
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      {/* Adaptive weights disabled inline note */}
      {adaptiveWeightsDisabled && (
        <div className="flex items-center gap-1.5 border-b border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] px-2.5 py-1.5 text-xs text-[var(--status-tight)]">
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>Adaptive weights disabled — uniform weights active</span>
        </div>
      )}

      {/* Intensification & ElitePool Summary Strip */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-[var(--border-subtle)] p-2.5">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <Zap className="h-3 w-3 text-[var(--diff-added)]" />
            <span>4-VND</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
            {stripMetrics.vndEnabled ? `${formatInt(stripMetrics.vndCount)} wins` : "Off"}
          </div>
        </div>

        <div className="rounded-md border border-violet-600/35 bg-violet-50 px-2 py-1.5 [data-theme=dark]_&:border-violet-400/35 [data-theme=dark]_&:bg-violet-950/50">
          <div className="flex items-center gap-1 text-xs text-violet-800 [data-theme=dark]_&:text-violet-300">
            <Sparkles className="h-3 w-3" />
            <span>TW-PX</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-violet-900 [data-theme=dark]_&:text-violet-200">
            {formatInt(stripMetrics.twpxImprovements)} / {formatInt(stripMetrics.twpxAttempts)}
          </div>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <RefreshCw className="h-3 w-3 text-[var(--status-tight)]" />
            <span>Restarts</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
            {formatInt(stripMetrics.eliteRestarts)} / {formatInt(stripMetrics.restarts)}
            <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">elite</span>
          </div>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <Layers className="h-3 w-3 text-[var(--status-feasible)]" />
            <span>Elite Pool</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
            {stripMetrics.elitePoolEnabled ? formatInt(stripMetrics.elitePoolSize) : "Off"}
          </div>
        </div>
      </div>

      {/* Adaptive Weight Time-Series Section */}
      <div className="border-b border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Weight Evolution
          </span>
          <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
            {(
              [
                { id: "destroy", label: `Destroy (${destroyOpNames.length})` },
                { id: "repair", label: `Repair (${repairOpNames.length})` },
                { id: "all", label: `All (${destroyOpNames.length + repairOpNames.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                  filter === opt.id
                    ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {hasChartTelemetry ? (
          <div className="h-[185px] w-full px-1 pb-1">
            <div ref={chartContainerRef} className="h-full w-full" />
          </div>
        ) : (
          <div className="flex h-[120px] items-center justify-center px-3 text-center text-xs text-[var(--text-muted)]">
            Waiting for telemetry ticks...
          </div>
        )}

        {/* Compact color legend */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-[var(--bg-elevated)]/50 px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
          {operatorRows
            .filter((row) => filter === "all" || row.kind === filter)
            .map((row) => (
              <span key={row.id} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span>{row.label}</span>
              </span>
            ))}
        </div>
      </div>

      {/* Contribution Bars + Sortable Scorecard */}
      <div className="flex flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-2.5 py-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Operator Scorecard
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            {summary ? "Final" : "Live est."}
          </span>
        </div>

        {/* Compact Horizontal Contribution Indicators */}
        <div className="space-y-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
          {operatorRows.map((row) => {
            const bestPct = Math.min(100, (row.bestFound / maxBestFound) * 100);
            const usesPct = Math.min(100, (row.uses / maxUses) * 100);
            const isDisabled = summary !== null && row.uses === 0;

            return (
              <div key={`bar-${row.id}`} className="space-y-0.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 truncate text-[var(--text-primary)]">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="truncate font-medium">{row.label}</span>
                    <span className="text-[11px] uppercase text-[var(--text-muted)]">
                      {row.kind === "destroy" ? "D" : "R"}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono-tabular text-[var(--text-muted)]">
                    {isDisabled
                      ? "Disabled"
                      : `${formatInt(row.bestFound)} best · ${formatInt(row.uses)} uses`}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${isDisabled ? 0 : bestPct}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full rounded-full opacity-55 transition-all"
                      style={{
                        width: `${isDisabled ? 0 : usesPct}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Sortable Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-xs font-medium text-[var(--text-muted)]">
                <th className="px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => handleSort("name")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                  >
                    Operator {renderSortIcon("name")}
                  </button>
                </th>
                <th className="px-1.5 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("uses")}
                    className="inline-flex items-center justify-end gap-0.5 hover:text-[var(--text-primary)]"
                  >
                    Uses {renderSortIcon("uses")}
                  </button>
                </th>
                <th className="px-1.5 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("bestFound")}
                    className="inline-flex items-center justify-end gap-0.5 hover:text-[var(--text-primary)]"
                  >
                    Best {renderSortIcon("bestFound")}
                  </button>
                </th>
                <th className="px-1.5 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("finalWeight")}
                    className="inline-flex items-center justify-end gap-0.5 hover:text-[var(--text-primary)]"
                  >
                    Weight {renderSortIcon("finalWeight")}
                  </button>
                </th>
                <th className="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("totalScore")}
                    className="inline-flex items-center justify-end gap-0.5 hover:text-[var(--text-primary)]"
                  >
                    Score {renderSortIcon("totalScore")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]/60 font-mono-tabular">
              {sortedRows.map((row) => {
                const isDisabled = summary !== null && row.uses === 0;
                const avgScore = row.uses > 0 ? row.totalScore / row.uses : 0;

                return (
                  <tr
                    key={row.id}
                    className={`transition-colors hover:bg-[var(--bg-hover)]/40 ${
                      isDisabled ? "opacity-60" : ""
                    }`}
                  >
                    <td className="px-2 py-1.5 font-sans">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {row.label}
                        </span>
                        {isDisabled && (
                          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                            Disabled
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-1.5 py-1.5 text-right text-[var(--text-secondary)]">
                      {row.hasLiveUses ? formatInt(row.uses) : "—"}
                    </td>
                    <td className="px-1.5 py-1.5 text-right font-semibold text-[var(--text-primary)]">
                      {formatInt(row.bestFound)}
                    </td>
                    <td className="px-1.5 py-1.5 text-right text-[var(--text-secondary)]">
                      {row.finalWeight.toFixed(2)}
                    </td>
                    <td
                      className="px-2 py-1.5 text-right text-[var(--text-secondary)]"
                      title={
                        row.uses > 0
                          ? `Avg score/use: ${avgScore.toFixed(2)}`
                          : "No uses recorded"
                      }
                    >
                      {row.hasLiveUses ? formatInt(row.totalScore) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
