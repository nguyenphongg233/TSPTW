"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  adaptiveSmoothAndBucket,
  formatCompactCount,
  formatRuntimeMs,
  getOperatorColorCss,
  niceRuntimeTicks,
  niceTicks,
} from "@/lib/chart-format";
import { useWorkbenchStore } from "@/store/workbench-store";

type OperatorFilter = "destroy" | "repair" | "all";

interface SeriesSpec {
  id: string;
  name: string;
  kind: "destroy" | "repair";
  slotIdx: number;
  colorCss: string;
  values: number[];
  finalWeight: number;
}

const DEFAULT_DESTROY_NAMES = [
  "Random Removal",
  "Segment Removal",
  "Related Removal",
  "Elite Edge Removal",
] as const;

const DEFAULT_REPAIR_NAMES = [
  "Greedy Insertion",
  "Two Regret Insertion",
  "Three Regret Insertion",
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function OperatorWeightsChart() {
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const initEvent = useWorkbenchStore((s) => s.initEvent);
  const summary = useWorkbenchStore((s) => s.summary);

  const [filter, setFilter] = useState<OperatorFilter>("all");
  const [hoveredOp, setHoveredOp] = useState<string | null>(null);
  const [pinnedOp, setPinnedOp] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState(520);

  const plotRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 100) setChartWidth(w);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [telemetry.length]);

  useEffect(() => {
    setPinnedOp(null);
    setHoveredOp(null);
    setHoverIdx(null);
  }, [initEvent?.seed, initEvent?.n]);

  const smoothed = useMemo(() => adaptiveSmoothAndBucket(telemetry, 120), [telemetry]);

  const destroyNames = useMemo(() => {
    if (initEvent?.destroyOperators && initEvent.destroyOperators.length > 0) {
      return initEvent.destroyOperators;
    }
    return [...DEFAULT_DESTROY_NAMES];
  }, [initEvent]);

  const repairNames = useMemo(() => {
    if (initEvent?.repairOperators && initEvent.repairOperators.length > 0) {
      return initEvent.repairOperators;
    }
    return [...DEFAULT_REPAIR_NAMES];
  }, [initEvent]);

  const allSeries = useMemo<SeriesSpec[]>(() => {
    const pts = smoothed.points;
    if (pts.length === 0) return [];
    const lastPt = pts[pts.length - 1]!;
    const out: SeriesSpec[] = [];

    destroyNames.forEach((name, idx) => {
      const vals = pts.map((p) => p.destroyWeights[idx] ?? 1.0);
      out.push({
        id: `d-${idx}-${name}`,
        name,
        kind: "destroy",
        slotIdx: idx,
        colorCss: getOperatorColorCss(name),
        values: vals,
        finalWeight: lastPt.destroyWeights[idx] ?? 1.0,
      });
    });

    repairNames.forEach((name, idx) => {
      const vals = pts.map((p) => p.repairWeights[idx] ?? 1.0);
      out.push({
        id: `r-${idx}-${name}`,
        name,
        kind: "repair",
        slotIdx: idx,
        colorCss: getOperatorColorCss(name),
        values: vals,
        finalWeight: lastPt.repairWeights[idx] ?? 1.0,
      });
    });

    return out;
  }, [smoothed.points, destroyNames, repairNames]);

  const visibleSeries = useMemo(() => {
    if (filter === "destroy") return allSeries.filter((s) => s.kind === "destroy");
    if (filter === "repair") return allSeries.filter((s) => s.kind === "repair");
    return allSeries;
  }, [allSeries, filter]);

  const topThreeNames = useMemo(() => {
    return [...visibleSeries]
      .sort((a, b) => b.finalWeight - a.finalWeight)
      .slice(0, 3)
      .map((s) => s.name);
  }, [visibleSeries]);

  const activeFocusNames = useMemo(() => {
    const interactive = hoveredOp ?? pinnedOp;
    if (interactive && visibleSeries.some((s) => s.name === interactive)) {
      return new Set<string>([interactive]);
    }
    return new Set<string>(topThreeNames);
  }, [hoveredOp, pinnedOp, visibleSeries, topThreeNames]);

  const approxIterWindow = useMemo(() => {
    if (telemetry.length === 0) return smoothed.window;
    const lastIter = summary?.totalIters ?? telemetry[telemetry.length - 1]?.iter ?? 0;
    if (lastIter <= 0) return smoothed.window;
    const perSample = lastIter / Math.max(1, telemetry.length);
    return Math.max(smoothed.window, Math.round(smoothed.window * perSample));
  }, [telemetry, summary, smoothed.window]);

  const svgHeight = 280;
  const margin = { top: 18, right: 34, bottom: 28, left: 48 };
  const plotW = Math.max(120, chartWidth - margin.left - margin.right);
  const plotH = Math.max(80, svgHeight - margin.top - margin.bottom);

  const chartModel = useMemo(() => {
    const pts = smoothed.points;
    if (pts.length === 0 || visibleSeries.length === 0) return null;

    const maxMs = Math.max(
      10,
      pts[pts.length - 1]?.elapsedMs ?? 0,
      summary?.totalMs ?? 0,
    );
    const xTicksInfo = niceRuntimeTicks(maxMs, 5);
    const xMaxDom = Math.max(1, xTicksInfo.domainMax);

    const allVals: number[] = [];
    for (const s of visibleSeries) {
      for (const v of s.values) {
        if (Number.isFinite(v)) allVals.push(v);
      }
    }
    const minVal = allVals.length > 0 ? Math.min(...allVals) : 0.5;
    const maxVal = allVals.length > 0 ? Math.max(...allVals) : 1.5;
    const span = Math.max(0.1, maxVal - minVal);
    const yTicksInfo = niceTicks(
      Math.max(0, minVal - span * 0.08),
      maxVal + span * 0.08,
      5,
    );
    const yMinDom = yTicksInfo.domainMin;
    const yMaxDom = Math.max(yMinDom + 0.05, yTicksInfo.domainMax);

    const mapX = (ms: number): number =>
      margin.left + clamp(ms / xMaxDom, 0, 1) * plotW;

    const mapY = (w: number): number => {
      const ratio = (w - yMinDom) / (yMaxDom - yMinDom);
      return margin.top + (1 - clamp(ratio, 0, 1)) * plotH;
    };

    const buildPath = (vals: number[]): string => {
      return pts
        .map((p, i) => {
          const x = mapX(p.elapsedMs);
          const y = mapY(vals[i] ?? 1);
          return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(" ");
    };

    const orderedSeries = [
      ...visibleSeries.filter((s) => !activeFocusNames.has(s.name)),
      ...visibleSeries.filter((s) => activeFocusNames.has(s.name)),
    ];

    return {
      pts,
      xTicks: xTicksInfo.ticks,
      yTicks: yTicksInfo.ticks,
      orderedSeries,
      mapX,
      mapY,
      buildPath,
    };
  }, [smoothed.points, visibleSeries, activeFocusNames, summary, plotW, plotH, margin.left, margin.top]);

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!chartModel || chartModel.pts.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    let bestIdx = 0;
    let bestDist = Infinity;
    chartModel.pts.forEach((p, idx) => {
      const d = Math.abs(chartModel.mapX(p.elapsedMs) - relX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    setHoverIdx(bestIdx);
  };

  const hoveredSample =
    hoverIdx !== null && chartModel ? chartModel.pts[hoverIdx] ?? null : null;

  return (
    <section
      data-analytics-card="weights"
      className="flex h-full flex-col rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Weight Evolution
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {telemetry.length > 0
              ? `Smoothed over ${formatCompactCount(approxIterWindow)} iterations (${smoothed.window}-sample window)`
              : "ALNS operator adaptive roulette weights"}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label="Filter operators"
          className="inline-flex shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
        >
          {(
            [
              { id: "destroy", label: `Destroy (${destroyNames.length})` },
              { id: "repair", label: `Repair (${repairNames.length})` },
              { id: "all", label: `All (${destroyNames.length + repairNames.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="radio"
              aria-checked={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filter === tab.id
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={plotRef} className="relative h-[280px] w-full shrink-0">
        {!chartModel ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-secondary)]">
            No adaptive weight telemetry recorded for this run.
          </div>
        ) : (
          <>
            <svg
              width={chartWidth}
              height={svgHeight}
              viewBox={`0 0 ${chartWidth} ${svgHeight}`}
              className="block h-[280px] w-full select-none overflow-visible"
              aria-label="Operator weight evolution chart"
              onMouseMove={handleSvgMouseMove}
              onMouseLeave={() => setHoverIdx(null)}
            >
              {chartModel.yTicks.map((tick) => {
                const y = chartModel.mapY(tick.value);
                return (
                  <g key={`y-${tick.value}`}>
                    <line
                      x1={margin.left}
                      x2={margin.left + plotW}
                      y1={y}
                      y2={y}
                      stroke="var(--chart-grid)"
                      strokeWidth={1}
                    />
                    <text
                      x={margin.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      data-axis="y"
                      className="fill-[var(--text-secondary)] text-xs font-mono-tabular"
                    >
                      {tick.label}
                    </text>
                  </g>
                );
              })}

              {chartModel.xTicks.map((tick) => {
                const x = chartModel.mapX(tick.value);
                return (
                  <g key={`x-${tick.value}`}>
                    <text
                      x={x}
                      y={svgHeight - 8}
                      textAnchor={
                        x <= margin.left + 12
                          ? "start"
                          : x >= margin.left + plotW - 12
                            ? "end"
                            : "middle"
                      }
                      data-axis="x"
                      className="fill-[var(--text-secondary)] text-xs font-mono-tabular"
                    >
                      {tick.label}
                    </text>
                  </g>
                );
              })}

              {chartModel.orderedSeries.map((series) => {
                const focused = activeFocusNames.has(series.name);
                return (
                  <path
                    key={series.id}
                    d={chartModel.buildPath(series.values)}
                    fill="none"
                    stroke={focused ? series.colorCss : "var(--series-muted)"}
                    strokeWidth={focused ? 1.75 : 1}
                    opacity={focused ? 1 : 0.7}
                    strokeLinejoin="round"
                  />
                );
              })}

              {hoveredSample && (
                <line
                  x1={chartModel.mapX(hoveredSample.elapsedMs)}
                  x2={chartModel.mapX(hoveredSample.elapsedMs)}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              )}
            </svg>

            {hoveredSample && hoverIdx !== null && (
              <div
                style={{
                  left: clamp(
                    chartModel.mapX(hoveredSample.elapsedMs) + 12,
                    8,
                    Math.max(8, chartWidth - 200),
                  ),
                  top: 8,
                }}
                className="pointer-events-none absolute z-20 w-48 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs shadow-[var(--shadow-float)]"
              >
                <div className="mb-1 font-medium text-[var(--text-primary)] font-mono-tabular">
                  {formatRuntimeMs(hoveredSample.elapsedMs)} ·{" "}
                  {formatCompactCount(hoveredSample.iter)} iters
                </div>
                <div className="space-y-0.5">
                  {visibleSeries.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[var(--text-secondary)]">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: activeFocusNames.has(s.name)
                              ? s.colorCss
                              : "var(--series-muted)",
                          }}
                        />
                        <span className="truncate">{s.name}</span>
                      </span>
                      <span className="font-mono-tabular shrink-0 font-medium text-[var(--text-primary)]">
                        {(s.values[hoverIdx] ?? s.finalWeight).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {visibleSeries.length > 0 && (
        <div
          data-weights-legend
          className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"
        >
          {visibleSeries.map((series) => {
            const focused = activeFocusNames.has(series.name);
            const isPinned = pinnedOp === series.name;
            return (
              <button
                key={series.id}
                type="button"
                onMouseEnter={() => setHoveredOp(series.name)}
                onMouseLeave={() => setHoveredOp(null)}
                onClick={() =>
                  setPinnedOp((prev) => (prev === series.name ? null : series.name))
                }
                title={`Click to ${isPinned ? "unpin" : "pin"} ${series.name} (${series.finalWeight.toFixed(2)})`}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-0.5 py-0.5 transition-colors ${
                  focused
                    ? "font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: focused ? series.colorCss : "var(--series-muted)",
                  }}
                />
                <span>{series.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
