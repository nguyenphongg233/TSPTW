"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  Activity,
  Flame,
  TrendingDown,
} from "lucide-react";
import type { BestSolutionEvent, TelemetryEvent } from "@tsptw/shared";
import { useWorkbenchStore } from "@/store/workbench-store";

type XAxisMode = "time" | "iter";

const MAX_TELEMETRY_POINTS = 1000;

interface SourceVisualMeta {
  label: string;
  shortLabel: string;
  colorDark: string;
  colorLight: string;
  badgeClass: string;
}

function getSourceMeta(source: string): SourceVisualMeta {
  if (
    source === "initial_heuristic" ||
    source === "initial_heuristic_vnd" ||
    source === "partial_init_repair" ||
    source.startsWith("initial")
  ) {
    return {
      label: source === "initial_heuristic_vnd" ? "Initial + VND" : "Initial",
      shortLabel: "Init",
      colorDark: "#67E8F9",
      colorLight: "#155E75",
      badgeClass:
        "border-[var(--diff-added)]/35 bg-[var(--diff-added-bg)] text-[var(--diff-added)]",
    };
  }
  if (source === "alns_destroy_repair") {
    return {
      label: "ALNS Destroy/Repair",
      shortLabel: "ALNS",
      colorDark: "#10B981",
      colorLight: "#047857",
      badgeClass:
        "border-[var(--status-feasible)]/35 bg-[var(--status-feasible-bg)] text-[var(--status-feasible)]",
    };
  }
  if (source === "alns_tw_px" || source === "tw_px_restart") {
    return {
      label: source === "tw_px_restart" ? "TW-PX Restart" : "ALNS TW-PX",
      shortLabel: "TW-PX",
      colorDark: "#A855F7",
      colorLight: "#7C3AED",
      badgeClass:
        "border-violet-600/35 bg-violet-50 text-violet-800 [data-theme=dark]_&:border-violet-400/35 [data-theme=dark]_&:bg-violet-950/60 [data-theme=dark]_&:text-violet-300",
    };
  }
  if (source === "perturbation_restart" || source === "feasibility_restoration") {
    return {
      label: source === "perturbation_restart" ? "Perturbation Restart" : "Feasibility Restore",
      shortLabel: "Restart",
      colorDark: "#F59E0B",
      colorLight: "#92400E",
      badgeClass:
        "border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] text-[var(--status-tight)]",
    };
  }
  return {
    label: source.replace(/_/g, " "),
    shortLabel: source.slice(0, 8),
    colorDark: "#A8A29E",
    colorLight: "#57534E",
    badgeClass:
      "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
  };
}

