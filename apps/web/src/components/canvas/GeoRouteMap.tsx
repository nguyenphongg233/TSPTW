"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  Info,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Navigation,
  Plus,
  PlusCircle,
  Tag,
  Triangle,
  X,
} from "lucide-react";
import { fetchGeoRoute } from "@/lib/api-client";
import { getMapBasemapConfig } from "@/lib/map-config";
import { NO_TIME_WINDOW_INF } from "@tsptw/shared";
import { deriveGanttStops, type GanttStop } from "@/lib/gantt-schedule";
import {
  formatClockRange,
  formatClockTime,
  formatDistanceKm,
  formatDurationCompact,
  formatSignedDurationCompact,
} from "@/lib/geo-time";
import { getTerminology } from "@/lib/ui-labels";
import { computeAnchoredPosition, Tooltip } from "@/components/ui/Tooltip";
import { ToggleSwitch } from "@/components/ui/primitives";
import { selectActiveSnapshot, useWorkbenchStore } from "@/store/workbench-store";
import type { EdgeOverlayData } from "./RouteCanvas";

type GeoLineFeature = {
  type: "Feature";
  properties: Record<string, string | number>;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
};

type GeoToolMode = "select" | "place";

interface ResolvedMapTokens {
  pinFill: string;
  pinFillWarn: string;
  pinFillBad: string;
  pinDigit: string;
  pinDigitNeutral: string;
  pinRingNeutral: string;
  pinRingOk: string;
  pinRingWarn: string;
  pinRingBad: string;
  pinShadow: string;
  accent: string;
  geoDepotFill: string;
  geoDepotText: string;
  depotRing: string;
  routeCasing: string;
  routeSolid: string;
  routeGradStart: string;
  routeGradEnd: string;
  routeEstimate: string;
  diffAdded: string;
  diffRemoved: string;
}

interface LeaderSegment {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface ClusterGroup {
  id: string;
  memberIds: number[];
  centerLng: number;
  centerLat: number;
  worstStatus: "violated" | "tight" | "feasible" | "neutral";
}

const HINT_STORAGE_KEY = "tsptw_geo_hint_dismissed";
const PIN_MIN_SEPARATION_PX = 29;
const CLUSTER_RADIUS_PX = 14;
const CLUSTER_MIN_SIZE = 5;

function readCssTokens(): ResolvedMapTokens {
  const styles =
    typeof document !== "undefined" ? getComputedStyle(document.documentElement) : null;
  const v = (name: string, fallback: string) =>
    styles?.getPropertyValue(name).trim() || fallback;

  return {
    pinFill: v("--pin-fill", "#FCFDFF"),
    pinFillWarn: v("--pin-fill-warn", "#FFFBEB"),
    pinFillBad: v("--pin-fill-bad", "#FFF1F2"),
    pinDigit: v("--pin-digit", "#0F172A"),
    pinDigitNeutral: v("--pin-digit-neutral", "#1E293B"),
    pinRingNeutral: v("--pin-ring-neutral", "#64748B"),
    pinRingOk: v("--pin-ring-ok", "#4338CA"),
    pinRingWarn: v("--pin-ring-warn", "#D97706"),
    pinRingBad: v("--pin-ring-bad", "#E11D48"),
    pinShadow: v("--pin-shadow", "0 1px 2px rgba(15, 23, 42, 0.25)"),
    accent: v("--accent", "#059669"),
    geoDepotFill: v("--geo-depot-fill", "#0F172A"),
    geoDepotText: v("--geo-depot-text", "#F8FAFC"),
    depotRing: v("--depot-ring", "#FFFFFF"),
    routeCasing: v("--route-casing", "#FFFFFF"),
    routeSolid: v("--route-solid", "#4338CA"),
    routeGradStart: v("--route-gradient-start", "#818CF8"),
    routeGradEnd: v("--route-gradient-end", "#312E81"),
    routeEstimate: v("--route-estimate", "#64748B"),
    diffAdded: v("--diff-added-line", "#3B82F6"),
    diffRemoved: v("--diff-removed-line", "#FB7185"),
  };
}

function cleanBasemapLayers(map: import("maplibre-gl").Map): void {
  const style = map.getStyle();
  const layers = style?.layers ?? [];

  for (const layer of layers) {
    if (
      layer.id.startsWith("geo-route") ||
      layer.id.startsWith("geo-street") ||
      layer.id.startsWith("geo-diff")
    ) {
      continue;
    }

    const layout = (layer as { layout?: Record<string, unknown> }).layout;
    const rawTextField = layout?.["text-field"];
    const serializedField = rawTextField ? JSON.stringify(rawTextField) : "";

    const isShieldLayer =
      /shield|highway[_-]?ref|road[_-]?number|motorway[_-]?ref/i.test(layer.id) ||
      (layer.type === "symbol" && serializedField.includes('"ref"'));

    if (isShieldLayer) {
      try {
        map.setLayoutProperty(layer.id, "visibility", "none");
      } catch {
        // Ignore immutable style layers
      }
      continue;
    }

    if (
      layer.type === "symbol" &&
      (serializedField.includes('"name:en"') || serializedField.includes('"name"'))
    ) {
      try {
        map.setLayoutProperty(layer.id, "text-field", [
          "coalesce",
          ["get", "name:vi"],
          [
            "case",
            ["all", ["has", "name"], ["has", "name2"], ["has", "name3"]],
            ["concat", ["get", "name"], " ", ["get", "name2"], " ", ["get", "name3"]],
            ["all", ["has", "name"], ["has", "name2"]],
            ["concat", ["get", "name"], " ", ["get", "name2"]],
            ["get", "name"],
          ],
          ["get", "name:latin"],
          ["get", "name:en"],
        ]);
      } catch {
        // Ignore immutable label expressions on third-party styles
      }
    }
  }
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0]! + clean[0]!, 16),
      parseInt(clean[1]! + clean[1]!, 16),
      parseInt(clean[2]! + clean[2]!, 16),
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function interpolateHex(startHex: string, endHex: string, t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = parseHexRgb(startHex);
  const [r2, g2, b2] = parseHexRgb(endHex);
  const r = Math.round(r1 + (r2 - r1) * c);
  const g = Math.round(g1 + (g2 - g1) * c);
  const b = Math.round(b1 + (b2 - b1) * c);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function createChevronImageData(): {
  width: number;
  height: number;
  data: Uint8Array;
} | null {
  if (typeof document === "undefined") return null;
  const size = 20;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(6, 4);
  ctx.lineTo(14, 10);
  ctx.lineTo(6, 16);
  ctx.stroke();

  ctx.strokeStyle = "#FCFDFF";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(6, 4);
  ctx.lineTo(14, 10);
  ctx.lineTo(6, 16);
  ctx.stroke();

  const imgData = ctx.getImageData(0, 0, size, size);
  return {
    width: size,
    height: size,
    data: new Uint8Array(imgData.data.buffer),
  };
}

function ensureRouteOverlayLayers(
  map: import("maplibre-gl").Map,
  tokens: ResolvedMapTokens,
): void {
  if (!map.hasImage("route-chevron")) {
    const chevron = createChevronImageData();
    if (chevron) {
      map.addImage("route-chevron", chevron);
    }
  }

  const sourceIds = [
    "geo-route-segments",
    "geo-street-line",
    "geo-diff-removed",
    "geo-diff-added",
  ] as const;

  for (const id of sourceIds) {
    if (!map.getSource(id)) {
      map.addSource(id, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
    }
  }

  if (!map.getLayer("geo-route-segments-layer")) {
    map.addLayer({
      id: "geo-route-segments-layer",
      type: "line",
      source: "geo-route-segments",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], tokens.routeEstimate],
        "line-width": 1.5,
        "line-dasharray": [4, 3],
        "line-opacity": ["coalesce", ["get", "opacity"], 0.85],
      },
    });
  }

  if (!map.getLayer("geo-street-line-casing")) {
    map.addLayer({
      id: "geo-street-line-casing",
      type: "line",
      source: "geo-street-line",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": tokens.routeCasing,
        "line-width": 6,
        "line-opacity": ["coalesce", ["get", "casingOpacity"], 0.96],
      },
    });
  }

  if (!map.getLayer("geo-street-line-layer")) {
    map.addLayer({
      id: "geo-street-line-layer",
      type: "line",
      source: "geo-street-line",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], tokens.routeSolid],
        "line-width": 3,
        "line-opacity": ["coalesce", ["get", "opacity"], 0.98],
      },
    });
  }

  if (!map.getLayer("geo-street-chevrons") && map.hasImage("route-chevron")) {
    map.addLayer({
      id: "geo-street-chevrons",
      type: "symbol",
      source: "geo-street-line",
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 80,
        "icon-image": "route-chevron",
        "icon-size": 0.72,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
      },
      paint: {
        "icon-opacity": ["coalesce", ["get", "opacity"], 0.92],
      },
    });
  }

  if (!map.getLayer("geo-diff-removed-layer")) {
    map.addLayer({
      id: "geo-diff-removed-layer",
      type: "line",
      source: "geo-diff-removed",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": tokens.diffRemoved,
        "line-width": 2.5,
        "line-dasharray": [2, 2],
        "line-opacity": 0.9,
      },
    });
  }

  if (!map.getLayer("geo-diff-added-layer")) {
    map.addLayer({
      id: "geo-diff-added-layer",
      type: "line",
      source: "geo-diff-added",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": tokens.diffAdded,
        "line-width": 3.5,
        "line-opacity": 0.95,
      },
    });
  }
}

