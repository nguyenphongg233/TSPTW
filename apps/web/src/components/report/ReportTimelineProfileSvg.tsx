import React, { useId } from "react";
import type { ScheduleRow } from "@/lib/report/reportAnalytics";
import { fmtInt } from "@/lib/report/reportFormat";
import type { ReportTimelineProfileSvgProps } from "./reportTokens";

const VB_W = 700;
const PAD_LEFT = 58;
const PAD_RIGHT = 18;
const PAD_TOP = 24;
const LEGEND_H = 26;
const GAP_BETWEEN_PANELS = 24;
const X_AXIS_H = 18;
const X_INSET = 4;

const MAX_CORRIDOR_BINS = 220;
const MAX_TRAJECTORY_POINTS = 220;
const MAX_BAR_BINS = 200;
const MAX_TIGHT_MARKERS = 20;
const MAX_VIOLATED_MARKERS = 30;
const MAX_LABELS_PER_SEVERITY = 4;

interface Box2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface PlacedLabel {
  box: Box2D;
  textX: number;
  textY: number;
  anchor: "start" | "middle" | "end";
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

interface CorridorPoint {
  x: number;
  opens: number;
  closes: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function f1(n: number): string {
  return n.toFixed(1);
}

function boxesOverlap(a: Box2D, b: Box2D): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function estTextWidth(text: string, fontSize = 10): number {
  return text.length * fontSize * 0.58 + 4;
}

function buildZeroBasedTicks(rawMax: number, targetCount: 3 | 4): { yMax: number; ticks: number[] } {
  const safeMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 1;
  const padded = safeMax * 1.05;
  const yMax = Math.max(1, Math.ceil(padded));

  const raw: number[] = [];
  for (let i = 0; i < targetCount; i++) {
    raw.push(Math.round((yMax * i) / (targetCount - 1)));
  }
  const ticks = Array.from(new Set(raw)).sort((a, b) => a - b);
  return { yMax, ticks };
}

function placePointLabel(
  px: number,
  py: number,
  text: string,
  bounds: Box2D,
  placed: Box2D[],
  fontSize = 10,
): PlacedLabel | null {
  const w = estTextWidth(text, fontSize);
  const h = fontSize + 3;

  const candidates: Array<{
    dx: number;
    dy: number;
    anchor: "start" | "middle" | "end";
  }> = [
    { dx: 0, dy: -9, anchor: "middle" },
    { dx: 0, dy: 15, anchor: "middle" },
    { dx: 7, dy: -4, anchor: "start" },
    { dx: -7, dy: -4, anchor: "end" },
    { dx: 7, dy: 11, anchor: "start" },
    { dx: -7, dy: 11, anchor: "end" },
    { dx: 0, dy: -20, anchor: "middle" },
    { dx: 0, dy: 25, anchor: "middle" },
  ];

  for (const cand of candidates) {
    let textX = px + cand.dx;
    let textY = py + cand.dy;

    let x1 =
      cand.anchor === "start" ? textX : cand.anchor === "end" ? textX - w : textX - w / 2;
    let x2 = x1 + w;
    let y1 = textY - fontSize;
    let y2 = y1 + h;

    if (x1 < bounds.x1) {
      const shift = bounds.x1 - x1;
      x1 += shift;
      x2 += shift;
      textX += shift;
    } else if (x2 > bounds.x2) {
      const shift = x2 - bounds.x2;
      x1 -= shift;
      x2 -= shift;
      textX -= shift;
    }

    if (y1 < bounds.y1) {
      const shift = bounds.y1 - y1;
      y1 += shift;
      y2 += shift;
      textY += shift;
    } else if (y2 > bounds.y2) {
      const shift = y2 - bounds.y2;
      y1 -= shift;
      y2 -= shift;
      textY -= shift;
    }

    const box: Box2D = { x1: x1 - 2, y1: y1 - 1, x2: x2 + 2, y2: y2 + 1 };
    if (placed.some((existing) => boxesOverlap(existing, box))) continue;

    placed.push(box);

    const boxCx = (x1 + x2) / 2;
    const boxCy = (y1 + y2) / 2;
    const dist = Math.hypot(boxCx - px, boxCy - py);
    const leader =
      dist > 16
        ? {
            x1: px,
            y1: py,
            x2: clamp(px, x1 + 2, x2 - 2),
            y2: boxCy < py ? y2 : y1,
          }
        : null;

    return { box, textX, textY, anchor: cand.anchor, leader };
  }

  return null;
}

function buildCorridorSamples(
  customers: ScheduleRow[],
  xOfSeq: (seq: number) => number,
): CorridorPoint[] {
  const n = customers.length;
  if (n <= MAX_CORRIDOR_BINS) {
    return customers.map((c) => ({
      x: xOfSeq(c.seq),
      opens: c.opens,
      closes: c.closes,
    }));
  }

  const samples: CorridorPoint[] = [];
  for (let b = 0; b < MAX_CORRIDOR_BINS; b++) {
    const start = Math.floor((b * n) / MAX_CORRIDOR_BINS);
    const end = Math.max(start + 1, Math.floor(((b + 1) * n) / MAX_CORRIDOR_BINS));
    let minOpens = Infinity;
    let maxCloses = -Infinity;
    for (let i = start; i < end; i++) {
      const row = customers[i]!;
      if (row.opens < minOpens) minOpens = row.opens;
      if (row.closes > maxCloses) maxCloses = row.closes;
    }
    const firstSeq = customers[start]!.seq;
    const lastSeq = customers[end - 1]!.seq;
    const x =
      b === 0
        ? xOfSeq(customers[0]!.seq)
        : b === MAX_CORRIDOR_BINS - 1
          ? xOfSeq(customers[n - 1]!.seq)
          : xOfSeq((firstSeq + lastSeq) / 2);
    samples.push({ x, opens: minOpens, closes: maxCloses });
  }
  return samples;
}

function buildTrajectoryPoints(
  customers: ScheduleRow[],
  preservedSeqs: Set<number>,
): ScheduleRow[] {
  const n = customers.length;
  if (n <= MAX_TRAJECTORY_POINTS) return customers;

  const pickedIndices = new Set<number>();
  pickedIndices.add(0);
  pickedIndices.add(n - 1);

  for (let i = 0; i < n; i++) {
    if (preservedSeqs.has(customers[i]!.seq)) {
      pickedIndices.add(i);
    }
  }

  const remainingBudget = Math.max(2, MAX_TRAJECTORY_POINTS - pickedIndices.size);
  for (let b = 0; b < remainingBudget; b++) {
    const start = Math.floor((b * n) / remainingBudget);
    const end = Math.max(start + 1, Math.floor(((b + 1) * n) / remainingBudget));
    const mid = Math.floor((start + end - 1) / 2);
    pickedIndices.add(mid);
  }

  return Array.from(pickedIndices)
    .sort((a, b) => a - b)
    .map((idx) => customers[idx]!);
}

/**
 * Pure inline-SVG synchronized 2-panel Route Timeline & Buffer Profile hero visual:
 * - Top panel: Time-window corridor [Opens, Closes], finish trajectory, and SLA bottleneck markers.
 * - Bottom panel: Peak-preserving batched leg travel & diagonal-hatched wait spikes with extremes callouts.
 * - Keeps SVG DOM tiny (< 12 paths even at N = 1000) with zero text below 10px.
 */
export function ReportTimelineProfileSvg({
  model,
  heightPx = 420,
  className,
}: ReportTimelineProfileSvgProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const frameClipId = `rpt-tl-frame-${rawId}`;
  const topClipId = `rpt-tl-top-${rawId}`;
  const botClipId = `rpt-tl-bot-${rawId}`;
  const waitHatchId = `rpt-tl-wait-hatch-${rawId}`;

  const vbH = Math.max(280, Math.round(heightPx));
  const customers = model.schedule.filter((r) => !r.isSink);

  if (customers.length === 0) {
    return (
      <svg
        viewBox={`0 0 ${VB_W} ${vbH}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        className={className}
        role="img"
        aria-label="Route timeline and buffer profile — no schedule data"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <rect
          x={0.5}
          y={0.5}
          width={VB_W - 1}
          height={vbH - 1}
          rx={3}
          fill="var(--rpt-paper)"
          stroke="var(--rpt-hairline)"
          strokeWidth={1}
        />
        <text
          x={VB_W / 2}
          y={vbH / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={11}
          fill="var(--rpt-ink-muted)"
        >
          No customer schedule stops available for timeline profile.
        </text>
      </svg>
    );
  }

  const n = customers.length;
  const plotLeft = PAD_LEFT;
  const plotRight = VB_W - PAD_RIGHT;
  const plotW = plotRight - plotLeft;
  const innerLeft = plotLeft + X_INSET;
  const innerRight = plotRight - X_INSET;
  const innerW = Math.max(1, innerRight - innerLeft);

  const legendTop = vbH - LEGEND_H;
  const availPlotH = Math.max(120, legendTop - PAD_TOP - GAP_BETWEEN_PANELS - X_AXIS_H);
  const topH = Math.round(availPlotH * 0.64);
  const botH = availPlotH - topH;

  const topY0 = PAD_TOP;
  const topY1 = topY0 + topH;
  const sepY = topY1 + 6;
  const botY0 = topY1 + GAP_BETWEEN_PANELS;
  const botY1 = botY0 + botH;

  const minSeq = customers[0]!.seq;
  const maxSeq = customers[n - 1]!.seq;
  const seqSpan = Math.max(1, maxSeq - minSeq);

  const xOfSeq = (seq: number): number =>
    n <= 1 ? plotLeft + plotW / 2 : innerLeft + ((seq - minSeq) / seqSpan) * innerW;

  // --- Top Panel: Corridor & Finish Trajectory ---
  let maxTimeRaw = 1;
  for (let i = 0; i < n; i++) {
    const c = customers[i]!;
    if (c.closes > maxTimeRaw) maxTimeRaw = c.closes;
    if (c.finish > maxTimeRaw) maxTimeRaw = c.finish;
  }
  const topScale = buildZeroBasedTicks(maxTimeRaw, 4);
  const yTop = (val: number): number =>
    topY1 - (clamp(val, 0, topScale.yMax) / topScale.yMax) * topH;

  const corridorSamples = buildCorridorSamples(customers, xOfSeq);

  let corridorFillPath = "";
  let corridorCeilPath = "";
  let corridorFloorPath = "";

  if (corridorSamples.length === 1) {
    const pt = corridorSamples[0]!;
    const xL = clamp(pt.x - 12, plotLeft + 2, plotRight - 24);
    const xR = xL + 24;
    const yC = yTop(pt.closes);
    const yO = yTop(pt.opens);
    corridorFillPath = `M${f1(xL)} ${f1(yC)}L${f1(xR)} ${f1(yC)}L${f1(xR)} ${f1(yO)}L${f1(xL)} ${f1(yO)}Z`;
    corridorCeilPath = `M${f1(xL)} ${f1(yC)}L${f1(xR)} ${f1(yC)}`;
    corridorFloorPath = `M${f1(xL)} ${f1(yO)}L${f1(xR)} ${f1(yO)}`;
  } else {
    const ceilParts: string[] = [];
    const floorParts: string[] = [];
    const floorReverseParts: string[] = [];
    for (let i = 0; i < corridorSamples.length; i++) {
      const pt = corridorSamples[i]!;
      const cmd = i === 0 ? "M" : "L";
      ceilParts.push(`${cmd}${f1(pt.x)} ${f1(yTop(pt.closes))}`);
      floorParts.push(`${cmd}${f1(pt.x)} ${f1(yTop(pt.opens))}`);
    }
    for (let i = corridorSamples.length - 1; i >= 0; i--) {
      const pt = corridorSamples[i]!;
      floorReverseParts.push(`L${f1(pt.x)} ${f1(yTop(pt.opens))}`);
    }
    corridorCeilPath = ceilParts.join("");
    corridorFloorPath = floorParts.join("");
    corridorFillPath = `${corridorCeilPath}${floorReverseParts.join("")}Z`;
  }

  // Violated & Tight stops (capped & prioritized by worst buffer)
  const violatedAll = customers
    .filter((c) => c.severity === "violated")
    .sort((a, b) => a.buffer - b.buffer);
  const violatedDrawn = violatedAll.slice(0, MAX_VIOLATED_MARKERS);

  const tightAll = customers
    .filter((c) => c.severity === "tight")
    .sort((a, b) => a.buffer - b.buffer);
  const tightDrawn = tightAll.slice(0, MAX_TIGHT_MARKERS);

  const preservedSeqs = new Set<number>();
  for (const r of violatedDrawn) preservedSeqs.add(r.seq);
  for (const r of tightDrawn) preservedSeqs.add(r.seq);

  const trajectoryRows = buildTrajectoryPoints(customers, preservedSeqs);
  const trajectoryPath =
    trajectoryRows.length > 1
      ? trajectoryRows
          .map((c, idx) => `${idx === 0 ? "M" : "L"}${f1(xOfSeq(c.seq))} ${f1(yTop(c.finish))}`)
          .join("")
      : "";

  // Batched marker paths
  const crossHalf = 3.6;
  const violatedCrossPath = violatedDrawn
    .map((c) => {
      const cx = xOfSeq(c.seq);
      const cy = yTop(c.finish);
      return `M${f1(cx - crossHalf)} ${f1(cy - crossHalf)}L${f1(cx + crossHalf)} ${f1(cy + crossHalf)}M${f1(cx + crossHalf)} ${f1(cy - crossHalf)}L${f1(cx - crossHalf)} ${f1(cy + crossHalf)}`;
    })
    .join("");

  const tightTriPath = tightDrawn
    .map((c) => {
      const cx = xOfSeq(c.seq);
      const cy = yTop(c.finish);
      return `M${f1(cx)} ${f1(cy - 4.4)}L${f1(cx - 4.1)} ${f1(cy + 3.0)}L${f1(cx + 4.1)} ${f1(cy + 3.0)}Z`;
    })
    .join("");

  // Collision-checked marker labels in top panel
  const topLabelBounds: Box2D = {
    x1: plotLeft + 2,
    y1: topY0 + 2,
    x2: plotRight - 2,
    y2: topY1 - 2,
  };
  const topPlacedBoxes: Box2D[] = [];

  const violatedLabels: Array<{ row: ScheduleRow; placed: PlacedLabel }> = [];
  for (const row of violatedDrawn) {
    if (violatedLabels.length >= MAX_LABELS_PER_SEVERITY) break;
    const text = `#${row.stopId}`;
    const placed = placePointLabel(
      xOfSeq(row.seq),
      yTop(row.finish),
      text,
      topLabelBounds,
      topPlacedBoxes,
      10,
    );
    if (placed) violatedLabels.push({ row, placed });
  }

  const tightLabels: Array<{ row: ScheduleRow; placed: PlacedLabel }> = [];
  for (const row of tightDrawn) {
    if (tightLabels.length >= MAX_LABELS_PER_SEVERITY) break;
    const text = `#${row.stopId}`;
    const placed = placePointLabel(
      xOfSeq(row.seq),
      yTop(row.finish),
      text,
      topLabelBounds,
      topPlacedBoxes,
      10,
    );
    if (placed) tightLabels.push({ row, placed });
  }

  // --- Bottom Panel: Leg Travel & Wait Spikes ---
  let maxSpikeRaw = 1;
  for (let i = 0; i < n; i++) {
    const c = customers[i]!;
    const total = c.leg + c.wait;
    if (total > maxSpikeRaw) maxSpikeRaw = total;
  }
  const botScale = buildZeroBasedTicks(maxSpikeRaw, 3);
  const yBot = (val: number): number =>
    botY1 - (clamp(val, 0, botScale.yMax) / botScale.yMax) * botH;

  const barBins = Math.min(n, MAX_BAR_BINS);
  const slotW = innerW / Math.max(1, barBins);
  const barW = clamp(slotW * 0.68, 1.4, 8);
  const halfBarW = barW / 2;

  const legBarParts: string[] = [];
  const waitBarParts: string[] = [];

  for (let b = 0; b < barBins; b++) {
    const start = Math.floor((b * n) / barBins);
    const end = Math.max(start + 1, Math.floor(((b + 1) * n) / barBins));
    let peakRow = customers[start]!;
    let peakTotal = peakRow.leg + peakRow.wait;
    for (let i = start + 1; i < end; i++) {
      const candidate = customers[i]!;
      const total = candidate.leg + candidate.wait;
      if (total > peakTotal) {
        peakTotal = total;
        peakRow = candidate;
      }
    }

    const bx = xOfSeq(peakRow.seq);
    const legTopY = yBot(peakRow.leg);
    if (peakRow.leg > 0) {
      legBarParts.push(`M${f1(bx)} ${f1(botY1)}V${f1(legTopY)}`);
    }
    if (peakRow.wait > 0) {
      const waitTopY = yBot(peakRow.leg + peakRow.wait);
      const rectH = Math.max(1.2, legTopY - waitTopY);
      const yStart = legTopY - rectH;
      waitBarParts.push(
        `M${f1(bx - halfBarW)} ${f1(yStart)}H${f1(bx + halfBarW)}V${f1(legTopY)}H${f1(bx - halfBarW)}Z`,
      );
    }
  }

  const legBarsPath = legBarParts.join("");
  const waitBarsPath = waitBarParts.join("");

  // Extremes callouts in bottom panel
  const botLabelBounds: Box2D = {
    x1: plotLeft + 2,
    y1: botY0 + 2,
    x2: plotRight - 2,
    y2: botY1 - 2,
  };
  const botPlacedBoxes: Box2D[] = [];

  const rowBySeq = new Map<number, ScheduleRow>();
  for (const c of customers) rowBySeq.set(c.seq, c);

  let longestLegCallout: {
    px: number;
    py: number;
    text: string;
    placed: PlacedLabel;
  } | null = null;
  const ll = model.economics.longestLeg;
  if (ll && ll.travel > 0) {
    const targetSeq = ll.isReturnLeg ? maxSeq : clamp(ll.toSeq, minSeq, maxSeq);
    const px = xOfSeq(targetSeq);
    const py = yBot(ll.travel);
    const text = `Longest leg: ${fmtInt(ll.travel)} (#${ll.fromStopId} → #${ll.toStopId})`;
    const placed = placePointLabel(px, py, text, botLabelBounds, botPlacedBoxes, 10);
    if (placed) {
      longestLegCallout = { px, py, text, placed };
    }
  }

  let peakWaitCallout: {
    px: number;
    py: number;
    text: string;
    placed: PlacedLabel;
  } | null = null;
  const pw = model.economics.peakWaitStop;
  if (pw && pw.waitTime > 0) {
    const matched = rowBySeq.get(pw.seq);
    const targetSeq = clamp(pw.seq, minSeq, maxSeq);
    const px = xOfSeq(targetSeq);
    const totalHeight = matched ? matched.leg + matched.wait : pw.waitTime;
    const py = yBot(totalHeight);
    const text = `Peak wait: ${fmtInt(pw.waitTime)} (#${pw.stopId})`;
    const placed = placePointLabel(px, py, text, botLabelBounds, botPlacedBoxes, 10);
    if (placed) {
      peakWaitCallout = { px, py, text, placed };
    }
  }

  // --- Shared X-axis Ticks (Seq 1 → N) ---
  const xTickIndices =
    n === 1
      ? [0]
      : Array.from(
          new Set([
            0,
            Math.round((n - 1) * 0.25),
            Math.round((n - 1) * 0.5),
            Math.round((n - 1) * 0.75),
            n - 1,
          ]),
        ).sort((a, b) => a - b);

  const xTicks: Array<{ seq: number; x: number; label: string; anchor: "start" | "middle" | "end" }> =
    [];
  for (let i = 0; i < xTickIndices.length; i++) {
    const idx = xTickIndices[i]!;
    const seq = customers[idx]!.seq;
    const x = xOfSeq(seq);
    const isFirst = i === 0;
    const isLast = i === xTickIndices.length - 1;
    if (!isFirst && !isLast && xTicks.length > 0) {
      const prev = xTicks[xTicks.length - 1]!;
      const lastX = xOfSeq(customers[n - 1]!.seq);
      if (Math.abs(x - prev.x) < 52 || Math.abs(lastX - x) < 52) continue;
    }
    const anchor: "start" | "middle" | "end" =
      n === 1 ? "middle" : isFirst ? "start" : isLast ? "end" : "middle";
    xTicks.push({
      seq,
      x,
      label: `Seq ${fmtInt(seq)}`,
      anchor,
    });
  }

  // --- Bottom Legend Strip Layout ---
  const legendCy = legendTop + LEGEND_H / 2;
  const legendItems = [
    { key: "window", iconW: 12, label: "Window [Opens–Closes]" },
    { key: "finish", iconW: 14, label: "Finish" },
    { key: "tight", iconW: 9, label: `Tight (${fmtInt(model.kpis.tightCount)})` },
    { key: "violated", iconW: 9, label: `Violated (${fmtInt(model.kpis.violatedCount)})` },
    { key: "wait", iconW: 12, label: "Wait" },
  ] as const;

  const itemWidths = legendItems.map((item) => item.iconW + 5 + estTextWidth(item.label, 10));
  const totalItemsW = itemWidths.reduce((acc, w) => acc + w, 0);
  const gapCount = legendItems.length - 1;
  const legendGap = clamp((VB_W - 36 - totalItemsW) / gapCount, 12, 34);
  const groupW = totalItemsW + legendGap * gapCount;
  const legendStartX = Math.max(14, (VB_W - groupW) / 2);

  const legendPositions: number[] = [];
  let cursorX = legendStartX;
  for (let i = 0; i < legendItems.length; i++) {
    legendPositions.push(cursorX);
    cursorX += itemWidths[i]! + legendGap;
  }

  return (
    <svg
      viewBox={`0 0 ${VB_W} ${vbH}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role="img"
      aria-label={`Route timeline and buffer profile across ${n} stops`}
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <defs>
        <clipPath id={frameClipId}>
          <rect x={0.5} y={0.5} width={VB_W - 1} height={vbH - 1} rx={3} />
        </clipPath>
        <clipPath id={topClipId}>
          <rect x={plotLeft} y={topY0 - 2} width={plotW} height={topH + 4} />
        </clipPath>
        <clipPath id={botClipId}>
          <rect x={plotLeft} y={botY0 - 2} width={plotW} height={botH + 4} />
        </clipPath>
        <pattern
          id={waitHatchId}
          width={5}
          height={5}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={5} height={5} fill="var(--rpt-util-waiting)" />
          <line
            x1={0}
            y1={0}
            x2={0}
            y2={5}
            stroke="var(--rpt-util-waiting-stroke)"
            strokeWidth={1.6}
          />
        </pattern>
      </defs>

      {/* Outer Frame */}
      <rect
        x={0.5}
        y={0.5}
        width={VB_W - 1}
        height={vbH - 1}
        rx={3}
        fill="var(--rpt-paper)"
        stroke="var(--rpt-hairline)"
        strokeWidth={1}
      />

      <g clipPath={`url(#${frameClipId})`}>
        {/* ==================== TOP PANEL: CORRIDOR & FINISH ==================== */}
        <text
          x={plotLeft}
          y={14}
          fontSize={10}
          fontWeight={600}
          letterSpacing="0.06em"
          fill="var(--rpt-label)"
        >
          TIME-WINDOW CORRIDOR &amp; FINISH TRAJECTORY
        </text>

        {/* Top Panel Horizontal Gridlines & Y Ticks */}
        {topScale.ticks.map((tick) => {
          const y = yTop(tick);
          return (
            <g key={`top-y-${tick}`}>
              <line
                x1={plotLeft}
                y1={y}
                x2={plotRight}
                y2={y}
                stroke={tick === 0 ? "var(--rpt-border-strong)" : "var(--rpt-hairline)"}
                strokeWidth={tick === 0 ? 1 : 0.75}
              />
              <text
                x={plotLeft - 7}
                y={y + 3.5}
                textAnchor="end"
                fontSize={10}
                fill="var(--rpt-label)"
              >
                {fmtInt(tick)}
              </text>
            </g>
          );
        })}

        {/* Corridor Band, Bounds & Finish Trajectory */}
        <g clipPath={`url(#${topClipId})`}>
          {corridorFillPath && (
            <path d={corridorFillPath} fill="var(--rpt-track)" fillOpacity={0.95} />
          )}
          {corridorCeilPath && (
            <path
              d={corridorCeilPath}
              fill="none"
              stroke="var(--rpt-border-strong)"
              strokeWidth={0.9}
              strokeLinejoin="round"
            />
          )}
          {corridorFloorPath && (
            <path
              d={corridorFloorPath}
              fill="none"
              stroke="var(--rpt-border-strong)"
              strokeWidth={0.9}
              strokeLinejoin="round"
            />
          )}
          {trajectoryPath && (
            <path
              d={trajectoryPath}
              fill="none"
              stroke="var(--rpt-util-driving)"
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {trajectoryRows.length === 1 && (
            <circle
              cx={xOfSeq(trajectoryRows[0]!.seq)}
              cy={yTop(trajectoryRows[0]!.finish)}
              r={3}
              fill="var(--rpt-util-driving)"
              stroke="var(--rpt-paper)"
              strokeWidth={1}
            />
          )}

          {/* Tight Stop Markers (Amber ▲) */}
          {tightTriPath && (
            <path
              d={tightTriPath}
              fill="var(--rpt-status-tight)"
              stroke="var(--rpt-paper)"
              strokeWidth={1.2}
              strokeLinejoin="round"
            />
          )}

          {/* Violated Stop Markers (Rose ✕ with white halo) */}
          {violatedCrossPath && (
            <>
              <path
                d={violatedCrossPath}
                fill="none"
                stroke="var(--rpt-paper)"
                strokeWidth={3.4}
                strokeLinecap="round"
              />
              <path
                d={violatedCrossPath}
                fill="none"
                stroke="var(--rpt-status-violated)"
                strokeWidth={1.7}
                strokeLinecap="round"
              />
            </>
          )}
        </g>

        {/* Top Panel Marker Labels (Collision-Checked) */}
        {violatedLabels.map(({ row, placed }) => (
          <g key={`v-lbl-${row.seq}`}>
            {placed.leader && (
              <line
                x1={placed.leader.x1}
                y1={placed.leader.y1}
                x2={placed.leader.x2}
                y2={placed.leader.y2}
                stroke="var(--rpt-status-violated)"
                strokeWidth={0.8}
                strokeDasharray="2 1.5"
              />
            )}
            <text
              x={placed.textX}
              y={placed.textY}
              textAnchor={placed.anchor}
              fontSize={10}
              fontWeight={600}
              fill="var(--rpt-status-violated-ink)"
              stroke="var(--rpt-paper)"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              #{row.stopId}
            </text>
          </g>
        ))}

        {tightLabels.map(({ row, placed }) => (
          <g key={`t-lbl-${row.seq}`}>
            {placed.leader && (
              <line
                x1={placed.leader.x1}
                y1={placed.leader.y1}
                x2={placed.leader.x2}
                y2={placed.leader.y2}
                stroke="var(--rpt-status-tight)"
                strokeWidth={0.8}
                strokeDasharray="2 1.5"
              />
            )}
            <text
              x={placed.textX}
              y={placed.textY}
              textAnchor={placed.anchor}
              fontSize={10}
              fontWeight={600}
              fill="var(--rpt-status-tight-ink)"
              stroke="var(--rpt-paper)"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              #{row.stopId}
            </text>
          </g>
        ))}

        {/* ==================== PANEL SEPARATOR ==================== */}
        <line
          x1={plotLeft}
          y1={sepY}
          x2={plotRight}
          y2={sepY}
          stroke="var(--rpt-hairline)"
          strokeWidth={1}
        />

        {/* ==================== BOTTOM PANEL: LEG TRAVEL & WAIT SPIKES ==================== */}
        <text
          x={plotLeft}
          y={botY0 - 6}
          fontSize={10}
          fontWeight={600}
          letterSpacing="0.06em"
          fill="var(--rpt-label)"
        >
          LEG TRAVEL &amp; WAIT SPIKES
        </text>

        {/* Bottom Panel Horizontal Gridlines & Y Ticks */}
        {botScale.ticks.map((tick) => {
          const y = yBot(tick);
          return (
            <g key={`bot-y-${tick}`}>
              <line
                x1={plotLeft}
                y1={y}
                x2={plotRight}
                y2={y}
                stroke={tick === 0 ? "var(--rpt-border-strong)" : "var(--rpt-hairline)"}
                strokeWidth={tick === 0 ? 1 : 0.75}
              />
              <text
                x={plotLeft - 7}
                y={y + 3.5}
                textAnchor="end"
                fontSize={10}
                fill="var(--rpt-label)"
              >
                {fmtInt(tick)}
              </text>
            </g>
          );
        })}

        {/* Batched Leg & Wait Bars (<= 2 <path> elements total) */}
        <g clipPath={`url(#${botClipId})`}>
          {legBarsPath && (
            <path
              d={legBarsPath}
              fill="none"
              stroke="var(--rpt-util-driving)"
              strokeWidth={barW}
              strokeLinecap="butt"
              strokeOpacity={0.82}
            />
          )}
          {waitBarsPath && (
            <path
              d={waitBarsPath}
              fill={`url(#${waitHatchId})`}
              stroke="var(--rpt-util-waiting-stroke)"
              strokeWidth={0.65}
            />
          )}
        </g>

        {/* Bottom Panel Extremes Callouts */}
        {longestLegCallout && (
          <g>
            {longestLegCallout.placed.leader && (
              <line
                x1={longestLegCallout.placed.leader.x1}
                y1={longestLegCallout.placed.leader.y1}
                x2={longestLegCallout.placed.leader.x2}
                y2={longestLegCallout.placed.leader.y2}
                stroke="var(--rpt-util-driving)"
                strokeWidth={0.85}
              />
            )}
            <circle
              cx={longestLegCallout.px}
              cy={longestLegCallout.py}
              r={2.6}
              fill="var(--rpt-util-driving)"
              stroke="var(--rpt-paper)"
              strokeWidth={1}
            />
            <text
              x={longestLegCallout.placed.textX}
              y={longestLegCallout.placed.textY}
              textAnchor={longestLegCallout.placed.anchor}
              fontSize={10}
              fontWeight={600}
              fill="var(--rpt-ink-body)"
              stroke="var(--rpt-paper)"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {longestLegCallout.text}
            </text>
          </g>
        )}

        {peakWaitCallout && (
          <g>
            {peakWaitCallout.placed.leader && (
              <line
                x1={peakWaitCallout.placed.leader.x1}
                y1={peakWaitCallout.placed.leader.y1}
                x2={peakWaitCallout.placed.leader.x2}
                y2={peakWaitCallout.placed.leader.y2}
                stroke="var(--rpt-ink-muted)"
                strokeWidth={0.85}
              />
            )}
            <circle
              cx={peakWaitCallout.px}
              cy={peakWaitCallout.py}
              r={2.6}
              fill="var(--rpt-ink-muted)"
              stroke="var(--rpt-paper)"
              strokeWidth={1}
            />
            <text
              x={peakWaitCallout.placed.textX}
              y={peakWaitCallout.placed.textY}
              textAnchor={peakWaitCallout.placed.anchor}
              fontSize={10}
              fontWeight={600}
              fill="var(--rpt-ink-body)"
              stroke="var(--rpt-paper)"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {peakWaitCallout.text}
            </text>
          </g>
        )}

        {/* ==================== SHARED X-AXIS (SEQ 1 → N) ==================== */}
        {xTicks.map((tick) => (
          <g key={`x-tick-${tick.seq}`}>
            <line
              x1={tick.x}
              y1={botY1}
              x2={tick.x}
              y2={botY1 + 3.5}
              stroke="var(--rpt-border-strong)"
              strokeWidth={1}
            />
            <text
              x={tick.x}
              y={botY1 + 13.5}
              textAnchor={tick.anchor}
              fontSize={10}
              fill="var(--rpt-label)"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* ==================== BOTTOM LEGEND STRIP ==================== */}
        <rect x={0} y={legendTop} width={VB_W} height={LEGEND_H} fill="var(--rpt-subtle)" />
        <line
          x1={0}
          y1={legendTop}
          x2={VB_W}
          y2={legendTop}
          stroke="var(--rpt-hairline)"
          strokeWidth={1}
        />

        {/* 1. Window [Opens–Closes] */}
        <g>
          <rect
            x={legendPositions[0]!}
            y={legendCy - 4.5}
            width={12}
            height={9}
            rx={1.5}
            fill="var(--rpt-track)"
            stroke="var(--rpt-border-strong)"
            strokeWidth={1}
          />
          <text
            x={legendPositions[0]! + 17}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-body)"
          >
            {legendItems[0].label}
          </text>
        </g>

        {/* 2. Finish */}
        <g>
          <line
            x1={legendPositions[1]!}
            y1={legendCy}
            x2={legendPositions[1]! + 14}
            y2={legendCy}
            stroke="var(--rpt-util-driving)"
            strokeWidth={2}
            strokeLinecap="round"
          />
          <text
            x={legendPositions[1]! + 19}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-body)"
          >
            {legendItems[1].label}
          </text>
        </g>

        {/* 3. Tight */}
        <g>
          <polygon
            points={`${f1(legendPositions[2]! + 4.5)},${f1(legendCy - 4)} ${f1(legendPositions[2]! + 0.5)},${f1(legendCy + 3.2)} ${f1(legendPositions[2]! + 8.5)},${f1(legendCy + 3.2)}`}
            fill="var(--rpt-status-tight)"
          />
          <text
            x={legendPositions[2]! + 14}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-body)"
          >
            {legendItems[2].label}
          </text>
        </g>

        {/* 4. Violated */}
        <g>
          <path
            d={`M${f1(legendPositions[3]! + 1.5)} ${f1(legendCy - 3)}L${f1(legendPositions[3]! + 7.5)} ${f1(legendCy + 3)}M${f1(legendPositions[3]! + 7.5)} ${f1(legendCy - 3)}L${f1(legendPositions[3]! + 1.5)} ${f1(legendCy + 3)}`}
            fill="none"
            stroke="var(--rpt-status-violated)"
            strokeWidth={1.7}
            strokeLinecap="round"
          />
          <text
            x={legendPositions[3]! + 14}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-body)"
          >
            {legendItems[3].label}
          </text>
        </g>

        {/* 5. Wait */}
        <g>
          <rect
            x={legendPositions[4]!}
            y={legendCy - 4.5}
            width={12}
            height={9}
            rx={1.5}
            fill={`url(#${waitHatchId})`}
            stroke="var(--rpt-util-waiting-stroke)"
            strokeWidth={0.9}
          />
          <text
            x={legendPositions[4]! + 17}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-body)"
          >
            {legendItems[4].label}
          </text>
        </g>
      </g>
    </svg>
  );
}
