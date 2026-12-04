"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Crosshair,
  Info,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Network,
  Palette,
  Plus,
  PlusCircle,
  Tag,
} from "lucide-react";
import type { Coordinate2D, CustomerWindow } from "@tsptw/shared";
import { ToggleSwitch } from "@/components/ui/primitives";
import { deriveGanttStops, type GanttStop } from "@/lib/gantt-schedule";
import { getTerminology } from "@/lib/ui-labels";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
} from "@/store/workbench-store";

export interface EdgeOverlayData {
  added: Set<string>;
  removed: Array<[number, number]>;
}

export interface RouteCanvasProps {
  edgeOverlay?: EdgeOverlayData | null;
  fitTrigger?: number;
}

type ToolMode = "select" | "place";
type CanvasBgMode = "grid" | "dots" | "none";
type FitMode = "cluster" | "all";
type StatusCategory = "feasible" | "tight" | "violated";

interface CameraState {
  tx: number;
  ty: number;
  zoom: number;
}

interface CameraAnimation {
  startTime: number;
  duration: number;
  from: CameraState;
  to: CameraState;
}

interface DragState {
  kind: "none" | "pan" | "node";
  pointerId: number;
  startScreenX: number;
  startScreenY: number;
  startTx: number;
  startTy: number;
  nodeId: number | null;
  moved: boolean;
}

interface Bounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface OffscreenIndicator {
  id: number;
  x: number;
  y: number;
  angleDeg: number;
  severity: "depot" | "violated" | "tight" | "feasible" | "unsolved";
}

interface ClusterBadge {
  sx: number;
  sy: number;
  r: number;
  count: number;
  dominant: "violated" | "tight" | "feasible" | "unsolved";
  dimmed: boolean;
}

interface CanvasPalette {
  bg: string;
  gridDot: string;
  gridMinor: string;
  gridMajor: string;
  gridAxis: string;
  depotFill: string;
  depotRing: string;
  depotText: string;
  unsolvedFill: string;
  unsolvedStroke: string;
  feasible: string;
  feasibleStroke: string;
  tightFill: string;
  tightStroke: string;
  violated: string;
  violatedStroke: string;
  clusterFill: string;
  clusterText: string;
  halo: string;
  haloGlow: string;
  edgeDefault: string;
  candidateEdge: string;
  edgeAdded: string;
  edgeAddedGlow: string;
  edgeRemoved: string;
  edgeRemovedGlow: string;
  dimNode: string;
  labelText: string;
  labelStroke: string;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 12;
const SPATIAL_CELL_SIZE = 24;
const DRAG_THRESHOLD_PX = 4;
const MINIMAP_W = 140;
const MINIMAP_H = 100;
const MINIMAP_PAD = 8;

const DARK_PALETTE: CanvasPalette = {
  bg: "#0E1523",
  gridDot: "rgba(148, 163, 184, 0.22)",
  gridMinor: "rgba(255, 255, 255, 0.035)",
  gridMajor: "rgba(255, 255, 255, 0.06)",
  gridAxis: "rgba(148, 163, 184, 0.08)",
  depotFill: "#E2E8F0",
  depotRing: "#0E1523",
  depotText: "#0B1220",
  unsolvedFill: "#64748B",
  unsolvedStroke: "#0E1523",
  feasible: "#10B981",
  feasibleStroke: "#0E1523",
  tightFill: "#0E1523",
  tightStroke: "#F59E0B",
  violated: "#F43F5E",
  violatedStroke: "#0E1523",
  clusterFill: "#111827",
  clusterText: "#F8FAFC",
  halo: "#34D399",
  haloGlow: "rgba(52, 211, 153, 0.22)",
  edgeDefault: "#94A3B8",
  candidateEdge: "rgba(148, 163, 184, 0.2)",
  edgeAdded: "#3B82F6",
  edgeAddedGlow: "rgba(59, 130, 246, 0.18)",
  edgeRemoved: "#FB7185",
  edgeRemovedGlow: "rgba(251, 113, 133, 0.16)",
  dimNode: "#64748B",
  labelText: "#F8FAFC",
  labelStroke: "rgba(14, 21, 35, 0.94)",
};

const LIGHT_PALETTE: CanvasPalette = {
  bg: "#FAFBFD",
  gridDot: "rgba(148, 163, 184, 0.35)",
  gridMinor: "rgba(148, 163, 184, 0.10)",
  gridMajor: "rgba(148, 163, 184, 0.18)",
  gridAxis: "rgba(203, 213, 225, 0.24)",
  depotFill: "#0F172A",
  depotRing: "#FFFFFF",
  depotText: "#FFFFFF",
  unsolvedFill: "#64748B",
  unsolvedStroke: "#FFFFFF",
  feasible: "#4338CA",
  feasibleStroke: "#FFFFFF",
  tightFill: "#FFFBEB",
  tightStroke: "#D97706",
  violated: "#E11D48",
  violatedStroke: "#FFFFFF",
  clusterFill: "#FFFFFF",
  clusterText: "#0F172A",
  halo: "#059669",
  haloGlow: "rgba(16, 185, 129, 0.18)",
  edgeDefault: "#475569",
  candidateEdge: "rgba(203, 213, 225, 0.4)",
  edgeAdded: "#3B82F6",
  edgeAddedGlow: "rgba(59, 130, 246, 0.16)",
  edgeRemoved: "#FB7185",
  edgeRemovedGlow: "rgba(251, 113, 133, 0.14)",
  dimNode: "#94A3B8",
  labelText: "#1E293B",
  labelStroke: "rgba(250, 251, 253, 0.94)",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Math.abs(value - Math.round(value)) < 0.005
    ? String(Math.round(value))
    : value.toFixed(1);
}

function temporalColorForRatio(t: number): string {
  const c = clamp(t, 0, 1);
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [4, 120, 87]],
    [0.35, [37, 99, 235]],
    [0.7, [124, 58, 237]],
    [1.0, [194, 65, 12]],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, rgb0] = stops[i]!;
    const [t1, rgb1] = stops[i + 1]!;
    if (c <= t1) {
      const f = t1 > t0 ? (c - t0) / (t1 - t0) : 0;
      const r = Math.round(rgb0[0] + (rgb1[0] - rgb0[0]) * f);
      const g = Math.round(rgb0[1] + (rgb1[1] - rgb0[1]) * f);
      const b = Math.round(rgb0[2] + (rgb1[2] - rgb0[2]) * f);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return "rgb(194, 65, 12)";
}

function routeTemporalColor(t: number): string {
  const c = clamp(t, 0, 1);
  const r = Math.round(129 + (49 - 129) * c);
  const g = Math.round(140 + (46 - 140) * c);
  const b = Math.round(248 + (129 - 248) * c);
  return `rgb(${r}, ${g}, ${b})`;
}

const ROUTE_TIME_BUCKET_COUNT = 16;
const ROUTE_TIME_BUCKETS: string[] = Array.from(
  { length: ROUTE_TIME_BUCKET_COUNT },
  (_, i) => routeTemporalColor(i / (ROUTE_TIME_BUCKET_COUNT - 1)),
);

function computeBounds(coords: Coordinate2D[], mode: FitMode): Bounds2D {
  let fullMinX = Infinity;
  let fullMaxX = -Infinity;
  let fullMinY = Infinity;
  let fullMaxY = -Infinity;
  for (const pt of coords) {
    if (pt.x < fullMinX) fullMinX = pt.x;
    if (pt.x > fullMaxX) fullMaxX = pt.x;
    if (pt.y < fullMinY) fullMinY = pt.y;
    if (pt.y > fullMaxY) fullMaxY = pt.y;
  }

  if (mode === "cluster" && coords.length >= 10) {
    const xs = coords.map((p) => p.x).sort((a, b) => a - b);
    const ys = coords.map((p) => p.y).sort((a, b) => a - b);
    const lo = Math.floor((coords.length - 1) * 0.02);
    const hi = Math.ceil((coords.length - 1) * 0.98);
    const cMinX = xs[lo]!;
    const cMaxX = xs[hi]!;
    const cMinY = ys[lo]!;
    const cMaxY = ys[hi]!;
    return {
      minX: cMaxX - cMinX > 1e-6 ? cMinX : fullMinX,
      maxX: cMaxX - cMinX > 1e-6 ? cMaxX : fullMaxX,
      minY: cMaxY - cMinY > 1e-6 ? cMinY : fullMinY,
      maxY: cMaxY - cMinY > 1e-6 ? cMaxY : fullMaxY,
    };
  }

  return { minX: fullMinX, maxX: fullMaxX, minY: fullMinY, maxY: fullMaxY };
}

function computeLod(n: number, relZoom: number, showLabels: boolean) {
  const radius = clamp(5.2 + (relZoom - 0.8) * 1.4, 5, 8);
  const arcWidth = n <= 100 ? 2 : n <= 400 ? 1.5 : 1;
  const arcAlpha = n <= 100 ? 0.85 : 0.6;
  const showAllLabels =
    n <= 100 ? showLabels : n <= 300 ? showLabels && relZoom >= 1.5 : showLabels && relZoom >= 2.2;
  return {
    radius,
    arcWidth,
    arcAlpha,
    showAllLabels,
  };
}