function splitStreetGeometryByLegs(
  streetCoords: [number, number][],
  orderedRouteNodeIds: number[],
  coordById: Map<number, { x: number; y: number }>,
): Array<{ u: number; v: number; coordinates: [number, number][] }> {
  const legsCount = Math.max(0, orderedRouteNodeIds.length - 1);
  if (legsCount === 0 || streetCoords.length < 2) return [];

  const splitIndices: number[] = [0];
  let cursor = 0;

  for (let stopIdx = 1; stopIdx < orderedRouteNodeIds.length - 1; stopIdx++) {
    const nodeId = orderedRouteNodeIds[stopIdx]!;
    const pt = coordById.get(nodeId);
    if (!pt) {
      splitIndices.push(cursor);
      continue;
    }

    const remainingStops = orderedRouteNodeIds.length - 1 - stopIdx;
    const maxAllowedIdx = Math.max(cursor, streetCoords.length - 1 - remainingStops);
    let bestIdx = cursor;
    let bestDistSq = Infinity;

    for (let j = cursor; j <= maxAllowedIdx; j++) {
      const c = streetCoords[j]!;
      const dx = c[0] - pt.x;
      const dy = c[1] - pt.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = j;
      }
      if (dSq < 1e-10) break;
    }
    splitIndices.push(bestIdx);
    cursor = bestIdx;
  }
  splitIndices.push(streetCoords.length - 1);

  const out: Array<{ u: number; v: number; coordinates: [number, number][] }> = [];
  for (let i = 0; i < legsCount; i++) {
    const u = orderedRouteNodeIds[i]!;
    const v = orderedRouteNodeIds[i + 1]!;
    const startIdx = splitIndices[i] ?? 0;
    const endIdx = splitIndices[i + 1] ?? streetCoords.length - 1;
    let slice = streetCoords.slice(startIdx, Math.max(startIdx + 1, endIdx + 1));
    if (slice.length < 2) {
      const pu = coordById.get(u);
      const pv = coordById.get(v);
      if (pu && pv) {
        slice = [
          [pu.x, pu.y],
          [pv.x, pv.y],
        ];
      }
    }
    if (slice.length >= 2) {
      out.push({ u, v, coordinates: slice });
    }
  }
  return out;
}

