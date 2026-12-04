"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import type { BestSolutionEvent } from "@tsptw/shared";
import { ToggleSwitch } from "@/components/ui/primitives";
import {
  formatCompactCount,
  formatObjective,
  formatRuntimeAxisTick,
  formatRuntimeMs,
  getObjectiveCaption,
  getObjectiveUnit,
  niceDurationTicks,
  niceRuntimeTicks,
  niceTicks,
  type AxisTick,
} from "@/lib/chart-format";
import { getReferenceLabel } from "@/lib/ui-labels";
import { useWorkbenchStore } from "@/store/workbench-store";

type XAxisMode = "time" | "iter";

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface ConvergenceChartProps {
  onSelectImprovement?: (index: number) => void;
  selectedIndex?: number | null;
}

export function ConvergenceChart({
  onSelectImprovement,
  selectedIndex = null,
}: ConvergenceChartProps) {
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);

  const [xMode, setXMode] = useState<XAxisMode>("time");
  const [showTrace, setShowTrace] = useState(false);
  const [showTemp, setShowTemp] = useState(false);
  const [manualLogScale, setManualLogScale] = useState<boolean | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState(520);

  const plotRef = useRef<HTMLDivElement | null>(null);
  const optionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  const unit = getObjectiveUnit(instance?.coordinateSource);
  const unitCaption = getObjectiveCaption(unit);
  const refValue = instance?.bks ?? null;
  const refLabel = refValue !== null ? getReferenceLabel(instance) : null;

  useEffect(() => {
    setManualLogScale(null);
    setHoveredIdx(null);
  }, [snapshots.length > 0 ? snapshots[0]?.seq : 0, instance?.label]);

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
  }, [snapshots.length]);

  useEffect(() => {
    if (!optionsOpen) return;
    const btn = optionsBtnRef.current;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      setMenuPos({
        top: rect.bottom + 6,
        left: Math.max(12, Math.min(window.innerWidth - 236, rect.right - 224)),
      });
    }
    const handlePointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        optionsMenuRef.current &&
        !optionsMenuRef.current.contains(t) &&
        optionsBtnRef.current &&
        !optionsBtnRef.current.contains(t)
      ) {
        setOptionsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOptionsOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [optionsOpen]);

  const sortedSnapshots = useMemo(
    () => [...snapshots].sort((a, b) => a.elapsedMs - b.elapsedMs || a.seq - b.seq),
    [snapshots],
  );

  const autoLogTime = useMemo(() => {
    if (sortedSnapshots.length <= 3) return false;
    const lastMs =
      summary?.totalMs ??
      telemetry[telemetry.length - 1]?.elapsedMs ??
      sortedSnapshots[sortedSnapshots.length - 1]?.elapsedMs ??
      0;
    if (lastMs <= 100) return false;
    const cutoff = lastMs * 0.05;
    const earlyCount = sortedSnapshots.filter((s) => s.elapsedMs <= cutoff).length;
    return earlyCount / sortedSnapshots.length > 0.7;
  }, [sortedSnapshots, telemetry, summary]);

  const useLogScale = manualLogScale !== null ? manualLogScale : xMode === "time" && autoLogTime;
  const showAutoLogChip = xMode === "time" && autoLogTime;

  const isSparseRun = sortedSnapshots.length > 0 && sortedSnapshots.length <= 3 && status !== "running" && status !== "queued";

  const sparseSummary = useMemo(() => {
    if (sortedSnapshots.length === 0) return null;
    const first = sortedSnapshots[0]!;
    const last = sortedSnapshots[sortedSnapshots.length - 1]!;
    const initialCost = first.travelCost;
    const finalCost = last.travelCost;
    const pct =
      initialCost > 0
        ? Math.abs(((finalCost - initialCost) / initialCost) * 100)
        : 0;
    const pctStr = pct < 0.05 ? "0%" : `−${pct.toFixed(1)}%`;
    return {
      count: sortedSnapshots.length,
      initialText: formatObjective(initialCost, unit, "table"),
      finalText: formatObjective(finalCost, unit, "table"),
      pctText: finalCost < initialCost ? pctStr : "0%",
      ttbText: formatRuntimeMs(summary?.timeToBestMs ?? last.elapsedMs),
      itersText: formatCompactCount(summary?.totalIters ?? last.iter),
    };
  }, [sortedSnapshots, summary, unit]);

  const svgHeight = 280;
  const margin = { top: 22, right: 34, bottom: 28, left: 66 };
  const plotW = Math.max(120, chartWidth - margin.left - margin.right);
  const plotH = Math.max(80, svgHeight - margin.top - margin.bottom);

  const chartModel = useMemo(() => {
    if (sortedSnapshots.length === 0) return null;

    const lastSnap = sortedSnapshots[sortedSnapshots.length - 1]!;
    const maxDataXRaw =
      xMode === "time"
        ? Math.max(
            lastSnap.elapsedMs,
            telemetry[telemetry.length - 1]?.elapsedMs ?? 0,
            summary?.totalMs ?? 0,
          )
        : Math.max(
            lastSnap.iter,
            telemetry[telemetry.length - 1]?.iter ?? 0,
            summary?.totalIters ?? 0,
          );

    const xTicksInfo =
      xMode === "time"
        ? niceRuntimeTicks(Math.max(10, maxDataXRaw), 5)
        : niceTicks(0, Math.max(10, maxDataXRaw), 5);

    let xTicks: AxisTick[] = xTicksInfo.ticks;
    const xMaxDomain = Math.max(1, xTicksInfo.domainMax);

    const mapX = (rawX: number): number => {
      if (xMode === "time" && useLogScale) {
        const denom = Math.log10(1 + xMaxDomain);
        const ratio = denom > 0 ? Math.log10(1 + Math.max(0, rawX)) / denom : 0;
        return margin.left + clamp(ratio, 0, 1) * plotW;
      }
      return margin.left + clamp(rawX / xMaxDomain, 0, 1) * plotW;
    };

    if (xMode === "time" && useLogScale) {
      const candidates = [0, 5, 10, 25, 100, 500, 1000, 5000, 10000, 30000, 60000].filter(
        (v) => v <= xMaxDomain * 1.01,
      );
      if (candidates[candidates.length - 1] !== Math.round(xMaxDomain) && xMaxDomain > 10) {
        candidates.push(Math.round(xMaxDomain));
      }
      const chosen: AxisTick[] = [];
      let lastPx = -999;
      for (const v of candidates) {
        const px = mapX(v);
        if (px - lastPx >= 44) {
          chosen.push({
            value: v,
            label: v === 0 ? "0" : formatRuntimeAxisTick(v),
          });
          lastPx = px;
        }
      }
      if (chosen.length >= 2) {
        xTicks = chosen;
      }
    }

    const costs = sortedSnapshots.map((s) => s.travelCost);
    const traceCosts = showTrace
      ? telemetry.map((t) => t.currentCost).filter((v) => Number.isFinite(v))
      : [];
    const allVals = [
      ...costs,
      ...traceCosts,
      ...(refValue !== null ? [refValue] : []),
    ];
    const minYRaw = Math.min(...allVals);
    const maxYRaw = Math.max(...allVals);
    const ySpan = Math.max(1, maxYRaw - minYRaw);
    const yPaddedMin = Math.max(0, minYRaw - ySpan * 0.06);
    const yPaddedMax = maxYRaw + ySpan * 0.06;

    const yTicksInfo =
      unit === "duration"
        ? niceDurationTicks(yPaddedMin, yPaddedMax, 5)
        : niceTicks(yPaddedMin, yPaddedMax, 5);

    const yMinDom = yTicksInfo.domainMin;
    const yMaxDom = Math.max(yMinDom + 1, yTicksInfo.domainMax);

    const mapY = (val: number): number => {
      const ratio = (val - yMinDom) / (yMaxDom - yMinDom);
      return margin.top + (1 - clamp(ratio, 0, 1)) * plotH;
    };

    const points = sortedSnapshots.map((s, idx) => {
      const rawX = xMode === "time" ? s.elapsedMs : s.iter;
      const px = mapX(rawX);
      const py = mapY(s.travelCost);
      const prevCost = idx > 0 ? sortedSnapshots[idx - 1]!.travelCost : null;
      return {
        idx,
        snap: s,
        rawX,
        px,
        py,
        delta: prevCost !== null ? s.travelCost - prevCost : null,
      };
    });

    let stepPath = "";
    if (points.length > 0) {
      stepPath = `M ${points[0]!.px.toFixed(1)} ${points[0]!.py.toFixed(1)}`;
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1]!;
        const curr = points[i]!;
        stepPath += ` L ${curr.px.toFixed(1)} ${prev.py.toFixed(1)} L ${curr.px.toFixed(1)} ${curr.py.toFixed(1)}`;
      }
      const tailX = mapX(maxDataXRaw);
      const tailPt = points[points.length - 1]!;
      if (tailX > tailPt.px) {
        stepPath += ` L ${tailX.toFixed(1)} ${tailPt.py.toFixed(1)}`;
      }
    }

    let tracePath = "";
    if (showTrace && telemetry.length > 1) {
      const step = Math.max(1, Math.floor(telemetry.length / 180));
      const sampled = telemetry.filter((_, i) => i % step === 0 || i === telemetry.length - 1);
      tracePath = sampled
        .map((t, i) => {
          const rx = xMode === "time" ? t.elapsedMs : t.iter;
          return `${i === 0 ? "M" : "L"} ${mapX(rx).toFixed(1)} ${mapY(t.currentCost).toFixed(1)}`;
        })
        .join(" ");
    }

    let tempPath = "";
    if (showTemp && telemetry.length > 1) {
      const temps = telemetry.map((t) => t.temp);
      const tMax = Math.max(1, ...temps);
      const step = Math.max(1, Math.floor(telemetry.length / 180));
      const sampled = telemetry.filter((_, i) => i % step === 0 || i === telemetry.length - 1);
      tempPath = sampled
        .map((t, i) => {
          const rx = xMode === "time" ? t.elapsedMs : t.iter;
          const ty = margin.top + (1 - clamp(t.temp / tMax, 0, 1)) * plotH;
          return `${i === 0 ? "M" : "L"} ${mapX(rx).toFixed(1)} ${ty.toFixed(1)}`;
        })
        .join(" ");
    }

    const firstFeasibleIdx = points.findIndex((p) => p.snap.feasible);
    const bestIdx = points.length - 1;

    return {
      xTicks,
      yTicks: yTicksInfo.ticks,
      points,
      stepPath,
      tracePath,
      tempPath,
      refY: refValue !== null ? mapY(refValue) : null,
      firstFeasibleIdx,
      bestIdx,
      mapX,
      mapY,
    };
  }, [
    sortedSnapshots,
    telemetry,
    summary,
    xMode,
    useLogScale,
    showTrace,
    showTemp,
    refValue,
    unit,
    plotW,
    plotH,
    margin.left,
    margin.top,
  ]);

  const annotations = useMemo(() => {
    if (!chartModel || chartModel.points.length === 0) return [];
    const items: Array<{ key: string; text: string; x: number; y: number; anchor: "start" | "middle" | "end" }> = [];
    const { points, firstFeasibleIdx, bestIdx } = chartModel;

    if (firstFeasibleIdx >= 0) {
      const p = points[firstFeasibleIdx]!;
      const anchor = p.px < margin.left + 64 ? "start" : p.px > margin.left + plotW - 64 ? "end" : "middle";
      const y = p.py - 12 < margin.top + 8 ? p.py + 18 : p.py - 10;
      items.push({ key: "first", text: "First feasible", x: p.px, y, anchor });
    }
    if (bestIdx >= 0 && bestIdx !== firstFeasibleIdx) {
      const p = points[bestIdx]!;
      let anchor: "start" | "middle" | "end" =
        p.px > margin.left + plotW - 64 ? "end" : p.px < margin.left + 64 ? "start" : "middle";
      let y = p.py - 12 < margin.top + 8 ? p.py + 18 : p.py - 10;
      const firstItem = items[0];
      if (firstItem && Math.abs(firstItem.x - p.px) < 92 && Math.abs(firstItem.y - y) < 16) {
        y = p.py + 18 <= margin.top + plotH - 6 ? p.py + 18 : Math.max(margin.top + 10, firstItem.y - 14);
        if (p.px > margin.left + 90) anchor = "end";
      }
      items.push({ key: "best", text: "Best found", x: p.px, y, anchor });
    }
    return items;
  }, [chartModel, margin.left, margin.top, plotW, plotH]);

  const hoveredPoint =
    hoveredIdx !== null && chartModel ? (chartModel.points[hoveredIdx] ?? null) : null;

  const hasHeaderOptions = showTrace || showTemp || manualLogScale !== null;

  return (
    <section
      data-analytics-card="convergence"
      className="flex h-full flex-col rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Convergence</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {unitCaption} over search progress
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showAutoLogChip && (
            <button
              type="button"
              onClick={() => setManualLogScale((prev) => !(prev ?? true))}
              title="Over 70% of improvements occurred in the first 5% of runtime — click to toggle log time axis"
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                useLogScale
                  ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              {useLogScale ? "Log time axis (auto)" : "Linear time"}
            </button>
          )}

          <div
            role="radiogroup"
            aria-label="Convergence X axis"
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={xMode === "time"}
              onClick={() => setXMode("time")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                xMode === "time"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              Time
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={xMode === "iter"}
              onClick={() => setXMode("iter")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                xMode === "iter"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              Iterations
            </button>
          </div>

          <button
            ref={optionsBtnRef}
            type="button"
            aria-label="Chart options"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen((prev) => !prev)}
            title="Chart options"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border text-xs transition-colors ${
              optionsOpen || hasHeaderOptions
                ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <MoreHorizontal strokeWidth={1.75} className="h-4 w-4" />
          </button>
        </div>
      </div>

      {optionsOpen &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={optionsMenuRef}
            role="dialog"
            aria-label="Chart options menu"
            style={{ position: "fixed", top: menuPos.top, left: menuPos.left }}
            className="z-50 w-56 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-float)]"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
                <span>Show exploration trace</span>
                <ToggleSwitch
                  checked={showTrace}
                  onChange={setShowTrace}
                  ariaLabel="Show exploration trace"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
                <span>Log scale</span>
                <ToggleSwitch
                  checked={useLogScale}
                  onChange={(v) => setManualLogScale(v)}
                  disabled={xMode !== "time"}
                  ariaLabel="Log scale"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
                <span>Temperature</span>
                <ToggleSwitch
                  checked={showTemp}
                  onChange={setShowTemp}
                  ariaLabel="Temperature"
                />
              </div>
            </div>
          </div>,
          document.body,
        )}

      <div ref={plotRef} className="relative h-[280px] w-full shrink-0">
        {isSparseRun && sparseSummary ? (
          <div
            data-testid="sparse-convergence-summary"
            className="flex h-full flex-col justify-between py-2"
          >
            <div className="grid grid-cols-2 gap-y-4">
              <div className="pr-4">
                <div className="text-xs text-[var(--text-secondary)]">Initial → Final</div>
                <div className="font-mono-tabular mt-1 text-base font-semibold text-[var(--text-primary)]">
                  {sparseSummary.initialText} → {sparseSummary.finalText}
                </div>
              </div>
              <div className="pl-4">
                <div className="text-xs text-[var(--text-secondary)]">Total improvement</div>
                <div className="font-mono-tabular mt-1 text-base font-semibold text-[var(--text-primary)]">
                  {sparseSummary.pctText}
                </div>
              </div>
              <div className="h-px col-span-2 bg-[var(--border-subtle)]/60" />
              <div className="pr-4">
                <div className="text-xs text-[var(--text-secondary)]">Time to best</div>
                <div className="font-mono-tabular mt-1 text-base font-semibold text-[var(--text-primary)]">
                  {sparseSummary.ttbText}
                </div>
              </div>
              <div className="pl-4">
                <div className="text-xs text-[var(--text-secondary)]">Iterations</div>
                <div className="font-mono-tabular mt-1 text-base font-semibold text-[var(--text-primary)]">
                  {sparseSummary.itersText}
                </div>
              </div>
            </div>
            <p className="pt-2 text-xs text-[var(--text-secondary)]">
              Only {sparseSummary.count}{" "}
              {sparseSummary.count === 1 ? "improvement" : "improvements"} recorded — increase the
              time limit to see convergence
            </p>
          </div>
        ) : !chartModel || chartModel.points.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-secondary)]">
            Run the solver to inspect convergence.
          </div>
        ) : (
          <>
            <svg
              width={chartWidth}
              height={svgHeight}
              viewBox={`0 0 ${chartWidth} ${svgHeight}`}
              className="block h-[280px] w-full select-none overflow-visible"
              aria-label="Convergence chart"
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

              {chartModel.refY !== null && refLabel && (
                <g>
                  <line
                    x1={margin.left}
                    x2={margin.left + plotW}
                    y1={chartModel.refY}
                    y2={chartModel.refY}
                    stroke="var(--text-tertiary)"
                    strokeWidth={1.25}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={margin.left + plotW - 4}
                    y={Math.max(margin.top + 10, chartModel.refY - 5)}
                    textAnchor="end"
                    className="fill-[var(--text-secondary)] text-xs font-medium"
                  >
                    {refLabel}
                  </text>
                </g>
              )}

              {chartModel.tempPath && (
                <path
                  d={chartModel.tempPath}
                  fill="none"
                  stroke="var(--text-tertiary)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
              )}

              {chartModel.tracePath && (
                <path
                  d={chartModel.tracePath}
                  fill="none"
                  stroke="var(--series-muted)"
                  strokeWidth={1}
                  opacity={0.75}
                />
              )}

              <path
                d={chartModel.stepPath}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={2}
                strokeLinejoin="round"
              />

              {chartModel.points.map((pt) => {
                const isSelected = selectedIndex === pt.idx;
                const isHovered = hoveredIdx === pt.idx;
                return (
                  <g key={`pt-${pt.snap.seq}-${pt.idx}`}>
                    {isSelected && (
                      <circle
                        cx={pt.px}
                        cy={pt.py}
                        r={7}
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth={1.5}
                      />
                    )}
                    <circle
                      cx={pt.px}
                      cy={pt.py}
                      r={isHovered || isSelected ? 5 : 4}
                      fill="var(--accent)"
                      stroke="var(--bg-surface)"
                      strokeWidth={2}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(pt.idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => {
                        setReplayIndex(pt.idx);
                        onSelectImprovement?.(pt.idx);
                      }}
                    />
                  </g>
                );
              })}

              {annotations.map((ann) => (
                <text
                  key={ann.key}
                  x={ann.x}
                  y={ann.y}
                  textAnchor={ann.anchor}
                  className="pointer-events-none fill-[var(--text-secondary)] text-xs font-medium"
                >
                  {ann.text}
                </text>
              ))}
            </svg>

            {hoveredPoint && (
              <div
                style={{
                  left: clamp(hoveredPoint.px - 80, 8, Math.max(8, chartWidth - 210)),
                  top: hoveredPoint.py > 120 ? hoveredPoint.py - 84 : hoveredPoint.py + 14,
                }}
                className="pointer-events-none absolute z-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs shadow-[var(--shadow-float)]"
              >
                <div className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                  {formatObjective(hoveredPoint.snap.travelCost, unit, "tooltip")}
                </div>
                <div className="text-[var(--text-secondary)] font-mono-tabular">
                  {xMode === "time"
                    ? formatRuntimeMs(hoveredPoint.snap.elapsedMs)
                    : `${formatCompactCount(hoveredPoint.snap.iter)} iters`}
                  {hoveredPoint.delta !== null
                    ? ` · ${formatObjective(hoveredPoint.delta, unit, "delta")}`
                    : ""}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {!isSparseRun && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full bg-[var(--accent)]" />
            <span>Best cost</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" aria-hidden="true">
              <circle
                cx="5"
                cy="5"
                r="3.5"
                fill="var(--accent)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
            </svg>
            <span>Improvement</span>
          </span>
          {showTrace && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 bg-[var(--series-muted)]" />
              <span>Exploration</span>
            </span>
          )}
          {showTemp && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 border-t border-dashed border-[var(--text-tertiary)]" />
              <span>Temperature</span>
            </span>
          )}
          {refLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 border-t border-dashed border-[var(--text-tertiary)]" />
              <span>{refLabel}</span>
            </span>
          )}
        </div>
      )}
    </section>
  );
}
