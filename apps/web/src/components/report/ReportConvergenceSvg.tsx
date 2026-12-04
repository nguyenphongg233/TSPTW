import React from "react";
import { formatDurationCompact } from "@/lib/geo-time";
import { fmtDurationMs, fmtInt } from "@/lib/report/reportFormat";
import { hasConvergenceCurve, type ReportConvergenceSvgProps } from "./reportTokens";

const VB_W = 700;
const PAD_LEFT = 58;
const PAD_RIGHT = 18;
const PAD_TOP = 22;
const PAD_BOTTOM = 24;

interface Box2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface PlacedMilestoneLabel {
  box: Box2D;
  textX: number;
  textY: number;
  anchor: "start" | "end";
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function boxesOverlap(a: Box2D, b: Box2D): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function f1(n: number): string {
  return n.toFixed(1);
}

function buildYTicks(rawMin: number, rawMax: number): { yMin: number; yMax: number; ticks: number[] } {
  const minInt = Math.floor(rawMin);
  const maxInt = Math.ceil(rawMax);
  if (maxInt - minInt < 3) {
    const mid = Math.round((rawMin + rawMax) / 2);
    const yMin = Math.max(0, mid - 2);
    const yMax = yMin + 3;
    return { yMin, yMax, ticks: [yMin, yMin + 1, yMin + 2, yMax] };
  }

  const rawSpan = rawMax - rawMin;
  const pad = Math.max(1, rawSpan * 0.06);
  const yMin = Math.max(0, Math.floor(rawMin - pad));
  const yMax = Math.max(yMin + 3, Math.ceil(rawMax + pad));
  const span = yMax - yMin;

  const rawTicks = [
    yMin,
    Math.round(yMin + span / 3),
    Math.round(yMin + (2 * span) / 3),
    yMax,
  ];
  const unique = Array.from(new Set(rawTicks)).sort((a, b) => a - b);
  return { yMin, yMax, ticks: unique };
}

function buildXTicks(
  useLogX: boolean,
  minMs: number,
  maxMs: number,
  xOf: (ms: number) => number,
): Array<{ ms: number; x: number; label: string }> {
  const candidates: number[] = [];

  if (useLogX) {
    const logSteps = [
      0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000,
      60000, 120000, 300000, 600000,
    ];
    const inRange = logSteps.filter((v) => v >= minMs * 0.999 && v <= maxMs * 1.001);
    if (inRange.length >= 4 && inRange.length <= 6) {
      candidates.push(...inRange);
    } else if (inRange.length > 6) {
      const targetCount = 5;
      for (let i = 0; i < targetCount; i++) {
        const idx = Math.round((i * (inRange.length - 1)) / (targetCount - 1));
        candidates.push(inRange[idx]!);
      }
    } else {
      const logMin = Math.log10(minMs);
      const logMax = Math.log10(maxMs);
      for (let i = 0; i < 5; i++) {
        candidates.push(Math.pow(10, logMin + ((logMax - logMin) * i) / 4));
      }
    }
  } else {
    for (let i = 0; i < 5; i++) {
      candidates.push(minMs + ((maxMs - minMs) * i) / 4);
    }
  }

  const placed: Array<{ ms: number; x: number; label: string }> = [];
  const usedLabels = new Set<string>();
  for (const ms of candidates) {
    const x = xOf(ms);
    const label = fmtDurationMs(ms);
    if (usedLabels.has(label)) continue;
    if (placed.length > 0 && Math.abs(x - placed[placed.length - 1]!.x) < 52) continue;
    usedLabels.add(label);
    placed.push({ ms, x, label });
    if (placed.length >= 6) break;
  }

  if (placed.length < 2) {
    const startLabel = fmtDurationMs(minMs);
    const endLabel = fmtDurationMs(maxMs);
    if (startLabel !== endLabel) {
      return [
        { ms: minMs, x: xOf(minMs), label: startLabel },
        { ms: maxMs, x: xOf(maxMs), label: endLabel },
      ];
    }
  }

  return placed;
}

function placeMilestoneLabel(
  px: number,
  py: number,
  labelText: string,
  preferOrder: Array<{ dx: number; dy: number; anchor: "start" | "end" }>,
  bounds: Box2D,
  occupied: Box2D[],
): PlacedMilestoneLabel {
  const estW = labelText.length * 5.75 + 6;
  const estH = 13;

  const makeClampedCandidate = (dx: number, dy: number, anchor: "start" | "end"): PlacedMilestoneLabel => {
    const rawX1 = anchor === "start" ? px + dx : px + dx - estW;
    const rawY1 = py + dy - estH + 3;
    const x1 = clamp(rawX1, bounds.x1, Math.max(bounds.x1, bounds.x2 - estW));
    const y1 = clamp(rawY1, bounds.y1, Math.max(bounds.y1, bounds.y2 - estH));
    const box: Box2D = { x1, y1, x2: x1 + estW, y2: y1 + estH };
    const textX = anchor === "start" ? x1 + 2 : box.x2 - 2;
    const textY = y1 + 10;

    const nearestX = clamp(px, box.x1, box.x2);
    const nearestY = clamp(py, box.y1, box.y2);
    const dist = Math.hypot(nearestX - px, nearestY - py);
    const leader = dist > 14 ? { x1: px, y1: py, x2: nearestX, y2: nearestY } : null;
    return { box, textX, textY, anchor, leader };
  };

  for (const pref of preferOrder) {
    const cand = makeClampedCandidate(pref.dx, pref.dy, pref.anchor);
    if (!occupied.some((b) => boxesOverlap(cand.box, b))) {
      return cand;
    }
  }

  // Fallback vertical scan inside plot bounds so two labels never overlap even in tight corners
  const verticalSteps = [-34, -20, 18, 32, -48, 46];
  const horizontalAnchors: Array<{ dx: number; anchor: "start" | "end" }> = [
    { dx: 8, anchor: "start" },
    { dx: -8, anchor: "end" },
    { dx: -estW / 2, anchor: "start" },
  ];

  for (const dy of verticalSteps) {
    for (const h of horizontalAnchors) {
      const cand = makeClampedCandidate(h.dx, dy, h.anchor);
      if (!occupied.some((b) => boxesOverlap(cand.box, b))) {
        return cand;
      }
    }
  }

  return makeClampedCandidate(preferOrder[0]!.dx, preferOrder[0]!.dy, preferOrder[0]!.anchor);
}

/**
 * Pure inline-SVG convergence step-curve for the TSPTW Solution Report.
 * Returns null when fewer than 2 snapshots exist so the layout allocates full vertical budget to the route map.
 */
export function ReportConvergenceSvg({
  model,
  heightPx = 152,
  className,
}: ReportConvergenceSvgProps) {
  if (!hasConvergenceCurve(model)) {
    return null;
  }

  const vbH = Math.max(136, Math.round(heightPx));
  const plotW = VB_W - PAD_LEFT - PAD_RIGHT;
  const plotH = vbH - PAD_TOP - PAD_BOTTOM;

  const pts = [...model.convergence.points].sort(
    (a, b) => a.elapsedMs - b.elapsedMs || a.seq - b.seq,
  );
  const firstMs = Math.max(0, pts[0]!.elapsedMs);
  const trailingRuntimeMs =
    model.header.solutionKind === "best" &&
    model.kpis.runtimeMs !== null &&
    Number.isFinite(model.kpis.runtimeMs)
      ? model.kpis.runtimeMs
      : 0;
  const rawMaxMs = Math.max(
    firstMs,
    pts[pts.length - 1]!.elapsedMs,
    model.convergence.best.elapsedMs,
    trailingRuntimeMs,
  );
  const useLogX = rawMaxMs / Math.max(0.5, firstMs) > 25;

  const posElapsed = pts.filter((p) => p.elapsedMs > 0).map((p) => p.elapsedMs);
  const minPositiveMs = posElapsed.length > 0 ? Math.min(...posElapsed) : 0.5;
  const logMinMs = firstMs > 0 ? firstMs : Math.max(0.1, Math.min(0.5, minPositiveMs * 0.5));
  const logMaxMs = Math.max(logMinMs * 10, rawMaxMs);

  const linMinMs = rawMaxMs - firstMs < 1e-6 ? Math.max(0, firstMs - 1) : firstMs;
  const linMaxMs = rawMaxMs - firstMs < 1e-6 ? rawMaxMs + 1 : rawMaxMs;

  const xOf = (ms: number): number => {
    if (useLogX) {
      const safe = clamp(Math.max(logMinMs, ms), logMinMs, logMaxMs);
      const ratio =
        (Math.log10(safe) - Math.log10(logMinMs)) /
        Math.max(1e-9, Math.log10(logMaxMs) - Math.log10(logMinMs));
      return PAD_LEFT + ratio * plotW;
    }
    const safe = clamp(ms, linMinMs, linMaxMs);
    const ratio = (safe - linMinMs) / Math.max(1e-9, linMaxMs - linMinMs);
    return PAD_LEFT + ratio * plotW;
  };

  const showReference = model.header.feasible && model.quality.referenceValue !== null;
  const yDomainValues = pts.map((p) => p.travelCost);
  yDomainValues.push(model.convergence.best.travelCost);
  if (model.convergence.firstFeasible) {
    yDomainValues.push(model.convergence.firstFeasible.travelCost);
  }
  if (showReference && model.quality.referenceValue !== null) {
    yDomainValues.push(model.quality.referenceValue);
  }

  const { yMin, yMax, ticks: yTicks } = buildYTicks(
    Math.min(...yDomainValues),
    Math.max(...yDomainValues),
  );

  const yOf = (cost: number): number => {
    const ratio = (cost - yMin) / Math.max(1e-9, yMax - yMin);
    return PAD_TOP + plotH - clamp(ratio, 0, 1) * plotH;
  };

  const xTicks = buildXTicks(
    useLogX,
    useLogX ? logMinMs : linMinMs,
    useLogX ? logMaxMs : linMaxMs,
    xOf,
  );

  // Step-curve path (with dashed prefix if initial snapshots are infeasible before first feasible)
  const firstFeasibleIdx = pts.findIndex((p) => p.feasible);
  const buildStepPath = (
    startIdx: number,
    endIdxInclusive: number,
    extendToMaxMs: boolean,
  ): string => {
    if (startIdx > endIdxInclusive || startIdx < 0 || endIdxInclusive >= pts.length) return "";
    const p0 = pts[startIdx]!;
    const cmds = [`M${f1(xOf(p0.elapsedMs))} ${f1(yOf(p0.travelCost))}`];
    for (let i = startIdx + 1; i <= endIdxInclusive; i++) {
      const prev = pts[i - 1]!;
      const cur = pts[i]!;
      const cx = xOf(cur.elapsedMs);
      const prevY = yOf(prev.travelCost);
      const curY = yOf(cur.travelCost);
      cmds.push(`L${f1(cx)} ${f1(prevY)}L${f1(cx)} ${f1(curY)}`);
    }
    const last = pts[endIdxInclusive]!;
    if (extendToMaxMs && rawMaxMs > last.elapsedMs + 1e-6) {
      cmds.push(`L${f1(xOf(rawMaxMs))} ${f1(yOf(last.travelCost))}`);
    }
    return cmds.join("");
  };

  const infeasiblePrefixPath =
    firstFeasibleIdx > 0
      ? buildStepPath(0, firstFeasibleIdx, false)
      : firstFeasibleIdx === -1
        ? buildStepPath(0, pts.length - 1, true)
        : "";
  const feasibleStepPath =
    firstFeasibleIdx >= 0 ? buildStepPath(firstFeasibleIdx, pts.length - 1, true) : "";

  const labelBounds: Box2D = {
    x1: PAD_LEFT + 2,
    y1: 3,
    x2: VB_W - 6,
    y2: PAD_TOP + plotH - 2,
  };
  const occupiedBoxes: Box2D[] = [];

  const formatObjectiveVal = (val: number): string =>
    model.geo ? formatDurationCompact(val) : fmtInt(val);

  // Reference line & right-aligned label
  const refInfo =
    showReference && model.quality.referenceValue !== null
      ? (() => {
          const ry = yOf(model.quality.referenceValue);
          const text = `${model.quality.referenceLabel}: ${formatObjectiveVal(model.quality.referenceValue)}`;
          const estW = text.length * 5.75 + 6;
          const placeAbove = ry - 14 >= labelBounds.y1;
          const textY = placeAbove ? ry - 4 : Math.min(labelBounds.y2 - 2, ry + 11);
          const textX = PAD_LEFT + plotW - 2;
          const box: Box2D = {
            x1: textX - estW,
            y1: textY - 10,
            x2: textX + 2,
            y2: textY + 3,
          };
          occupiedBoxes.push(box);
          return { ry, text, textX, textY };
        })()
      : null;

  // Milestone markers & collision-safe non-overlapping labels
  const ff = model.convergence.firstFeasible;
  const best = model.convergence.best;
  const ffPos = ff ? { x: xOf(ff.elapsedMs), y: yOf(ff.travelCost) } : null;
  const bestPos = { x: xOf(best.elapsedMs), y: yOf(best.travelCost) };

  // Reserve marker circles themselves so labels don't draw directly over the circles
  if (ffPos) {
    occupiedBoxes.push({ x1: ffPos.x - 5, y1: ffPos.y - 5, x2: ffPos.x + 5, y2: ffPos.y + 5 });
  }
  occupiedBoxes.push({
    x1: bestPos.x - 5.5,
    y1: bestPos.y - 5.5,
    x2: bestPos.x + 5.5,
    y2: bestPos.y + 5.5,
  });

  const milestonesClose = ffPos !== null && Math.abs(bestPos.x - ffPos.x) <= 130;

  const ffLabelText = ff ? `First feasible: ${formatObjectiveVal(ff.travelCost)}` : null;
  const bestLabelText = `Best: ${formatObjectiveVal(best.travelCost)} (${fmtDurationMs(best.elapsedMs)})`;

  const ffPlaced =
    ffPos && ffLabelText
      ? (() => {
          const prefs: Array<{ dx: number; dy: number; anchor: "start" | "end" }> = milestonesClose
            ? [
                { dx: -8, dy: -8, anchor: "end" },
                { dx: 8, dy: -8, anchor: "start" },
                { dx: -8, dy: -20, anchor: "end" },
                { dx: 8, dy: -20, anchor: "start" },
              ]
            : [
                { dx: 8, dy: -7, anchor: "start" },
                { dx: -8, dy: -7, anchor: "end" },
                { dx: 8, dy: 14, anchor: "start" },
                { dx: -8, dy: 14, anchor: "end" },
              ];
          const placed = placeMilestoneLabel(ffPos.x, ffPos.y, ffLabelText, prefs, labelBounds, occupiedBoxes);
          occupiedBoxes.push(placed.box);
          return placed;
        })()
      : null;

  const bestPlaced = (() => {
    const prefs: Array<{ dx: number; dy: number; anchor: "start" | "end" }> = milestonesClose
      ? [
          { dx: 8, dy: 15, anchor: "start" },
          { dx: -8, dy: 15, anchor: "end" },
          { dx: 8, dy: -8, anchor: "start" },
          { dx: -8, dy: -8, anchor: "end" },
        ]
      : [
          { dx: -8, dy: -8, anchor: "end" },
          { dx: 8, dy: -8, anchor: "start" },
          { dx: -8, dy: 15, anchor: "end" },
          { dx: 8, dy: 15, anchor: "start" },
        ];
    const placed = placeMilestoneLabel(
      bestPos.x,
      bestPos.y,
      bestLabelText,
      prefs,
      labelBounds,
      occupiedBoxes,
    );
    occupiedBoxes.push(placed.box);
    return placed;
  })();

  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${VB_W} ${vbH}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role="img"
      aria-label={`Convergence trajectory for ${model.header.instanceName}`}
      style={{
        display: "block",
        background: "#FFFFFF",
        border: "1px solid #E2E8F0",
        borderRadius: 3,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <rect x={0} y={0} width={VB_W} height={vbH} rx={3} fill="#FFFFFF" />

      {/* Horizontal Y gridlines & Y ticks */}
      {yTicks.map((tv) => {
        const y = yOf(tv);
        return (
          <g key={`yt-${tv}`}>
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
              {formatObjectiveVal(tv)}
            </text>
          </g>
        );
      })}

      {/* Axes rules */}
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
        <g key={`xt-${idx}-${xt.label}`}>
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

      {useLogX && (
        <text
          x={PAD_LEFT - 6}
          y={PAD_TOP + plotH + 15}
          textAnchor="end"
          fontSize={10}
          fill="var(--rpt-label)"
        >
          log t
        </text>
      )}

      {/* Dashed horizontal Baseline / BKS reference line */}
      {refInfo && (
        <g>
          <line
            x1={PAD_LEFT}
            y1={refInfo.ry}
            x2={PAD_LEFT + plotW}
            y2={refInfo.ry}
            stroke="var(--rpt-label)"
            strokeWidth={1.1}
            strokeDasharray="4 3"
          />
          <text
            x={refInfo.textX}
            y={refInfo.textY}
            textAnchor="end"
            fontSize={10}
            fontWeight={500}
            fill="var(--rpt-ink-muted)"
            stroke="var(--rpt-paper)"
            strokeWidth={3}
            strokeLinejoin="round"
            style={{ paintOrder: "stroke" }}
          >
            {refInfo.text}
          </text>
        </g>
      )}

      {/* Step-curve trajectory */}
      {infeasiblePrefixPath && (
        <path
          d={infeasiblePrefixPath}
          fill="none"
          stroke="var(--rpt-label)"
          strokeWidth={1.4}
          strokeDasharray="3 2"
          strokeLinejoin="round"
        />
      )}
      {feasibleStepPath && (
        <path
          d={feasibleStepPath}
          fill="none"
          stroke="var(--rpt-ink-body)"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      )}

      {/* Milestone leader lines when offset */}
      {ffPlaced?.leader && (
        <line
          x1={ffPlaced.leader.x1}
          y1={ffPlaced.leader.y1}
          x2={ffPlaced.leader.x2}
          y2={ffPlaced.leader.y2}
          stroke="var(--rpt-border-strong)"
          strokeWidth={0.9}
        />
      )}
      {bestPlaced.leader && (
        <line
          x1={bestPlaced.leader.x1}
          y1={bestPlaced.leader.y1}
          x2={bestPlaced.leader.x2}
          y2={bestPlaced.leader.y2}
          stroke="var(--rpt-border-strong)"
          strokeWidth={0.9}
        />
      )}

      {/* 1. First Feasible marker */}
      {ffPos && (
        <circle
          cx={ffPos.x}
          cy={ffPos.y}
          r={4}
          fill="var(--rpt-paper)"
          stroke="var(--rpt-ink)"
          strokeWidth={1.8}
        />
      )}

      {/* 2. Best Found marker */}
      <circle
        cx={bestPos.x}
        cy={bestPos.y}
        r={4.5}
        fill="var(--rpt-status-healthy)"
        stroke="var(--rpt-paper)"
        strokeWidth={1.4}
      />

      {/* Milestone non-overlapping labels */}
      {ffPlaced && ffLabelText && (
        <text
          x={ffPlaced.textX}
          y={ffPlaced.textY}
          textAnchor={ffPlaced.anchor}
          fontSize={10}
          fontWeight={500}
          fill="var(--rpt-ink-body)"
          stroke="var(--rpt-paper)"
          strokeWidth={3}
          strokeLinejoin="round"
          style={{ paintOrder: "stroke" }}
        >
          {ffLabelText}
        </text>
      )}

      <text
        x={bestPlaced.textX}
        y={bestPlaced.textY}
        textAnchor={bestPlaced.anchor}
        fontSize={10}
        fontWeight={600}
        fill="var(--rpt-status-healthy-ink)"
        stroke="var(--rpt-paper)"
        strokeWidth={3}
        strokeLinejoin="round"
        style={{ paintOrder: "stroke" }}
      >
        {bestLabelText}
      </text>
    </svg>
  );
}
