import React from "react";
import { fmtDurationMs } from "@/lib/report/reportFormat";
import type { WeightSeries } from "@/lib/report/reportAnalytics";
import type { ReportWeightEvolutionSvgProps } from "./reportTokens";

const VB_W = 700;
const PAD_LEFT = 46;
const PAD_RIGHT = 18;
const PAD_TOP = 14;
const PAD_BOTTOM = 22;
const ROW_H = 17;

/** 7 distinct, print-legible editorial colors so every operator curve is clearly identifiable. */
const SERIES_PALETTE = [
  "#4F46E5", // Indigo
  "#059669", // Emerald
  "#D97706", // Amber
  "#0284C7", // Sky
  "#DB2777", // Rose-Pink
  "#7C3AED", // Violet
  "#475569", // Slate-600
  "#0D9488", // Teal
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function f1(n: number): string {
  return n.toFixed(1);
}

function buildLinePath(
  points: Array<{ elapsedMs: number; weight: number }>,
  xOf: (ms: number) => number,
  yOf: (w: number) => number,
): string {
  if (points.length === 0) return "";
  const cmds: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!;
    cmds.push(`${i === 0 ? "M" : "L"}${f1(xOf(pt.elapsedMs))} ${f1(yOf(pt.weight))}`);
  }
  return cmds.join("");
}

