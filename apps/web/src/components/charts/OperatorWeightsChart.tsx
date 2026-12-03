"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Info,
  Layers,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";
import type { OperatorStat, TelemetryEvent } from "@tsptw/shared";
import { useWorkbenchStore } from "@/store/workbench-store";

type OperatorFilter = "destroy" | "repair" | "all";
type SortColumn = "name" | "kind" | "uses" | "bestFound" | "finalWeight" | "totalScore";
type SortDirection = "asc" | "desc";

const MAX_TELEMETRY_POINTS = 1000;
const MOVING_AVG_WINDOW = 5;
const SANS_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

const DEFAULT_DESTROY_OPS = ["Random", "Segment", "Related", "Elite Edge"] as const;
const DEFAULT_REPAIR_OPS = ["Greedy", "Two Regret", "Three Regret"] as const;

const OPERATOR_PALETTE = [
  "#10B981",
  "#3B82F6",
  "#F59E0B",
  "#8B5CF6",
  "#EC4899",
  "#14B8A6",
  "#F97316",
] as const;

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

function applyMovingAverage(
  points: readonly [number, number][],
  windowSize: number,
): [number, number][] {
  if (points.length <= 1 || windowSize <= 1) {
    return points.slice();
  }
  const smoothed: [number, number][] = [];
  let rollingSum = 0;
  for (let i = 0; i < points.length; i += 1) {
    rollingSum += points[i][1];
    if (i >= windowSize) {
      rollingSum -= points[i - windowSize][1];
    }
    const count = Math.min(i + 1, windowSize);
    smoothed.push([points[i][0], rollingSum / count]);
  }
  return smoothed;
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatInt(val: number): string {
  if (!Number.isFinite(val)) return "0";
  return Math.round(val).toLocaleString("en-US");
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${formatInt(count)} ${count === 1 ? singular : plural}`;
}

export function OperatorWeightsChart() {
  const initEvent = useWorkbenchStore((s) => s.initEvent);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const config = useWorkbenchStore((s) => s.config);
  const theme = useWorkbenchStore((s) => s.theme);
  const uiMode = useWorkbenchStore((s) => s.uiMode);

  const [filter, setFilter] = useState<OperatorFilter>("all");
  const [sortCol, setSortCol] = useState<SortColumn>("bestFound");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [pinnedSeries, setPinnedSeries] = useState<string | null>(null);
  const [hoveredSeries, setHoveredSeries] = useState<string | null>(null);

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

    const elitePoolEnabled = initEvent ? initEvent.config.useElitePool : config.useElitePool;
    const elitePoolSize = summary?.elitePoolSize ?? latestTelemetry?.elitePoolSize ?? 0;

    return {
      vndEnabled,
      vndCount,
      twpxAttempts,
      twpxImprovements,
      elitePoolEnabled,
      elitePoolSize,
    };
  }, [initEvent, config, snapshots, latestTelemetry, summary]);

  const decimatedPoints = useMemo(
    () => decimateTelemetry(telemetry, MAX_TELEMETRY_POINTS),
    [telemetry],
  );

  const operatorRows = useMemo((): OperatorRow[] => {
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
    let paletteIndex = 0;

    destroyOpNames.forEach((rawName, idx) => {
      const key = normalizeOpKey(rawName);
      const stat = summaryDestroyMap.get(key);
      const liveWeight = latestTelemetry?.destroyWeights[idx] ?? 1;
      const liveBest = snapshotDestroyWins.get(key) ?? 0;
      const color = OPERATOR_PALETTE[paletteIndex % OPERATOR_PALETTE.length];
      paletteIndex += 1;

      rows.push({
        id: `destroy-${idx}-${key}`,
        rawName,
        label: formatOpName(rawName),
        kind: "destroy",
        color,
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
      const color = OPERATOR_PALETTE[paletteIndex % OPERATOR_PALETTE.length];
      paletteIndex += 1;

      rows.push({
        id: `repair-${idx}-${key}`,
        rawName,
        label: formatOpName(rawName),
        kind: "repair",
        color,
        uses: stat ? stat.uses : 0,
        bestFound: stat ? stat.bestFound : liveBest,
        finalWeight: stat ? stat.finalWeight : liveWeight,
        totalScore: stat ? stat.totalScore : 0,
        hasLiveUses: Boolean(stat),
      });
    });

    return rows;
  }, [destroyOpNames, repairOpNames, snapshots, summary, latestTelemetry]);

  const topOperator = useMemo(() => {
    if (operatorRows.length === 0) return null;
    return operatorRows.reduce<OperatorRow>((best, row) => {
      if (row.bestFound !== best.bestFound) {
        return row.bestFound > best.bestFound ? row : best;
      }
      return row.finalWeight > best.finalWeight ? row : best;
    }, operatorRows[0]);
  }, [operatorRows]);

  const visibleLegendRows = useMemo(
    () => operatorRows.filter((row) => filter === "all" || row.kind === filter),
    [operatorRows, filter],
  );

  const top3VisibleLabels = useMemo(() => {
    const ranked = visibleLegendRows
      .slice()
      .sort((a, b) => b.finalWeight - a.finalWeight)
      .slice(0, 3);
    return new Set(ranked.map((r) => r.label));
  }, [visibleLegendRows]);

  const sortedRows = useMemo(() => {
    const list = operatorRows.slice();
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case "name":
          cmp = a.label.localeCompare(b.label);
          break;
        case "kind":
          cmp = a.kind.localeCompare(b.kind);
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

  const maxScore = useMemo(
    () => Math.max(1, ...operatorRows.map((r) => r.totalScore)),
    [operatorRows],
  );

  const handleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortCol(col);
      setSortDir(col === "name" || col === "kind" ? "asc" : "desc");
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
    const textSecondary = isDark ? "#94A3B8" : "#5B6B82";
    const textPrimary = isDark ? "#E2E8F0" : "#1E293B";
    const gridColor = "rgba(148,163,184,0.15)";
    const axisColor = isDark ? "rgba(255,255,255,0.14)" : "#CBD5E1";
    const tooltipBg = isDark ? "rgba(17, 24, 39, 0.96)" : "rgba(255, 255, 255, 0.96)";
    const tooltipBorder = isDark ? "rgba(255,255,255,0.14)" : "#CBD5E1";

    const activeFocus = hoveredSeries ?? pinnedSeries;

    const getOpacity = (label: string): number => {
      if (activeFocus !== null) {
        return label === activeFocus ? 1 : 0.18;
      }
      return top3VisibleLabels.has(label) ? 1 : 0.72;
    };

    const getLineWidth = (label: string): number => {
      if (activeFocus !== null) {
        return label === activeFocus ? 2.2 : 1.25;
      }
      return top3VisibleLabels.has(label) ? 2.0 : 1.35;
    };

    const series: echarts.SeriesOption[] = [];

    if (filter === "destroy" || filter === "all") {
      destroyOpNames.forEach((rawName, idx) => {
        const row = operatorRows.find((r) => r.kind === "destroy" && r.rawName === rawName);
        const label = row ? row.label : formatOpName(rawName);
        const color = row ? row.color : OPERATOR_PALETTE[idx % OPERATOR_PALETTE.length];
        const rawPoints: [number, number][] = decimatedPoints
          .filter((pt) => idx < pt.destroyWeights.length)
          .map((pt) => [pt.elapsedMs, pt.destroyWeights[idx]]);
        const smoothed = applyMovingAverage(rawPoints, MOVING_AVG_WINDOW);
        const opacity = getOpacity(label);
        const width = getLineWidth(label);

        series.push({
          name: label,
          type: "line",
          showSymbol: false,
          smooth: false,
          lineStyle: { width, color, opacity },
          itemStyle: { color, opacity },
          emphasis: {
            focus: "series",
            lineStyle: { width: 2.25, opacity: 1 },
          },
          blur: {
            lineStyle: { opacity: 0.15 },
          },
          data: smoothed,
          animation: false,
        });
      });
    }

    if (filter === "repair" || filter === "all") {
      repairOpNames.forEach((rawName, idx) => {
        const row = operatorRows.find((r) => r.kind === "repair" && r.rawName === rawName);
        const label = row ? row.label : formatOpName(rawName);
        const color =
          row ? row.color : OPERATOR_PALETTE[(destroyOpNames.length + idx) % OPERATOR_PALETTE.length];
        const rawPoints: [number, number][] = decimatedPoints
          .filter((pt) => idx < pt.repairWeights.length)
          .map((pt) => [pt.elapsedMs, pt.repairWeights[idx]]);
        const smoothed = applyMovingAverage(rawPoints, MOVING_AVG_WINDOW);
        const opacity = getOpacity(label);
        const width = getLineWidth(label);

        series.push({
          name: label,
          type: "line",
          showSymbol: false,
          smooth: false,
          lineStyle: {
            width,
            type: filter === "all" ? "dashed" : "solid",
            color,
            opacity,
          },
          itemStyle: { color, opacity },
          emphasis: {
            focus: "series",
            lineStyle: { width: 2.25, opacity: 1 },
          },
          blur: {
            lineStyle: { opacity: 0.15 },
          },
          data: smoothed,
          animation: false,
        });
      });
    }

    const option: echarts.EChartsOption = {
      backgroundColor: "transparent",
      animation: false,
      grid: {
        top: 12,
        left: 12,
        right: 12,
        bottom: 24,
        containLabel: true,
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        textStyle: {
          color: textPrimary,
          fontSize: 12,
          fontFamily: SANS_FONT,
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          if (list.length === 0) return "";
          const first = list[0] as { value?: [number, number] };
          const ms = Array.isArray(first.value) ? first.value[0] : 0;
          const lines = [
            `<div style="font-variant-numeric:tabular-nums;line-height:1.45;">`,
            `<div style="color:${textSecondary};margin-bottom:2px;">t = ${formatMs(ms)}</div>`,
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
          color: textSecondary,
          fontSize: 12,
          fontFamily: SANS_FONT,
          formatter: (val: number) =>
            val >= 1000 ? `${(val / 1000).toFixed(1)}s` : `${Math.round(val)}ms`,
        },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: textSecondary,
          fontSize: 12,
          fontFamily: SANS_FONT,
          formatter: (val: number) => val.toFixed(1),
        },
        splitLine: {
          show: true,
          lineStyle: { color: gridColor },
        },
      },
      series,
    };

    chart.setOption(option, true);
  }, [
    hasChartTelemetry,
    theme,
    filter,
    destroyOpNames,
    repairOpNames,
    operatorRows,
    decimatedPoints,
    top3VisibleLabels,
    pinnedSeries,
    hoveredSeries,
  ]);

  if (isHeuristicOnly) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 py-12 text-center shadow-[var(--shadow-xs)]">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
          <SlidersHorizontal className="h-5 w-5" />
        </div>
        <p className="text-[15px] font-semibold text-[var(--text-primary)]">
          {uiMode === "simple"
            ? "Strategy insights require Full Optimization"
            : "Operator telemetry is available for ALNS runs"}
        </p>
        <p className="mt-1 max-w-[300px] text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {uiMode === "simple"
            ? "Switch the solver mode from Fast Heuristic to Full Optimization to inspect which route-editing strategies found the best improvements."
            : "Switch the solver mode to ALNS to inspect adaptive destroy/repair weights, TW-PX intensification, and operator scorecards."}
        </p>
      </div>
    );
  }

  if (!hasAlnsData) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 py-12 text-center shadow-[var(--shadow-xs)]">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
          <SlidersHorizontal className="h-5 w-5" />
        </div>
        <p className="text-[15px] font-semibold text-[var(--text-primary)]">
          {uiMode === "simple" ? "No strategy insights yet" : "No operator telemetry yet"}
        </p>
        <p className="mt-1 max-w-[300px] text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {uiMode === "simple"
            ? "Run the solver to see which route-editing strategies discovered the biggest travel cost savings."
            : "Start an ALNS solve to track live adaptive weights, elite pool restarts, and operator contributions."}
        </p>
      </div>
    );
  }

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    }
    return sortDir === "desc" ? (
      <ArrowDown className="h-3 w-3 text-[var(--accent)]" />
    ) : (
      <ArrowUp className="h-3 w-3 text-[var(--accent)]" />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Adaptive weights disabled inline note */}
      {adaptiveWeightsDisabled && (
        <div className="flex items-center gap-2 rounded-lg bg-[var(--warning-soft-bg)] px-3 py-2 text-xs text-[var(--warning-soft-text)]">
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>
            {uiMode === "simple"
              ? "Auto-balancing disabled — all strategies weighted equally."
              : "Adaptive weights disabled — uniform weights active."}
          </span>
        </div>
      )}

      {/* Section 1: 4 Summary Tiles in one row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-xs)]">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Zap className="h-3.5 w-3.5 text-[var(--info-soft-text)]" />
            <span>{uiMode === "simple" ? "Local Polish" : "4-VND"}</span>
          </div>
          <div className="mt-1.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {stripMetrics.vndEnabled ? pluralize(stripMetrics.vndCount, "win", "wins") : "Off"}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-xs)]">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{uiMode === "simple" ? "Route Combine" : "TW-PX"}</span>
          </div>
          <div className="mt-1.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {formatInt(stripMetrics.twpxImprovements)} / {formatInt(stripMetrics.twpxAttempts)}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-xs)]">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Layers className="h-3.5 w-3.5 text-[var(--success-soft-text)]" />
            <span>{uiMode === "simple" ? "Saved Routes" : "Elite Pool"}</span>
          </div>
          <div className="mt-1.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {stripMetrics.elitePoolEnabled ? formatInt(stripMetrics.elitePoolSize) : "Off"}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-xs)]">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Trophy className="h-3.5 w-3.5 text-[var(--warning-soft-text)]" />
            <span>{uiMode === "simple" ? "Top Strategy" : "Top Operator"}</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5 truncate text-base font-semibold tabular-nums text-[var(--text-primary)]">
            <span className="truncate">{topOperator ? topOperator.label : "—"}</span>
            {topOperator && (
              <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)]">
                ({pluralize(topOperator.bestFound, "win", "wins")})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: Weight Evolution Card */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
              {uiMode === "simple" ? "Strategy Priority" : "Weight Evolution"}
            </h3>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              5-point moving average; top 3 by final weight highlighted. Click any legend item to
              focus.
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-xs">
            {(
              [
                {
                  id: "destroy",
                  label: `${uiMode === "simple" ? "Remove" : "Destroy"} (${destroyOpNames.length})`,
                },
                {
                  id: "repair",
                  label: `${uiMode === "simple" ? "Re-insert" : "Repair"} (${repairOpNames.length})`,
                },
                { id: "all", label: `All (${destroyOpNames.length + repairOpNames.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setFilter(opt.id);
                  setPinnedSeries(null);
                }}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  filter === opt.id
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {hasChartTelemetry ? (
          <div className="h-[240px] w-full">
            <div ref={chartContainerRef} className="h-full w-full" />
          </div>
        ) : (
          <div className="flex h-[240px] items-center justify-center text-center text-xs text-[var(--text-secondary)]">
            Waiting for telemetry ticks...
          </div>
        )}

        {/* Interactive Legend */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
          {visibleLegendRows.map((row) => {
            const isPinned = pinnedSeries === row.label;
            const isHighlighted =
              hoveredSeries !== null
                ? hoveredSeries === row.label
                : pinnedSeries !== null
                  ? isPinned
                  : top3VisibleLabels.has(row.label);

            return (
              <button
                key={row.id}
                type="button"
                onClick={() =>
                  setPinnedSeries((prev) => (prev === row.label ? null : row.label))
                }
                onMouseEnter={() => setHoveredSeries(row.label)}
                onMouseLeave={() => setHoveredSeries(null)}
                aria-pressed={isPinned}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-all ${
                  isPinned
                    ? "border-[var(--border-strong)] bg-[var(--bg-surface-muted)] font-medium text-[var(--text-primary)]"
                    : "border-transparent hover:bg-[var(--bg-hover)]"
                } ${isHighlighted ? "opacity-100 text-[var(--text-primary)]" : "opacity-45 text-[var(--text-secondary)]"}`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span>{row.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 3: ONE Merged Operators Table Card */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            {uiMode === "simple" ? "Strategy Scorecard" : "Operators"}
          </h3>
          <span className="text-xs text-[var(--text-secondary)]">
            {summary ? "Final" : "Live estimate"}
          </span>
        </div>

        <div className="max-h-[340px] overflow-auto pb-12">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-secondary)]">
              <tr>
                <th className="px-5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("name")}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--text-primary)]"
                  >
                    {uiMode === "simple" ? "Strategy" : "Operator"} {renderSortIcon("name")}
                  </button>
                </th>
                <th className="px-3 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("kind")}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--text-primary)]"
                  >
                    Type {renderSortIcon("kind")}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("uses")}
                    className="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                  >
                    Uses {renderSortIcon("uses")}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("bestFound")}
                    className="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                  >
                    Best {renderSortIcon("bestFound")}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("finalWeight")}
                    className="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                  >
                    Weight {renderSortIcon("finalWeight")}
                  </button>
                </th>
                <th className="px-5 py-2.5 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort("totalScore")}
                    className="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                  >
                    Score {renderSortIcon("totalScore")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-row)]">
              {sortedRows.map((row) => {
                const isDisabled = summary !== null && row.uses === 0;
                const avgScore = row.uses > 0 ? row.totalScore / row.uses : 0;
                const scorePct = isDisabled
                  ? 0
                  : Math.min(100, (row.totalScore / maxScore) * 100);

                return (
                  <tr
                    key={row.id}
                    onMouseEnter={() => setHoveredSeries(row.label)}
                    onMouseLeave={() => setHoveredSeries(null)}
                    className={`transition-colors hover:bg-[var(--bg-hover)] ${
                      isDisabled ? "opacity-60" : ""
                    }`}
                  >
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {row.label}
                        </span>
                        {isDisabled && (
                          <span className="rounded-md bg-[var(--neutral-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                            Disabled
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${
                          row.kind === "destroy"
                            ? "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
                            : "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]"
                        }`}
                      >
                        {row.kind === "destroy" ? "Destroy" : "Repair"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                      {row.hasLiveUses ? formatInt(row.uses) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatInt(row.bestFound)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                      {row.finalWeight.toFixed(2)}
                    </td>
                    <td
                      className="px-5 py-2.5 text-right tabular-nums text-[var(--text-secondary)]"
                      title={
                        row.uses > 0
                          ? `Avg score/use: ${avgScore.toFixed(2)}`
                          : "No uses recorded"
                      }
                    >
                      <div className="inline-flex items-center justify-end gap-2.5">
                        <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-surface-muted)] sm:block">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${scorePct}%`,
                              backgroundColor: row.color,
                            }}
                          />
                        </div>
                        <span className="min-w-[36px] text-right font-medium text-[var(--text-primary)]">
                          {row.hasLiveUses ? formatInt(row.totalScore) : "—"}
                        </span>
                      </div>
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