function decimateMinMax<T>(
  items: readonly T[],
  maxPoints: number,
  getValue: (item: T) => number,
): T[] {
  if (items.length <= maxPoints) {
    return items.slice();
  }
  const bucketCount = Math.max(1, Math.floor(maxPoints / 2));
  const bucketSize = items.length / bucketCount;
  const result: T[] = [];

  for (let b = 0; b < bucketCount; b += 1) {
    const start = Math.floor(b * bucketSize);
    const end = b === bucketCount - 1 ? items.length : Math.floor((b + 1) * bucketSize);
    if (start >= end) continue;

    let minIdx = start;
    let maxIdx = start;
    let minVal = getValue(items[start]);
    let maxVal = minVal;

    for (let i = start + 1; i < end; i += 1) {
      const val = getValue(items[i]);
      if (val < minVal) {
        minVal = val;
        minIdx = i;
      }
      if (val > maxVal) {
        maxVal = val;
        maxIdx = i;
      }
    }

    if (minIdx === maxIdx) {
      result.push(items[minIdx]);
    } else if (minIdx < maxIdx) {
      result.push(items[minIdx], items[maxIdx]);
    } else {
      result.push(items[maxIdx], items[minIdx]);
    }
  }

  return result;
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatInt(val: number): string {
  if (!Number.isFinite(val)) return "—";
  return Math.round(val).toLocaleString();
}

function formatOperatorLabel(name: string | null): string | null {
  if (!name) return null;
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

interface BreakthroughDatum {
  value: [number, number];
  snapshotIndex: number;
  snapshot: BestSolutionEvent;
  delta: number | null;
  symbolSize: number;
  itemStyle: {
    color: string;
    borderColor: string;
    borderWidth: number;
    shadowBlur?: number;
    shadowColor?: string;
  };
}

export function ConvergenceChart() {
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const theme = useWorkbenchStore((s) => s.theme);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);

  const [xAxisMode, setXAxisMode] = useState<XAxisMode>("time");
  const [logScale, setLogScale] = useState(false);
  const [showTemp, setShowTemp] = useState(false);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);

  const activeSnapshotIndex = useMemo(() => {
    if (snapshots.length === 0) return -1;
    if (replayIndex < 0 || replayIndex >= snapshots.length) {
      return snapshots.length - 1;
    }
    return replayIndex;
  }, [snapshots.length, replayIndex]);

  const hasData = snapshots.length > 0 || telemetry.length > 0;

  const getX = (item: { elapsedMs: number; iter: number }): number =>
    xAxisMode === "time" ? item.elapsedMs : item.iter;

  const decimatedBestTelemetry = useMemo(() => {
    const valid = telemetry.filter((t) => t.bestCost >= 0 && (!logScale || t.bestCost > 0));
    return decimateMinMax(valid, MAX_TELEMETRY_POINTS, (t) => t.bestCost);
  }, [telemetry, logScale]);

  const decimatedCurrentTelemetry = useMemo(() => {
    const valid = telemetry.filter((t) => t.currentCost >= 0 && (!logScale || t.currentCost > 0));
    return decimateMinMax(valid, MAX_TELEMETRY_POINTS, (t) => t.currentCost);
  }, [telemetry, logScale]);

  const decimatedTempTelemetry = useMemo(() => {
    if (!showTemp) return [];
    const valid = telemetry.filter((t) => Number.isFinite(t.temp) && t.temp >= 0);
    return decimateMinMax(valid, MAX_TELEMETRY_POINTS, (t) => t.temp);
  }, [telemetry, showTemp]);

  const bestStepPoints = useMemo((): [number, number][] => {
    const merged: [number, number][] = [];

    for (const t of decimatedBestTelemetry) {
      merged.push([getX(t), t.bestCost]);
    }
    for (const s of snapshots) {
      if (s.travelCost < 0) continue;
      if (logScale && s.travelCost <= 0) continue;
      merged.push([getX(s), s.travelCost]);
    }

    merged.sort((a, b) => a[0] - b[0]);

    if (merged.length > 0 && summary) {
      const last = merged[merged.length - 1];
      const endX = xAxisMode === "time" ? summary.totalMs : summary.totalIters;
      if (endX > last[0]) {
        merged.push([endX, last[1]]);
      }
    }

    return merged;
  }, [decimatedBestTelemetry, snapshots, summary, xAxisMode, logScale]);

  const currentTracePoints = useMemo((): [number, number][] => {
    return decimatedCurrentTelemetry.map((t) => [getX(t), t.currentCost]);
  }, [decimatedCurrentTelemetry, xAxisMode]);

  const tempPoints = useMemo((): [number, number][] => {
    return decimatedTempTelemetry.map((t) => [getX(t), t.temp]);
  }, [decimatedTempTelemetry, xAxisMode]);

  const breakthroughData = useMemo((): BreakthroughDatum[] => {
    const isDark = theme === "dark";
    const items: BreakthroughDatum[] = [];

    for (let i = 0; i < snapshots.length; i += 1) {
      const snap = snapshots[i];
      if (logScale && snap.travelCost <= 0) continue;
      const prev = i > 0 ? snapshots[i - 1] : null;
      const delta = prev ? snap.travelCost - prev.travelCost : null;
      const meta = getSourceMeta(snap.source);
      const isSelected = i === activeSnapshotIndex;
      const color = isDark ? meta.colorDark : meta.colorLight;

      items.push({
        value: [getX(snap), snap.travelCost],
        snapshotIndex: i,
        snapshot: snap,
        delta,
        symbolSize: isSelected ? 13 : 8,
        itemStyle: {
          color,
          borderColor: isSelected
            ? isDark
              ? "#FAFAF9"
              : "#1C1917"
            : isDark
              ? "#191817"
              : "#FFFFFF",
          borderWidth: isSelected ? 2.5 : 1.5,
          shadowBlur: isSelected ? 10 : 0,
          shadowColor: isSelected ? color : undefined,
        },
      });
    }

    return items;
  }, [snapshots, activeSnapshotIndex, theme, xAxisMode, logScale]);

  const feedRows = useMemo(() => {
    return snapshots
      .map((snap, idx) => {
        const prev = idx > 0 ? snapshots[idx - 1] : null;
        return {
          idx,
          snap,
          delta: prev ? snap.travelCost - prev.travelCost : null,
        };
      })
      .reverse();
  }, [snapshots]);

  useEffect(() => {
    if (!hasData || !chartContainerRef.current) {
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
  }, [hasData]);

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
    if (!chart || !hasData) return;

    const isDark = theme === "dark";
    const textMuted = isDark ? "#A8A29E" : "#57534E";
    const textPrimary = isDark ? "#FAFAF9" : "#1C1917";
    const gridColor = isDark ? "rgba(168, 162, 158, 0.12)" : "rgba(28, 25, 23, 0.08)";
    const axisColor = isDark ? "#44403C" : "#D6D3D1";
    const bestLineColor = isDark ? "#10B981" : "#047857";
    const currentLineColor = isDark ? "rgba(168, 162, 158, 0.32)" : "rgba(120, 113, 108, 0.32)";
    const tempLineColor = isDark ? "rgba(251, 146, 60, 0.72)" : "rgba(194, 65, 12, 0.72)";
    const tooltipBg = isDark ? "rgba(25, 24, 23, 0.96)" : "rgba(255, 255, 255, 0.96)";
    const tooltipBorder = isDark ? "#44403C" : "#D6D3D1";

    const series: echarts.SeriesOption[] = [
      {
        name: "SA Current",
        type: "line",
        showSymbol: false,
        sampling: "lttb",
        lineStyle: {
          width: 1,
          color: currentLineColor,
        },
        itemStyle: {
          color: currentLineColor,
        },
        data: currentTracePoints,
        z: 1,
        animation: false,
      },
      {
        name: "Best Cost",
        type: "line",
        step: "end",
        showSymbol: false,
        lineStyle: {
          width: 2,
          color: bestLineColor,
        },
        itemStyle: {
          color: bestLineColor,
        },
        data: bestStepPoints,
        z: 3,
        animation: false,
      },
      {
        name: "Breakthroughs",
        type: "scatter",
        cursor: "pointer",
        data: breakthroughData,
        z: 5,
        animation: false,
        emphasis: {
          scale: 1.25,
        },
      },
    ];

    if (showTemp) {
      series.push({
        name: "Temperature",
        type: "line",
        yAxisIndex: 1,
        showSymbol: false,
        lineStyle: {
          width: 1.25,
          type: "dashed",
          color: tempLineColor,
        },
        itemStyle: {
          color: tempLineColor,
        },
        data: tempPoints,
        z: 2,
        animation: false,
      });
    }

    const option: echarts.EChartsOption = {
      backgroundColor: "transparent",
      animation: false,
      grid: {
        top: 14,
        left: 52,
        right: showTemp ? 48 : 14,
        bottom: 30,
      },
      tooltip: {
        trigger: "item",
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
          const p = params as {
            seriesName?: string;
            data?: BreakthroughDatum | [number, number];
            value?: [number, number];
          };

          if (
            p.seriesName === "Breakthroughs" &&
            p.data &&
            typeof p.data === "object" &&
            "snapshot" in p.data
          ) {
            const datum = p.data as BreakthroughDatum;
            const snap = datum.snapshot;
            const meta = getSourceMeta(snap.source);
            const deltaText =
              datum.delta !== null
                ? `<div style="color:${datum.delta < 0 ? "#10B981" : textMuted}">Δ ${datum.delta > 0 ? `+${formatInt(datum.delta)}` : formatInt(datum.delta)}</div>`
                : "";
            const opParts = [
              formatOperatorLabel(snap.destroyOp),
              formatOperatorLabel(snap.repairOp),
            ].filter(Boolean);
            const opsLine =
              opParts.length > 0
                ? `<div style="color:${textMuted};margin-top:2px;">Ops: ${opParts.join(" + ")}</div>`
                : "";
            return [
              `<div style="font-variant-numeric:tabular-nums;line-height:1.45;">`,
              `<div style="font-weight:600;">#${snap.seq} · ${meta.label}</div>`,
              `<div>Cost: <b>${formatInt(snap.travelCost)}</b></div>`,
              deltaText,
              `<div style="color:${textMuted}">Iter ${formatInt(snap.iter)} · ${formatMs(snap.elapsedMs)}</div>`,
              opsLine,
              `<div style="color:${bestLineColor};margin-top:3px;font-size:11px;">Click to jump replay</div>`,
              `</div>`,
            ].join("");
          }

          const val = p.value;
          if (!Array.isArray(val)) return "";
          const xLabel = xAxisMode === "time" ? formatMs(val[0]) : `Iter ${formatInt(val[0])}`;
          const yLabel =
            p.seriesName === "Temperature"
              ? val[1].toFixed(2)
              : formatInt(val[1]);
          return `<div style="font-variant-numeric:tabular-nums;"><b>${p.seriesName}</b><br/>${xLabel}: ${yLabel}</div>`;
        },
      },
      xAxis: {
        type: "value",
        name: xAxisMode === "time" ? "ms" : "iter",
        nameLocation: "end",
        nameGap: 4,
        nameTextStyle: {
          color: textMuted,
          fontSize: 11,
        },
        axisLine: { lineStyle: { color: axisColor } },
        axisTick: { lineStyle: { color: axisColor } },
        axisLabel: {
          color: textMuted,
          fontSize: 11,
          fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
          formatter: (val: number) =>
            xAxisMode === "time"
              ? val >= 1000
                ? `${(val / 1000).toFixed(1)}s`
                : `${Math.round(val)}`
              : val >= 1000
                ? `${(val / 1000).toFixed(1)}k`
                : `${Math.round(val)}`,
        },
        splitLine: { lineStyle: { color: gridColor } },
      },
      yAxis: [
        {
          type: logScale ? "log" : "value",
          scale: true,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            color: textMuted,
            fontSize: 11,
            fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
            formatter: (val: number) =>
              Math.abs(val) >= 10000
                ? `${(val / 1000).toFixed(1)}k`
                : `${Math.round(val)}`,
          },
          splitLine: { lineStyle: { color: gridColor } },
        },
        {
          type: "value",
          show: showTemp,
          scale: true,
          position: "right",
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: tempLineColor,
            fontSize: 11,
            fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
            formatter: (val: number) =>
              val >= 100 ? `${Math.round(val)}` : val.toFixed(1),
          },
        },
      ],
      series,
    };

    chart.setOption(option, true);

    chart.off("click");
    chart.on("click", (params: { seriesName?: string; data?: unknown }) => {
      if (
        params.seriesName === "Breakthroughs" &&
        params.data &&
        typeof params.data === "object" &&
        "snapshotIndex" in params.data
      ) {
        const idx = (params.data as BreakthroughDatum).snapshotIndex;
        if (typeof idx === "number" && idx >= 0 && idx < snapshots.length) {
          setReplayIndex(idx);
        }
      }
    });
  }, [
    hasData,
    theme,
    xAxisMode,
    logScale,
    showTemp,
    bestStepPoints,
    currentTracePoints,
    tempPoints,
    breakthroughData,
    snapshots.length,
    setReplayIndex,
  ]);

  if (!hasData) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-5 py-10 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
          <TrendingDown className="h-5 w-5" />
        </div>
        <p className="text-xs font-medium text-[var(--text-primary)]">
          No convergence data yet
        </p>
        <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed text-[var(--text-muted)]">
          Run the solver to stream live best-cost progress, SA exploration traces, and clickable breakthrough snapshots.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
        <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setXAxisMode("time")}
            className={`rounded px-2 py-0.5 font-medium transition-colors ${
              xAxisMode === "time"
                ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Time (ms)
          </button>
          <button
            type="button"
            onClick={() => setXAxisMode("iter")}
            className={`rounded px-2 py-0.5 font-medium transition-colors ${
              xAxisMode === "iter"
                ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Iterations
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLogScale((v) => !v)}
            aria-pressed={logScale}
            className={`rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
              logScale
                ? "border-[var(--accent-brand)]/50 bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Log Scale
          </button>
          <button
            type="button"
            onClick={() => setShowTemp((v) => !v)}
            aria-pressed={showTemp}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
              showTemp
                ? "border-[var(--status-tight)]/50 bg-[var(--status-tight-bg)] text-[var(--status-tight)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Flame className="h-3 w-3" />
            Temp
          </button>
        </div>
      </div>

      {/* ECharts Canvas */}
      <div className="relative h-[220px] shrink-0 border-b border-[var(--border-subtle)] px-1 pt-1">
        <div ref={chartContainerRef} className="h-full w-full" />
      </div>

      {/* Legend strip */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#155E75]" />
          Initial
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#047857]" />
          ALNS
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-violet-600" />
          TW-PX
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-amber-600" />
          Restart
        </span>
      </div>

      {/* Scrollable Improvement Feed */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-2.5 py-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            <Activity className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
            Improvements ({snapshots.length})
          </span>
          {summary && (
            <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
              TTB {formatMs(summary.timeToBestMs)}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {feedRows.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
              Waiting for first feasible solution...
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]/70">
              {feedRows.map(({ idx, snap, delta }) => {
                const isActive = idx === activeSnapshotIndex;
                const meta = getSourceMeta(snap.source);
                const destroyLabel = formatOperatorLabel(snap.destroyOp);
                const repairLabel = formatOperatorLabel(snap.repairOp);

                return (
                  <button
                    key={snap.seq}
                    type="button"
                    onClick={() => setReplayIndex(idx)}
                    className={`flex w-full flex-col gap-1 px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? "bg-[var(--accent-soft-bg)] ring-1 ring-inset ring-[var(--accent-brand)]/40"
                        : "hover:bg-[var(--bg-hover)]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                          #{snap.seq}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 font-mono-tabular">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {formatInt(snap.travelCost)}
                        </span>
                        {delta !== null && (
                          <span
                            className={`text-xs font-medium ${
                              delta < 0
                                ? "text-[var(--status-feasible)]"
                                : "text-[var(--text-muted)]"
                            }`}
                          >
                            {delta > 0 ? `+${formatInt(delta)}` : formatInt(delta)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span className="truncate">
                        {destroyLabel || repairLabel
                          ? [destroyLabel, repairLabel].filter(Boolean).join(" → ")
                          : meta.label}
                      </span>
                      <span className="shrink-0 font-mono-tabular">
                        i{formatInt(snap.iter)} · {formatMs(snap.elapsedMs)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