export function ReportWeightEvolutionSvg({
  model,
  heightPx = 205,
  className,
}: ReportWeightEvolutionSvgProps) {
  const evolution = model.analytics.weightEvolution;
  if (!evolution || evolution.series.length === 0) {
    return null;
  }

  const orderedSeries: Array<{
    series: WeightSeries;
    color: string;
    dashed: boolean;
    strokeWidth: number;
    strokeOpacity: number;
  }> = [...evolution.series]
    .sort((a, b) => b.finalWeight - a.finalWeight || a.name.localeCompare(b.name))
    .map((series, idx) => ({
      series,
      color: SERIES_PALETTE[idx % SERIES_PALETTE.length]!,
      dashed: series.kind === "repair",
      strokeWidth: series.highlighted ? 2.0 : 1.35,
      strokeOpacity: series.highlighted ? 1 : 0.85,
    }));

  // 4-column multi-row legend so ALL operators render in full with zero truncation and zero "+N more"
  const cols = Math.min(4, Math.max(1, orderedSeries.length));
  const legendRows = Math.ceil(orderedSeries.length / cols);
  const legendH = legendRows * ROW_H + 12;

  const vbH = Math.max(180, Math.round(heightPx));
  const legendY = vbH - legendH;
  const plotBottom = legendY - PAD_BOTTOM;
  const plotW = VB_W - PAD_LEFT - PAD_RIGHT;
  const plotH = Math.max(60, plotBottom - PAD_TOP);

  const rawMinW = evolution.minWeight;
  const rawMaxW = evolution.maxWeight;
  const flatY = rawMaxW - rawMinW < 1e-6;
  const yMin = flatY ? Math.max(0, rawMinW - 0.5) : rawMinW;
  const yMax = flatY ? rawMaxW + 0.5 : rawMaxW;
  const ySpan = Math.max(1e-6, yMax - yMin);

  const yTicks = [0, 1, 2, 3].map((i) => yMin + (ySpan * i) / 3);

  const maxElapsedMs = Math.max(1, evolution.maxElapsedMs);
  const xTicks = [0, 1, 2, 3, 4].map((i) => {
    const ms = (maxElapsedMs * i) / 4;
    return {
      ms,
      x: PAD_LEFT + (i / 4) * plotW,
      label: fmtDurationMs(ms),
    };
  });

  const xOf = (ms: number): number => {
    const ratio = clamp(ms / maxElapsedMs, 0, 1);
    return PAD_LEFT + ratio * plotW;
  };

  const yOf = (w: number): number => {
    const ratio = clamp((w - yMin) / ySpan, 0, 1);
    return PAD_TOP + plotH - ratio * plotH;
  };

  // Draw secondary curves first, then top-3 highlighted curves on top
  const drawOrder = [...orderedSeries].reverse();
  const colWidth = (VB_W - 28) / cols;

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${VB_W} ${vbH}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role="img"
      aria-label={`Adaptive operator weight evolution for ${model.header.instanceName}`}
      style={{
        display: "block",
        background: "#FFFFFF",
        border: "1px solid var(--rpt-hairline)",
        borderRadius: 3,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <rect
        x={0.5}
        y={0.5}
        width={VB_W - 1}
        height={vbH - 1}
        rx={3}
        fill="#FFFFFF"
        stroke="var(--rpt-hairline)"
        strokeWidth={1}
      />

      {/* Horizontal gridlines & right-aligned Y ticks */}
      {yTicks.map((tv, idx) => {
        const y = yOf(tv);
        return (
          <g key={`yt-${idx}`}>
            <line
              x1={PAD_LEFT}
              y1={y}
              x2={PAD_LEFT + plotW}
              y2={y}
              stroke="var(--rpt-track)"
              strokeWidth={1}
            />
            <text
              x={PAD_LEFT - 6}
              y={y + 3.5}
              textAnchor="end"
              fontSize={10}
              fill="var(--rpt-label)"
            >
              {tv.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* Axes */}
      <line
        x1={PAD_LEFT}
        y1={PAD_TOP}
        x2={PAD_LEFT}
        y2={PAD_TOP + plotH}
        stroke="var(--rpt-border-strong)"
        strokeWidth={1}
      />
      <line
        x1={PAD_LEFT}
        y1={PAD_TOP + plotH}
        x2={PAD_LEFT + plotW}
        y2={PAD_TOP + plotH}
        stroke="var(--rpt-border-strong)"
        strokeWidth={1}
      />

      {/* X ticks */}
      {xTicks.map((xt, idx) => (
        <g key={`xt-${idx}`}>
          <line
            x1={xt.x}
            y1={PAD_TOP + plotH}
            x2={xt.x}
            y2={PAD_TOP + plotH + 4}
            stroke="var(--rpt-border-strong)"
            strokeWidth={1}
          />
          <text
            x={clamp(xt.x, PAD_LEFT + 14, VB_W - 18)}
            y={PAD_TOP + plotH + 15}
            textAnchor="middle"
            fontSize={10}
            fill="var(--rpt-label)"
          >
            {xt.label}
          </text>
        </g>
      ))}

      {/* All operator series with full color distinction */}
      {drawOrder.map((entry, idx) => (
        <path
          key={`series-${entry.series.kind}-${entry.series.name}-${idx}`}
          d={buildLinePath(entry.series.points, xOf, yOf)}
          fill="none"
          stroke={entry.color}
          strokeWidth={entry.strokeWidth}
          strokeOpacity={entry.strokeOpacity}
          strokeDasharray={entry.dashed ? "5 2.5" : undefined}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}

      {/* Complete multi-row bottom legend strip (all operators, zero "+N more", zero truncation) */}
      <rect
        x={1}
        y={legendY}
        width={VB_W - 2}
        height={legendH - 1}
        fill="var(--rpt-subtle)"
      />
      <line
        x1={1}
        y1={legendY}
        x2={VB_W - 1}
        y2={legendY}
        stroke="var(--rpt-hairline)"
        strokeWidth={1}
      />

      {orderedSeries.map((entry, idx) => {
        const row = Math.floor(idx / cols);
        const col = idx % cols;
        const x = 14 + col * colWidth;
        const y = legendY + 14 + row * ROW_H;
        return (
          <g key={`leg-${entry.series.kind}-${entry.series.name}-${idx}`}>
            <line
              x1={x}
              y1={y - 3}
              x2={x + 14}
              y2={y - 3}
              stroke={entry.color}
              strokeWidth={entry.strokeWidth}
              strokeOpacity={entry.strokeOpacity}
              strokeDasharray={entry.dashed ? "4 2" : undefined}
              strokeLinecap="round"
            />
            <text
              x={x + 19}
              y={y}
              fontSize={10}
              fontWeight={entry.series.highlighted ? 600 : 400}
              fill={entry.series.highlighted ? "var(--rpt-ink)" : "var(--rpt-ink-body)"}
            >
              {entry.series.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