function drawChevron(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 40) return;

  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size * 0.65, 0);
  ctx.lineTo(-size * 0.55, -size * 0.52);
  ctx.lineTo(-size * 0.25, 0);
  ctx.lineTo(-size * 0.55, size * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function RouteCanvas({ edgeOverlay = null, fitTrigger }: RouteCanvasProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const hoveredCustomerId = useWorkbenchStore((s) => s.hoveredCustomerId);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);
  const centerRequestCounter = useWorkbenchStore((s) => s.centerRequestCounter);
  const setHoveredCustomerId = useWorkbenchStore((s) => s.setHoveredCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const addExplicitNode = useWorkbenchStore((s) => s.addExplicitNode);
  const updateNodeCoord = useWorkbenchStore((s) => s.updateNodeCoord);

  const terms = useMemo(() => getTerminology(uiMode), [uiMode]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const [showLabels, setShowLabels] = useState(true);
  const [bgMode, setBgMode] = useState<CanvasBgMode>("grid");
  const [showCandidateGraph, setShowCandidateGraph] = useState(false);
  const [colorRouteByTime, setColorRouteByTime] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusCategory | null>(null);
  const [fitMode, setFitMode] = useState<FitMode>("cluster");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [routeWindowEnabled, setRouteWindowEnabled] = useState(false);
  const [routeWindowStart, setRouteWindowStart] = useState(0);
  const [routeWindowSize, setRouteWindowSize] = useState(20);
  const [offscreenIndicators, setOffscreenIndicators] = useState<OffscreenIndicator[]>([]);
  const [toolMode, setToolMode] = useState<ToolMode>("select");
  const [zoomPercent, setZoomPercent] = useState(100);
  const [spacePressed, setSpacePressed] = useState(false);
  const [mdsTooltipOpen, setMdsTooltipOpen] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  const cameraRef = useRef<CameraState>({ tx: 0, ty: 0, zoom: 1 });
  const baseFitZoomRef = useRef(1);
  const sizeRef = useRef({ width: 0, height: 0 });
  const dirtyRef = useRef(true);
  const rafIdRef = useRef<number | null>(null);
  const animationRef = useRef<CameraAnimation | null>(null);
  const spacePressedRef = useRef(false);
  const clusterBadgesRef = useRef<ClusterBadge[]>([]);
  const lastIndicatorSigRef = useRef<string>("");
  const dragRef = useRef<DragState>({
    kind: "none",
    pointerId: -1,
    startScreenX: 0,
    startScreenY: 0,
    startTx: 0,
    startTy: 0,
    nodeId: null,
    moved: false,
  });

  const spatialHashRef = useRef<Map<string, number[]>>(new Map());
  const spatialHashDirtyRef = useRef(true);
  const lastAutoFitKeyRef = useRef<string | null>(null);
  const lastFitTriggerRef = useRef<number | undefined>(fitTrigger);
  const lastCenterCounterRef = useRef(centerRequestCounter);

  const isSolving = status === "running" || status === "queued";
  const isExplicit = instance?.coordinateSource === "explicit";
  const isMds = instance?.coordinateSource === "mds";
  const canEdit = isExplicit && !isSolving;

  const coordById = useMemo(() => {
    const map = new Map<number, Coordinate2D>();
    if (!instance) return map;
    for (const pt of instance.coords) {
      map.set(pt.id, pt);
    }
    return map;
  }, [instance]);

  const fullBounds = useMemo<Bounds2D | null>(() => {
    if (!instance || instance.coords.length === 0) return null;
    return computeBounds(instance.coords, "all");
  }, [instance]);

  const customerById = useMemo(() => {
    const map = new Map<number, CustomerWindow>();
    if (!instance) return map;
    for (const c of instance.customers) {
      map.set(c.id, c);
    }
    return map;
  }, [instance]);

  const twRatioById = useMemo(() => {
    const map = new Map<number, number>();
    if (!instance || instance.customers.length === 0) return map;
    let minMid = Infinity;
    let maxMid = -Infinity;
    for (const c of instance.customers) {
      const mid = 0.5 * (c.e + c.l);
      if (mid < minMid) minMid = mid;
      if (mid > maxMid) maxMid = mid;
    }
    const span = Math.max(1, maxMid - minMid);
    for (const c of instance.customers) {
      const mid = 0.5 * (c.e + c.l);
      map.set(c.id, (mid - minMid) / span);
    }
    return map;
  }, [instance]);

  const ganttStopById = useMemo(() => {
    const map = new Map<number, GanttStop>();
    if (!instance || !activeSnapshot) return map;
    const stops = deriveGanttStops(activeSnapshot, instance.customers);
    for (const stop of stops) {
      map.set(stop.customerId, stop);
    }
    return map;
  }, [instance, activeSnapshot]);

  const statusCounts = useMemo(() => {
    let feasible = 0;
    let tight = 0;
    let violated = 0;
    for (const stop of ganttStopById.values()) {
      if (stop.severity === "violated") violated++;
      else if (stop.severity === "tight") tight++;
      else feasible++;
    }
    return { feasible, tight, violated };
  }, [ganttStopById]);

  const routePosById = useMemo(() => {
    const map = new Map<number, number>();
    if (!activeSnapshot) return map;
    const route = activeSnapshot.route;
    for (let i = 0; i < route.length; i++) {
      map.set(route[i]!, i);
    }
    return map;
  }, [activeSnapshot]);

  const candidateEdges = useMemo(() => {
    if (!showCandidateGraph || !instance || instance.coords.length < 2) {
      return [] as Array<[Coordinate2D, Coordinate2D]>;
    }
    const pts = instance.coords;
    const seen = new Set<string>();
    const edges: Array<[Coordinate2D, Coordinate2D]> = [];
    const k = 3;

    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const best: Array<{ idx: number; distSq: number }> = [];
      for (let j = 0; j < pts.length; j++) {
        if (i === j) continue;
        const b = pts[j]!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const distSq = dx * dx + dy * dy;
        if (best.length < k) {
          best.push({ idx: j, distSq });
          best.sort((u, v) => u.distSq - v.distSq);
        } else if (distSq < best[k - 1]!.distSq) {
          best[k - 1] = { idx: j, distSq };
          best.sort((u, v) => u.distSq - v.distSq);
        }
      }
      for (const item of best) {
        const b = pts[item.idx]!;
        const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          edges.push([a, b]);
        }
      }
    }
    return edges;
  }, [showCandidateGraph, instance]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("tsptw_canvas_bg");
      if (saved === "grid" || saved === "dots" || saved === "none") {
        setBgMode(saved);
      }
    } catch {}
  }, []);

  const handleSetBgMode = useCallback((mode: CanvasBgMode) => {
    setBgMode(mode);
    try {
      window.localStorage.setItem("tsptw_canvas_bg", mode);
    } catch {}
  }, []);

  const latestPropsRef = useRef({
    theme,
    bgMode,
    instance,
    activeSnapshot,
    hoveredCustomerId,
    selectedCustomerId,
    edgeOverlay,
    showLabels,
    showCandidateGraph,
    colorRouteByTime,
    statusFilter,
    routeWindowEnabled,
    routeWindowStart,
    routeWindowSize,
    candidateEdges,
    coordById,
    fullBounds,
    ganttStopById,
    routePosById,
    twRatioById,
  });

  latestPropsRef.current = {
    theme,
    bgMode,
    instance,
    activeSnapshot,
    hoveredCustomerId,
    selectedCustomerId,
    edgeOverlay,
    showLabels,
    showCandidateGraph,
    colorRouteByTime,
    statusFilter,
    routeWindowEnabled,
    routeWindowStart,
    routeWindowSize,
    candidateEdges,
    coordById,
    fullBounds,
    ganttStopById,
    routePosById,
    twRatioById,
  };

  const rebuildSpatialHash = useCallback(() => {
    const grid = new Map<string, number[]>();
    const inst = latestPropsRef.current.instance;
    if (inst) {
      const cam = cameraRef.current;
      const coords = inst.coords;
      for (let i = 0; i < coords.length; i++) {
        const pt = coords[i]!;
        const sx = pt.x * cam.zoom + cam.tx;
        const sy = pt.y * cam.zoom + cam.ty;
        const cx = Math.floor(sx / SPATIAL_CELL_SIZE);
        const cy = Math.floor(sy / SPATIAL_CELL_SIZE);
        const key = `${cx},${cy}`;
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(i);
      }
    }
    spatialHashRef.current = grid;
    spatialHashDirtyRef.current = false;
  }, []);

  const hitTestClusterBadge = useCallback((mx: number, my: number): ClusterBadge | null => {
    const badges = clusterBadgesRef.current;
    for (let i = badges.length - 1; i >= 0; i--) {
      const b = badges[i]!;
      const dx = mx - b.sx;
      const dy = my - b.sy;
      const hitR = b.r + 4;
      if (dx * dx + dy * dy <= hitR * hitR) {
        return b;
      }
    }
    return null;
  }, []);

  const hitTestScreen = useCallback(
    (mx: number, my: number): number | null => {
      const inst = latestPropsRef.current.instance;
      if (!inst || inst.coords.length === 0) return null;

      if (spatialHashDirtyRef.current) {
        rebuildSpatialHash();
      }

      const cam = cameraRef.current;
      const relZoom = cam.zoom / Math.max(1e-6, baseFitZoomRef.current);
      const lod = computeLod(inst.n, relZoom, latestPropsRef.current.showLabels);
      const baseHitRadius = Math.max(10, lod.radius + 4);
      const depotHitRadius = Math.max(13, lod.radius + 6);
      const cx = Math.floor(mx / SPATIAL_CELL_SIZE);
      const cy = Math.floor(my / SPATIAL_CELL_SIZE);
      const grid = spatialHashRef.current;
      const coords = inst.coords;

      let bestId: number | null = null;
      let bestDistSq = Infinity;

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(`${cx + dx},${cy + dy}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const pt = coords[bucket[i]!]!;
            const sx = pt.x * cam.zoom + cam.tx;
            const sy = pt.y * cam.zoom + cam.ty;
            const ddx = mx - sx;
            const ddy = my - sy;
            const distSq = ddx * ddx + ddy * ddy;
            const hitR = pt.id === 0 ? depotHitRadius : baseHitRadius;
            if (distSq <= hitR * hitR && distSq < bestDistSq) {
              bestDistSq = distSq;
              bestId = pt.id;
            }
          }
        }
      }

      return bestId;
    },
    [rebuildSpatialHash],
  );

  const syncTooltipForId = useCallback((id: number | null) => {
    if (id === null) {
      setTooltipPos(null);
      return;
    }
    const pt = latestPropsRef.current.coordById.get(id);
    if (!pt) {
      setTooltipPos(null);
      return;
    }
    const cam = cameraRef.current;
    setTooltipPos({
      x: pt.x * cam.zoom + cam.tx,
      y: pt.y * cam.zoom + cam.ty,
    });
  }, []);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { width, height } = sizeRef.current;
    if (width <= 0 || height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const {
      theme: curTheme,
      bgMode: curBgMode,
      instance: curInstance,
      activeSnapshot: curSnapshot,
      hoveredCustomerId: curHovered,
      selectedCustomerId: curSelected,
      edgeOverlay: curOverlay,
      showLabels: curShowLabels,
      showCandidateGraph: curShowCandidateGraph,
      colorRouteByTime: curColorByTime,
      statusFilter: curStatusFilter,
      routeWindowEnabled: curRouteWindowEnabled,
      routeWindowStart: curRouteWindowStart,
      routeWindowSize: curRouteWindowSize,
      candidateEdges: curCandidateEdges,
      coordById: curCoordById,
      fullBounds: curFullBounds,
      ganttStopById: curGanttById,
      routePosById: curRoutePosById,
      twRatioById: curTwRatioById,
    } = latestPropsRef.current;

    const palette = curTheme === "light" ? LIGHT_PALETTE : DARK_PALETTE;
    const cam = cameraRef.current;

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);

    if (curBgMode === "grid") {
      const targetWorldMinor = 32 / Math.max(baseFitZoomRef.current, 1e-6);
      const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, targetWorldMinor))));
      const norm = targetWorldMinor / pow10;
      const worldMinor =
        norm < 1.5 ? pow10 : norm < 3.5 ? pow10 * 2 : norm < 7.5 ? pow10 * 5 : pow10 * 10;
      const worldMajor = worldMinor * 5;
      const minorScreenPx = worldMinor * cam.zoom;
      const majorScreenPx = worldMajor * cam.zoom;

      const minorAlpha =
        minorScreenPx < 14 ? 0 : minorScreenPx < 24 ? (minorScreenPx - 14) / 10 : 1;
      const majorAlpha =
        majorScreenPx < 48 ? 0 : majorScreenPx < 72 ? (majorScreenPx - 48) / 24 : 1;

      const minWx = (0 - cam.tx) / cam.zoom;
      const maxWx = (width - cam.tx) / cam.zoom;
      const minWy = (0 - cam.ty) / cam.zoom;
      const maxWy = (height - cam.ty) / cam.zoom;

      if (minorAlpha > 0.01) {
        const startX = Math.floor(minWx / worldMinor) * worldMinor;
        const startY = Math.floor(minWy / worldMinor) * worldMinor;
        ctx.save();
        ctx.strokeStyle = palette.gridMinor;
        ctx.lineWidth = 1;
        ctx.globalAlpha = minorAlpha;
        ctx.beginPath();
        for (let wx = startX; wx <= maxWx; wx += worldMinor) {
          const sx = Math.round(wx * cam.zoom + cam.tx) + 0.5;
          if (sx < 0 || sx > width) continue;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
        }
        for (let wy = startY; wy <= maxWy; wy += worldMinor) {
          const sy = Math.round(wy * cam.zoom + cam.ty) + 0.5;
          if (sy < 0 || sy > height) continue;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (majorAlpha > 0.01) {
        const startX = Math.floor(minWx / worldMajor) * worldMajor;
        const startY = Math.floor(minWy / worldMajor) * worldMajor;
        ctx.save();
        ctx.strokeStyle = palette.gridMajor;
        ctx.lineWidth = 1;
        ctx.globalAlpha = majorAlpha;
        ctx.beginPath();
        for (let wx = startX; wx <= maxWx; wx += worldMajor) {
          const sx = Math.round(wx * cam.zoom + cam.tx) + 0.5;
          if (sx < 0 || sx > width) continue;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
        }
        for (let wy = startY; wy <= maxWy; wy += worldMajor) {
          const sy = Math.round(wy * cam.zoom + cam.ty) + 0.5;
          if (sy < 0 || sy > height) continue;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        ctx.stroke();
        ctx.restore();
      }
    } else if (curBgMode === "dots") {
      const dotSpacing = 24;
      const offsetX = ((cam.tx % dotSpacing) + dotSpacing) % dotSpacing;
      const offsetY = ((cam.ty % dotSpacing) + dotSpacing) % dotSpacing;
      ctx.fillStyle = palette.gridDot;
      for (let sx = offsetX; sx <= width; sx += dotSpacing) {
        for (let sy = offsetY; sy <= height; sy += dotSpacing) {
          ctx.fillRect(sx - 0.625, sy - 0.625, 1.25, 1.25);
        }
      }
    }

    if (!curInstance || curInstance.coords.length === 0) {
      clusterBadgesRef.current = [];
      if (lastIndicatorSigRef.current !== "") {
        lastIndicatorSigRef.current = "";
        setOffscreenIndicators([]);
      }
      return;
    }

    if (curShowCandidateGraph && curCandidateEdges.length > 0) {
      ctx.save();
      ctx.strokeStyle = palette.candidateEdge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [pu, pv] of curCandidateEdges) {
        ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
        ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (curInstance.coordinateSource === "mds" && curInstance.n <= 60) {
      const cx = 0.5 * cam.zoom + cam.tx;
      const cy = 0.5 * cam.zoom + cam.ty;
      const r = 0.4 * cam.zoom;
      if (r > 8) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle =
          curTheme === "light" ? "rgba(100, 116, 139, 0.22)" : "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1;
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    const relZoom = cam.zoom / Math.max(1e-6, baseFitZoomRef.current);
    const lod = computeLod(curInstance.n, relZoom, curShowLabels);

    const hasActiveDiff = Boolean(
      curOverlay && (curOverlay.added.size > 0 || curOverlay.removed.length > 0),
    );
    const diffAddedNodes = new Set<number>();
    const diffRemovedNodes = new Set<number>();
    if (hasActiveDiff && curOverlay) {
      for (const [u, v] of curOverlay.removed) {
        diffRemovedNodes.add(u);
        diffRemovedNodes.add(v);
      }
      for (const key of curOverlay.added) {
        const arrow = key.indexOf("->");
        if (arrow > 0) {
          diffAddedNodes.add(Number(key.slice(0, arrow)));
          diffAddedNodes.add(Number(key.slice(arrow + 2)));
        }
      }
    }

    const route = curSnapshot?.route ?? [];
    const focusedId = curHovered ?? curSelected;
    let focusedPos: number | null = null;
    if (focusedId !== null && route.length > 0) {
      if (focusedId === 0) {
        focusedPos = -1;
      } else {
        const pos = curRoutePosById.get(focusedId);
        if (pos !== undefined) focusedPos = pos;
      }
    }
    const isFocusMode = focusedPos !== null && !hasActiveDiff;
    const focusLo = focusedPos !== null ? Math.max(-1, focusedPos - 3) : -1;
    const focusHi = focusedPos !== null ? Math.min(route.length - 1, focusedPos + 3) : -1;
    const focusWindowNodeIds = new Set<number>();
    if (isFocusMode && focusedPos !== null) {
      for (let idx = focusLo; idx <= focusHi; idx++) {
        focusWindowNodeIds.add(idx === -1 ? 0 : route[idx]!);
      }
    }

    const hasRouteWindow = curRouteWindowEnabled && route.length > 0 && !hasActiveDiff && !isFocusMode;
    const winLo = hasRouteWindow ? clamp(curRouteWindowStart, 0, Math.max(0, route.length - 1)) : 0;
    const winHi = hasRouteWindow
      ? Math.min(route.length - 1, winLo + Math.max(1, curRouteWindowSize) - 1)
      : route.length - 1;

    if (route.length > 0) {
      const addedSet = curOverlay?.added ?? null;
      const addedPairs: Array<[Coordinate2D, Coordinate2D]> = [];
      const normalEdges: Array<{
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        bucket: number;
        emphasized: boolean;
      }> = [];

      let prevId = 0;
      const totalEdges = Math.max(1, route.length);
      for (let i = 0; i < route.length; i++) {
        const nextId = route[i]!;
        const pu = curCoordById.get(prevId);
        const pv = curCoordById.get(nextId);
        if (pu && pv) {
          const key = `${prevId}->${nextId}`;
          if (addedSet && addedSet.has(key)) {
            addedPairs.push([pu, pv]);
          } else {
            const ratio = i / Math.max(1, totalEdges - 1);
            const bucket = Math.min(
              ROUTE_TIME_BUCKET_COUNT - 1,
              Math.floor(ratio * ROUTE_TIME_BUCKET_COUNT),
            );
            const emphasized = isFocusMode
              ? i - 1 >= focusLo && i <= focusHi
              : hasRouteWindow
                ? i >= winLo && i <= winHi
                : false;
            normalEdges.push({
              x1: pu.x * cam.zoom + cam.tx,
              y1: pu.y * cam.zoom + cam.ty,
              x2: pv.x * cam.zoom + cam.tx,
              y2: pv.y * cam.zoom + cam.ty,
              bucket,
              emphasized,
            });
          }
        }
        prevId = nextId;
      }

      if (normalEdges.length > 0) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const chevronSize = 5.5;

        if (hasActiveDiff) {
          ctx.lineWidth = lod.arcWidth;
          ctx.globalAlpha = 0.25;
          ctx.strokeStyle = palette.edgeDefault;
          ctx.beginPath();
          for (const e of normalEdges) {
            ctx.moveTo(e.x1, e.y1);
            ctx.lineTo(e.x2, e.y2);
          }
          ctx.stroke();
        } else if (isFocusMode || hasRouteWindow) {
          ctx.lineWidth = lod.arcWidth;
          ctx.globalAlpha = isFocusMode ? 0.12 : 0.1;
          ctx.strokeStyle = palette.edgeDefault;
          ctx.beginPath();
          for (const e of normalEdges) {
            if (!e.emphasized) {
              ctx.moveTo(e.x1, e.y1);
              ctx.lineTo(e.x2, e.y2);
            }
          }
          ctx.stroke();

          ctx.lineWidth = isFocusMode ? 2.5 : Math.max(2, lod.arcWidth);
          ctx.globalAlpha = isFocusMode ? 1 : 0.92;
          if (curColorByTime) {
            const emphBuckets: Array<typeof normalEdges> = Array.from(
              { length: ROUTE_TIME_BUCKET_COUNT },
              () => [],
            );
            for (const e of normalEdges) {
              if (e.emphasized) emphBuckets[e.bucket]!.push(e);
            }
            for (let b = 0; b < ROUTE_TIME_BUCKET_COUNT; b++) {
              const list = emphBuckets[b]!;
              if (list.length === 0) continue;
              const col = ROUTE_TIME_BUCKETS[b]!;
              ctx.strokeStyle = col;
              ctx.fillStyle = col;
              ctx.beginPath();
              for (const e of list) {
                ctx.moveTo(e.x1, e.y1);
                ctx.lineTo(e.x2, e.y2);
              }
              ctx.stroke();
              for (const e of list) {
                drawChevron(ctx, e.x1, e.y1, e.x2, e.y2, chevronSize + 1);
              }
            }
          } else {
            ctx.strokeStyle = palette.edgeDefault;
            ctx.fillStyle = palette.edgeDefault;
            ctx.beginPath();
            for (const e of normalEdges) {
              if (e.emphasized) {
                ctx.moveTo(e.x1, e.y1);
                ctx.lineTo(e.x2, e.y2);
              }
            }
            ctx.stroke();
            for (const e of normalEdges) {
              if (e.emphasized) {
                drawChevron(ctx, e.x1, e.y1, e.x2, e.y2, chevronSize + 1);
              }
            }
          }
        } else if (curColorByTime) {
          ctx.lineWidth = lod.arcWidth;
          ctx.globalAlpha = lod.arcAlpha;
          const buckets: Array<typeof normalEdges> = Array.from(
            { length: ROUTE_TIME_BUCKET_COUNT },
            () => [],
          );
          for (const e of normalEdges) {
            buckets[e.bucket]!.push(e);
          }
          for (let b = 0; b < ROUTE_TIME_BUCKET_COUNT; b++) {
            const list = buckets[b]!;
            if (list.length === 0) continue;
            const col = ROUTE_TIME_BUCKETS[b]!;
            ctx.strokeStyle = col;
            ctx.fillStyle = col;
            ctx.beginPath();
            for (const e of list) {
              ctx.moveTo(e.x1, e.y1);
              ctx.lineTo(e.x2, e.y2);
            }
            ctx.stroke();
            for (const e of list) {
              drawChevron(ctx, e.x1, e.y1, e.x2, e.y2, chevronSize);
            }
          }
        } else {
          ctx.lineWidth = lod.arcWidth;
          ctx.globalAlpha = lod.arcAlpha;
          ctx.strokeStyle = palette.edgeDefault;
          ctx.fillStyle = palette.edgeDefault;
          const chunkCount = curInstance.n > 100 ? 8 : 1;
          const chunkSize = Math.ceil(normalEdges.length / chunkCount);
          for (let c = 0; c < chunkCount; c++) {
            const start = c * chunkSize;
            const end = Math.min(normalEdges.length, start + chunkSize);
            if (start >= end) break;
            ctx.beginPath();
            for (let i = start; i < end; i++) {
              const e = normalEdges[i]!;
              ctx.moveTo(e.x1, e.y1);
              ctx.lineTo(e.x2, e.y2);
            }
            ctx.stroke();
          }
          for (const e of normalEdges) {
            drawChevron(ctx, e.x1, e.y1, e.x2, e.y2, chevronSize);
          }
        }
        ctx.restore();
      }

      if (curOverlay && curOverlay.removed.length > 0) {
        ctx.save();
        ctx.strokeStyle = palette.edgeRemovedGlow;
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (const [u, v] of curOverlay.removed) {
          const pu = curCoordById.get(u);
          const pv = curCoordById.get(v);
          if (!pu || !pv) continue;
          ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
          ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
        }
        ctx.stroke();

        ctx.strokeStyle = palette.edgeRemoved;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        for (const [u, v] of curOverlay.removed) {
          const pu = curCoordById.get(u);
          const pv = curCoordById.get(v);
          if (!pu || !pv) continue;
          ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
          ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (addedPairs.length > 0) {
        ctx.save();
        ctx.strokeStyle = palette.edgeAddedGlow;
        ctx.lineWidth = 6.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (const [pu, pv] of addedPairs) {
          ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
          ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
        }
        ctx.stroke();

        ctx.strokeStyle = palette.edgeAdded;
        ctx.fillStyle = palette.edgeAdded;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.globalAlpha = 1;
        ctx.beginPath();
        for (const [pu, pv] of addedPairs) {
          ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
          ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
        }
        ctx.stroke();

        for (const [pu, pv] of addedPairs) {
          drawChevron(
            ctx,
            pu.x * cam.zoom + cam.tx,
            pu.y * cam.zoom + cam.ty,
            pv.x * cam.zoom + cam.tx,
            pv.y * cam.zoom + cam.ty,
            7,
          );
        }
        ctx.restore();
      }
    }

    const labelQueue: Array<{
      id: number;
      sx: number;
      sy: number;
      r: number;
      showId: boolean;
      order?: number;
    }> = [];
    let depotCoord: Coordinate2D | null = null;
    const showOrderByZoom = relZoom >= 1.6;
    const showViolatedCross = relZoom >= 1.3 || curInstance.n <= 100;
    const enableClustering = relZoom < 1.35 && curInstance.n > 80;

    const clusterCells = new Map<
      string,
      Array<{ pt: Coordinate2D; sx: number; sy: number; stopInfo?: GanttStop }>
    >();
    const individualNodes: Array<{ pt: Coordinate2D; sx: number; sy: number; stopInfo?: GanttStop }> = [];

    const offscreenRaw: Array<{
      id: number;
      sx: number;
      sy: number;
      priority: number;
      distSq: number;
      severity: OffscreenIndicator["severity"];
    }> = [];
    const viewCx = width * 0.5;
    const viewCy = height * 0.5;

    for (const pt of curInstance.coords) {
      const sx = pt.x * cam.zoom + cam.tx;
      const sy = pt.y * cam.zoom + cam.ty;
      const stopInfo = pt.id === 0 ? undefined : curGanttById.get(pt.id);

      if (sx < 14 || sx > width - 14 || sy < 14 || sy > height - 14) {
        const sev: OffscreenIndicator["severity"] =
          pt.id === 0
            ? "depot"
            : stopInfo?.severity === "violated"
              ? "violated"
              : stopInfo?.severity === "tight"
                ? "tight"
                : stopInfo?.severity === "feasible"
                  ? "feasible"
                  : "unsolved";
        const priority = sev === "depot" ? 0 : sev === "violated" ? 1 : sev === "tight" ? 2 : 3;
        const ddx = sx - viewCx;
        const ddy = sy - viewCy;
        offscreenRaw.push({
          id: pt.id,
          sx,
          sy,
          priority,
          distSq: ddx * ddx + ddy * ddy,
          severity: sev,
        });
      }

      if (pt.id === 0) {
        depotCoord = pt;
        continue;
      }

      if (sx < -24 || sx > width + 24 || sy < -24 || sy > height + 24) {
        continue;
      }

      const isHighlighted = pt.id === curHovered || pt.id === curSelected;
      const isFocusedNode = focusWindowNodeIds.has(pt.id);
      const isDiffEndpoint = diffAddedNodes.has(pt.id) || diffRemovedNodes.has(pt.id);

      if (enableClustering && !isHighlighted && !isFocusedNode && !isDiffEndpoint) {
        const gx = Math.floor(sx / 12);
        const gy = Math.floor(sy / 12);
        const key = `${gx},${gy}`;
        let cell = clusterCells.get(key);
        if (!cell) {
          cell = [];
          clusterCells.set(key, cell);
        }
        cell.push({ pt, sx, sy, stopInfo });
      } else {
        individualNodes.push({ pt, sx, sy, stopInfo });
      }
    }

    const nextClusterBadges: ClusterBadge[] = [];
    if (enableClustering) {
      for (const cell of clusterCells.values()) {
        if (cell.length < 5) {
          for (const item of cell) {
            individualNodes.push(item);
          }
        } else {
          let sumX = 0;
          let sumY = 0;
          let hasViolated = false;
          let hasTight = false;
          let hasFeasible = false;
          let hasMatchingFilter = curStatusFilter === null;
          for (const item of cell) {
            sumX += item.sx;
            sumY += item.sy;
            const sev = item.stopInfo?.severity;
            if (sev === "violated") hasViolated = true;
            else if (sev === "tight") hasTight = true;
            else if (sev === "feasible") hasFeasible = true;
            if (curStatusFilter !== null && sev === curStatusFilter) {
              hasMatchingFilter = true;
            }
          }
          const dominant: ClusterBadge["dominant"] = hasViolated
            ? "violated"
            : hasTight
              ? "tight"
              : hasFeasible
                ? "feasible"
                : "unsolved";
          nextClusterBadges.push({
            sx: sumX / cell.length,
            sy: sumY / cell.length,
            r: 10,
            count: cell.length,
            dominant,
            dimmed: !hasMatchingFilter,
          });
        }
      }
    }
    clusterBadgesRef.current = nextClusterBadges;

    for (const item of individualNodes) {
      const { pt, sx, sy, stopInfo } = item;
      const isHighlighted = pt.id === curHovered || pt.id === curSelected;
      const isFocusedNode = focusWindowNodeIds.has(pt.id);
      const inAdded = diffAddedNodes.has(pt.id);
      const inRemoved = diffRemovedNodes.has(pt.id);
      const isDiffEndpoint = inAdded || inRemoved;

      const isDimmedByFilter =
        curStatusFilter !== null &&
        !isHighlighted &&
        stopInfo !== undefined &&
        stopInfo.severity !== curStatusFilter;
      const isDimmedByDiff =
        hasActiveDiff && !isDiffEndpoint && !isHighlighted && stopInfo?.severity !== "violated";

      const r = isHighlighted
        ? lod.radius + 2
        : isDiffEndpoint
          ? Math.max(lod.radius + 1.2, 5.5)
          : lod.radius;

      if (isHighlighted) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = palette.haloGlow;
        ctx.fill();
        ctx.lineWidth = 1.75;
        ctx.strokeStyle = palette.halo;
        ctx.stroke();
        ctx.restore();
      }

      if (isDimmedByDiff) {
        ctx.save();
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(3, lod.radius * 0.85), 0, Math.PI * 2);
        ctx.fillStyle = palette.dimNode;
        ctx.fill();
        ctx.restore();
      } else if (isDiffEndpoint) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = inAdded ? palette.edgeAdded : palette.edgeRemoved;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = palette.feasibleStroke;
        ctx.stroke();
        ctx.restore();
      } else if (stopInfo?.severity === "violated") {
        const vr = r + 2;
        ctx.save();
        if (isDimmedByFilter) ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(sx, sy, vr, 0, Math.PI * 2);
        ctx.fillStyle = palette.violated;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = palette.violatedStroke;
        ctx.stroke();

        if (showViolatedCross) {
          const arm = Math.max(2.4, vr * 0.4);
          ctx.beginPath();
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = 1.5;
          ctx.lineCap = "round";
          ctx.moveTo(sx - arm, sy - arm);
          ctx.lineTo(sx + arm, sy + arm);
          ctx.moveTo(sx + arm, sy - arm);
          ctx.lineTo(sx - arm, sy + arm);
          ctx.stroke();
        }
        ctx.restore();
      } else if (stopInfo?.severity === "tight") {
        ctx.save();
        if (isDimmedByFilter) ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = palette.tightFill;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = palette.tightStroke;
        ctx.stroke();
        ctx.restore();
      } else if (stopInfo?.severity === "feasible") {
        ctx.save();
        if (isDimmedByFilter) ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = palette.feasible;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = palette.feasibleStroke;
        ctx.stroke();
        ctx.restore();
      } else {
        const twRatio = curTwRatioById.get(pt.id);
        ctx.save();
        if (isDimmedByFilter) ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = twRatio !== undefined ? temporalColorForRatio(twRatio) : palette.unsolvedFill;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = palette.unsolvedStroke;
        ctx.stroke();
        ctx.restore();
      }

      const showId = lod.showAllLabels || isHighlighted;
      const showOrder = (showOrderByZoom || isFocusedNode) && stopInfo !== undefined;
      if (showId || showOrder) {
        labelQueue.push({
          id: pt.id,
          sx,
          sy,
          r,
          showId,
          order: showOrder ? stopInfo?.order : undefined,
        });
      }
    }

    if (nextClusterBadges.length > 0) {
      ctx.save();
      ctx.font = "700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const b of nextClusterBadges) {
        ctx.save();
        if (b.dimmed) ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(b.sx, b.sy, b.r, 0, Math.PI * 2);
        ctx.fillStyle = palette.clusterFill;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle =
          b.dominant === "violated"
            ? palette.violated
            : b.dominant === "tight"
              ? palette.tightStroke
              : b.dominant === "feasible"
                ? palette.feasible
                : palette.unsolvedFill;
        ctx.stroke();
        ctx.fillStyle = palette.clusterText;
        ctx.fillText(String(b.count), b.sx, b.sy + 0.5);
        ctx.restore();
      }
      ctx.restore();
    }

    if (depotCoord) {
      const sx = depotCoord.x * cam.zoom + cam.tx;
      const sy = depotCoord.y * cam.zoom + cam.ty;
      const isHighlighted = curHovered === 0 || curSelected === 0;
      const side = 16 + (isHighlighted ? 2 : 0);
      const half = side * 0.5;

      if (isHighlighted) {
        const hSide = side + 8;
        const hHalf = hSide * 0.5;
        ctx.save();
        ctx.fillStyle = palette.haloGlow;
        ctx.strokeStyle = palette.halo;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.roundRect(sx - hHalf, sy - hHalf, hSide, hSide, 6);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.fillStyle = palette.depotFill;
      ctx.strokeStyle = palette.depotRing;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(sx - half, sy - half, side, side, 4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = palette.depotText;
      ctx.fillText("D", sx, sy + 0.5);
      ctx.restore();
    }

    if (labelQueue.length > 0) {
      ctx.save();
      ctx.lineJoin = "round";
      ctx.strokeStyle = palette.labelStroke;
      ctx.fillStyle = palette.labelText;

      for (const item of labelQueue) {
        if (item.showId) {
          ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 3;
          const text = String(item.id);
          const ly = item.sy - item.r - 3;
          ctx.strokeText(text, item.sx, ly);
          ctx.fillText(text, item.sx, ly);
        }
        if (item.order !== undefined) {
          ctx.font = "700 11.5px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 3.5;
          const badge = `#${item.order}`;
          const bx = item.sx + item.r + 5;
          const by = item.sy;
          ctx.strokeText(badge, bx, by);
          ctx.fillText(badge, bx, by);
        }
      }
      ctx.restore();
    }

    if (offscreenRaw.length > 0) {
      offscreenRaw.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return b.distSq - a.distSq;
      });
      const top = offscreenRaw.slice(0, 6);
      const inset = 14;
      const halfW = Math.max(20, width * 0.5 - inset);
      const halfH = Math.max(20, height * 0.5 - inset);
      const placed: OffscreenIndicator[] = [];

      for (const item of top) {
        const dx = item.sx - viewCx;
        const dy = item.sy - viewCy;
        const scale = Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH, 1e-6);
        let px = viewCx + dx / scale;
        let py = viewCy + dy / scale;

        if (px > width - 200 && py > height - 175) {
          if (px >= width - inset - 6) {
            py = Math.max(inset + 24, height - 184);
          } else {
            px = Math.max(360, width - 420);
          }
        } else if (px > width - 410 && py > height - 64) {
          px = Math.max(360, width - 420);
        }
        if (px < 360 && py > height - 68) {
          if (px <= inset + 6) {
            py = Math.max(196, height - 78);
          } else {
            px = Math.min(width - 430, 372);
          }
        }

        px = clamp(px, 38, Math.max(38, width - 38));
        py = clamp(py, 20, Math.max(20, height - 20));

        for (const prev of placed) {
          if (Math.abs(px - prev.x) < 56 && Math.abs(py - prev.y) < 28) {
            if (px <= 64 || px >= width - 64) {
              py = clamp(py + 30, 20, Math.max(20, height - 20));
            } else {
              px = clamp(px + 60, 38, Math.max(38, width - 38));
            }
          }
        }

        placed.push({
          id: item.id,
          x: Math.round(px),
          y: Math.round(py),
          angleDeg: Math.round((Math.atan2(dy, dx) * 180) / Math.PI),
          severity: item.severity,
        });
      }

      const sig = placed
        .map((p) => `${p.id}:${Math.round(p.x / 4)}:${Math.round(p.y / 4)}:${Math.round(p.angleDeg / 5)}:${p.severity}`)
        .join("|");
      if (sig !== lastIndicatorSigRef.current) {
        lastIndicatorSigRef.current = sig;
        setOffscreenIndicators(placed);
      }
    } else if (lastIndicatorSigRef.current !== "") {
      lastIndicatorSigRef.current = "";
      setOffscreenIndicators([]);
    }

    const mmCanvas = minimapCanvasRef.current;
    if (mmCanvas && curFullBounds && width > 500) {
      const mctx = mmCanvas.getContext("2d");
      if (mctx) {
        const mw = Math.round(MINIMAP_W * dpr);
        const mh = Math.round(MINIMAP_H * dpr);
        if (mmCanvas.width !== mw || mmCanvas.height !== mh) {
          mmCanvas.width = mw;
          mmCanvas.height = mh;
        }
        mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        mctx.fillStyle = curTheme === "light" ? "#FFFFFF" : "#111827";
        mctx.fillRect(0, 0, MINIMAP_W, MINIMAP_H);

        const spanX = Math.max(curFullBounds.maxX - curFullBounds.minX, 1e-4);
        const spanY = Math.max(curFullBounds.maxY - curFullBounds.minY, 1e-4);
        const mScale = Math.min(
          (MINIMAP_W - MINIMAP_PAD * 2) / spanX,
          (MINIMAP_H - MINIMAP_PAD * 2) / spanY,
        );
        const mCx = (curFullBounds.minX + curFullBounds.maxX) * 0.5;
        const mCy = (curFullBounds.minY + curFullBounds.maxY) * 0.5;
        const toMx = (wx: number) => MINIMAP_W * 0.5 + (wx - mCx) * mScale;
        const toMy = (wy: number) => MINIMAP_H * 0.5 + (wy - mCy) * mScale;

        if (route.length > 0) {
          mctx.save();
          mctx.strokeStyle =
            curTheme === "light" ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.28)";
          mctx.lineWidth = 0.75;
          mctx.beginPath();
          const depotPt = curCoordById.get(0);
          if (depotPt) {
            mctx.moveTo(toMx(depotPt.x), toMy(depotPt.y));
            for (const cid of route) {
              const p = curCoordById.get(cid);
              if (p) mctx.lineTo(toMx(p.x), toMy(p.y));
            }
          }
          mctx.stroke();
          mctx.restore();
        }

        for (const pt of curInstance.coords) {
          const mx = toMx(pt.x);
          const my = toMy(pt.y);
          if (pt.id === 0) {
            mctx.fillStyle = palette.depotFill;
            mctx.fillRect(mx - 2, my - 2, 4, 4);
          } else {
            mctx.fillStyle = "#94A3B8";
            mctx.fillRect(mx - 0.75, my - 0.75, 1.5, 1.5);
          }
        }

        const visMinX = (0 - cam.tx) / cam.zoom;
        const visMaxX = (width - cam.tx) / cam.zoom;
        const visMinY = (0 - cam.ty) / cam.zoom;
        const visMaxY = (height - cam.ty) / cam.zoom;
        const rx1 = clamp(toMx(visMinX), 1.5, MINIMAP_W - 1.5);
        const ry1 = clamp(toMy(visMinY), 1.5, MINIMAP_H - 1.5);
        const rx2 = clamp(toMx(visMaxX), 1.5, MINIMAP_W - 1.5);
        const ry2 = clamp(toMy(visMaxY), 1.5, MINIMAP_H - 1.5);
        const rw = Math.max(6, rx2 - rx1);
        const rh = Math.max(6, ry2 - ry1);

        mctx.save();
        mctx.fillStyle = curTheme === "light" ? "rgba(5, 150, 105, 0.08)" : "rgba(52, 211, 153, 0.10)";
        mctx.strokeStyle = curTheme === "light" ? "#059669" : "#34D399";
        mctx.lineWidth = 1.5;
        mctx.fillRect(rx1, ry1, rw, rh);
        mctx.strokeRect(rx1, ry1, rw, rh);
        mctx.restore();
      }
    }
  }, []);

  const scheduleDraw = useCallback(() => {
    dirtyRef.current = true;
    if (rafIdRef.current !== null) return;

    const tick = (now: number) => {
      rafIdRef.current = null;

      const anim = animationRef.current;
      if (anim) {
        const elapsed = now - anim.startTime;
        const progress = clamp(elapsed / anim.duration, 0, 1);
        const eased = easeOutCubic(progress);
        cameraRef.current = {
          tx: anim.from.tx + (anim.to.tx - anim.from.tx) * eased,
          ty: anim.from.ty + (anim.to.ty - anim.from.ty) * eased,
          zoom: anim.from.zoom + (anim.to.zoom - anim.from.zoom) * eased,
        };
        spatialHashDirtyRef.current = true;
        dirtyRef.current = true;

        if (progress >= 1) {
          animationRef.current = null;
          const baseFit = Math.max(1e-6, baseFitZoomRef.current);
          setZoomPercent(Math.round((cameraRef.current.zoom / baseFit) * 100));
        }
      }

      if (dirtyRef.current) {
        dirtyRef.current = false;
        drawFrame();
      }

      if (animationRef.current) {
        rafIdRef.current = requestAnimationFrame(tick);
      }
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [drawFrame]);

  const animateCameraTo = useCallback(
    (to: CameraState, duration = 260) => {
      animationRef.current = {
        startTime: performance.now(),
        duration,
        from: { ...cameraRef.current },
        to,
      };
      scheduleDraw();
    },
    [scheduleDraw],
  );

  const fitToView = useCallback(
    (mode: FitMode = "cluster") => {
      const { width, height } = sizeRef.current;
      if (width <= 0 || height <= 0) return;

      animationRef.current = null;
      setFitMode(mode);
      const inst = latestPropsRef.current.instance;

      if (!inst || inst.coords.length === 0) {
        baseFitZoomRef.current = 1;
        cameraRef.current = {
          tx: width / 2 - 500,
          ty: height / 2 - 500,
          zoom: 1,
        };
        spatialHashDirtyRef.current = true;
        setZoomPercent(100);
        scheduleDraw();
        return;
      }

      const bounds = computeBounds(inst.coords, mode);
      const rawSpanX = bounds.maxX - bounds.minX;
      const rawSpanY = bounds.maxY - bounds.minY;
      const fallbackSpan = inst.coords.length <= 1 ? 100 : 1e-4;
      const spanX = Math.max(rawSpanX, fallbackSpan);
      const spanY = Math.max(rawSpanY, fallbackSpan);
      const marginPx = Math.max(36, Math.min(width, height) * 0.08);
      const usableW = Math.max(40, width - marginPx * 2);
      const usableH = Math.max(40, height - marginPx * 2);
      const zoom = Math.min(usableW / spanX, usableH / spanY);

      baseFitZoomRef.current = zoom;
      const cx = (bounds.minX + bounds.maxX) * 0.5;
      const cy = (bounds.minY + bounds.maxY) * 0.5;

      cameraRef.current = {
        tx: width * 0.5 - cx * zoom,
        ty: height * 0.5 - cy * zoom,
        zoom,
      };
      spatialHashDirtyRef.current = true;
      setZoomPercent(100);
      scheduleDraw();
    },
    [scheduleDraw],
  );

  const zoomAtPoint = useCallback(
    (screenX: number, screenY: number, factor: number, animate = false) => {
      const cam = cameraRef.current;
      const baseFit = Math.max(1e-6, baseFitZoomRef.current);
      const nextZoom = clamp(cam.zoom * factor, baseFit * MIN_ZOOM, baseFit * MAX_ZOOM);
      if (Math.abs(nextZoom - cam.zoom) < 1e-6) return;

      const wx = (screenX - cam.tx) / cam.zoom;
      const wy = (screenY - cam.ty) / cam.zoom;
      const target: CameraState = {
        tx: screenX - wx * nextZoom,
        ty: screenY - wy * nextZoom,
        zoom: nextZoom,
      };

      if (animate) {
        animateCameraTo(target, 220);
        return;
      }

      animationRef.current = null;
      cameraRef.current = target;
      spatialHashDirtyRef.current = true;
      setZoomPercent(Math.round((nextZoom / baseFit) * 100));
      syncTooltipForId(latestPropsRef.current.hoveredCustomerId);
      scheduleDraw();
    },
    [animateCameraTo, scheduleDraw, syncTooltipForId],
  );

  const panToStopId = useCallback(
    (stopId: number) => {
      const pt = latestPropsRef.current.coordById.get(stopId);
      const { width, height } = sizeRef.current;
      if (!pt || width <= 0 || height <= 0) return;

      const baseFit = Math.max(1e-6, baseFitZoomRef.current);
      const targetZoom = clamp(
        Math.max(cameraRef.current.zoom, baseFit * 1.15),
        baseFit * MIN_ZOOM,
        baseFit * MAX_ZOOM,
      );
      animateCameraTo(
        {
          tx: width * 0.5 - pt.x * targetZoom,
          ty: height * 0.5 - pt.y * targetZoom,
          zoom: targetZoom,
        },
        280,
      );
      setSelectedCustomerId(stopId);
    },
    [animateCameraTo, setSelectedCustomerId],
  );

  const handleMinimapClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const bounds = latestPropsRef.current.fullBounds;
      const { width, height } = sizeRef.current;
      if (!bounds || width <= 0 || height <= 0) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      const spanX = Math.max(bounds.maxX - bounds.minX, 1e-4);
      const spanY = Math.max(bounds.maxY - bounds.minY, 1e-4);
      const mScale = Math.min(
        (MINIMAP_W - MINIMAP_PAD * 2) / spanX,
        (MINIMAP_H - MINIMAP_PAD * 2) / spanY,
      );
      const mCx = (bounds.minX + bounds.maxX) * 0.5;
      const mCy = (bounds.minY + bounds.maxY) * 0.5;

      const wx = mCx + (mx - MINIMAP_W * 0.5) / mScale;
      const wy = mCy + (my - MINIMAP_H * 0.5) / mScale;
      const curZoom = cameraRef.current.zoom;
      animateCameraTo(
        {
          tx: width * 0.5 - wx * curZoom,
          ty: height * 0.5 - wy * curZoom,
          zoom: curZoom,
        },
        220,
      );
    },
    [animateCameraTo],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      const wasZero = sizeRef.current.width === 0 || sizeRef.current.height === 0;
      sizeRef.current = { width: w, height: h };
      setCanvasSize({ width: w, height: h });
      spatialHashDirtyRef.current = true;

      if (wasZero) {
        fitToView("cluster");
      } else {
        scheduleDraw();
      }
    });

    observer.observe(container);
    return () => {
      observer.disconnect();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [fitToView, scheduleDraw]);

  const isWideForMinimap = canvasSize.width > 500;
  const showToolbarLabels = canvasSize.width >= 1060;

  useEffect(() => {
    spatialHashDirtyRef.current = true;
    scheduleDraw();
  }, [
    theme,
    instance,
    activeSnapshot,
    hoveredCustomerId,
    selectedCustomerId,
    edgeOverlay,
    showLabels,
    bgMode,
    showCandidateGraph,
    colorRouteByTime,
    statusFilter,
    routeWindowEnabled,
    routeWindowStart,
    routeWindowSize,
    candidateEdges,
    isWideForMinimap,
    scheduleDraw,
  ]);

  useEffect(() => {
    syncTooltipForId(hoveredCustomerId);
  }, [hoveredCustomerId, instance, syncTooltipForId]);

  useEffect(() => {
    if (!instance) {
      lastAutoFitKeyRef.current = "empty";
      setColorRouteByTime(false);
      setStatusFilter(null);
      setRouteWindowEnabled(false);
      setRouteWindowStart(0);
      if (sizeRef.current.width > 0) {
        fitToView("cluster");
      }
      return;
    }

    const autoFitKey = `${instance.label}::${instance.n}::${instance.coordinateSource}::${instance.presetRef?.suite ?? ""}:${instance.presetRef?.name ?? ""}`;
    if (lastAutoFitKeyRef.current !== autoFitKey) {
      const wasEmpty = lastAutoFitKeyRef.current === "empty";
      lastAutoFitKeyRef.current = autoFitKey;

      setColorRouteByTime(instance.n > 100);
      setStatusFilter(null);
      setRouteWindowEnabled(false);
      setRouteWindowStart(0);

      if (wasEmpty && instance.coordinateSource === "explicit" && instance.n === 0) {
        setToolMode("place");
        return;
      }

      if (instance.coordinateSource !== "explicit") {
        setToolMode("select");
      }

      if (instance.n > 200) {
        setShowCandidateGraph(false);
      }

      if (sizeRef.current.width > 0) {
        fitToView("cluster");
      }
    }
  }, [instance, fitToView]);

  useEffect(() => {
    if (fitTrigger === undefined) return;
    if (lastFitTriggerRef.current !== fitTrigger) {
      lastFitTriggerRef.current = fitTrigger;
      fitToView("cluster");
    }
  }, [fitTrigger, fitToView]);

  useEffect(() => {
    if (centerRequestCounter === lastCenterCounterRef.current) return;
    lastCenterCounterRef.current = centerRequestCounter;

    if (selectedCustomerId === null) return;
    const pt = coordById.get(selectedCustomerId);
    const { width, height } = sizeRef.current;
    if (!pt || width <= 0 || height <= 0) return;

    const from = { ...cameraRef.current };
    const baseFit = Math.max(1e-6, baseFitZoomRef.current);
    const targetZoom = clamp(Math.max(from.zoom, baseFit * 1.5), baseFit * MIN_ZOOM, baseFit * MAX_ZOOM);
    const to: CameraState = {
      tx: width * 0.5 - pt.x * targetZoom,
      ty: height * 0.5 - pt.y * targetZoom,
      zoom: targetZoom,
    };

    animateCameraTo(to, 260);
  }, [centerRequestCounter, selectedCustomerId, coordById, animateCameraTo]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = Math.exp(-clamp(e.deltaY, -180, 180) * 0.0022);
      zoomAtPoint(mx, my, factor);
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", handleWheel);
    };
  }, [zoomAtPoint]);

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedCustomerId(null);
        setMoreMenuOpen(false);
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        spacePressedRef.current = true;
        setSpacePressed(true);
      } else if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        fitToView("cluster");
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spacePressedRef.current = false;
        setSpacePressed(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [fitToView, setSelectedCustomerId]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [moreMenuOpen]);

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!instance || (canEdit && toolMode === "place")) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      zoomAtPoint(mx, my, 1.6, true);
    },
    [instance, canEdit, toolMode, zoomAtPoint],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0 && e.button !== 1) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      animationRef.current = null;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const cam = cameraRef.current;

      if (!instance && e.button === 0 && !spacePressedRef.current) {
        const wx = (mx - cam.tx) / cam.zoom;
        const wy = (my - cam.ty) / cam.zoom;
        addExplicitNode(wx, wy);
        setToolMode("place");
        return;
      }

      const forcePan = e.button === 1 || spacePressedRef.current;
      if (!forcePan && e.button === 0) {
        const clusterHit = hitTestClusterBadge(mx, my);
        if (clusterHit) {
          zoomAtPoint(clusterHit.sx, clusterHit.sy, 1.8, true);
          return;
        }
      }

      const hitId = forcePan ? null : hitTestScreen(mx, my);

      if (!forcePan && canEdit && toolMode === "place" && e.button === 0 && hitId === null) {
        const wx = (mx - cam.tx) / cam.zoom;
        const wy = (my - cam.ty) / cam.zoom;
        addExplicitNode(wx, wy);
        return;
      }

      canvas.setPointerCapture(e.pointerId);

      if (!forcePan && canEdit && toolMode === "select" && hitId !== null) {
        dragRef.current = {
          kind: "node",
          pointerId: e.pointerId,
          startScreenX: mx,
          startScreenY: my,
          startTx: cam.tx,
          startTy: cam.ty,
          nodeId: hitId,
          moved: false,
        };
        return;
      }

      dragRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        startScreenX: mx,
        startScreenY: my,
        startTx: cam.tx,
        startTy: cam.ty,
        nodeId: hitId,
        moved: false,
      };
    },
    [instance, canEdit, toolMode, addExplicitNode, hitTestClusterBadge, hitTestScreen, zoomAtPoint],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const drag = dragRef.current;

      if (drag.kind === "pan" && drag.pointerId === e.pointerId) {
        const dx = mx - drag.startScreenX;
        const dy = my - drag.startScreenY;
        if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
          drag.moved = true;
        }
        if (drag.moved) {
          cameraRef.current = {
            ...cameraRef.current,
            tx: drag.startTx + dx,
            ty: drag.startTy + dy,
          };
          spatialHashDirtyRef.current = true;
          syncTooltipForId(latestPropsRef.current.hoveredCustomerId);
          scheduleDraw();
        }
        return;
      }

      if (drag.kind === "node" && drag.pointerId === e.pointerId && drag.nodeId !== null) {
        const dx = mx - drag.startScreenX;
        const dy = my - drag.startScreenY;
        if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
          drag.moved = true;
        }
        if (drag.moved) {
          const cam = cameraRef.current;
          const wx = (mx - cam.tx) / cam.zoom;
          const wy = (my - cam.ty) / cam.zoom;
          updateNodeCoord(drag.nodeId, wx, wy);
          setTooltipPos({ x: mx, y: my });
        }
        return;
      }

      const hitId = hitTestScreen(mx, my);
      if (hitId !== latestPropsRef.current.hoveredCustomerId) {
        setHoveredCustomerId(hitId);
      }
      if (hitId !== null) {
        syncTooltipForId(hitId);
      } else {
        setTooltipPos(null);
      }
    },
    [hitTestScreen, scheduleDraw, setHoveredCustomerId, syncTooltipForId, updateNodeCoord],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      const drag = dragRef.current;
      if (drag.kind === "none" || drag.pointerId !== e.pointerId) return;

      if (canvas && canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      if (!drag.moved) {
        setSelectedCustomerId(drag.nodeId);
      }

      dragRef.current = {
        kind: "none",
        pointerId: -1,
        startScreenX: 0,
        startScreenY: 0,
        startTx: 0,
        startTy: 0,
        nodeId: null,
        moved: false,
      };
    },
    [setSelectedCustomerId],
  );

  const handlePointerLeave = useCallback(() => {
    if (dragRef.current.kind === "none" && latestPropsRef.current.hoveredCustomerId !== null) {
      setHoveredCustomerId(null);
      setTooltipPos(null);
    }
  }, [setHoveredCustomerId]);

  const hoveredCoord = hoveredCustomerId !== null ? coordById.get(hoveredCustomerId) ?? null : null;
  const hoveredCustomer =
    hoveredCustomerId !== null && hoveredCustomerId > 0
      ? customerById.get(hoveredCustomerId) ?? null
      : null;
  const hoveredGantt =
    hoveredCustomerId !== null && hoveredCustomerId > 0
      ? ganttStopById.get(hoveredCustomerId) ?? null
      : null;

  const clampedTooltipStyle = useMemo<React.CSSProperties | null>(() => {
    if (!tooltipPos || hoveredCustomerId === null) return null;
    const tipW = 228;
    const tipH = hoveredGantt ? 156 : 96;
    const pad = 12;
    let left = tooltipPos.x + 14;
    let top = tooltipPos.y - tipH - 12;

    if (left + tipW + pad > canvasSize.width) {
      left = Math.max(pad, tooltipPos.x - tipW - 14);
    }
    if (top < pad) {
      top = Math.min(canvasSize.height - tipH - pad, tooltipPos.y + 16);
    }

    return {
      left: Math.max(pad, left),
      top: Math.max(pad, top),
    };
  }, [tooltipPos, hoveredCustomerId, hoveredGantt, canvasSize]);

  const routeLength = activeSnapshot?.route.length ?? 0;
  const showMinimap = Boolean(instance && instance.n > 0 && canvasSize.width > 500);

  const cursorClass = spacePressed
    ? "cursor-grab"
    : !instance || (canEdit && toolMode === "place")
      ? "cursor-crosshair"
      : hoveredCustomerId !== null
        ? "cursor-pointer"
        : "cursor-grab";

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden select-none"
      style={{ backgroundColor: "var(--bg-canvas)" }}
    >
      <canvas
        ref={canvasRef}
        className={`block h-full w-full touch-none ${cursorClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
      />

      {offscreenIndicators.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {offscreenIndicators.map((ind) => {
            const dotColor =
              ind.severity === "depot"
                ? "var(--text-primary)"
                : ind.severity === "violated"
                  ? "#F43F5E"
                  : ind.severity === "tight"
                    ? "#F59E0B"
                    : "#10B981";
            return (
              <button
                key={ind.id}
                type="button"
                onClick={() => panToStopId(ind.id)}
                title={ind.id === 0 ? "Pan to Depot #0" : `Pan to off-screen Stop #${ind.id}`}
                style={{
                  left: ind.x,
                  top: ind.y,
                  transform: "translate(-50%, -50%)",
                }}
                className="pointer-events-auto absolute inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--floating-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-xs)] backdrop-blur-md transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <ArrowRight
                  className="h-3 w-3 shrink-0 text-[var(--text-secondary)]"
                  style={{ transform: `rotate(${ind.angleDeg}deg)` }}
                />
                <span className="font-mono-tabular">{ind.id === 0 ? "D" : `#${ind.id}`}</span>
              </button>
            );
          })}
        </div>
      )}

      {!instance && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div
            className="flex max-w-md flex-col items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--floating-surface)] px-6 py-5 text-center shadow-[var(--shadow-float)] backdrop-blur-md"
          >
            <div
              className="flex h-11 w-11 items-center justify-center rounded-full"
              style={{
                backgroundColor: "var(--accent-soft-bg)",
                color: "var(--accent-soft-text)",
              }}
            >
              <Crosshair className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
              Click anywhere to place Depot (0), or pick a Preset / Import a .inp file.
            </p>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Explicit coordinates support live stop placement and drag-to-move editing.
            </p>
          </div>
        </div>
      )}

      {clampedTooltipStyle && hoveredCustomerId !== null && hoveredCoord && (
        <div
          className="pointer-events-none absolute z-20 w-[236px] rounded-xl border border-[var(--border-subtle)] bg-[var(--floating-surface)] p-3 shadow-[var(--shadow-float)] backdrop-blur-md"
          style={clampedTooltipStyle}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
              {hoveredCustomerId === 0 ? "Depot #0" : `Stop #${hoveredCustomerId}`}
            </span>
            {hoveredGantt ? (
              <span
                className="rounded-full px-1.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor:
                    hoveredGantt.severity === "violated"
                      ? "var(--status-violated-bg)"
                      : hoveredGantt.severity === "tight"
                        ? "var(--status-tight-bg)"
                        : "var(--status-feasible-bg)",
                  color:
                    hoveredGantt.severity === "violated"
                      ? "var(--status-violated)"
                      : hoveredGantt.severity === "tight"
                        ? "var(--status-tight)"
                        : "var(--status-feasible)",
                }}
              >
                Pos #{hoveredGantt.order}
              </span>
            ) : (
              <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                ({formatNum(hoveredCoord.x)}, {formatNum(hoveredCoord.y)})
              </span>
            )}
          </div>

          {hoveredCustomer ? (
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {terms.earliest} / {terms.latest}
                </span>
                <span className="font-mono-tabular text-right text-[var(--text-primary)]">
                  [{formatNum(hoveredCustomer.e)}, {formatNum(hoveredCustomer.l)}]
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">{terms.service}</span>
                <span className="font-mono-tabular text-right text-[var(--text-primary)]">
                  {formatNum(hoveredCustomer.s)}
                </span>
              </div>

              {hoveredGantt && (
                <>
                  <div className="my-1.5 border-t border-[var(--border-subtle)]" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Arrival</span>
                    <span className="font-mono-tabular text-right text-[var(--text-primary)]">
                      {formatNum(hoveredGantt.arrivalTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">{terms.waiting}</span>
                    <span
                      className="font-mono-tabular text-right"
                      style={{
                        color:
                          hoveredGantt.waitingTime > 0
                            ? "var(--status-tight)"
                            : "var(--text-primary)",
                      }}
                    >
                      {formatNum(hoveredGantt.waitingTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Finish</span>
                    <span className="font-mono-tabular text-right text-[var(--text-primary)]">
                      {formatNum(hoveredGantt.finishTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">{terms.slack}</span>
                    <span
                      className="font-mono-tabular text-right font-semibold"
                      style={{
                        color:
                          hoveredGantt.severity === "violated"
                            ? "var(--status-violated)"
                            : hoveredGantt.severity === "tight"
                              ? "var(--status-tight)"
                              : "var(--status-feasible)",
                      }}
                    >
                      {hoveredGantt.slackToLatest >= 0 ? "+" : ""}
                      {formatNum(hoveredGantt.slackToLatest)}
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="text-xs text-[var(--text-secondary)]">
              Origin depot at ({formatNum(hoveredCoord.x)}, {formatNum(hoveredCoord.y)})
            </div>
          )}
        </div>
      )}

      {showMinimap && (
        <div
          className="absolute right-2 bottom-[52px] z-10 overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
          title="Overview minimap — click to pan"
        >
          <canvas
            ref={minimapCanvasRef}
            width={MINIMAP_W}
            height={MINIMAP_H}
            onClick={handleMinimapClick}
            style={{ width: MINIMAP_W, height: MINIMAP_H }}
            className="block cursor-pointer"
          />
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex flex-wrap-reverse items-end justify-between gap-2">
        {instance && instance.n > 0 ? (
          <div
            className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--floating-surface)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-float)] backdrop-blur-md"
            role="group"
            aria-label="Map legend"
          >
            {activeSnapshot ? (
              <>
                <button
                  type="button"
                  aria-pressed={statusFilter === "feasible"}
                  onClick={() =>
                    setStatusFilter((prev) => (prev === "feasible" ? null : "feasible"))
                  }
                  title="Highlight Feasible stops (dims others)"
                  className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium transition-opacity hover:bg-[var(--bg-subtle)] ${
                    statusFilter === "feasible"
                      ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]"
                      : statusFilter !== null
                        ? "opacity-55"
                        : ""
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-[var(--pin-ring-ok)] bg-[var(--pin-fill)] text-[var(--pin-ring-ok)]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--pin-ring-ok)]" />
                  </span>
                  <span className="font-mono-tabular">Feasible ({statusCounts.feasible})</span>
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "tight"}
                  onClick={() =>
                    setStatusFilter((prev) => (prev === "tight" ? null : "tight"))
                  }
                  title="Highlight Tight stops (dims others)"
                  className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium transition-opacity hover:bg-[var(--bg-subtle)] ${
                    statusFilter === "tight"
                      ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]"
                      : statusFilter !== null
                        ? "opacity-55"
                        : ""
                  }`}
                >
                  <span className="h-3 w-3 rounded-full border-2 border-[var(--pin-ring-warn)] bg-[var(--pin-fill-warn)]" />
                  <span className="font-mono-tabular">Tight ({statusCounts.tight})</span>
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "violated"}
                  onClick={() =>
                    setStatusFilter((prev) => (prev === "violated" ? null : "violated"))
                  }
                  title="Highlight Violated stops (dims others)"
                  className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium transition-opacity hover:bg-[var(--bg-subtle)] ${
                    statusFilter === "violated"
                      ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]"
                      : statusFilter !== null
                        ? "opacity-55"
                        : ""
                  }`}
                >
                  <span className="h-3 w-3 rounded-full border-2 border-[var(--pin-ring-bad)] bg-[var(--pin-fill-bad)]" />
                  <span className="font-mono-tabular">Violated ({statusCounts.violated})</span>
                </button>
                {colorRouteByTime && routeLength > 0 && (
                  <>
                    <span className="h-3.5 w-px bg-[var(--border-subtle)]" />
                    <span
                      className="inline-flex items-center gap-1.5 px-1 text-xs text-[var(--text-secondary)]"
                      title="Route visit-order gradient from start to end"
                    >
                      <span>Start</span>
                      <svg
                        width="36"
                        height="6"
                        viewBox="0 0 36 6"
                        className="shrink-0"
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id="route-time-legend-grad" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#818CF8" />
                            <stop offset="100%" stopColor="#312E81" />
                          </linearGradient>
                        </defs>
                        <rect x="0" y="0" width="36" height="6" rx="3" fill="url(#route-time-legend-grad)" />
                      </svg>
                      <span>End</span>
                    </span>
                  </>
                )}
                {edgeOverlay && (edgeOverlay.added.size > 0 || edgeOverlay.removed.length > 0) && (
                  <>
                    <span className="h-3.5 w-px bg-[var(--border-subtle)]" />
                    <span className="inline-flex items-center gap-1 px-1 font-medium text-[var(--info-soft-text)]">
                      <span className="h-0.5 w-3 rounded-full bg-[#3B82F6]" />
                      Added
                    </span>
                    <span className="inline-flex items-center gap-1 px-1 font-medium text-[var(--danger-soft-text)]">
                      <span className="w-3 border-t-2 border-dashed border-[#FB7185]" />
                      Removed
                    </span>
                  </>
                )}
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 px-1">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                  Early
                </span>
                <span className="inline-flex items-center gap-1 px-1">
                  <span className="h-2 w-2 rounded-full bg-[#3B82F6]" />
                  Mid-Early
                </span>
                <span className="inline-flex items-center gap-1 px-1">
                  <span className="h-2 w-2 rounded-full bg-[#6366F1]" />
                  Mid-Late
                </span>
                <span className="inline-flex items-center gap-1 px-1">
                  <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                  Late
                </span>
              </>
            )}
          </div>
        ) : (
          <div />
        )}

        <div className="pointer-events-auto ml-auto flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--floating-surface)] p-1 shadow-[var(--shadow-float)] backdrop-blur-md">
          {isMds && (
            <div
              className="relative"
              onMouseEnter={() => setMdsTooltipOpen(true)}
              onMouseLeave={() => setMdsTooltipOpen(false)}
            >
              <button
                type="button"
                onClick={() => setMdsTooltipOpen((prev) => !prev)}
                aria-label="About 2D layout projection"
                className="flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                title="About 2D layout projection"
              >
                <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
                {showToolbarLabels && (
                  <span>{instance && instance.n <= 60 ? "Circular" : "Auto 2D"}</span>
                )}
              </button>

              {mdsTooltipOpen && (
                <div className="absolute right-0 bottom-full z-20 mb-2 w-64 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs leading-relaxed text-[var(--text-secondary)] shadow-[var(--shadow-float)]">
                  {instance && instance.n <= 60
                    ? "Circular Graph Layout (Matrix-only): Nodes are evenly spaced on a virtual circle for small matrix-only instances (N ≤ 60) so the solved route path stays crisp and readable. All travel costs use the exact matrix."
                    : "MDS 2D Projection (Server Cached): Coordinates are distance-preserving 2D approximations derived from the travel-time matrix via server-cached MDS. Node positions are read-only."}
                </div>
              )}
            </div>
          )}

          {isExplicit && (
            <>
              <button
                type="button"
                onClick={() => setToolMode("select")}
                title="Select & Drag Stops"
                className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  toolMode === "select"
                    ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <MousePointer2 className="h-3.5 w-3.5" />
                <span>Select</span>
              </button>
              <button
                type="button"
                onClick={() => setToolMode("place")}
                disabled={!canEdit}
                title={
                  canEdit
                    ? "Click empty canvas to place new stops"
                    : "Editing disabled while solver is running"
                }
                className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  toolMode === "place" && canEdit
                    ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>Place Stop</span>
              </button>
            </>
          )}

          {(isMds || isExplicit) && (
            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
          )}

          <button
            type="button"
            aria-pressed={colorRouteByTime}
            aria-label="Color route by time"
            onClick={() => setColorRouteByTime((prev) => !prev)}
            title="Color route edges by temporal progression from Depot to last stop"
            className={`flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium transition-colors ${
              colorRouteByTime
                ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            {showToolbarLabels && <span>Color by time</span>}
          </button>

          <button
            type="button"
            aria-pressed={showCandidateGraph}
            aria-label="Toggle candidate graph"
            onClick={() => setShowCandidateGraph((prev) => !prev)}
            title="Toggle background 3-nearest-neighbor candidate graph"
            className={`flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium transition-colors ${
              showCandidateGraph
                ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            {showToolbarLabels && <span>Candidates</span>}
          </button>

          <button
            type="button"
            aria-pressed={showLabels}
            aria-label="Toggle stop labels"
            onClick={() => setShowLabels((prev) => !prev)}
            title="Toggle Stop Labels"
            className={`flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium transition-colors ${
              showLabels
                ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            {showToolbarLabels && <span>Labels</span>}
          </button>

          <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            onClick={() =>
              zoomAtPoint(sizeRef.current.width * 0.5, sizeRef.current.height * 0.5, 1 / 1.3)
            }
            title="Zoom Out"
            aria-label="Zoom Out"
            className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <span className="font-mono-tabular min-w-[42px] text-center text-xs text-[var(--text-secondary)]">
            {zoomPercent}%
          </span>

          <button
            type="button"
            onClick={() =>
              zoomAtPoint(sizeRef.current.width * 0.5, sizeRef.current.height * 0.5, 1.3)
            }
            title="Zoom In"
            aria-label="Zoom In"
            className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => fitToView("cluster")}
            title="Fit main cluster (2nd–98th percentile, F)"
            className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Fit</span>
          </button>

          <button
            type="button"
            onClick={() => fitToView("all")}
            title="Fit all stops including far outliers"
            className="cursor-pointer rounded-md px-1.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {showToolbarLabels ? "Fit all" : "All"}
          </button>

          <div ref={moreMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={moreMenuOpen}
              aria-label="More map view options"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              title="Fit options & route window"
              className={`flex cursor-pointer items-center rounded-md p-1 text-xs font-medium transition-colors ${
                moreMenuOpen || routeWindowEnabled
                  ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-0 bottom-full z-20 mb-2 w-64 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-float)]">
                <div className="mb-2 font-semibold text-[var(--text-primary)]">Viewport Fit</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      fitToView("cluster");
                      setMoreMenuOpen(false);
                    }}
                    className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-center text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    Fit cluster
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      fitToView("all");
                      setMoreMenuOpen(false);
                    }}
                    className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-center text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    Fit all
                  </button>
                </div>

                <div className="my-2.5 border-t border-[var(--border-subtle)]" />

                <div className="mb-2 font-semibold text-[var(--text-primary)]">Background</div>
                <div className="grid grid-cols-3 gap-1 rounded-md bg-[var(--bg-subtle)] p-0.5">
                  {(
                    [
                      { id: "grid", label: "Grid" },
                      { id: "dots", label: "Dots" },
                      { id: "none", label: "None" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSetBgMode(opt.id)}
                      className={`cursor-pointer rounded px-2 py-1 text-center text-xs font-medium transition-colors ${
                        bgMode === opt.id
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                          : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="my-2.5 border-t border-[var(--border-subtle)]" />

                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="route-window-toggle"
                    className="cursor-pointer font-semibold text-[var(--text-primary)]"
                  >
                    Route window
                  </label>
                  <ToggleSwitch
                    id="route-window-toggle"
                    checked={routeWindowEnabled}
                    disabled={routeLength === 0}
                    onChange={(checked) => setRouteWindowEnabled(checked)}
                    ariaLabel="Toggle route window"
                  />
                </div>

                {routeWindowEnabled && routeLength > 0 && (
                  <div className="mt-2.5 space-y-2.5">
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span>Start stop k</span>
                        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                          #{Math.min(routeLength, routeWindowStart + 1)}–#
                          {Math.min(routeLength, routeWindowStart + routeWindowSize)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, routeLength - 1)}
                        value={Math.min(routeWindowStart, Math.max(0, routeLength - 1))}
                        onChange={(e) => setRouteWindowStart(Number(e.target.value))}
                        className="w-full cursor-pointer accent-[var(--accent-brand)]"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span>Window size m</span>
                        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                          {routeWindowSize}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={Math.min(100, Math.max(20, routeLength))}
                        value={Math.min(routeWindowSize, Math.max(20, routeLength))}
                        onChange={(e) => setRouteWindowSize(Number(e.target.value))}
                        className="w-full cursor-pointer accent-[var(--accent-brand)]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