export function GeoRouteMap({
  edgeOverlay,
  fitTrigger = 0,
}: {
  edgeOverlay: EdgeOverlayData | null;
  fitTrigger?: number;
}) {
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const hoveredCustomerId = useWorkbenchStore((s) => s.hoveredCustomerId);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);
  const geoRouteGeometry = useWorkbenchStore((s) => s.geoRouteGeometry);

  const setHoveredCustomerId = useWorkbenchStore((s) => s.setHoveredCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const updateNodeCoord = useWorkbenchStore((s) => s.updateNodeCoord);
  const addGeoNode = useWorkbenchStore((s) => s.addGeoNode);
  const updateGeoMeta = useWorkbenchStore((s) => s.updateGeoMeta);
  const setGeoRouteGeometry = useWorkbenchStore((s) => s.setGeoRouteGeometry);

  const [toolMode, setToolMode] = useState<GeoToolMode>("select");
  const [showLabels, setShowLabels] = useState(true);
  const [colorByTime, setColorByTime] = useState(false);
  const basemapConfig = useMemo(() => getMapBasemapConfig(), []);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [attributionOpen, setAttributionOpen] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [leaderSegments, setLeaderSegments] = useState<LeaderSegment[]>([]);
  const [hoverTooltipCoords, setHoverTooltipCoords] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [mounted, setMounted] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const maplibreModuleRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markersRef = useRef<
    Map<number, { marker: import("maplibre-gl").Marker; el: HTMLDivElement; badge: HTMLDivElement }>
  >(new Map());
  const clusterMarkersRef = useRef<import("maplibre-gl").Marker[]>([]);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const attributionRef = useRef<HTMLDivElement | null>(null);
  const hoverTooltipRef = useRef<HTMLDivElement | null>(null);

  const toolModeRef = useRef(toolMode);
  const isLockedRef = useRef(false);
  const mountedInstanceKeyRef = useRef<string | null>(null);
  const visibleCoordsRef = useRef<Array<{ id: number; x: number; y: number }>>([]);
  const ganttByIdRef = useRef<Map<number, GanttStop>>(new Map());
  const hasSolvedRef = useRef(false);
  const tokensRef = useRef<ResolvedMapTokens>(readCssTokens());

  const isSolving = status === "queued" || status === "running";
  const canEdit = !isSolving;
  toolModeRef.current = toolMode;
  isLockedRef.current = isSolving;
  hasSolvedRef.current = Boolean(activeSnapshot);

  useEffect(() => {
    setMounted(true);
    try {
      if (window.localStorage.getItem(HINT_STORAGE_KEY) === "1") {
        setHintDismissed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => {
    if (activeSnapshot) {
      setHintDismissed(true);
    }
  }, [activeSnapshot]);

  const dismissHintPersistently = useCallback(() => {
    setHintDismissed(true);
    try {
      window.localStorage.setItem(HINT_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!moreMenuOpen && !attributionOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (
        moreMenuOpen &&
        moreMenuRef.current &&
        !moreMenuRef.current.contains(ev.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
      if (
        attributionOpen &&
        attributionRef.current &&
        !attributionRef.current.contains(ev.target as Node)
      ) {
        setAttributionOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setMoreMenuOpen(false);
        setAttributionOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenuOpen, attributionOpen]);

  const terms = useMemo(() => getTerminology(uiMode), [uiMode]);
  const geoMeta = instance?.geoMeta;
  const startTimeSec = geoMeta?.startTimeSec ?? 28800;
  const isClosedMode = geoMeta?.routeMode === "closed";
  const isEuclidMode = geoMeta?.distanceMetric === "haversine";

  const sinkId = useMemo(() => {
    if (!instance || !isClosedMode) return null;
    const lastCust = instance.customers[instance.customers.length - 1];
    if (!lastCust) return null;
    if (lastCust.s === 0 && !geoMeta?.stopNames?.[lastCust.id] && instance.n === lastCust.id) {
      return lastCust.id;
    }
    return null;
  }, [instance, isClosedMode, geoMeta?.stopNames]);

  const realCustomers = useMemo(() => {
    if (!instance) return [];
    return sinkId === null
      ? instance.customers
      : instance.customers.filter((c) => c.id !== sinkId);
  }, [instance, sinkId]);

  const visibleCoords = useMemo(() => {
    if (!instance) return [];
    const allowedIds = new Set<number>([0, ...realCustomers.map((c) => c.id)]);
    return instance.coords.filter((pt) => allowedIds.has(pt.id));
  }, [instance, realCustomers]);
  visibleCoordsRef.current = visibleCoords;

  const coordById = useMemo(() => {
    const map = new Map<number, { x: number; y: number }>();
    for (const pt of visibleCoords) {
      map.set(pt.id, { x: pt.x, y: pt.y });
    }
    return map;
  }, [visibleCoords]);

  const ganttById = useMemo(() => {
    const map = new Map<number, GanttStop>();
    if (!activeSnapshot || !instance) return map;
    for (const stop of deriveGanttStops(activeSnapshot, instance.customers)) {
      map.set(stop.customerId, stop);
    }
    return map;
  }, [activeSnapshot, instance]);
  ganttByIdRef.current = ganttById;

  const statusCounts = useMemo(() => {
    let feasible = 0;
    let tight = 0;
    let violated = 0;
    for (const c of realCustomers) {
      const g = ganttById.get(c.id);
      if (!g) continue;
      if (g.severity === "violated") violated += 1;
      else if (g.severity === "tight") tight += 1;
      else feasible += 1;
    }
    return { feasible, tight, violated };
  }, [realCustomers, ganttById]);

  const orderedRouteNodeIds = useMemo(() => {
    if (!activeSnapshot) return [];
    const base = activeSnapshot.route.filter((id) => coordById.has(id) && id !== sinkId);
    if (base.length === 0) return [];
    return isClosedMode ? [0, ...base, 0] : [0, ...base];
  }, [activeSnapshot, coordById, sinkId, isClosedMode]);

  const isLatestSnapshot =
    snapshots.length > 0 && (replayIndex < 0 || replayIndex >= snapshots.length - 1);

  const fitMapBounds = useCallback(() => {
    const map = mapRef.current;
    const ml = maplibreModuleRef.current;
    if (!map || !ml) return;

    if (visibleCoords.length === 0) {
      const center = geoMeta?.center ?? [105.8342, 21.0278];
      const zoom = geoMeta?.zoom ?? 12.2;
      map.flyTo({ center, zoom, duration: 350 });
      return;
    }

    if (visibleCoords.length === 1) {
      const only = visibleCoords[0]!;
      map.flyTo({ center: [only.x, only.y], zoom: 13.2, duration: 350 });
      return;
    }

    const bounds = new ml.LngLatBounds();
    for (const pt of visibleCoords) {
      bounds.extend([pt.x, pt.y]);
    }
    map.fitBounds(bounds, {
      padding: { top: 68, bottom: 108, left: 68, right: 68 },
      maxZoom: 15,
      duration: 350,
    });
  }, [visibleCoords, geoMeta?.center, geoMeta?.zoom]);

  const recomputePinLayout = useCallback(() => {
    const map = mapRef.current;
    const ml = maplibreModuleRef.current;
    if (!map || !ml) return;

    for (const cm of clusterMarkersRef.current) {
      cm.remove();
    }
    clusterMarkersRef.current = [];

    const coords = visibleCoordsRef.current;
    const tokens = readCssTokens();
    tokensRef.current = tokens;

    const projected = coords.map((pt) => {
      const p = map.project([pt.x, pt.y]);
      return { id: pt.id, lng: pt.x, lat: pt.y, sx: p.x, sy: p.y };
    });

    // Identify dense clusters >= CLUSTER_MIN_SIZE customer stops within CLUSTER_RADIUS_PX
    const hiddenClusterMemberIds = new Set<number>();
    const clusters: ClusterGroup[] = [];
    const customersOnly = projected.filter((p) => p.id !== 0);
    const clustered = new Set<number>();

    for (let i = 0; i < customersOnly.length; i++) {
      const seed = customersOnly[i]!;
      if (clustered.has(seed.id)) continue;
      const nearby = customersOnly.filter(
        (other) =>
          !clustered.has(other.id) &&
          Math.hypot(other.sx - seed.sx, other.sy - seed.sy) <= CLUSTER_RADIUS_PX,
      );
      if (nearby.length >= CLUSTER_MIN_SIZE) {
        let sumLng = 0;
        let sumLat = 0;
        let worst: ClusterGroup["worstStatus"] = hasSolvedRef.current ? "feasible" : "neutral";
        for (const m of nearby) {
          clustered.add(m.id);
          hiddenClusterMemberIds.add(m.id);
          sumLng += m.lng;
          sumLat += m.lat;
          const sev = ganttByIdRef.current.get(m.id)?.severity;
          if (sev === "violated") worst = "violated";
          else if (sev === "tight" && worst !== "violated") worst = "tight";
        }
        clusters.push({
          id: nearby.map((m) => m.id).join("-"),
          memberIds: nearby.map((m) => m.id),
          centerLng: sumLng / nearby.length,
          centerLat: sumLat / nearby.length,
          worstStatus: worst,
        });
      }
    }

    for (const cluster of clusters) {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("aria-label", `${cluster.memberIds.length} clustered stops — click to zoom`);
      el.style.width = "26px";
      el.style.height = "26px";
      el.style.borderRadius = "9999px";
      el.style.background =
        cluster.worstStatus === "violated"
          ? tokens.pinFillBad
          : cluster.worstStatus === "tight"
            ? tokens.pinFillWarn
            : tokens.pinFill;
      el.style.color = tokens.pinDigit;
      const ring =
        cluster.worstStatus === "violated"
          ? tokens.pinRingBad
          : cluster.worstStatus === "tight"
            ? tokens.pinRingWarn
            : cluster.worstStatus === "feasible"
              ? tokens.pinRingOk
              : tokens.pinRingNeutral;
      el.style.border = `2px solid ${ring}`;
      el.style.boxShadow = tokens.pinShadow;
      el.style.fontSize = "11px";
      el.style.fontWeight = "700";
      el.style.fontVariantNumeric = "tabular-nums";
      el.style.display = "flex";
      el.style.alignItems = "center";
      el.style.justifyContent = "center";
      el.style.cursor = "pointer";
      el.textContent = String(cluster.memberIds.length);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        map.flyTo({
          center: [cluster.centerLng, cluster.centerLat],
          zoom: Math.min(16, map.getZoom() + 2),
          duration: 300,
        });
      });
      const cm = new ml.Marker({ element: el })
        .setLngLat([cluster.centerLng, cluster.centerLat])
        .addTo(map);
      clusterMarkersRef.current.push(cm);
    }

    // Repel close non-clustered pins symmetrically so no pin number is hidden
    const activePins = projected.filter((p) => !hiddenClusterMemberIds.has(p.id));
    const offsets = new Map<number, { dx: number; dy: number }>();
    for (const p of activePins) {
      offsets.set(p.id, { dx: 0, dy: 0 });
    }

    for (let iter = 0; iter < 24; iter++) {
      for (let i = 0; i < activePins.length; i++) {
        for (let k = i + 1; k < activePins.length; k++) {
          const a = activePins[i]!;
          const b = activePins[k]!;
          const oa = offsets.get(a.id)!;
          const ob = offsets.get(b.id)!;
          const ax = a.sx + oa.dx;
          const ay = a.sy + oa.dy;
          const bx = b.sx + ob.dx;
          const by = b.sy + ob.dy;
          const dx = bx - ax;
          const dy = by - ay;
          const reqX = PIN_MIN_SEPARATION_PX;
          const reqY = PIN_MIN_SEPARATION_PX;
          const overlapX = reqX - Math.abs(dx);
          const overlapY = reqY - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) continue;

          let pushX = 0;
          let pushY = 0;
          if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
            const angle = ((a.id % 6) * Math.PI) / 3;
            pushX = Math.cos(angle) * reqX;
            pushY = Math.sin(angle) * reqY;
          } else if (overlapX <= overlapY) {
            pushX = (dx >= 0 ? 1 : -1) * (overlapX + 0.5);
          } else {
            pushY = (dy >= 0 ? 1 : -1) * (overlapY + 0.5);
          }

          if (a.id === 0) {
            ob.dx += pushX;
            ob.dy += pushY;
          } else if (b.id === 0) {
            oa.dx -= pushX;
            oa.dy -= pushY;
          } else {
            oa.dx -= pushX * 0.5;
            oa.dy -= pushY * 0.5;
            ob.dx += pushX * 0.5;
            ob.dy += pushY * 0.5;
          }
        }
      }
      if (iter < 16) {
        for (const p of activePins) {
          const off = offsets.get(p.id)!;
          const mag = Math.hypot(off.dx, off.dy);
          if (mag > 52) {
            off.dx = (off.dx / mag) * 52;
            off.dy = (off.dy / mag) * 52;
          }
        }
      }
    }

    const nextLeaders: LeaderSegment[] = [];
    for (const p of activePins) {
      const entry = markersRef.current.get(p.id);
      if (!entry) continue;
      if (hiddenClusterMemberIds.has(p.id)) {
        entry.el.style.display = "none";
        continue;
      }
      entry.el.style.display = "inline-flex";
      const off = offsets.get(p.id) ?? { dx: 0, dy: 0 };
      const finalDx = Math.round(off.dx * 10) / 10;
      const finalDy = Math.round(off.dy * 10) / 10;
      entry.marker.setOffset([finalDx, finalDy]);
      if (Math.hypot(finalDx, finalDy) >= 4) {
        nextLeaders.push({
          id: p.id,
          x1: p.sx,
          y1: p.sy,
          x2: p.sx + finalDx,
          y2: p.sy + finalDy,
        });
      }
    }

    for (const hiddenId of hiddenClusterMemberIds) {
      const entry = markersRef.current.get(hiddenId);
      if (entry) entry.el.style.display = "none";
    }

    setLeaderSegments(nextLeaders);
  }, []);

  // Initialize MapLibre GL map ONCE on mount — locked to chosen MapStyle (default Light), independent of app theme
  useEffect(() => {
    let cancelled = false;
    const container = mapContainerRef.current;
    if (!container) return;

    const init = async () => {
      const ml = await import("maplibre-gl");
      if (cancelled || !mapContainerRef.current) return;
      ml.setWorkerUrl("/maplibre-gl-worker.mjs");
      maplibreModuleRef.current = ml;

      const initialCenter = geoMeta?.center ?? [105.8342, 21.0278];
      const initialZoom = geoMeta?.zoom ?? 12.2;

      const map = new ml.Map({
        container: mapContainerRef.current,
        style: basemapConfig.styleUrl,
        center: initialCenter,
        zoom: initialZoom,
        attributionControl: false,
      });

      map.on("load", () => {
        if (!cancelled) {
          cleanBasemapLayers(map);
          ensureRouteOverlayLayers(map, readCssTokens());
          setMapReady(true);
          recomputePinLayout();
        }
      });

      map.on("move", () => {
        if (!cancelled) {
          recomputePinLayout();
        }
      });

      map.on("moveend", () => {
        if (!cancelled) {
          recomputePinLayout();
        }
      });

      map.on("resize", () => {
        if (!cancelled) {
          recomputePinLayout();
        }
      });

      map.on("click", (e) => {
        if (isLockedRef.current || toolModeRef.current !== "place") return;
        addGeoNode(e.lngLat.lng, e.lngLat.lat);
      });

      mapRef.current = map;
    };

    void init();

    return () => {
      cancelled = true;
      setMapReady(false);
      for (const item of markersRef.current.values()) {
        item.marker.remove();
      }
      markersRef.current.clear();
      for (const cm of clusterMarkersRef.current) {
        cm.remove();
      }
      clusterMarkersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fit bounds when instance changes or Fit trigger fires
  useEffect(() => {
    if (!mapReady || !instance) return;
    const key = `${instance.label}:${instance.geoMeta?.city ?? ""}`;
    if (mountedInstanceKeyRef.current !== key) {
      mountedInstanceKeyRef.current = key;
      fitMapBounds();
    }
  }, [mapReady, instance, fitMapBounds]);

  useEffect(() => {
    if (!mapReady || fitTrigger <= 0) return;
    fitMapBounds();
  }, [mapReady, fitTrigger, fitMapBounds]);

  // Fetch OSRM street-snapped geometry once solver completes / reaches final snapshot
  useEffect(() => {
    if (isEuclidMode) return;
    if (!activeSnapshot || !isLatestSnapshot || isSolving) return;
    if (orderedRouteNodeIds.length < 2) return;
    if (geoRouteGeometry && geoRouteGeometry.seq === activeSnapshot.seq) return;

    const coordsToRoute = orderedRouteNodeIds
      .map((id) => coordById.get(id))
      .filter((pt): pt is { x: number; y: number } => Boolean(pt));
    if (coordsToRoute.length < 2) return;

    let cancelled = false;
    fetchGeoRoute(coordsToRoute)
      .then((res) => {
        if (!cancelled) {
          setGeoRouteGeometry({ ...res, seq: activeSnapshot.seq });
        }
      })
      .catch(() => {
        // Keep straight-line estimate silently if route fetch fails
      });

    return () => {
      cancelled = true;
    };
  }, [
    isEuclidMode,
    activeSnapshot,
    isLatestSnapshot,
    isSolving,
    orderedRouteNodeIds,
    coordById,
    geoRouteGeometry,
    setGeoRouteGeometry,
  ]);

  const straightDistanceMeters = useMemo(() => {
    if (!activeSnapshot || orderedRouteNodeIds.length < 2) return 0;
    const R = 6_371_000;
    const rad = Math.PI / 180;
    let total = 0;
    for (let i = 1; i < orderedRouteNodeIds.length; i++) {
      const a = coordById.get(orderedRouteNodeIds[i - 1]!);
      const b = coordById.get(orderedRouteNodeIds[i]!);
      if (!a || !b) continue;
      const dLat = (b.y - a.y) * rad;
      const dLng = (b.x - a.x) * rad;
      const sinLat = Math.sin(dLat / 2);
      const sinLng = Math.sin(dLng / 2);
      const h =
        sinLat * sinLat +
        Math.cos(a.y * rad) * Math.cos(b.y * rad) * sinLng * sinLng;
      total += 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
    }
    return Math.round(total);
  }, [activeSnapshot, orderedRouteNodeIds, coordById]);

  const focusNodeId = hoveredCustomerId ?? selectedCustomerId;

  // Update GeoJSON route polyline + Edge Diff + Focus dimming layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const segmentsSrc = map.getSource("geo-route-segments") as
      | import("maplibre-gl").GeoJSONSource
      | undefined;
    const streetSrc = map.getSource("geo-street-line") as
      | import("maplibre-gl").GeoJSONSource
      | undefined;
    const addedSrc = map.getSource("geo-diff-added") as
      | import("maplibre-gl").GeoJSONSource
      | undefined;
    const removedSrc = map.getSource("geo-diff-removed") as
      | import("maplibre-gl").GeoJSONSource
      | undefined;

    if (!segmentsSrc || !streetSrc || !addedSrc || !removedSrc) return;

    const tokens = readCssTokens();
    tokensRef.current = tokens;

    const useStreetPoly = Boolean(
      !isEuclidMode &&
        geoRouteGeometry &&
        activeSnapshot &&
        geoRouteGeometry.seq === activeSnapshot.seq &&
        !isSolving &&
        isLatestSnapshot &&
        geoRouteGeometry.provider === "osrm",
    );

    if (useStreetPoly && geoRouteGeometry) {
      const legs = splitStreetGeometryByLegs(
        geoRouteGeometry.geometry.coordinates,
        orderedRouteNodeIds,
        coordById,
      );
      const totalLegs = Math.max(1, legs.length);
      const streetFeatures: GeoLineFeature[] =
        legs.length > 0
          ? legs.map((leg, i) => {
              const color = colorByTime
                ? interpolateHex(
                    tokens.routeGradStart,
                    tokens.routeGradEnd,
                    i / Math.max(1, totalLegs - 1),
                  )
                : tokens.routeSolid;
              const isIncident =
                focusNodeId === null || leg.u === focusNodeId || leg.v === focusNodeId;
              return {
                type: "Feature",
                properties: {
                  color,
                  opacity: edgeOverlay ? 0.35 : isIncident ? 0.98 : 0.15,
                  casingOpacity: edgeOverlay ? 0.45 : isIncident ? 0.96 : 0.15,
                },
                geometry: {
                  type: "LineString",
                  coordinates: leg.coordinates,
                },
              };
            })
          : [
              {
                type: "Feature",
                properties: {
                  color: tokens.routeSolid,
                  opacity: edgeOverlay ? 0.35 : 0.98,
                  casingOpacity: edgeOverlay ? 0.45 : 0.96,
                },
                geometry: geoRouteGeometry.geometry,
              },
            ];

      streetSrc.setData({ type: "FeatureCollection", features: streetFeatures });
      segmentsSrc.setData({ type: "FeatureCollection", features: [] });
    } else {
      streetSrc.setData({ type: "FeatureCollection", features: [] });
      const segFeatures: GeoLineFeature[] = [];
      for (let i = 0; i < orderedRouteNodeIds.length - 1; i++) {
        const uId = orderedRouteNodeIds[i]!;
        const vId = orderedRouteNodeIds[i + 1]!;
        const u = coordById.get(uId);
        const v = coordById.get(vId);
        if (!u || !v) continue;
        const isIncident =
          focusNodeId === null || uId === focusNodeId || vId === focusNodeId;
        segFeatures.push({
          type: "Feature",
          properties: {
            color: tokens.routeEstimate,
            opacity: edgeOverlay ? 0.25 : isIncident ? 0.85 : 0.15,
          },
          geometry: {
            type: "LineString",
            coordinates: [
              [u.x, u.y],
              [v.x, v.y],
            ],
          },
        });
      }
      segmentsSrc.setData({ type: "FeatureCollection", features: segFeatures });
    }

    const addedFeatures: GeoLineFeature[] = [];
    const removedFeatures: GeoLineFeature[] = [];
    if (edgeOverlay && !useStreetPoly) {
      for (const key of edgeOverlay.added) {
        const [uStr, vStr] = key.split("->");
        const u = coordById.get(Number(uStr));
        const v = coordById.get(Number(vStr));
        if (u && v) {
          addedFeatures.push({
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: [[u.x, u.y], [v.x, v.y]] },
          });
        }
      }
      for (const [uId, vId] of edgeOverlay.removed) {
        const u = coordById.get(uId);
        const v = coordById.get(vId);
        if (u && v) {
          removedFeatures.push({
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: [[u.x, u.y], [v.x, v.y]] },
          });
        }
      }
    }
    addedSrc.setData({ type: "FeatureCollection", features: addedFeatures });
    removedSrc.setData({ type: "FeatureCollection", features: removedFeatures });
  }, [
    mapReady,
    isEuclidMode,
    geoRouteGeometry,
    activeSnapshot,
    isSolving,
    isLatestSnapshot,
    orderedRouteNodeIds,
    coordById,
    edgeOverlay,
    colorByTime,
    focusNodeId,
  ]);

  // Synchronize interactive draggable Markers for Depot + Stops (reusable badges, zero hard-coded colors)
  useEffect(() => {
    const map = mapRef.current;
    const ml = maplibreModuleRef.current;
    if (!map || !ml) return;

    const tokens = readCssTokens();
    tokensRef.current = tokens;
    const existing = markersRef.current;
    const activeIds = new Set(visibleCoords.map((pt) => pt.id));

    for (const [id, entry] of existing.entries()) {
      if (!activeIds.has(id)) {
        entry.marker.remove();
        existing.delete(id);
      }
    }

    const canDrag = canEdit && toolMode === "select";
    const solved = Boolean(activeSnapshot);

    for (const pt of visibleCoords) {
      const isDepot = pt.id === 0;
      const g = solved ? ganttById.get(pt.id) : undefined;
      const isSelected = selectedCustomerId === pt.id;
      const isHovered = hoveredCustomerId === pt.id;

      let entry = existing.get(pt.id);
      if (!entry) {
        const el = document.createElement("div");
        el.style.display = "inline-flex";
        el.style.width = "fit-content";
        el.style.height = "fit-content";
        el.style.alignItems = "center";
        el.style.justifyContent = "center";
        el.style.cursor = canDrag ? "grab" : "pointer";

        const badge = document.createElement("div");
        el.appendChild(badge);

        const marker = new ml.Marker({ element: el, draggable: canDrag })
          .setLngLat([pt.x, pt.y])
          .addTo(map);

        marker.on("dragstart", () => {
          marker.setOffset([0, 0]);
        });

        marker.on("dragend", () => {
          const ll = marker.getLngLat();
          dismissHintPersistently();
          updateNodeCoord(pt.id, ll.lng, ll.lat);
        });

        el.addEventListener("mouseenter", () => setHoveredCustomerId(pt.id));
        el.addEventListener("mouseleave", () => setHoveredCustomerId(null));
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setSelectedCustomerId(pt.id, false);
        });

        entry = { marker, el, badge };
        existing.set(pt.id, entry);
      } else {
        entry.marker.setLngLat([pt.x, pt.y]);
        entry.marker.setDraggable(canDrag);
        entry.el.style.cursor = canDrag ? "grab" : "pointer";
      }

      const { el, badge } = entry;
      el.setAttribute("data-pin-id", String(pt.id));
      el.setAttribute(
        "data-pin-status",
        isDepot ? "depot" : !solved ? "neutral" : g?.severity ?? "feasible",
      );
      el.style.zIndex = isDepot
        ? "30"
        : isSelected || isHovered
          ? "28"
          : solved && g?.severity === "violated"
            ? "26"
            : solved && g?.severity === "tight"
              ? "22"
              : "10";

      // Remove previous status glyph micro-badge if any
      const prevMicro = el.querySelector("[data-status-glyph]");
      if (prevMicro) prevMicro.remove();

      if (isDepot) {
        badge.style.width = "24px";
        badge.style.height = "24px";
        badge.style.minWidth = "24px";
        badge.style.padding = "0";
        badge.style.borderRadius = "6px";
        badge.style.background = "var(--geo-depot-fill)";
        badge.style.color = "var(--geo-depot-text)";
        badge.style.border = "2px solid var(--geo-depot-ring)";
        badge.style.boxShadow =
          isSelected || isHovered
            ? "0 0 0 2px var(--accent), var(--pin-shadow)"
            : "var(--pin-shadow)";
        badge.style.display = "flex";
        badge.style.alignItems = "center";
        badge.style.justifyContent = "center";
        badge.style.fontSize = "11px";
        badge.style.fontWeight = "700";
        badge.style.fontVariantNumeric = "tabular-nums";
        badge.textContent = "D";
      } else {
        const isTightOrViolated = solved && (g?.severity === "tight" || g?.severity === "violated");
        const sizePx = !showLabels ? 12 : isTightOrViolated ? 24 : 22;
        const ringColor = !solved
          ? "var(--pin-ring-neutral)"
          : g?.severity === "violated"
            ? "var(--pin-ring-bad)"
            : g?.severity === "tight"
              ? "var(--pin-ring-warn)"
              : "var(--pin-ring-ok)";
        const fillColor = !solved
          ? "var(--pin-fill)"
          : g?.severity === "violated"
            ? "var(--pin-fill-bad)"
            : g?.severity === "tight"
              ? "var(--pin-fill-warn)"
              : "var(--pin-fill)";
        const digitColor = !solved ? "var(--pin-digit-neutral)" : "var(--pin-digit)";
        const ringWidth = !solved ? 1.5 : 2;

        badge.style.minWidth = `${sizePx}px`;
        badge.style.height = `${sizePx}px`;
        badge.style.padding = showLabels ? "0 4px" : "0";
        badge.style.borderRadius = "9999px";
        badge.style.background = fillColor;
        badge.style.color = digitColor;
        badge.style.border = `${ringWidth}px solid ${ringColor}`;
        badge.style.boxShadow =
          isSelected || isHovered
            ? "0 0 0 2px var(--accent), var(--pin-shadow)"
            : "var(--pin-shadow)";
        badge.style.display = "flex";
        badge.style.alignItems = "center";
        badge.style.justifyContent = "center";
        badge.style.fontSize = "11px";
        badge.style.fontWeight = "600";
        badge.style.lineHeight = "1";
        badge.style.fontVariantNumeric = "tabular-nums";
        badge.textContent = showLabels ? String(solved && g ? g.order : pt.id) : "";

        if (isTightOrViolated && showLabels) {
          const glyph = document.createElement("span");
          glyph.setAttribute("data-status-glyph", "true");
          glyph.style.position = "absolute";
          glyph.style.top = "-4px";
          glyph.style.right = "-4px";
          glyph.style.width = "12px";
          glyph.style.height = "12px";
          glyph.style.borderRadius = "9999px";
          glyph.style.background = ringColor;
          glyph.style.color = "#FFFFFF";
          glyph.style.fontSize = "8px";
          glyph.style.fontWeight = "700";
          glyph.style.lineHeight = "1";
          glyph.style.display = "flex";
          glyph.style.alignItems = "center";
          glyph.style.justifyContent = "center";
          glyph.style.border = "1px solid #FFFFFF";
          glyph.textContent = g?.severity === "violated" ? "✕" : "▲";
          el.appendChild(glyph);
        }
      }
    }

    if (mapReady) {
      recomputePinLayout();
    }
  }, [
    mapReady,
    visibleCoords,
    activeSnapshot,
    ganttById,
    selectedCustomerId,
    hoveredCustomerId,
    showLabels,
    canEdit,
    toolMode,
    updateNodeCoord,
    setHoveredCustomerId,
    setSelectedCustomerId,
    dismissHintPersistently,
    recomputePinLayout,
  ]);

  const hoveredCustomer = useMemo(() => {
    if (hoveredCustomerId === null || hoveredCustomerId === 0) return null;
    return realCustomers.find((c) => c.id === hoveredCustomerId) ?? null;
  }, [hoveredCustomerId, realCustomers]);

  const hoveredGantt =
    hoveredCustomerId !== null ? ganttById.get(hoveredCustomerId) ?? null : null;

  const hoveredName =
    hoveredCustomerId !== null ? geoMeta?.stopNames?.[hoveredCustomerId] : undefined;

  useLayoutEffect(() => {
    if (hoveredCustomerId === null) {
      setHoverTooltipCoords(null);
      return;
    }
    const markerEntry = markersRef.current.get(hoveredCustomerId);
    const floatingEl = hoverTooltipRef.current;
    if (!markerEntry || !floatingEl) {
      setHoverTooltipCoords(null);
      return;
    }
    let cancelled = false;
    void computeAnchoredPosition(markerEntry.badge, floatingEl, "top", 8).then((pos) => {
      if (!cancelled && pos) {
        setHoverTooltipCoords({ x: pos.x, y: pos.y });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hoveredCustomerId, hoveredGantt]);

  const mapOverlayClass =
    "rounded-xl border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] shadow-[var(--map-overlay-shadow)] backdrop-blur-md";

  return (
    <div
      className={`relative h-full w-full select-none overflow-hidden bg-[var(--bg-canvas)] ${
        toolMode === "place" && canEdit ? "cursor-crosshair" : ""
      }`}
    >
      <div ref={mapContainerRef} className="h-full w-full" />

      {/* SVG Leader lines for overlap-offset pins */}
      {leaderSegments.length > 0 && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
        >
          {leaderSegments.map((seg) => (
            <g key={seg.id}>
              <line
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke="var(--pin-ring-neutral)"
                strokeWidth={1}
                strokeLinecap="round"
              />
              <circle
                cx={seg.x1}
                cy={seg.y1}
                r={2}
                fill="var(--pin-ring-neutral)"
              />
            </g>
          ))}
        </svg>
      )}

      {/* 1px inner border so light basemaps cleanly separate from dark chrome */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 border border-[var(--border-subtle)]"
      />

      {/* Top-Left City + Metric Control (8px from edges) */}
      {instance && (
        <div className="pointer-events-none absolute top-2 left-2 z-20 flex flex-wrap items-center gap-1.5">
          <div
            className={`pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 text-xs text-[var(--text-primary)] ${mapOverlayClass}`}
          >
            <Navigation strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span className="font-medium">{geoMeta?.city ?? "Street Map"}</span>

            {uiMode === "advanced" && (
              <>
                <span className="h-3.5 w-px bg-[var(--border-subtle)]" />
                <div
                  role="group"
                  aria-label="Routing distance mode"
                  className="inline-flex items-center rounded-md bg-[var(--bg-subtle)] p-0.5"
                >
                  {(
                    [
                      { id: "haversine", label: "Straight line" },
                      { id: "osrm", label: "Real Road" },
                    ] as const
                  ).map((opt) => {
                    const active = (geoMeta?.distanceMetric ?? "osrm") === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isSolving}
                        onClick={() => {
                          updateGeoMeta({
                            distanceMetric: opt.id,
                            ...(opt.id === "haversine" ? { circuity: 1.0 } : {}),
                          });
                          setGeoRouteGeometry(null);
                        }}
                        className={`cursor-pointer rounded px-2 py-0.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] ${
                          active
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                            : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {isEuclidMode && activeSnapshot && !isSolving && straightDistanceMeters > 0 && (
              <>
                <span className="h-3.5 w-px bg-[var(--border-subtle)]" />
                <span className="font-mono-tabular font-medium text-[var(--text-secondary)]">
                  {formatDistanceKm(straightDistanceMeters)} · Straight-line estimate
                </span>
              </>
            )}

            {!isEuclidMode && geoRouteGeometry && isLatestSnapshot && !isSolving && (
              <>
                <span className="h-3.5 w-px bg-[var(--border-subtle)]" />
                <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                  {formatDistanceKm(geoRouteGeometry.distanceMeters)}{" "}
                  {geoRouteGeometry.provider === "osrm" ? "road" : "· Straight-line estimate"}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Anchored Portal Hover Tooltip for Depot & Customer Pins */}
      {mounted &&
        hoveredCustomerId !== null &&
        (hoveredCustomer || hoveredCustomerId === 0) &&
        createPortal(
          <div
            ref={hoverTooltipRef}
            role="tooltip"
            data-tooltip-portal="true"
            style={{
              left: hoverTooltipCoords ? `${hoverTooltipCoords.x}px` : "-9999px",
              top: hoverTooltipCoords ? `${hoverTooltipCoords.y}px` : "-9999px",
              visibility: hoverTooltipCoords ? "visible" : "hidden",
            }}
            className={`pointer-events-none fixed z-[85] w-[248px] p-3 text-xs ${mapOverlayClass}`}
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                {hoveredCustomerId === 0 ? "Depot #0" : `Stop #${hoveredCustomerId}`}
              </span>
              {hoveredGantt && (
                <span className="rounded-full bg-[var(--accent-soft-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-soft-text)]">
                  Seq #{hoveredGantt.order}
                </span>
              )}
            </div>
            {hoveredName && (
              <div className="mb-1.5 truncate font-medium text-[var(--text-secondary)]">
                {hoveredName}
              </div>
            )}
            {hoveredCustomer ? (
              <div className="space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">Opens–Closes</span>
                  <span className="font-mono-tabular text-[var(--text-primary)]">
                    {hoveredCustomer.l >= NO_TIME_WINDOW_INF
                      ? `${formatClockTime(hoveredCustomer.e, startTimeSec)}–∞`
                      : formatClockRange(hoveredCustomer.e, hoveredCustomer.l, startTimeSec)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">{terms.service}</span>
                  <span className="font-mono-tabular text-[var(--text-primary)]">
                    {formatDurationCompact(hoveredCustomer.s)}
                  </span>
                </div>
                {hoveredGantt && (
                  <>
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Arrival</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {formatClockTime(hoveredGantt.arrivalTime, startTimeSec)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">{terms.slack}</span>
                      <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                        {hoveredCustomer.l >= NO_TIME_WINDOW_INF
                          ? "∞"
                          : formatSignedDurationCompact(hoveredGantt.slackToLatest)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="text-[var(--text-secondary)]">
                Shift starts at {formatClockTime(0, startTimeSec)}
              </div>
            )}
          </div>,
          document.body,
        )}

      {/* Empty Map Onboarding */}
      {visibleCoords.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className={`max-w-sm p-4 text-center ${mapOverlayClass}`}>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Empty Real-World Delivery Map
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Select <strong>Place Stop</strong> below and click on streets to drop Depot #0 and delivery pins, or import a <code className="font-code">lat, lng</code> CSV.
            </p>
          </div>
        </div>
      )}

      {/* Bottom Controls Row: Left = Post-solve Legend or Pre-solve Hint Pill; Right = Toolbar + Attribution */}
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex flex-wrap-reverse items-end justify-between gap-2">
        {activeSnapshot ? (
          <div
            data-testid="geo-status-legend"
            className={`pointer-events-auto flex flex-wrap items-center gap-2.5 px-2.5 py-1.5 text-xs text-[var(--text-primary)] ${mapOverlayClass}`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[var(--pin-ring-ok)] bg-[var(--pin-fill)]"
              />
              <span className="font-mono-tabular">Feasible ({statusCounts.feasible})</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-flex h-4 w-4 items-center justify-center rounded-full border-2 border-[var(--pin-ring-warn)] bg-[var(--pin-fill-warn)] text-[var(--pin-ring-warn)]"
              >
                <Triangle strokeWidth={2.2} className="h-2 w-2 fill-current" />
              </span>
              <span className="font-mono-tabular">Tight ({statusCounts.tight})</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-flex h-4 w-4 items-center justify-center rounded-full border-2 border-[var(--pin-ring-bad)] bg-[var(--pin-fill-bad)] text-[var(--pin-ring-bad)]"
              >
                <X strokeWidth={2.5} className="h-2.5 w-2.5" />
              </span>
              <span className="font-mono-tabular">Violated ({statusCounts.violated})</span>
            </span>
          </div>
        ) : !hintDismissed ? (
          <div
            data-testid="geo-hint-pill"
            className={`pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] ${mapOverlayClass}`}
          >
            <span>
              {toolMode === "place"
                ? "Click anywhere on the street map to add a pin"
                : "Drag pins to relocate stops · Click Run Solver to compute street travel times"}
            </span>
            <button
              type="button"
              aria-label="Dismiss map hint"
              onClick={dismissHintPersistently}
              className="cursor-pointer rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X strokeWidth={1.5} className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div />
        )}

        <div className="pointer-events-auto ml-auto flex items-end gap-2">
          {/* Map Toolbar */}
          <div className={`flex items-center gap-1 p-1 ${mapOverlayClass}`}>
            <Tooltip content="Select & drag pins">
              <button
                type="button"
                onClick={() => setToolMode("select")}
                className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  toolMode === "select"
                    ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <MousePointer2 strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Select</span>
              </button>
            </Tooltip>

            <Tooltip
              content={
                canEdit
                  ? "Click map to place Depot or new Stop"
                  : "Editing disabled while solving"
              }
              wrapTrigger={!canEdit}
            >
              <button
                type="button"
                onClick={() => setToolMode("place")}
                disabled={!canEdit}
                className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] ${
                  toolMode === "place" && canEdit
                    ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <PlusCircle strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Place Stop</span>
              </button>
            </Tooltip>

            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

            <Tooltip content="Toggle visit order numbers on pins">
              <button
                type="button"
                aria-pressed={showLabels}
                onClick={() => setShowLabels((v) => !v)}
                className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  showLabels
                    ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Tag strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Numbers</span>
              </button>
            </Tooltip>

            <Tooltip content="Zoom out">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => mapRef.current?.zoomOut({ duration: 220 })}
                className="flex cursor-pointer items-center justify-center rounded-md p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus strokeWidth={1.5} className="h-3.5 w-3.5" />
              </button>
            </Tooltip>

            <Tooltip content="Zoom in">
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => mapRef.current?.zoomIn({ duration: 220 })}
                className="flex cursor-pointer items-center justify-center rounded-md p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus strokeWidth={1.5} className="h-3.5 w-3.5" />
              </button>
            </Tooltip>

            <Tooltip content="Fit all map pins (F)">
              <button
                type="button"
                onClick={fitMapBounds}
                className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Maximize2 strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Fit</span>
              </button>
            </Tooltip>

            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

            <div ref={moreMenuRef} className="relative">
              <Tooltip content="Map options">
                <button
                  type="button"
                  aria-expanded={moreMenuOpen}
                  aria-label="Map options"
                  data-testid="map-more-btn"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  className={`flex cursor-pointer items-center justify-center rounded-md p-1 transition-colors ${
                    moreMenuOpen
                      ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <MoreHorizontal strokeWidth={1.5} className="h-3.5 w-3.5" />
                </button>
              </Tooltip>

              {moreMenuOpen && (
                <div
                  role="dialog"
                  aria-label="Map display options"
                  className={`absolute right-0 bottom-full z-30 mb-2 w-56 p-3 text-xs ${mapOverlayClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="geo-color-by-time"
                      className="cursor-pointer font-medium text-[var(--text-primary)]"
                    >
                      Color by time
                    </label>
                    <ToggleSwitch
                      id="geo-color-by-time"
                      checked={colorByTime}
                      onChange={setColorByTime}
                      ariaLabel="Color route by travel progression"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Compact Map Attribution Control (bottom-right, 8px from canvas edges) */}
          <div ref={attributionRef} className="relative">
            <Tooltip content="Map data & attribution">
              <button
                type="button"
                aria-label="Map attribution"
                aria-expanded={attributionOpen}
                data-testid="map-attribution-btn"
                onClick={() => setAttributionOpen((v) => !v)}
                className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] text-[var(--text-secondary-on-subtle)] shadow-[var(--map-overlay-shadow)] backdrop-blur-md transition-colors hover:text-[var(--text-primary)]`}
              >
                <Info strokeWidth={1.5} className="h-3.5 w-3.5" />
              </button>
            </Tooltip>

            {attributionOpen && (
              <div
                role="dialog"
                aria-label="Map tile and routing attribution"
                className={`absolute right-0 bottom-full z-30 mb-2 w-64 space-y-1.5 p-2.5 text-xs text-[var(--text-secondary)] ${mapOverlayClass}`}
              >
                <div className="font-semibold text-[var(--text-primary)]">Map Attribution</div>
                <p className="leading-snug">
                  Basemap tiles ©{" "}
                  <a
                    href={basemapConfig.providerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-[var(--text-primary)]"
                  >
                    {basemapConfig.providerName}
                  </a>{" "}
                  · Data ©{" "}
                  <a
                    href="https://www.openstreetmap.org/copyright"
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-[var(--text-primary)]"
                  >
                    OpenStreetMap contributors
                  </a>
                </p>
                <p className="leading-snug">Street routing via OSRM.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
