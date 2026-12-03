"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import { Activity, Flame, Info, TrendingDown } from "lucide-react";
import type { BestSolutionEvent } from "@tsptw/shared";
import { ToggleSwitch } from "@/components/ui/primitives";
import { useWorkbenchStore, type UiMode } from "@/store/workbench-store";

type XAxisMode = "time" | "iter";

const MAX_TELEMETRY_POINTS = 1000;
const SANS_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

interface SourceVisualMeta {
  label: string;
  shortLabel: string;
  colorDark: string;
  colorLight: string;
  badgeClass: string;
}

function getSourceMeta(source: string, uiMode: UiMode = "advanced"): SourceVisualMeta {
  const simple = uiMode === "simple";
  if (
    source === "initial_heuristic" ||
    source === "initial_heuristic_vnd" ||
    source === "partial_init_repair" ||
    source.startsWith("initial")
  ) {
    return {
      label: simple
        ? "Initial Route"
        : source === "initial_heuristic_vnd"
          ? "Initial + VND"
          : "Initial",
      shortLabel: "Initial",
      colorDark: "#38BDF8",
      colorLight: "#1D4ED8",
      badgeClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    };
  }
  if (source === "alns_destroy_repair") {
    return {
      label: simple ? "Route Optimization" : "ALNS Destroy/Repair",
      shortLabel: simple ? "Optimized" : "ALNS",
      colorDark: "#34D399",
      colorLight: "#059669",
      badgeClass: "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]",
    };
  }
  if (source === "alns_tw_px" || source === "tw_px_restart") {
    return {
      label: simple
        ? "Route Combine"
        : source === "tw_px_restart"
          ? "TW-PX Restart"
          : "ALNS TW-PX",
      shortLabel: simple ? "Combine" : "TW-PX",
      colorDark: "#A78BFA",
      colorLight: "#7C3AED",
      badgeClass: "bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)]",
    };
  }
  if (source === "perturbation_restart" || source === "feasibility_restoration") {
    return {
      label: simple
        ? "Search Restart"
        : source === "perturbation_restart"
          ? "Perturbation Restart"
          : "Feasibility Restore",
      shortLabel: "Restart",
      colorDark: "#FBBF24",
      colorLight: "#B45309",
      badgeClass: "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]",
    };
  }
  return {
    label: source.replace(/_/g, " "),
    shortLabel: source.slice(0, 10),
    colorDark: "#94A3B8",
    colorLight: "#5B6B82",
    badgeClass: "bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)]",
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
  return Math.round(val).toLocaleString("en-US");
}

function formatOperatorLabel(name: string | null): string | null {
  if (!name) return null;
  return name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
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
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);

  const [xAxisMode, setXAxisMode] = useState<XAxisMode>("time");
  const [showExploration, setShowExploration] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [showTemp, setShowTemp] = useState(false);

  const effectiveLogScale = uiMode === "advanced" && logScale;
  const effectiveShowTemp = uiMode === "advanced" && showTemp;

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
    const valid = telemetry.filter(
      (t) => t.bestCost >= 0 && (!effectiveLogScale || t.bestCost > 0),
    );
    return decimateMinMax(valid, MAX_TELEMETRY_POINTS, (t) => t.bestCost);
  }, [telemetry, effectiveLogScale]);

  const decimatedCurrentTelemetry = useMemo(() => {
    if (!showExploration) return [];
    const valid = telemetry.filter(
      (t) => t.currentCost >= 0 && (!effectiveLogScale || t.currentCost > 0),
    );
    return decimateMinMax(valid, MAX_TELEMETRY_POINTS, (t) => t.currentCost);
  }, [telemetry, effectiveLogScale, showExploration]);

  const decimatedTempTelemetry = useMemo(() => {
    if (!effectiveShowTemp) return [];
    const valid = telemetry.filter((t) => Number.isFinite(t.temp) && t.temp >= 0);
    return decimateMinMax(valid, MAX_TELEMETRY_POINTS, (t) => t.temp);
  }, [telemetry, effectiveShowTemp]);

  const bestStepPoints = useMemo((): [number, number][] => {
    const merged: [number, number][] = [];

    for (const t of decimatedBestTelemetry) {
      merged.push([getX(t), t.bestCost]);
    }
    for (const s of snapshots) {
      if (s.travelCost < 0) continue;
      if (effectiveLogScale && s.travelCost <= 0) continue;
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
  }, [decimatedBestTelemetry, snapshots, summary, xAxisMode, effectiveLogScale]);

  const currentTracePoints = useMemo((): [number, number][] => {
    if (!showExploration) return [];
    return decimatedCurrentTelemetry.map((t) => [getX(t), t.currentCost]);
  }, [decimatedCurrentTelemetry, xAxisMode, showExploration]);

  const tempPoints = useMemo((): [number, number][] => {
    return decimatedTempTelemetry.map((t) => [getX(t), t.temp]);
  }, [decimatedTempTelemetry, xAxisMode]);

  const breakthroughData = useMemo((): BreakthroughDatum[] => {
    const isDark = theme === "dark";
    const items: BreakthroughDatum[] = [];

    for (let i = 0; i < snapshots.length; i += 1) {
      const snap = snapshots[i];
      if (effectiveLogScale && snap.travelCost <= 0) continue;
      const prev = i > 0 ? snapshots[i - 1] : null;
      const delta = prev ? snap.travelCost - prev.travelCost : null;
      const meta = getSourceMeta(snap.source, uiMode);
      const isSelected = i === activeSnapshotIndex;
      const color = isDark ? meta.colorDark : meta.colorLight;

      items.push({
        value: [getX(snap), snap.travelCost],
        snapshotIndex: i,
        snapshot: snap,
        delta,
        symbolSize: isSelected ? 12 : 8,
        itemStyle: {
          color,
          borderColor: isSelected
            ? isDark
              ? "#F8FAFC"
              : "#1E293B"
            : isDark
              ? "#111827"
              : "#FFFFFF",
          borderWidth: isSelected ? 2.5 : 1.5,
          shadowBlur: isSelected ? 8 : 0,
          shadowColor: isSelected ? color : undefined,
        },
      });
    }

    return items;
  }, [snapshots, activeSnapshotIndex, theme, uiMode, xAxisMode, effectiveLogScale]);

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
    const textSecondary = isDark ? "#94A3B8" : "#5B6B82";
    const textPrimary = isDark ? "#E2E8F0" : "#1E293B";
    const gridColor = "rgba(148,163,184,0.15)";
    const axisColor = isDark ? "rgba(255,255,255,0.14)" : "#CBD5E1";
    const bestLineColor = isDark ? "#34D399" : "#059669";
    const explorationColor = isDark ? "#94A3B8" : "#5B6B82";
    const tempLineColor = isDark ? "rgba(251, 191, 36, 0.78)" : "rgba(180, 83, 9, 0.78)";
    const tooltipBg = isDark ? "rgba(17, 24, 39, 0.96)" : "rgba(255, 255, 255, 0.96)";
    const tooltipBorder = isDark ? "rgba(255,255,255,0.14)" : "#CBD5E1";

    let minCost = Infinity;
    let maxCost = -Infinity;
    for (const pt of bestStepPoints) {
      if (Number.isFinite(pt[1])) {
        if (pt[1] < minCost) minCost = pt[1];
        if (pt[1] > maxCost) maxCost = pt[1];
      }
    }
    for (const d of breakthroughData) {
      const y = d.value[1];
      if (Number.isFinite(y)) {
        if (y < minCost) minCost = y;
        if (y > maxCost) maxCost = y;
      }
    }
    if (showExploration) {
      for (const pt of currentTracePoints) {
        if (Number.isFinite(pt[1])) {
          if (pt[1] < minCost) minCost = pt[1];
          if (pt[1] > maxCost) maxCost = pt[1];
        }
      }
    }

    let yMin: number | undefined;
    let yMax: number | undefined;
    let useExactYLabels = true;

    if (Number.isFinite(minCost) && Number.isFinite(maxCost) && !effectiveLogScale) {
      if (maxCost > minCost) {
        const pad = Math.max((maxCost - minCost) * 0.08, 1);
        yMin = Math.max(0, Math.floor(minCost - pad));
        yMax = Math.ceil(maxCost + pad);
      } else {
        const pad = Math.max(10, Math.round(Math.abs(minCost) * 0.01));
        yMin = Math.max(0, Math.floor(minCost - pad));
        yMax = Math.ceil(maxCost + pad);
      }
      const span = yMax - yMin;
      useExactYLabels = span < 1000 || (yMax > 0 && span < yMax * 0.05) || yMax < 10000;
    }

    const series: echarts.SeriesOption[] = [];

    if (showExploration) {
      series.push({
        name: uiMode === "simple" ? "Exploration trace" : "SA current",
        type: "line",
        showSymbol: false,
        sampling: "lttb",
        lineStyle: {
          width: 1,
          opacity: 0.25,
          color: explorationColor,
        },
        itemStyle: {
          color: explorationColor,
          opacity: 0.5,
        },
        data: currentTracePoints,
        z: 1,
        animation: false,
      });
    }

    series.push(
      {
        name: "Best cost",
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
        name: "Improvements",
        type: "scatter",
        cursor: "pointer",
        data: breakthroughData,
        z: 5,
        animation: false,
        emphasis: {
          scale: 1.25,
        },
      },
    );

    if (effectiveShowTemp) {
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
      legend: {
        show: true,
        selectedMode: true,
        top: 0,
        left: 0,
        itemWidth: 14,
        itemHeight: 8,
        itemGap: 14,
        textStyle: {
          color: textSecondary,
          fontSize: 12,
          fontFamily: SANS_FONT,
        },
      },
      grid: {
        top: 32,
        left: 12,
        right: effectiveShowTemp ? 48 : 14,
        bottom: 24,
        containLabel: true,
      },
      tooltip: {
        trigger: "item",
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
          const p = params as {
            seriesName?: string;
            data?: BreakthroughDatum | [number, number];
            value?: [number, number];
          };

          if (
            p.seriesName === "Improvements" &&
            p.data &&
            typeof p.data === "object" &&
            "snapshot" in p.data
          ) {
            const datum = p.data as BreakthroughDatum;
            const snap = datum.snapshot;
            const meta = getSourceMeta(snap.source, uiMode);
            const deltaText =
              datum.delta !== null
                ? `<div style="color:${datum.delta < 0 ? bestLineColor : textSecondary}">Delta ${datum.delta > 0 ? `+${formatInt(datum.delta)}` : datum.delta < 0 ? `−${formatInt(Math.abs(datum.delta))}` : "0"}</div>`
                : "";
            const opParts =
              uiMode === "advanced"
                ? [
                    formatOperatorLabel(snap.destroyOp),
                    formatOperatorLabel(snap.repairOp),
                  ].filter(Boolean)
                : [];
            const opsLine =
              opParts.length > 0
                ? `<div style="color:${textSecondary};margin-top:2px;">Ops: ${opParts.join(" + ")}</div>`
                : "";
            return [
              `<div style="font-variant-numeric:tabular-nums;line-height:1.45;">`,
              `<div style="font-weight:600;">#${snap.seq} · ${meta.label}</div>`,
              `<div>Cost: <b>${formatInt(snap.travelCost)}</b></div>`,
              deltaText,
              `<div style="color:${textSecondary}">${uiMode === "simple" ? "Step" : "Iter"} ${formatInt(snap.iter)} · ${formatMs(snap.elapsedMs)}</div>`,
              opsLine,
              `<div style="color:${bestLineColor};margin-top:3px;font-size:12px;">Click to jump replay</div>`,
              `</div>`,
            ].join("");
          }

          const val = p.value;
          if (!Array.isArray(val)) return "";
          const xLabel =
            xAxisMode === "time"
              ? formatMs(val[0])
              : `${uiMode === "simple" ? "Step" : "Iter"} ${formatInt(val[0])}`;
          const yLabel =
            p.seriesName === "Temperature" ? val[1].toFixed(2) : formatInt(val[1]);
          return `<div style="font-variant-numeric:tabular-nums;"><b>${p.seriesName}</b><br/>${xLabel}: ${yLabel}</div>`;
        },
      },
      xAxis: {
        type: "value",
        name: xAxisMode === "time" ? "ms" : uiMode === "simple" ? "step" : "iter",
        nameLocation: "end",
        nameGap: 6,
        nameTextStyle: {
          color: textSecondary,
          fontSize: 12,
          fontFamily: SANS_FONT,
        },
        axisLine: { lineStyle: { color: axisColor } },
        axisTick: { lineStyle: { color: axisColor } },
        axisLabel: {
          color: textSecondary,
          fontSize: 12,
          fontFamily: SANS_FONT,
          formatter: (val: number) =>
            xAxisMode === "time"
              ? val >= 1000
                ? `${(val / 1000).toFixed(1)}s`
                : `${Math.round(val)}`
              : val >= 1000
                ? `${(val / 1000).toFixed(1)}k`
                : `${Math.round(val)}`,
        },
        splitLine: { show: false },
      },
      yAxis: [
        {
          type: effectiveLogScale ? "log" : "value",
          scale: true,
          min: effectiveLogScale ? undefined : yMin,
          max: effectiveLogScale ? undefined : yMax,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            color: textSecondary,
            fontSize: 12,
            fontFamily: SANS_FONT,
            formatter: (val: number) => {
              if (!Number.isFinite(val)) return "";
              if (useExactYLabels) {
                return Math.round(val).toLocaleString("en-US");
              }
              return `${(val / 1000).toFixed(1)}k`;
            },
          },
          splitLine: {
            show: true,
            lineStyle: { color: gridColor },
          },
        },
        {
          type: "value",
          show: effectiveShowTemp,
          scale: true,
          position: "right",
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: tempLineColor,
            fontSize: 12,
            fontFamily: SANS_FONT,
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
        params.seriesName === "Improvements" &&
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
    uiMode,
    xAxisMode,
    showExploration,
    effectiveLogScale,
    effectiveShowTemp,
    bestStepPoints,
    currentTracePoints,
    tempPoints,
    breakthroughData,
    snapshots.length,
    setReplayIndex,
  ]);

  if (!hasData) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 py-12 text-center shadow-[var(--shadow-xs)]">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
          <TrendingDown className="h-5 w-5" />
        </div>
        <p className="text-[15px] font-semibold text-[var(--text-primary)]">
          {uiMode === "simple" ? "No cost progress yet" : "No convergence data yet"}
        </p>
        <p className="mt-1 max-w-[300px] text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {uiMode === "simple"
            ? "Run the solver to see how route travel cost improves over time and click any milestone to inspect that route."
            : "Run the solver to stream live best-cost progress and clickable breakthrough snapshots."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            Convergence
          </h3>
          <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
            {uiMode === "simple"
              ? "Tracks best route travel cost over time. Click any point to jump replay."
              : "Best-cost step curve and clickable improvement snapshots."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setXAxisMode("time")}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors ${
                xAxisMode === "time"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Time
            </button>
            <button
              type="button"
              onClick={() => setXAxisMode("iter")}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors ${
                xAxisMode === "iter"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {uiMode === "simple" ? "Steps" : "Iterations"}
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
            <ToggleSwitch
              checked={showExploration}
              onChange={setShowExploration}
              ariaLabel="Show exploration trace"
            />
            <span>Show exploration trace</span>
          </label>

          {uiMode === "advanced" && (
            <>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                <ToggleSwitch
                  checked={logScale}
                  onChange={setLogScale}
                  ariaLabel="Log Y"
                />
                <span>Log Y</span>
              </label>

              <button
                type="button"
                onClick={() => setShowTemp((v) => !v)}
                aria-pressed={showTemp}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  showTemp
                    ? "border-[var(--status-tight)]/40 bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                Temp
              </button>
            </>
          )}
        </div>
      </div>

      {/* Low-data hint */}
      {snapshots.length > 0 && snapshots.length < 3 && (
        <div className="flex items-center gap-2 rounded-lg bg-[var(--info-soft-bg)] px-3 py-2 text-xs text-[var(--info-soft-text)]">
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>
            Only {snapshots.length}{" "}
            {snapshots.length === 1 ? "improvement" : "improvements"} recorded — increase the
            time limit to see convergence.
          </span>
        </div>
      )}

      {/* Fixed-height ECharts Canvas */}
      <div className="relative h-[320px] w-full shrink-0">
        <div ref={chartContainerRef} className="h-full w-full" />
      </div>

      {/* Compact Improvements Table */}
      <div className="flex flex-col border-t border-[var(--border-subtle)] pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Activity className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="tabular-nums">
              {snapshots.length} {snapshots.length === 1 ? "improvement" : "improvements"}
            </span>
          </span>
          {summary && (
            <span className="text-xs tabular-nums text-[var(--text-secondary)]">
              {uiMode === "simple" ? "Best at" : "Time to best"}{" "}
              {formatMs(summary.timeToBestMs)}
            </span>
          )}
        </div>

        <div className="max-h-[240px] overflow-y-auto rounded-lg border border-[var(--border-subtle)] pb-12">
          {feedRows.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--text-secondary)]">
              Waiting for first feasible solution...
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Snapshot</th>
                  <th className="px-3 py-2 text-right font-medium">Time</th>
                  <th className="px-3 py-2 text-right font-medium">Cost</th>
                  <th className="px-3 py-2 text-right font-medium">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-row)]">
                {feedRows.map(({ idx, snap, delta }) => {
                  const isActive = idx === activeSnapshotIndex;
                  const meta = getSourceMeta(snap.source, uiMode);
                  const destroyLabel = formatOperatorLabel(snap.destroyOp);
                  const repairLabel = formatOperatorLabel(snap.repairOp);
                  const opSummary =
                    uiMode === "advanced" && (destroyLabel || repairLabel)
                      ? [destroyLabel, repairLabel].filter(Boolean).join(" → ")
                      : null;

                  return (
                    <tr
                      key={snap.seq}
                      onClick={() => setReplayIndex(idx)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setReplayIndex(idx);
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      className={`cursor-pointer transition-colors ${
                        isActive
                          ? "bg-[var(--accent-soft-bg)]"
                          : "hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            #{snap.seq}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-xs font-medium leading-none ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                          {opSummary && (
                            <span className="hidden truncate text-[var(--text-secondary)] sm:inline">
                              {opSummary}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {formatMs(snap.elapsedMs)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatInt(snap.travelCost)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-medium tabular-nums ${
                          delta !== null && delta < 0
                            ? "text-[var(--success-soft-text)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {delta === null
                          ? "—"
                          : delta > 0
                            ? `+${formatInt(delta)}`
                            : delta < 0
                              ? `−${formatInt(Math.abs(delta))}`
                              : "0"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
