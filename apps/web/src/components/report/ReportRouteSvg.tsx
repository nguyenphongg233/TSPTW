import React, { useId } from "react";
import type { ScheduleRow } from "@/lib/report/reportAnalytics";
import { fmtInt } from "@/lib/report/reportFormat";
import type { ReportRouteSvgProps } from "./reportTokens";

const VB_W = 700;
const LEGEND_H = 26;
const VP_PAD = 16;
const BUCKET_COUNT = 16;

// Decorative route progression endpoints (--rpt-route-start #14B8A6 -> --rpt-route-end #6366F1)
const ROUTE_START_RGB = [20, 184, 166] as const;
const ROUTE_END_RGB = [99, 102, 241] as const;

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface ProjectedStop {
  row: ScheduleRow;
  sx: number;
  sy: number;
  isOutlier: boolean;
  ux: number;
  uy: number;
  outlierDist: number;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sorted[lo]! * (1 - frac) + sorted[hi]! * frac;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function interpolateBucketColor(bucketIndex: number, totalBuckets: number): string {
  const t = totalBuckets <= 1 ? 0 : bucketIndex / (totalBuckets - 1);
  const r = Math.round(ROUTE_START_RGB[0] + (ROUTE_END_RGB[0] - ROUTE_START_RGB[0]) * t);
  const g = Math.round(ROUTE_START_RGB[1] + (ROUTE_END_RGB[1] - ROUTE_START_RGB[1]) * t);
  const b = Math.round(ROUTE_START_RGB[2] + (ROUTE_END_RGB[2] - ROUTE_START_RGB[2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

function f1(n: number): string {
  return n.toFixed(1);
}

function lngToMercX(lng: number): number {
  return (lng + 180) / 360;
}

function latToMercY(lat: number): number {
  const clamped = clamp(lat, -85.0511, 85.0511);
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function formatStopCallout(
  stopId: number,
  geo: { stopNames?: Record<number, string> } | null | undefined,
): string {
  const raw = geo?.stopNames?.[stopId];
  if (raw && raw.trim().length > 0) {
    const clean = raw.trim();
    return clean.length > 18 ? `${clean.slice(0, 17)}…` : clean;
  }
  return `#${stopId}`;
}

/**
 * Pure inline-SVG static 2D route visualization for the TSPTW Solution Report.
 * Batches customer edges into <= 16 progression <path> buckets, clamps spatial outliers
 * to perimeter indicators, and uses grayscale-safe shapes for stop SLA status.
 */
export function ReportRouteSvg({ model, heightPx = 360, className }: ReportRouteSvgProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const clipId = `rpt-route-clip-${rawId}`;
  const frameClipId = `rpt-route-frame-${rawId}`;
  const gradId = `rpt-route-grad-${rawId}`;

  const vbH = Math.max(240, Math.round(heightPx));
  const mapH = vbH - LEGEND_H;

  const validCoords = model.map.coords.filter(
    (c) => Number.isFinite(c.x) && Number.isFinite(c.y),
  );

  if (!model.map.hasCoords || validCoords.length === 0) {
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${VB_W} ${vbH}`}
        preserveAspectRatio="xMidYMid meet"
        className={className}
        role="img"
        aria-label="2D coordinates unavailable for this instance"
        style={{
          display: "block",
          background: "#FFFFFF",
          border: "1px solid #E2E8F0",
          borderRadius: 3,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        <rect x={0} y={0} width={VB_W} height={vbH} rx={3} fill="#FFFFFF" />
        <text
          x={VB_W / 2}
          y={vbH / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={12}
          fill="var(--rpt-ink-muted)"
        >
          2D coordinates unavailable for this instance
        </text>
      </svg>
    );
  }

  const coordMap = new Map<number, { x: number; y: number }>();
  for (const c of validCoords) {
    coordMap.set(c.id, { x: c.x, y: c.y });
  }

  const xs = validCoords.map((c) => c.x).sort((a, b) => a - b);
  const ys = validCoords.map((c) => c.y).sort((a, b) => a - b);

  let baseMinX = validCoords.length >= 20 ? quantile(xs, 0.02) : xs[0]!;
  let baseMaxX = validCoords.length >= 20 ? quantile(xs, 0.98) : xs[xs.length - 1]!;
  if (baseMaxX - baseMinX < 1e-9) {
    baseMinX = xs[0]!;
    baseMaxX = xs[xs.length - 1]!;
  }
  if (baseMaxX - baseMinX < 1e-9) {
    baseMinX -= 1;
    baseMaxX += 1;
  }

  let baseMinY = validCoords.length >= 20 ? quantile(ys, 0.02) : ys[0]!;
  let baseMaxY = validCoords.length >= 20 ? quantile(ys, 0.98) : ys[ys.length - 1]!;
  if (baseMaxY - baseMinY < 1e-9) {
    baseMinY = ys[0]!;
    baseMaxY = ys[ys.length - 1]!;
  }
  if (baseMaxY - baseMinY < 1e-9) {
    baseMinY -= 1;
    baseMaxY += 1;
  }

  const spanX = baseMaxX - baseMinX;
  const spanY = baseMaxY - baseMinY;
  const domMinX = baseMinX - spanX * 0.08;
  const domMaxX = baseMaxX + spanX * 0.08;
  const domMinY = baseMinY - spanY * 0.08;
  const domMaxY = baseMaxY + spanY * 0.08;
  const domSpanX = Math.max(1e-9, domMaxX - domMinX);
  const domSpanY = Math.max(1e-9, domMaxY - domMinY);

  const vpLeft = VP_PAD;
  const vpRight = VB_W - VP_PAD;
  const vpTop = VP_PAD;
  const vpBottom = mapH - VP_PAD;
  const vpCenterX = (vpLeft + vpRight) / 2;
  const vpCenterY = (vpTop + vpBottom) / 2;

  const isGeoProjection = model.profile.coordinateSource === "geo";
  const allGeoPoints = isGeoProjection
    ? [
        ...validCoords.map((c) => ({ x: c.x, y: c.y })),
        ...(model.geo?.routeCoordinates ?? []).map(([x, y]) => ({ x, y })),
      ]
    : [];

  let worldPx = 1;
  let centerMx = 0.5;
  let centerMy = 0.5;
  let geoZoom = 6;
  const basemapTiles: Array<{
    key: string;
    href: string;
    x: number;
    y: number;
    size: number;
  }> = [];

  if (isGeoProjection && allGeoPoints.length > 0) {
    const mxs = allGeoPoints.map((p) => lngToMercX(p.x)).sort((a, b) => a - b);
    const mys = allGeoPoints.map((p) => latToMercY(p.y)).sort((a, b) => a - b);
    const rawMinMx = mxs[0]!;
    const rawMaxMx = mxs[mxs.length - 1]!;
    const rawMinMy = mys[0]!;
    const rawMaxMy = mys[mys.length - 1]!;
    const padMx = Math.max(1e-4, (rawMaxMx - rawMinMx) * 0.12);
    const padMy = Math.max(1e-4, (rawMaxMy - rawMinMy) * 0.12);
    const spanMx = Math.max(2e-4, rawMaxMx - rawMinMx + 2 * padMx);
    const spanMy = Math.max(2e-4, rawMaxMy - rawMinMy + 2 * padMy);

    centerMx = (rawMinMx + rawMaxMx) / 2;
    centerMy = (rawMinMy + rawMaxMy) / 2;
    worldPx = Math.min((vpRight - vpLeft) / spanMx, (vpBottom - vpTop) / spanMy);
    geoZoom = Math.round(clamp(Math.log2(worldPx / 256), 4, 15));

    const numTiles = 1 << geoZoom;
    const tilePx = worldPx / numTiles;
    const mxLeft = centerMx + (0 - vpCenterX) / worldPx;
    const mxRight = centerMx + (VB_W - vpCenterX) / worldPx;
    const myTop = centerMy + (0 - vpCenterY) / worldPx;
    const myBottom = centerMy + (mapH - vpCenterY) / worldPx;

    const txMin = Math.floor(mxLeft * numTiles);
    const txMax = Math.floor(mxRight * numTiles);
    const tyMin = Math.max(0, Math.floor(myTop * numTiles));
    const tyMax = Math.min(numTiles - 1, Math.floor(myBottom * numTiles));

    if ((txMax - txMin + 1) * (tyMax - tyMin + 1) <= 48) {
      for (let tx = txMin; tx <= txMax; tx++) {
        const wrappedTx = ((tx % numTiles) + numTiles) % numTiles;
        for (let ty = tyMin; ty <= tyMax; ty++) {
          const x = vpCenterX + (tx / numTiles - centerMx) * worldPx;
          const y = vpCenterY + (ty / numTiles - centerMy) * worldPx;
          basemapTiles.push({
            key: `${geoZoom}-${wrappedTx}-${ty}`,
            href: `https://tile.openstreetmap.org/${geoZoom}/${wrappedTx}/${ty}.png`,
            x,
            y,
            size: tilePx + 0.6,
          });
        }
      }
    }
  }

  const projectRaw = (x: number, y: number): { sx: number; sy: number } => {
    if (isGeoProjection) {
      return {
        sx: vpCenterX + (lngToMercX(x) - centerMx) * worldPx,
        sy: vpCenterY + (latToMercY(y) - centerMy) * worldPx,
      };
    }
    return {
      sx: vpLeft + ((x - domMinX) / domSpanX) * (vpRight - vpLeft),
      sy: vpBottom - ((y - domMinY) / domSpanY) * (vpBottom - vpTop),
    };
  };

  const clampRayToPerimeter = (rawSx: number, rawSy: number) => {
    const dx = rawSx - vpCenterX;
    const dy = rawSy - vpCenterY;
    const tx = dx > 0 ? (vpRight - vpCenterX) / dx : dx < 0 ? (vpLeft - vpCenterX) / dx : Infinity;
    const ty = dy > 0 ? (vpBottom - vpCenterY) / dy : dy < 0 ? (vpTop - vpCenterY) / dy : Infinity;
    const t = Math.min(1, tx, ty);
    const sx = vpCenterX + dx * t;
    const sy = vpCenterY + dy * t;
    const len = Math.hypot(dx, dy);
    const ux = len > 1e-6 ? dx / len : 1;
    const uy = len > 1e-6 ? dy / len : 0;
    const outlierDist = Math.hypot(rawSx - sx, rawSy - sy);
    return { sx, sy, isOutlier: t < 0.9999, ux, uy, outlierDist };
  };

  const customerRows = model.schedule.filter((r) => !r.isSink);
  const stopCount = customerRows.length > 0 ? customerRows.length : model.header.n;
  const isClosed = model.header.routeMode === "closed";
  const hideHealthyDots = stopCount > 600;
  const mediumDensity = stopCount >= 400 && stopCount <= 600;

  const depotSource =
    model.map.depotCoord && Number.isFinite(model.map.depotCoord.x) && Number.isFinite(model.map.depotCoord.y)
      ? model.map.depotCoord
      : coordMap.get(0) ?? null;

  const depotPoint = depotSource
    ? (() => {
        const raw = projectRaw(depotSource.x, depotSource.y);
        return {
          sx: clamp(raw.sx, 12, VB_W - 12),
          sy: clamp(raw.sy, 12, mapH - 12),
        };
      })()
    : null;

  const projectedStops: ProjectedStop[] = [];
  for (const row of customerRows) {
    const c = coordMap.get(row.stopId);
    if (!c) continue;
    const raw = projectRaw(c.x, c.y);
    const clamped = clampRayToPerimeter(raw.sx, raw.sy);
    projectedStops.push({
      row,
      sx: clamped.sx,
      sy: clamped.sy,
      isOutlier: clamped.isOutlier,
      ux: clamped.ux,
      uy: clamped.uy,
      outlierDist: clamped.outlierDist,
    });
  }

  // Build ordered route edges: either OSRM street polyline or straight stop-to-stop
  const rawStreetCoords =
    isGeoProjection &&
    model.geo?.distanceMetric === "osrm" &&
    model.geo.routeCoordinates &&
    model.geo.routeCoordinates.length >= 2
      ? model.geo.routeCoordinates
      : null;

  const waypoints: Array<{ sx: number; sy: number }> = [];
  if (rawStreetCoords) {
    const stride = Math.max(1, Math.ceil(rawStreetCoords.length / 450));
    for (let i = 0; i < rawStreetCoords.length; i += stride) {
      const [lng, lat] = rawStreetCoords[i]!;
      waypoints.push(projectRaw(lng, lat));
    }
    const lastPt = rawStreetCoords[rawStreetCoords.length - 1]!;
    if ((rawStreetCoords.length - 1) % stride !== 0) {
      waypoints.push(projectRaw(lastPt[0], lastPt[1]));
    }
  } else {
    if (depotPoint) {
      waypoints.push(depotPoint);
    }
    for (const s of projectedStops) {
      waypoints.push({ sx: s.sx, sy: s.sy });
    }
  }

  const edges: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (let i = 0; i + 1 < waypoints.length; i++) {
    edges.push({
      x1: waypoints[i]!.sx,
      y1: waypoints[i]!.sy,
      x2: waypoints[i + 1]!.sx,
      y2: waypoints[i + 1]!.sy,
    });
  }

  // Partition customer edges into <= 16 progression <path> buckets
  const bucketPaths: Array<{ bucket: number; d: string; color: string }> = [];
  if (edges.length > 0) {
    const segsByBucket: string[][] = Array.from({ length: BUCKET_COUNT }, () => []);
    let prevBucket = -1;
    let prevEndX = NaN;
    let prevEndY = NaN;

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]!;
      const b = Math.min(BUCKET_COUNT - 1, Math.floor((i * BUCKET_COUNT) / edges.length));
      if (b === prevBucket && Math.abs(e.x1 - prevEndX) < 1e-4 && Math.abs(e.y1 - prevEndY) < 1e-4) {
        segsByBucket[b]!.push(`L${f1(e.x2)} ${f1(e.y2)}`);
      } else {
        segsByBucket[b]!.push(`M${f1(e.x1)} ${f1(e.y1)}L${f1(e.x2)} ${f1(e.y2)}`);
      }
      prevBucket = b;
      prevEndX = e.x2;
      prevEndY = e.y2;
    }

    for (let b = 0; b < BUCKET_COUNT; b++) {
      if (segsByBucket[b]!.length > 0) {
        bucketPaths.push({
          bucket: b,
          d: segsByBucket[b]!.join(""),
          color: interpolateBucketColor(b, BUCKET_COUNT),
        });
      }
    }
  }

  const fullRouteStrokeD =
    rawStreetCoords && waypoints.length >= 2
      ? waypoints
          .map((w, idx) => `${idx === 0 ? "M" : "L"}${f1(w.sx)} ${f1(w.sy)}`)
          .join("")
      : null;

  const edgeStrokeWidth = stopCount < 150 ? (rawStreetCoords ? 2.1 : 1.7) : stopCount < 400 ? 1.35 : 1.0;

  const returnPathD =
    !rawStreetCoords && isClosed && depotPoint && projectedStops.length > 0
      ? (() => {
          const last = projectedStops[projectedStops.length - 1]!;
          return `M${f1(last.sx)} ${f1(last.sy)}L${f1(depotPoint.sx)} ${f1(depotPoint.sy)}`;
        })()
      : null;

  // Up to 24 spaced directional mid-segment chevrons batched into ONE <path>
  const chevronSegments: string[] = [];
  if (edges.length > 0) {
    const eligibleIndices: number[] = [];
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]!;
      if (Math.hypot(e.x2 - e.x1, e.y2 - e.y1) >= 18) {
        eligibleIndices.push(i);
      }
    }
    const maxChevrons = 24;
    const step = Math.max(1, Math.ceil(eligibleIndices.length / maxChevrons));
    for (let k = 0; k < eligibleIndices.length && chevronSegments.length < maxChevrons; k += step) {
      const e = edges[eligibleIndices[k]!]!;
      const dx = e.x2 - e.x1;
      const dy = e.y2 - e.y1;
      const len = Math.hypot(dx, dy);
      if (len < 18) continue;
      const ux = dx / len;
      const uy = dy / len;
      const mx = (e.x1 + e.x2) / 2;
      const my = (e.y1 + e.y2) / 2;
      const tx = mx + ux * 1.8;
      const ty = my + uy * 1.8;
      const wing = 3.5;
      const spread = 2.3;
      const lx = tx - ux * wing - uy * spread;
      const ly = ty - uy * wing + ux * spread;
      const rx = tx - ux * wing + uy * spread;
      const ry = ty - uy * wing - ux * spread;
      chevronSegments.push(`M${f1(lx)} ${f1(ly)}L${f1(tx)} ${f1(ty)}L${f1(rx)} ${f1(ry)}`);
    }
  }
  const chevronPathD = chevronSegments.join("");

  const inViewportStops = projectedStops.filter((s) => !s.isOutlier);
  const outlierStops = projectedStops.filter((s) => s.isOutlier);

  const healthyStops = inViewportStops.filter((s) => s.row.severity === "feasible");
  const tightStops = inViewportStops.filter((s) => s.row.severity === "tight");
  const violatedStops = inViewportStops.filter((s) => s.row.severity === "violated");

  const isMds = model.profile.coordinateSource === "mds";

  // Occupied label bounding boxes for collision-safe placement
  const occupiedBoxes: LabelBox[] = [];
  if (depotPoint) {
    occupiedBoxes.push({
      x1: depotPoint.sx - 10,
      y1: depotPoint.sy - 10,
      x2: depotPoint.sx + 10,
      y2: depotPoint.sy + 10,
    });
  }
  if (isMds) {
    occupiedBoxes.push({
      x1: VB_W - 134,
      y1: 4,
      x2: VB_W - 6,
      y2: 18,
    });
  }

  // Outlier perimeter indicators (up to 8, prioritized by violated -> tight -> endpoints -> distance)
  const lastCustomerSeq = customerRows.length;
  const outlierRank = (s: ProjectedStop): number => {
    if (s.row.severity === "violated") return 0;
    if (s.row.severity === "tight") return 1;
    if (s.row.seq === 1 || s.row.seq === lastCustomerSeq) return 2;
    return 3;
  };
  const sortedOutliers = [...outlierStops].sort(
    (a, b) =>
      outlierRank(a) - outlierRank(b) ||
      a.row.buffer - b.row.buffer ||
      b.outlierDist - a.outlierDist ||
      a.row.seq - b.row.seq,
  );
  const shownOutliers = sortedOutliers.slice(0, 8);
  const excessOutliers = Math.max(0, sortedOutliers.length - shownOutliers.length);

  const outlierIndicators = shownOutliers.map((s) => {
    const tipX = s.sx + s.ux * 3.2;
    const tipY = s.sy + s.uy * 3.2;
    const baseX = s.sx - s.ux * 2.6;
    const baseY = s.sy - s.uy * 2.6;
    const wing = 3.0;
    const p1x = baseX - s.uy * wing;
    const p1y = baseY + s.ux * wing;
    const p2x = baseX + s.uy * wing;
    const p2y = baseY - s.ux * wing;
    const points = `${f1(tipX)},${f1(tipY)} ${f1(p1x)},${f1(p1y)} ${f1(p2x)},${f1(p2y)}`;

    const fill =
      s.row.severity === "violated"
        ? "var(--rpt-status-violated)"
        : s.row.severity === "tight"
          ? "var(--rpt-status-tight)"
          : "var(--rpt-ink-muted)";
    const textFill =
      s.row.severity === "violated"
        ? "var(--rpt-status-violated-ink)"
        : s.row.severity === "tight"
          ? "var(--rpt-status-tight-ink)"
          : "var(--rpt-ink-muted)";

    const label = formatStopCallout(s.row.stopId, model.geo);
    const estW = label.length * 6.0 + 4;
    const estH = 12;
    const inwardX = clamp(s.sx - s.ux * (estW / 2 + 6), 6 + estW / 2, VB_W - 6 - estW / 2);
    const inwardY = clamp(s.sy - s.uy * 10, 12, mapH - 6);
    const box: LabelBox = {
      x1: inwardX - estW / 2,
      y1: inwardY - estH + 2,
      x2: inwardX + estW / 2,
      y2: inwardY + 2,
    };
    const collides = occupiedBoxes.some((b) => boxesOverlap(box, b));
    if (!collides) {
      occupiedBoxes.push(box);
    }

    return {
      seq: s.row.seq,
      points,
      fill,
      textFill,
      label,
      labelX: inwardX,
      labelY: inwardY,
      showLabel: !collides,
    };
  });

  if (excessOutliers > 0) {
    occupiedBoxes.push({
      x1: VB_W - 110,
      y1: isMds ? 16 : 4,
      x2: VB_W - 6,
      y2: isMds ? 30 : 20,
    });
  }

  // Up to 12 non-overlapping priority stop labels (first stop -> last stop -> violated -> tight)
  const priorityCandidates: ProjectedStop[] = [];
  const seenSeq = new Set<number>();
  const pushCandidate = (s: ProjectedStop | undefined) => {
    if (!s || seenSeq.has(s.row.seq)) return;
    seenSeq.add(s.row.seq);
    priorityCandidates.push(s);
  };

  const sortedViolated = [...violatedStops].sort(
    (a, b) => a.row.buffer - b.row.buffer || a.row.seq - b.row.seq,
  );
  const sortedTight = [...tightStops].sort(
    (a, b) => a.row.buffer - b.row.buffer || a.row.seq - b.row.seq,
  );
  const firstStop = inViewportStops.find((s) => s.row.seq === 1);
  const finalStop = inViewportStops.find((s) => s.row.seq === lastCustomerSeq);

  pushCandidate(firstStop);
  pushCandidate(finalStop);
  for (const s of sortedViolated) pushCandidate(s);
  for (const s of sortedTight) pushCandidate(s);

  const placedLabels: Array<{
    seq: number;
    label: string;
    x: number;
    y: number;
    anchor: "start" | "end";
    fill: string;
  }> = [];

  for (const cand of priorityCandidates) {
    if (placedLabels.length >= 12) break;
    const label = formatStopCallout(cand.row.stopId, model.geo);
    const estW = label.length * 6.0 + 4;
    const estH = 12;
    const offsets: Array<{ dx: number; dy: number; anchor: "start" | "end" }> = [
      { dx: 6, dy: -5, anchor: "start" },
      { dx: -6, dy: -5, anchor: "end" },
      { dx: 6, dy: 11, anchor: "start" },
      { dx: -6, dy: 11, anchor: "end" },
    ];

    for (const off of offsets) {
      const tx = cand.sx + off.dx;
      const ty = cand.sy + off.dy;
      const box: LabelBox =
        off.anchor === "start"
          ? { x1: tx - 1, y1: ty - estH + 2, x2: tx + estW, y2: ty + 2 }
          : { x1: tx - estW, y1: ty - estH + 2, x2: tx + 1, y2: ty + 2 };

      if (box.x1 < 6 || box.x2 > VB_W - 6 || box.y1 < 6 || box.y2 > mapH - 6) {
        continue;
      }
      if (occupiedBoxes.some((b) => boxesOverlap(box, b))) {
        continue;
      }

      occupiedBoxes.push(box);
      const fill =
        cand.row.severity === "violated"
          ? "var(--rpt-status-violated-ink)"
          : cand.row.severity === "tight"
            ? "var(--rpt-status-tight-ink)"
            : "var(--rpt-ink)";
      placedLabels.push({ seq: cand.row.seq, label, x: tx, y: ty, anchor: off.anchor, fill });
      break;
    }
  }

  // Legend layout calculation across 700px bottom strip
  const legendCy = mapH + LEGEND_H / 2;
  const endLabelText = isClosed ? "End (dashed return)" : "End";
  const healthyLabelText = hideHealthyDots ? "On-margin (omitted)" : "On-margin";
  const tightLabelText = `Tight (${fmtInt(model.kpis.tightCount)})`;
  const violatedLabelText = `Violated (${fmtInt(model.kpis.violatedCount)})`;

  const estTextW = (s: string) => s.length * 5.45;
  const itemDepotW = 13 + 5 + estTextW("Depot");
  const itemGradW = estTextW("Start") + 5 + 32 + 5 + estTextW(endLabelText);
  const itemHealthyW = 9 + 4 + estTextW(healthyLabelText);
  const itemTightW = 9 + 4 + estTextW(tightLabelText);
  const itemViolatedW = 9 + 4 + estTextW(violatedLabelText);
  const totalItemsW = itemDepotW + itemGradW + itemHealthyW + itemTightW + itemViolatedW;
  const itemGap = clamp((VB_W - 24 - totalItemsW) / 4, 10, 22);

  const xDepot = 12;
  const xGrad = xDepot + itemDepotW + itemGap;
  const xHealthy = xGrad + itemGradW + itemGap;
  const xTight = xHealthy + itemHealthyW + itemGap;
  const xViolated = xTight + itemTightW + itemGap;

  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${VB_W} ${vbH}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role="img"
      aria-label={`2D route map for ${model.header.instanceName}`}
      style={{
        display: "block",
        background: "#FFFFFF",
        border: "1px solid #E2E8F0",
        borderRadius: 3,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <defs>
        <clipPath id={frameClipId}>
          <rect x={0} y={0} width={VB_W} height={vbH} rx={3} />
        </clipPath>
        <clipPath id={clipId}>
          <rect x={1} y={1} width={VB_W - 2} height={mapH - 1} />
        </clipPath>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--rpt-route-start)" />
          <stop offset="100%" stopColor="var(--rpt-route-end)" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${frameClipId})`}>
        <rect x={0} y={0} width={VB_W} height={vbH} fill="#FFFFFF" />

        <g clipPath={`url(#${clipId})`}>
          {/* Real-world OpenStreetMap / CARTO basemap tiles for Geo instances */}
          {basemapTiles.length > 0 && (
            <g opacity={0.86}>
              {basemapTiles.map((tile) => (
                <image
                  key={tile.key}
                  href={tile.href}
                  x={f1(tile.x)}
                  y={f1(tile.y)}
                  width={f1(tile.size)}
                  height={f1(tile.size)}
                  preserveAspectRatio="none"
                />
              ))}
            </g>
          )}

          {/* Crisp white halo under OSRM road route for map readability */}
          {fullRouteStrokeD && (
            <path
              d={fullRouteStrokeD}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={edgeStrokeWidth + 2.0}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.9}
            />
          )}

          {/* Batched progression route buckets (<= 16 <path> elements even for N = 1000) */}
          {bucketPaths.map((bp) => (
            <path
              key={bp.bucket}
              d={bp.d}
              fill="none"
              stroke={bp.color}
              strokeWidth={edgeStrokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Closed-TSPTW dashed return leg */}
          {returnPathD && (
            <path
              d={returnPathD}
              fill="none"
              stroke="var(--rpt-route-end)"
              strokeWidth={edgeStrokeWidth}
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
          )}

          {/* Batched directional mid-segment chevrons (single <path>) */}
          {chevronPathD.length > 0 && (
            <path
              d={chevronPathD}
              fill="none"
              stroke="var(--rpt-ink-muted)"
              strokeWidth={1.15}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.78}
            />
          )}

          {/* Healthy stops: omitted when N > 600, compact for 400..600, standard for N < 400 */}
          {!hideHealthyDots &&
            healthyStops.map((s) => (
              <circle
                key={`h-${s.row.seq}`}
                cx={s.sx}
                cy={s.sy}
                r={mediumDensity ? 2.0 : 3.2}
                fill="var(--rpt-status-healthy)"
                stroke="var(--rpt-paper)"
                strokeWidth={mediumDensity ? 0.7 : 1.1}
              />
            ))}

          {/* Tight stops: grayscale-distinct upward triangle ▲ */}
          {tightStops.map((s) => {
            const top = mediumDensity ? 4.0 : 4.8;
            const bot = mediumDensity ? 2.9 : 3.4;
            const halfW = mediumDensity ? 3.7 : 4.4;
            const pts = `${f1(s.sx)},${f1(s.sy - top)} ${f1(s.sx - halfW)},${f1(s.sy + bot)} ${f1(s.sx + halfW)},${f1(s.sy + bot)}`;
            return (
              <polygon
                key={`t-${s.row.seq}`}
                points={pts}
                fill="var(--rpt-status-tight)"
                stroke="var(--rpt-paper)"
                strokeWidth={mediumDensity ? 1.0 : 1.2}
                strokeLinejoin="round"
              />
            );
          })}

          {/* Violated stops: rose circle + crisp white ✕ cross */}
          {violatedStops.map((s) => {
            const r = mediumDensity ? 4.2 : 4.8;
            const c = mediumDensity ? 1.8 : 2.1;
            const crossD = `M${f1(s.sx - c)} ${f1(s.sy - c)}L${f1(s.sx + c)} ${f1(s.sy + c)}M${f1(s.sx + c)} ${f1(s.sy - c)}L${f1(s.sx - c)} ${f1(s.sy + c)}`;
            return (
              <g key={`v-${s.row.seq}`}>
                <circle
                  cx={s.sx}
                  cy={s.sy}
                  r={r}
                  fill="var(--rpt-status-violated)"
                  stroke="var(--rpt-paper)"
                  strokeWidth={1.2}
                />
                <path
                  d={crossD}
                  fill="none"
                  stroke="var(--rpt-paper)"
                  strokeWidth={1.35}
                  strokeLinecap="round"
                />
              </g>
            );
          })}

          {/* Clamped perimeter outlier indicators (up to 8) */}
          {outlierIndicators.map((ind) => (
            <g key={`out-${ind.seq}`}>
              <polygon
                points={ind.points}
                fill={ind.fill}
                stroke="var(--rpt-paper)"
                strokeWidth={1.0}
                strokeLinejoin="round"
              />
              {ind.showLabel && (
                <text
                  x={ind.labelX}
                  y={ind.labelY}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  fill={ind.textFill}
                  stroke="var(--rpt-paper)"
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  style={{ paintOrder: "stroke" }}
                >
                  {ind.label}
                </text>
              )}
            </g>
          ))}

          {isMds && (
            <text
              x={VB_W - 8}
              y={14}
              textAnchor="end"
              fontSize={10}
              fill="var(--rpt-label)"
              stroke="var(--rpt-paper)"
              strokeWidth={2.8}
              strokeLinejoin="round"
              style={{ paintOrder: "stroke" }}
            >
              Projected layout (MDS)
            </text>
          )}

          {excessOutliers > 0 && (
            <text
              x={VB_W - 8}
              y={isMds ? 26 : 14}
              textAnchor="end"
              fontSize={10}
              fill="var(--rpt-ink-muted)"
              stroke="var(--rpt-paper)"
              strokeWidth={3}
              strokeLinejoin="round"
              style={{ paintOrder: "stroke" }}
            >
              +{fmtInt(excessOutliers)} off-frame
            </text>
          )}

          {/* Depot always rendered on top as 15x15 dark rounded square with bold white D */}
          {depotPoint && (
            <g>
              <rect
                x={depotPoint.sx - 7.5}
                y={depotPoint.sy - 7.5}
                width={15}
                height={15}
                rx={3.5}
                fill="var(--rpt-ink)"
                stroke="var(--rpt-paper)"
                strokeWidth={1.5}
              />
              <text
                x={depotPoint.sx}
                y={depotPoint.sy + 0.5}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={10}
                fontWeight={700}
                fill="var(--rpt-paper)"
              >
                D
              </text>
            </g>
          )}

          {/* Collision-safe priority stop labels (<= 12) */}
          {placedLabels.map((lbl) => (
            <text
              key={`lbl-${lbl.seq}`}
              x={lbl.x}
              y={lbl.y}
              textAnchor={lbl.anchor}
              fontSize={10}
              fontWeight={600}
              fill={lbl.fill}
              stroke="var(--rpt-paper)"
              strokeWidth={3}
              strokeLinejoin="round"
              style={{ paintOrder: "stroke" }}
            >
              {lbl.label}
            </text>
          ))}

          {basemapTiles.length > 0 && (
            <text
              x={VB_W - 6}
              y={mapH - 5}
              textAnchor="end"
              fontSize={8.5}
              fill="var(--rpt-label)"
              stroke="var(--rpt-paper)"
              strokeWidth={2.5}
              strokeLinejoin="round"
              style={{ paintOrder: "stroke" }}
            >
              © OpenStreetMap contributors
            </text>
          )}
        </g>

        {/* Bottom 26px legend strip */}
        <rect x={0} y={mapH} width={VB_W} height={LEGEND_H} fill="var(--rpt-subtle)" />
        <line
          x1={0}
          y1={mapH}
          x2={VB_W}
          y2={mapH}
          stroke="var(--rpt-hairline)"
          strokeWidth={1}
        />

        {/* 1. Depot */}
        <g>
          <rect
            x={xDepot}
            y={legendCy - 6.5}
            width={13}
            height={13}
            rx={3}
            fill="var(--rpt-ink)"
          />
          <text
            x={xDepot + 6.5}
            y={legendCy + 0.4}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10}
            fontWeight={700}
            fill="var(--rpt-paper)"
          >
            D
          </text>
          <text
            x={xDepot + 18}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-body)"
          >
            Depot
          </text>
        </g>

        {/* 2. Start [gradient] End */}
        <g>
          <text x={xGrad} y={legendCy + 3.5} fontSize={10} fill="var(--rpt-ink-muted)">
            Start
          </text>
          <rect
            x={xGrad + estTextW("Start") + 5}
            y={legendCy - 2.5}
            width={32}
            height={5}
            rx={2.5}
            fill={`url(#${gradId})`}
          />
          <text
            x={xGrad + estTextW("Start") + 5 + 32 + 5}
            y={legendCy + 3.5}
            fontSize={10}
            fill="var(--rpt-ink-muted)"
          >
            {endLabelText}
          </text>
        </g>

        {/* 3. Healthy */}
        <g>
          <circle
            cx={xHealthy + 4}
            cy={legendCy}
            r={3.2}
            fill={hideHealthyDots ? "var(--rpt-subtle)" : "var(--rpt-status-healthy)"}
            stroke="var(--rpt-status-healthy)"
            strokeWidth={1.2}
          />
          <text
            x={xHealthy + 12}
            y={legendCy + 3.5}
            fontSize={10}
            fill={hideHealthyDots ? "var(--rpt-ink-muted)" : "var(--rpt-ink-body)"}
          >
            {healthyLabelText}
          </text>
        </g>

        {/* 4. Tight */}
        <g>
          <polygon
            points={`${f1(xTight + 4.5)},${f1(legendCy - 4)} ${f1(xTight + 0.5)},${f1(legendCy + 3)} ${f1(xTight + 8.5)},${f1(legendCy + 3)}`}
            fill="var(--rpt-status-tight)"
          />
          <text x={xTight + 13} y={legendCy + 3.5} fontSize={10} fill="var(--rpt-ink-body)">
            {tightLabelText}
          </text>
        </g>

        {/* 5. Violated */}
        <g>
          <circle
            cx={xViolated + 4.5}
            cy={legendCy}
            r={4.2}
            fill="var(--rpt-status-violated)"
          />
          <path
            d={`M${f1(xViolated + 2.7)} ${f1(legendCy - 1.8)}L${f1(xViolated + 6.3)} ${f1(legendCy + 1.8)}M${f1(xViolated + 6.3)} ${f1(legendCy - 1.8)}L${f1(xViolated + 2.7)} ${f1(legendCy + 1.8)}`}
            fill="none"
            stroke="var(--rpt-paper)"
            strokeWidth={1.25}
            strokeLinecap="round"
          />
          <text x={xViolated + 13} y={legendCy + 3.5} fontSize={10} fill="var(--rpt-ink-body)">
            {violatedLabelText}
          </text>
        </g>
      </g>
    </svg>
  );
}
