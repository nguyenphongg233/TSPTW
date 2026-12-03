"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Info,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  PlusCircle,
  Tag,
} from "lucide-react";
import type { Coordinate2D, CustomerWindow } from "@tsptw/shared";
import { deriveGanttStops, type GanttStop } from "@/lib/gantt-schedule";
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

interface CanvasPalette {
  bg: string;
  gridDot: string;
  gridAxis: string;
  depotFill: string;
  depotRing: string;
  depotText: string;
  unsolvedFill: string;
  unsolvedStroke: string;
  feasible: string;
  tightFill: string;
  tightStroke: string;
  violated: string;
  violatedStroke: string;
  halo: string;
  haloGlow: string;
  edgeDefault: string;
  edgeAdded: string;
  edgeAddedGlow: string;
  edgeRemoved: string;
  edgeRemovedGlow: string;
  dimNode: string;
  denseFeasible: string;
  labelText: string;
  labelStroke: string;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 12;
const SPATIAL_CELL_SIZE = 24;
const DRAG_THRESHOLD_PX = 4;

const DARK_PALETTE: CanvasPalette = {
  bg: "#141413",
  gridDot: "rgba(168, 162, 158, 0.11)",
  gridAxis: "rgba(168, 162, 158, 0.06)",
  depotFill: "#FAFAF9",
  depotRing: "#34D399",
  depotText: "#141413",
  unsolvedFill: "#57534E",
  unsolvedStroke: "#A8A29E",
  feasible: "#10B981",
  denseFeasible: "#2D8A6B",
  tightFill: "rgba(245, 158, 11, 0.22)",
  tightStroke: "#F59E0B",
  violated: "#F43F5E",
  violatedStroke: "#FDA4AF",
  halo: "#34D399",
  haloGlow: "rgba(52, 211, 153, 0.24)",
  edgeDefault: "#78716C",
  edgeAdded: "#38BDF8",
  edgeAddedGlow: "rgba(56, 189, 248, 0.30)",
  edgeRemoved: "#FB7185",
  edgeRemovedGlow: "rgba(251, 113, 133, 0.22)",
  dimNode: "#57534E",
  labelText: "#FAFAF9",
  labelStroke: "rgba(20, 20, 19, 0.92)",
};

const LIGHT_PALETTE: CanvasPalette = {
  bg: "#F1F2F4",
  gridDot: "rgba(28, 25, 23, 0.09)",
  gridAxis: "rgba(28, 25, 23, 0.05)",
  depotFill: "#1C1917",
  depotRing: "#047857",
  depotText: "#FAFAF9",
  unsolvedFill: "#78716C",
  unsolvedStroke: "#44403C",
  feasible: "#047857",
  denseFeasible: "#3B7A65",
  tightFill: "rgba(217, 119, 6, 0.16)",
  tightStroke: "#D97706",
  violated: "#E11D48",
  violatedStroke: "#9F1239",
  halo: "#047857",
  haloGlow: "rgba(4, 120, 87, 0.20)",
  edgeDefault: "#78716C",
  edgeAdded: "#2563EB",
  edgeAddedGlow: "rgba(37, 99, 235, 0.22)",
  edgeRemoved: "#DC2626",
  edgeRemovedGlow: "rgba(220, 38, 38, 0.16)",
  dimNode: "#A8A29E",
  labelText: "#1C1917",
  labelStroke: "rgba(241, 242, 244, 0.94)",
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

function computeLod(n: number, zoom: number, showLabels: boolean) {
  if (n <= 100) {
    return {
      radius: 5.5,
      arcWidth: 1.4,
      arcAlpha: 0.72,
      showChevrons: true,
      showAllLabels: showLabels,
    };
  }
  if (n <= 300) {
    return {
      radius: 3.6,
      arcWidth: 1.0,
      arcAlpha: 0.52,
      showChevrons: zoom >= 1.5,
      showAllLabels: showLabels && zoom >= 1.5,
    };
  }
  return {
    radius: 2.3,
    arcWidth: 0.8,
    arcAlpha: 0.34,
    showChevrons: zoom >= 2.5,
    showAllLabels: showLabels && zoom >= 2.5,
  };
}

function drawOctagonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
): void {
  const sides = 8;
  const offset = Math.PI / 8;
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = offset + (i * Math.PI * 2) / sides;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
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
  if (len < 18) return;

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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [showLabels, setShowLabels] = useState(true);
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

  const latestPropsRef = useRef({
    theme,
    instance,
    activeSnapshot,
    hoveredCustomerId,
    selectedCustomerId,
    edgeOverlay,
    showLabels,
    coordById,
    ganttStopById,
    twRatioById,
  });

  latestPropsRef.current = {
    theme,
    instance,
    activeSnapshot,
    hoveredCustomerId,
    selectedCustomerId,
    edgeOverlay,
    showLabels,
    coordById,
    ganttStopById,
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

  const hitTestScreen = useCallback(
    (mx: number, my: number): number | null => {
      const inst = latestPropsRef.current.instance;
      if (!inst || inst.coords.length === 0) return null;

      if (spatialHashDirtyRef.current) {
        rebuildSpatialHash();
      }

      const cam = cameraRef.current;
      const lod = computeLod(inst.n, cam.zoom, latestPropsRef.current.showLabels);
      const baseHitRadius = Math.max(10, lod.radius + 5);
      const depotHitRadius = Math.max(13, lod.radius + 7);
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
      instance: curInstance,
      activeSnapshot: curSnapshot,
      hoveredCustomerId: curHovered,
      selectedCustomerId: curSelected,
      edgeOverlay: curOverlay,
      showLabels: curShowLabels,
      coordById: curCoordById,
      ganttStopById: curGanttById,
      twRatioById: curTwRatioById,
    } = latestPropsRef.current;

    const palette = curTheme === "light" ? LIGHT_PALETTE : DARK_PALETTE;
    const cam = cameraRef.current;

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);

    const rawStep = 64;
    let worldStep = rawStep / cam.zoom;
    const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, worldStep))));
    const norm = worldStep / pow10;
    if (norm < 2) worldStep = pow10 * 2;
    else if (norm < 5) worldStep = pow10 * 5;
    else worldStep = pow10 * 10;

    const screenStep = worldStep * cam.zoom;
    if (screenStep >= 16) {
      const startWx = Math.floor(-cam.tx / cam.zoom / worldStep) * worldStep;
      const endWx = Math.ceil((width - cam.tx) / cam.zoom / worldStep) * worldStep;
      const startWy = Math.floor(-cam.ty / cam.zoom / worldStep) * worldStep;
      const endWy = Math.ceil((height - cam.ty) / cam.zoom / worldStep) * worldStep;

      ctx.fillStyle = palette.gridDot;
      for (let wx = startWx; wx <= endWx; wx += worldStep) {
        const sx = wx * cam.zoom + cam.tx;
        if (sx < -2 || sx > width + 2) continue;
        for (let wy = startWy; wy <= endWy; wy += worldStep) {
          const sy = wy * cam.zoom + cam.ty;
          if (sy < -2 || sy > height + 2) continue;
          ctx.fillRect(sx - 0.75, sy - 0.75, 1.5, 1.5);
        }
      }
    }

    if (!curInstance || curInstance.coords.length === 0) {
      return;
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

    if (curSnapshot && curSnapshot.route.length > 0) {
      const route = curSnapshot.route;
      const addedSet = curOverlay?.added ?? null;
      const addedPairs: Array<[Coordinate2D, Coordinate2D]> = [];
      const normalPairs: Array<[Coordinate2D, Coordinate2D]> = [];

      let prevId = 0;
      for (let i = 0; i < route.length; i++) {
        const nextId = route[i]!;
        const pu = curCoordById.get(prevId);
        const pv = curCoordById.get(nextId);
        if (pu && pv) {
          const key = `${prevId}->${nextId}`;
          if (addedSet && addedSet.has(key)) {
            addedPairs.push([pu, pv]);
          } else {
            normalPairs.push([pu, pv]);
          }
        }
        prevId = nextId;
      }

      if (normalPairs.length > 0) {
        ctx.save();
        ctx.strokeStyle = palette.edgeDefault;
        ctx.fillStyle = palette.edgeDefault;
        ctx.lineWidth = hasActiveDiff ? Math.min(lod.arcWidth, 0.85) : lod.arcWidth;
        ctx.globalAlpha = hasActiveDiff ? 0.13 : lod.arcAlpha;
        ctx.beginPath();
        for (const [pu, pv] of normalPairs) {
          ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
          ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
        }
        ctx.stroke();

        if (lod.showChevrons && !hasActiveDiff) {
          const chevronSize = Math.max(5, lod.arcWidth * 4.2);
          for (const [pu, pv] of normalPairs) {
            drawChevron(
              ctx,
              pu.x * cam.zoom + cam.tx,
              pu.y * cam.zoom + cam.ty,
              pv.x * cam.zoom + cam.tx,
              pv.y * cam.zoom + cam.ty,
              chevronSize,
            );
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
        ctx.lineWidth = 2.4;
        ctx.setLineDash([7, 4]);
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
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (const [pu, pv] of addedPairs) {
          ctx.moveTo(pu.x * cam.zoom + cam.tx, pu.y * cam.zoom + cam.ty);
          ctx.lineTo(pv.x * cam.zoom + cam.tx, pv.y * cam.zoom + cam.ty);
        }
        ctx.stroke();

        ctx.strokeStyle = palette.edgeAdded;
        ctx.fillStyle = palette.edgeAdded;
        ctx.lineWidth = 2.8;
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
            8.5,
          );
        }
        ctx.restore();
      }
    }

    const labelQueue: Array<{ id: number; sx: number; sy: number; r: number }> = [];
    let depotCoord: Coordinate2D | null = null;
    const isDense = curInstance.n > 150;

    for (const pt of curInstance.coords) {
      if (pt.id === 0) {
        depotCoord = pt;
        continue;
      }

      const sx = pt.x * cam.zoom + cam.tx;
      const sy = pt.y * cam.zoom + cam.ty;
      if (sx < -24 || sx > width + 24 || sy < -24 || sy > height + 24) {
        continue;
      }

      const isHighlighted = pt.id === curHovered || pt.id === curSelected;
      const inAdded = diffAddedNodes.has(pt.id);
      const inRemoved = diffRemovedNodes.has(pt.id);
      const isDiffEndpoint = inAdded || inRemoved;
      const stopInfo = curGanttById.get(pt.id);
      const isDimmedByDiff =
        hasActiveDiff && !isDiffEndpoint && !isHighlighted && stopInfo?.severity !== "violated";

      const r = isHighlighted
        ? lod.radius + 2.5
        : isDiffEndpoint
          ? Math.max(lod.radius + 1.4, 4.2)
          : lod.radius;

      if (isHighlighted) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = palette.haloGlow;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = palette.halo;
        ctx.stroke();
        ctx.restore();
      }

      if (isDimmedByDiff) {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.8, lod.radius * 0.85), 0, Math.PI * 2);
        ctx.fillStyle = palette.dimNode;
        ctx.fill();
        ctx.restore();
      } else if (isDiffEndpoint) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = inAdded ? palette.edgeAdded : palette.edgeRemoved;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = curTheme === "light" ? "#FFFFFF" : "#141413";
        ctx.stroke();
        ctx.restore();
      } else if (stopInfo?.severity === "violated") {
        drawOctagonPath(ctx, sx, sy, r + 1.2);
        ctx.fillStyle = palette.violated;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = palette.violatedStroke;
        ctx.stroke();
      } else if (stopInfo?.severity === "tight") {
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = palette.tightFill;
        ctx.fill();
        ctx.lineWidth = Math.max(1.8, r * 0.42);
        ctx.strokeStyle = palette.tightStroke;
        ctx.stroke();
      } else if (stopInfo?.severity === "feasible") {
        ctx.save();
        ctx.globalAlpha = isDense && !isHighlighted ? 0.72 : 0.92;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = isDense ? palette.denseFeasible : palette.feasible;
        ctx.fill();
        ctx.restore();
      } else {
        const twRatio = curTwRatioById.get(pt.id);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = twRatio !== undefined ? temporalColorForRatio(twRatio) : palette.unsolvedFill;
        ctx.fill();
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = curTheme === "light" ? "rgba(255, 255, 255, 0.78)" : "rgba(20, 20, 19, 0.7)";
        ctx.stroke();
      }

      if (lod.showAllLabels || isHighlighted) {
        labelQueue.push({ id: pt.id, sx, sy, r });
      }
    }

    if (depotCoord) {
      const sx = depotCoord.x * cam.zoom + cam.tx;
      const sy = depotCoord.y * cam.zoom + cam.ty;
      const isHighlighted = curHovered === 0 || curSelected === 0;
      const dr = Math.max(lod.radius + 3.5, 9) + (isHighlighted ? 2 : 0);

      if (isHighlighted) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = palette.haloGlow;
        ctx.strokeStyle = palette.halo;
        ctx.lineWidth = 2;
        const hr = dr + 4;
        ctx.fillRect(-hr, -hr, hr * 2, hr * 2);
        ctx.strokeRect(-hr, -hr, hr * 2, hr * 2);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = palette.depotFill;
      ctx.strokeStyle = palette.depotRing;
      ctx.lineWidth = 2.2;
      const side = dr * 1.45;
      ctx.fillRect(-side / 2, -side / 2, side, side);
      ctx.strokeRect(-side / 2, -side / 2, side, side);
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
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = palette.labelStroke;
      ctx.fillStyle = palette.labelText;

      for (const item of labelQueue) {
        const text = String(item.id);
        const ly = item.sy - item.r - 3;
        ctx.strokeText(text, item.sx, ly);
        ctx.fillText(text, item.sx, ly);
      }
      ctx.restore();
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
          setZoomPercent(Math.round(cameraRef.current.zoom * 100));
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

  const fitToView = useCallback(() => {
    const { width, height } = sizeRef.current;
    if (width <= 0 || height <= 0) return;

    animationRef.current = null;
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

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of inst.coords) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    const rawSpanX = maxX - minX;
    const rawSpanY = maxY - minY;
    const fallbackSpan = inst.coords.length <= 1 ? 100 : 1e-4;
    const spanX = Math.max(rawSpanX, fallbackSpan);
    const spanY = Math.max(rawSpanY, fallbackSpan);
    const pad = Math.min(64, Math.min(width, height) * 0.14);
    const usableW = Math.max(40, width - pad * 2);
    const usableH = Math.max(40, height - pad * 2);
    const zoom = Math.min(usableW / spanX, usableH / spanY);

    baseFitZoomRef.current = zoom;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;

    cameraRef.current = {
      tx: width * 0.5 - cx * zoom,
      ty: height * 0.5 - cy * zoom,
      zoom,
    };
    spatialHashDirtyRef.current = true;
    setZoomPercent(100);
    scheduleDraw();
  }, [scheduleDraw]);

  const zoomAtPoint = useCallback(
    (screenX: number, screenY: number, factor: number) => {
      animationRef.current = null;
      const cam = cameraRef.current;
      const baseFit = Math.max(1e-6, baseFitZoomRef.current);
      const nextZoom = clamp(cam.zoom * factor, baseFit * MIN_ZOOM, baseFit * MAX_ZOOM);
      if (Math.abs(nextZoom - cam.zoom) < 1e-6) return;

      const wx = (screenX - cam.tx) / cam.zoom;
      const wy = (screenY - cam.ty) / cam.zoom;
      cameraRef.current = {
        tx: screenX - wx * nextZoom,
        ty: screenY - wy * nextZoom,
        zoom: nextZoom,
      };
      spatialHashDirtyRef.current = true;
      setZoomPercent(Math.round((nextZoom / baseFit) * 100));
      syncTooltipForId(latestPropsRef.current.hoveredCustomerId);
      scheduleDraw();
    },
    [scheduleDraw, syncTooltipForId],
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
        fitToView();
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
    scheduleDraw,
  ]);

  useEffect(() => {
    syncTooltipForId(hoveredCustomerId);
  }, [hoveredCustomerId, instance, syncTooltipForId]);

  useEffect(() => {
    if (!instance) {
      lastAutoFitKeyRef.current = "empty";
      if (sizeRef.current.width > 0) {
        fitToView();
      }
      return;
    }

    const autoFitKey = `${instance.label}::${instance.coordinateSource}::${instance.presetRef?.suite ?? ""}:${instance.presetRef?.name ?? ""}`;
    if (lastAutoFitKeyRef.current !== autoFitKey) {
      const wasEmpty = lastAutoFitKeyRef.current === "empty";
      lastAutoFitKeyRef.current = autoFitKey;

      if (wasEmpty && instance.coordinateSource === "explicit" && instance.n === 0) {
        setToolMode("place");
        return;
      }

      if (instance.coordinateSource !== "explicit") {
        setToolMode("select");
      }

      if (sizeRef.current.width > 0) {
        fitToView();
      }
    }
  }, [instance, fitToView]);

  useEffect(() => {
    if (fitTrigger === undefined) return;
    if (lastFitTriggerRef.current !== fitTrigger) {
      lastFitTriggerRef.current = fitTrigger;
      fitToView();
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

    animationRef.current = {
      startTime: performance.now(),
      duration: 260,
      from,
      to,
    };
    scheduleDraw();
  }, [centerRequestCounter, selectedCustomerId, coordById, scheduleDraw]);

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
      if (isEditableTarget(e.target)) return;
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        spacePressedRef.current = true;
        setSpacePressed(true);
      } else if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        fitToView();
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
  }, [fitToView]);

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
    [instance, canEdit, toolMode, addExplicitNode, hitTestScreen],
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
      />

      {!instance && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div
            className="flex max-w-md flex-col items-center gap-3 rounded-xl border px-6 py-5 text-center shadow-lg backdrop-blur-md"
            style={{
              backgroundColor:
                theme === "dark" ? "rgba(25, 24, 23, 0.88)" : "rgba(255, 255, 255, 0.90)",
              borderColor: "var(--border-strong)",
            }}
          >
            <div
              className="flex h-11 w-11 items-center justify-center rounded-full border"
              style={{
                borderColor: "var(--accent-brand)",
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

      {isMds && (
        <div
          className="absolute top-3 right-3 z-10"
          onMouseEnter={() => setMdsTooltipOpen(true)}
          onMouseLeave={() => setMdsTooltipOpen(false)}
        >
          <div
            className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium shadow-sm backdrop-blur-md"
            style={{
              backgroundColor:
                theme === "dark" ? "rgba(25, 24, 23, 0.88)" : "rgba(255, 255, 255, 0.92)",
              borderColor: "var(--border-strong)",
              color: "var(--text-secondary)",
            }}
          >
            <Info className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-brand)" }} />
            <span>
              {instance && instance.n <= 60 ? "Circular Layout" : "Auto 2D Layout"}
            </span>
          </div>

          {mdsTooltipOpen && (
            <div
              className="mt-1.5 w-64 rounded-lg border p-2.5 text-xs leading-relaxed shadow-xl backdrop-blur-md"
              style={{
                backgroundColor:
                  theme === "dark" ? "rgba(25, 24, 23, 0.96)" : "rgba(255, 255, 255, 0.96)",
                borderColor: "var(--border-strong)",
                color: "var(--text-secondary)",
              }}
            >
              {instance && instance.n <= 60
                ? "Circular Graph Layout (Matrix-only): Nodes are evenly spaced on a virtual circle for small matrix-only instances (N ≤ 60) so the solved route path stays crisp and readable. All travel costs use the exact matrix."
                : "MDS 2D Projection (Server Cached): Coordinates are distance-preserving 2D approximations derived from the travel-time matrix via server-cached MDS. Node positions are read-only."}
            </div>
          )}
        </div>
      )}

      {clampedTooltipStyle && hoveredCustomerId !== null && hoveredCoord && (
        <div
          className="pointer-events-none absolute z-20 w-[228px] rounded-xl border p-3 shadow-2xl backdrop-blur-md"
          style={{
            ...clampedTooltipStyle,
            backgroundColor:
              theme === "dark" ? "rgba(25, 24, 23, 0.92)" : "rgba(255, 255, 255, 0.94)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span
              className="font-mono-tabular text-xs font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {hoveredCustomerId === 0 ? "Depot #0" : `Stop #${hoveredCustomerId}`}
            </span>
            {hoveredGantt ? (
              <span
                className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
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
              <span
                className="font-mono-tabular text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                ({formatNum(hoveredCoord.x)}, {formatNum(hoveredCoord.y)})
              </span>
            )}
          </div>

          {hoveredCustomer ? (
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span style={{ color: "var(--text-muted)" }}>Window [e, l]</span>
                <span className="font-mono-tabular" style={{ color: "var(--text-primary)" }}>
                  [{formatNum(hoveredCustomer.e)}, {formatNum(hoveredCustomer.l)}]
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span style={{ color: "var(--text-muted)" }}>Service s</span>
                <span className="font-mono-tabular" style={{ color: "var(--text-primary)" }}>
                  {formatNum(hoveredCustomer.s)}
                </span>
              </div>

              {hoveredGantt && (
                <>
                  <div
                    className="my-1.5 border-t"
                    style={{ borderColor: "var(--border-subtle)" }}
                  />
                  <div className="flex items-center justify-between">
                    <span style={{ color: "var(--text-muted)" }}>Arrival</span>
                    <span className="font-mono-tabular" style={{ color: "var(--text-primary)" }}>
                      {formatNum(hoveredGantt.arrivalTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: "var(--text-muted)" }}>Wait</span>
                    <span
                      className="font-mono-tabular"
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
                  <div className="flex items-center justify-between">
                    <span style={{ color: "var(--text-muted)" }}>Finish</span>
                    <span className="font-mono-tabular" style={{ color: "var(--text-primary)" }}>
                      {formatNum(hoveredGantt.finishTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: "var(--text-muted)" }}>Slack</span>
                    <span
                      className="font-mono-tabular font-semibold"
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
            <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Origin depot at ({formatNum(hoveredCoord.x)}, {formatNum(hoveredCoord.y)})
            </div>
          )}
        </div>
      )}

      {instance && instance.n > 0 && (
        <div
          className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2.5 rounded-lg border px-2.5 py-1 text-xs shadow-sm backdrop-blur-md"
          style={{
            backgroundColor:
              theme === "dark" ? "rgba(25, 24, 23, 0.90)" : "rgba(255, 255, 255, 0.92)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          {activeSnapshot ? (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#3B7A65]" />
                Feasible
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full border-2 border-[#D97706]" />
                Tight
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-[#E11D48]" />
                Violated
              </span>
              {edgeOverlay && (edgeOverlay.added.size > 0 || edgeOverlay.removed.length > 0) && (
                <>
                  <span className="h-3 w-px bg-[var(--border-strong)]" />
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--diff-added)]">
                    <span className="h-0.5 w-3 rounded-full bg-[#2563EB]" />
                    Added
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--diff-removed)]">
                    <span className="w-3 border-t-2 border-dashed border-[#DC2626]" />
                    Removed
                  </span>
                </>
              )}
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#047857]" />
                Early
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                Mid-Early
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
                Mid-Late
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#C2410C]" />
                Late
              </span>
            </>
          )}
        </div>
      )}

      <div
        className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-xl border p-1 shadow-lg backdrop-blur-md"
        style={{
          backgroundColor:
            theme === "dark" ? "rgba(25, 24, 23, 0.90)" : "rgba(255, 255, 255, 0.92)",
          borderColor: "var(--border-strong)",
        }}
      >
        {isExplicit && (
          <>
            <button
              type="button"
              onClick={() => setToolMode("select")}
              title="Select & Drag Stops"
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor:
                  toolMode === "select" ? "var(--cta-primary)" : "transparent",
                color: toolMode === "select" ? "var(--cta-primary-text)" : "var(--text-secondary)",
              }}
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
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                backgroundColor:
                  toolMode === "place" && canEdit ? "var(--cta-primary)" : "transparent",
                color:
                  toolMode === "place" && canEdit
                    ? "var(--cta-primary-text)"
                    : "var(--text-secondary)",
              }}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>Place Stop</span>
            </button>
            <div
              className="mx-0.5 h-5 w-px"
              style={{ backgroundColor: "var(--border-subtle)" }}
            />
          </>
        )}

        <button
          type="button"
          onClick={() => setShowLabels((prev) => !prev)}
          title="Toggle Stop Labels"
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors"
          style={{
            backgroundColor: showLabels ? "var(--bg-hover)" : "transparent",
            color: showLabels ? "var(--text-primary)" : "var(--text-muted)",
          }}
        >
          <Tag className="h-3.5 w-3.5" />
          <span>Labels</span>
        </button>

        <div
          className="mx-0.5 h-5 w-px"
          style={{ backgroundColor: "var(--border-subtle)" }}
        />

        <button
          type="button"
          onClick={() =>
            zoomAtPoint(sizeRef.current.width * 0.5, sizeRef.current.height * 0.5, 1 / 1.3)
          }
          title="Zoom Out"
          aria-label="Zoom Out"
          className="rounded-lg p-1.5 transition-colors hover:opacity-80"
          style={{ color: "var(--text-secondary)" }}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <span
          className="font-mono-tabular min-w-[40px] text-center text-[11px]"
          style={{ color: "var(--text-secondary)" }}
        >
          {zoomPercent}%
        </span>

        <button
          type="button"
          onClick={() =>
            zoomAtPoint(sizeRef.current.width * 0.5, sizeRef.current.height * 0.5, 1.3)
          }
          title="Zoom In"
          aria-label="Zoom In"
          className="rounded-lg p-1.5 transition-colors hover:opacity-80"
          style={{ color: "var(--text-secondary)" }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={fitToView}
          title="Fit to View (F)"
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors hover:opacity-80"
          style={{ color: "var(--text-primary)" }}
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span>Fit</span>
        </button>
      </div>
    </div>
  );
}
