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
  GitCompareArrows,
  Info,
  Navigation,
  SlidersHorizontal,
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
import { StopInspectorCard } from "./StopInspectorCard";
import { EdgeDiffLegend } from "./workspace/EdgeDiffLegend";
import { MAP_FLOATING_PANEL_CLASS, useContainerWidth } from "./workspace/floating-styles";
import { MapLegend } from "./workspace/MapLegend";
import { MapToolbar } from "./workspace/MapToolbar";
import { PlaybackPanel } from "./workspace/PlaybackPanel";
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
const LABEL_MIN_DISTANCE_PX = 22;
const CLUSTER_RADIUS_PX = 14;
const CLUSTER_MIN_SIZE = 2;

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
    accent: v("--accent", "#C8102E"),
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
        map.setPaintProperty(layer.id, "text-halo-color", "#FFFFFF");
        map.setPaintProperty(layer.id, "text-halo-width", 2);
        map.setLayoutProperty(layer.id, "text-allow-overlap", false);
        map.setLayoutProperty(layer.id, "text-optional", true);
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

  if (!map.getLayer("geo-route-segments-casing")) {
    map.addLayer({
      id: "geo-route-segments-casing",
      type: "line",
      source: "geo-route-segments",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": tokens.routeCasing,
        "line-width": 5.5,
        "line-opacity": ["coalesce", ["get", "casingOpacity"], 0.78],
      },
    });
  }

  if (!map.getLayer("geo-route-segments-layer")) {
    map.addLayer({
      id: "geo-route-segments-layer",
      type: "line",
      source: "geo-route-segments",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "#C8102E"],
        "line-width": 3,
        "line-dasharray": [4, 3],
        "line-opacity": ["coalesce", ["get", "opacity"], 0.82],
      },
    });
  }

  if (!map.getLayer("geo-segment-chevrons") && map.hasImage("route-chevron")) {
    map.addLayer({
      id: "geo-segment-chevrons",
      type: "symbol",
      source: "geo-route-segments",
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 120,
        "icon-image": "route-chevron",
        "icon-size": 0.68,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
      },
      paint: {
        "icon-opacity": ["coalesce", ["get", "opacity"], 0.88],
      },
    });
  }

  if (!map.getLayer("geo-street-line-glow")) {
    map.addLayer({
      id: "geo-street-line-glow",
      type: "line",
      source: "geo-street-line",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "#C8102E"],
        "line-width": 12,
        "line-blur": 4,
        "line-opacity": ["coalesce", ["get", "glowOpacity"], 0.22],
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
        "line-width": 8.5,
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
        "line-color": ["coalesce", ["get", "color"], "#C8102E"],
        "line-width": 4.75,
        "line-opacity": ["coalesce", ["get", "opacity"], 1],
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
        "symbol-spacing": 120,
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
  const setGeoRouteGeometry = useWorkbenchStore((s) => s.setGeoRouteGeometry);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const setShowEdgeDiff = useWorkbenchStore((s) => s.setShowEdgeDiff);
  const requestFocusConfigParam = useWorkbenchStore((s) => s.requestFocusConfigParam);

  const [toolMode, setToolMode] = useState<GeoToolMode>("select");
  const [showLabels, setShowLabels] = useState(true);
  const [colorByTime, setColorByTime] = useState(false);
  const basemapConfig = useMemo(() => getMapBasemapConfig(), []);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [attributionOpen, setAttributionOpen] = useState(false);
  const [stepLogOpen, setStepLogOpen] = useState(false);
  const [playbackCollapsed, setPlaybackCollapsed] = useState(false);
  const [isMapInteracting, setIsMapInteracting] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [leaderSegments, setLeaderSegments] = useState<LeaderSegment[]>([]);
  const [hoverTooltipCoords, setHoverTooltipCoords] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [mounted, setMounted] = useState(false);

  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasWidth = useContainerWidth(canvasWrapperRef);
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
  const showLabelsRef = useRef(showLabels);
  const selectedCustomerIdRef = useRef(selectedCustomerId);
  const hoveredCustomerIdRef = useRef(hoveredCustomerId);
  const mountedInstanceKeyRef = useRef<string | null>(null);
  const visibleCoordsRef = useRef<Array<{ id: number; x: number; y: number }>>([]);
  const ganttByIdRef = useRef<Map<number, GanttStop>>(new Map());
  const hasSolvedRef = useRef(false);
  const tokensRef = useRef<ResolvedMapTokens>(readCssTokens());

  const isSolving = status === "queued" || status === "running";
  const canEdit = !isSolving;
  const hasDepot = Boolean(instance?.coords.some((pt) => pt.id === 0));
  toolModeRef.current = toolMode;
  isLockedRef.current = isSolving;
  showLabelsRef.current = showLabels;
  selectedCustomerIdRef.current = selectedCustomerId;
  hoveredCustomerIdRef.current = hoveredCustomerId;
  hasSolvedRef.current = Boolean(activeSnapshot);

  useEffect(() => {
    if (canEdit && instance?.coordinateSource === "geo" && !hasDepot) {
      setToolMode("place");
    }
  }, [canEdit, instance?.coordinateSource, hasDepot]);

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

  const terms = useMemo(() => getTerminology(), []);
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
    let unvisited = 0;
    for (const c of realCustomers) {
      const g = ganttById.get(c.id);
      if (!g) {
        if (activeSnapshot) unvisited += 1;
        continue;
      }
      if (g.severity === "violated") violated += 1;
      else if (g.severity === "tight") tight += 1;
      else feasible += 1;
    }
    return { feasible, tight, violated, unvisited };
  }, [realCustomers, ganttById, activeSnapshot]);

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
      padding: { top: 56, bottom: 72, left: 24, right: 24 },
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

    // Identify dense clusters >= CLUSTER_MIN_SIZE customer stops within 14px (#18)
    const hiddenClusterMemberIds = new Set<number>();
    const clusters: Array<ClusterGroup & { sx: number; sy: number }> = [];
    const customersOnly = projected.filter((p) => p.id !== 0);
    const clustered = new Set<number>();

    for (let i = 0; i < customersOnly.length; i++) {
      const seed = customersOnly[i]!;
      if (clustered.has(seed.id)) continue;
      const nearby = customersOnly.filter(
        (other) =>
          !clustered.has(other.id) &&
          Math.hypot(other.sx - seed.sx, other.sy - seed.sy) < CLUSTER_RADIUS_PX,
      );
      if (nearby.length >= CLUSTER_MIN_SIZE) {
        let sumLng = 0;
        let sumLat = 0;
        let sumSx = 0;
        let sumSy = 0;
        let worst: ClusterGroup["worstStatus"] = hasSolvedRef.current ? "feasible" : "neutral";
        for (const m of nearby) {
          clustered.add(m.id);
          hiddenClusterMemberIds.add(m.id);
          sumLng += m.lng;
          sumLat += m.lat;
          sumSx += m.sx;
          sumSy += m.sy;
          const sev = ganttByIdRef.current.get(m.id)?.severity;
          if (sev === "violated") worst = "violated";
          else if (sev === "tight" && worst !== "violated") worst = "tight";
        }
        clusters.push({
          id: nearby.map((m) => m.id).join("-"),
          memberIds: nearby.map((m) => m.id),
          centerLng: sumLng / nearby.length,
          centerLat: sumLat / nearby.length,
          sx: sumSx / nearby.length,
          sy: sumSy / nearby.length,
          worstStatus: worst,
        });
      }
    }

    const placedVisibleLabels: Array<{ sx: number; sy: number; w: number; h: number }> = [];

    for (const cluster of clusters) {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("data-cluster-bubble", "true");
      el.setAttribute("aria-label", `${cluster.memberIds.length} clustered stops — click to zoom`);
      el.style.width = "26px";
      el.style.height = "26px";
      el.style.borderRadius = "9999px";
      el.style.zIndex = "24";
      el.style.background =
        cluster.worstStatus === "violated"
          ? "#DC2626"
          : cluster.worstStatus === "tight"
            ? "#9A5409"
            : cluster.worstStatus === "feasible"
              ? "#147A46"
              : "#FFFFFF";
      el.style.color = cluster.worstStatus === "neutral" ? "#181818" : "#FFFFFF";
      el.style.border = `2px solid ${cluster.worstStatus === "neutral" ? "#737373" : "#FFFFFF"}`;
      el.style.boxShadow = tokens.pinShadow;
      el.style.fontSize = "11px";
      el.style.fontWeight = "600";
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
      placedVisibleLabels.push({ sx: cluster.sx, sy: cluster.sy, w: 26, h: 26 });
    }

    // Priority screen-space collision declutter (#18): depot > selected > hovered > low index/order
    const activePins = projected.filter((p) => !hiddenClusterMemberIds.has(p.id));
    const solved = hasSolvedRef.current;
    const selectedId = selectedCustomerIdRef.current;
    const hoveredId = hoveredCustomerIdRef.current;
    const labelsOn = showLabelsRef.current;

    const getPriority = (id: number): number => {
      if (id === 0) return 1_000_000;
      if (id === selectedId) return 500_000;
      if (id === hoveredId) return 400_000;
      const g = solved ? ganttByIdRef.current.get(id) : undefined;
      const rank = g ? g.order : id;
      return 10_000 - rank;
    };

    const sortedActivePins = [...activePins].sort((a, b) => getPriority(b.id) - getPriority(a.id));

    for (const p of sortedActivePins) {
      const entry = markersRef.current.get(p.id);
      if (!entry) continue;
      entry.marker.setOffset([0, 0]);
      entry.el.style.display = "inline-flex";

      if (p.id === 0) {
        entry.el.style.zIndex = "40";
        entry.el.setAttribute("data-label-visible", "true");
        entry.badge.style.width = "28px";
        entry.badge.style.minWidth = "28px";
        entry.badge.style.height = "28px";
        entry.badge.style.padding = "0";
        entry.badge.textContent = "D";
        placedVisibleLabels.push({ sx: p.sx, sy: p.sy, w: 28, h: 28 });
        continue;
      }

      const g = solved ? ganttByIdRef.current.get(p.id) : undefined;
      const labelText = !labelsOn
        ? ""
        : solved && g?.severity === "violated"
          ? "✕"
          : String(solved && g ? g.order : p.id);

      const estW = Math.max(24, 14 + labelText.length * 6);
      const estH = 24;

      const collides =
        !labelsOn ||
        placedVisibleLabels.some((other) => {
          const dist = Math.hypot(p.sx - other.sx, p.sy - other.sy);
          if (dist < LABEL_MIN_DISTANCE_PX) return true;
          const overlapX = Math.abs(p.sx - other.sx) < (estW + other.w) * 0.5 + 2;
          const overlapY = Math.abs(p.sy - other.sy) < (estH + other.h) * 0.5 + 2;
          return overlapX && overlapY;
        });

      if (collides) {
        entry.el.setAttribute("data-label-visible", "false");
        entry.badge.style.width = "10px";
        entry.badge.style.minWidth = "10px";
        entry.badge.style.height = "10px";
        entry.badge.style.padding = "0";
        entry.badge.style.borderWidth = "1.5px";
        entry.badge.textContent = "";
        entry.el.style.zIndex =
          p.id === selectedId || p.id === hoveredId ? "30" : "5";
      } else {
        entry.el.setAttribute("data-label-visible", "true");
        entry.badge.style.width = "auto";
        entry.badge.style.minWidth = "24px";
        entry.badge.style.height = "24px";
        entry.badge.style.padding = "0 4px";
        entry.badge.style.borderWidth = !solved ? "1.5px" : "2px";
        entry.badge.textContent = labelText;
        entry.el.style.zIndex =
          p.id === selectedId || p.id === hoveredId
            ? "30"
            : solved && (g?.severity === "violated" || g?.severity === "tight")
              ? "20"
              : "12";
        placedVisibleLabels.push({ sx: p.sx, sy: p.sy, w: estW, h: estH });
      }
    }

    for (const hiddenId of hiddenClusterMemberIds) {
      const entry = markersRef.current.get(hiddenId);
      if (entry) {
        entry.el.style.display = "none";
        entry.el.setAttribute("data-label-visible", "false");
      }
    }

    // Hide basemap city/place label ("HÀ NỘI") if colliding with depot marker (#17)
    const depotProjected = projected.find((p) => p.id === 0);
    if (depotProjected && map.isStyleLoaded()) {
      const styleLayers = map.getStyle()?.layers ?? [];
      const placeLayerIds = styleLayers
        .filter((l) => l.type === "symbol" && /place|city|town|capital/i.test(l.id))
        .map((l) => l.id);
      if (placeLayerIds.length > 0) {
        const hitFeatures = map.queryRenderedFeatures(
          [
            [depotProjected.sx - 44, depotProjected.sy - 26],
            [depotProjected.sx + 44, depotProjected.sy + 26],
          ],
          { layers: placeLayerIds },
        );
        const collidingLayerIds = new Set(hitFeatures.map((f) => f.layer.id));
        for (const lid of placeLayerIds) {
          try {
            map.setPaintProperty(
              lid,
              "text-opacity",
              collidingLayerIds.has(lid) ? 0 : 1,
            );
          } catch {
            // Ignore immutable basemap layers
          }
        }
      }
    }

    setLeaderSegments([]);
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

      map.on("movestart", () => {
        if (!cancelled) {
          setIsMapInteracting(true);
        }
      });

      map.on("zoomstart", () => {
        if (!cancelled) {
          setIsMapInteracting(true);
        }
      });

      map.on("move", () => {
        if (!cancelled) {
          recomputePinLayout();
        }
      });

      map.on("moveend", () => {
        if (!cancelled) {
          setIsMapInteracting(false);
          recomputePinLayout();
        }
      });

      map.on("zoomend", () => {
        if (!cancelled) {
          setIsMapInteracting(false);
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

    const resizeObserver = new ResizeObserver(() => {
      if (!cancelled && container.clientWidth > 0 && container.clientHeight > 0) {
        mapRef.current?.resize();
      }
    });
    resizeObserver.observe(container);

    void init();

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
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
                  opacity: edgeOverlay ? 0.35 : isIncident ? 1 : 0.15,
                  casingOpacity: edgeOverlay ? 0.45 : isIncident ? 0.96 : 0.15,
                  glowOpacity: edgeOverlay ? 0.08 : isIncident ? 0.22 : 0.03,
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
                  opacity: edgeOverlay ? 0.35 : 1,
                  casingOpacity: edgeOverlay ? 0.45 : 0.96,
                  glowOpacity: edgeOverlay ? 0.08 : 0.22,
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
            color: "#C8102E",
            opacity: edgeOverlay ? 0.25 : isIncident ? 0.82 : 0.15,
            casingOpacity: edgeOverlay ? 0.2 : isIncident ? 0.78 : 0.12,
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
      const isUnvisited = solved && !isDepot && !g;
      el.setAttribute("data-pin-id", String(pt.id));
      el.setAttribute(
        "data-pin-status",
        isDepot ? "depot" : !solved ? "neutral" : isUnvisited ? "unvisited" : (g?.severity ?? "feasible"),
      );
      el.style.zIndex = isDepot
        ? "40"
        : isSelected || isHovered
          ? "32"
          : solved && g?.severity === "violated"
            ? "26"
            : solved && g?.severity === "tight"
              ? "22"
              : isUnvisited
                ? "6"
                : "10";

      // Remove previous status glyph micro-badge if any
      const prevMicro = el.querySelector("[data-status-glyph]");
      if (prevMicro) prevMicro.remove();

      const selectedRingShadow =
        isSelected || isHovered
          ? "0 0 0 2.5px #3478F6, 0 0 0 5px rgba(52,120,246,0.22), var(--pin-shadow)"
          : "var(--pin-shadow)";

      if (isDepot) {
        badge.style.width = "28px";
        badge.style.height = "28px";
        badge.style.minWidth = "28px";
        badge.style.padding = "0";
        badge.style.borderRadius = "8px";
        badge.style.background = "#181818";
        badge.style.color = "#FFFFFF";
        badge.style.border = "2px solid #FFFFFF";
        badge.style.boxShadow = selectedRingShadow;
        badge.style.display = "flex";
        badge.style.alignItems = "center";
        badge.style.justifyContent = "center";
        badge.style.fontSize = "12px";
        badge.style.fontWeight = "600";
        badge.style.fontVariantNumeric = "tabular-nums";
        badge.textContent = "D";
      } else {
        const sizePx = !showLabels ? 12 : 24;
        const fillColor =
          !solved || isUnvisited
            ? "#FFFFFF"
            : g?.severity === "violated"
              ? "#DC2626"
              : g?.severity === "tight"
                ? "#9A5409"
                : "#147A46";
        const borderColor = !solved || isUnvisited ? "#737373" : "#FFFFFF";
        const digitColor = !solved ? "#181818" : isUnvisited ? "#737373" : "#FFFFFF";
        const borderStyle = isUnvisited ? "dashed" : "solid";
        const ringWidth = !solved || isUnvisited ? 1.5 : 2;

        badge.style.minWidth = `${sizePx}px`;
        badge.style.height = `${sizePx}px`;
        badge.style.padding = showLabels ? "0 4px" : "0";
        badge.style.borderRadius = "9999px";
        badge.style.background = fillColor;
        badge.style.color = digitColor;
        badge.style.border = `${ringWidth}px ${borderStyle} ${borderColor}`;
        badge.style.boxShadow = selectedRingShadow;
        badge.style.display = "flex";
        badge.style.alignItems = "center";
        badge.style.justifyContent = "center";
        badge.style.fontSize = "11px";
        badge.style.fontWeight = "600";
        badge.style.lineHeight = "1";
        badge.style.fontVariantNumeric = "tabular-nums";
        badge.textContent = !showLabels
          ? isUnvisited
            ? "○"
            : ""
          : solved && g?.severity === "violated"
            ? "✕"
            : isUnvisited
              ? String(pt.id)
              : String(solved && g ? g.order : pt.id);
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

  const mapOverlayClass = MAP_FLOATING_PANEL_CLASS;

  return (
    <div
      ref={canvasWrapperRef}
      className={`[container-type:inline-size] relative h-full w-full select-none overflow-hidden bg-[var(--bg-canvas)] ${
        toolMode === "place" && canEdit ? "cursor-crosshair" : ""
      }`}
    >
      <div ref={mapContainerRef} className="h-full w-full" />

      <StopInspectorCard />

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

      {/* Top-Left City + Read-only Distance Mode Mirror Chip + Distance Estimate (#1, #22) */}
      {instance && (
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5">
          <div
            data-testid="map-top-toolbar"
            className={`pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 text-[12px] leading-[1.4] text-[var(--text-primary)] ${mapOverlayClass}`}
          >
            <Navigation strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span className="font-medium">{geoMeta?.city ?? "Street Map"}</span>

            <span aria-hidden="true" className="text-[var(--text-secondary)]">
              ·
            </span>

            <Tooltip content="Distance mode — click to edit in Config > Routing" placement="bottom">
              <button
                type="button"
                data-testid="map-distance-mode-chip"
                onClick={() => requestFocusConfigParam("distanceMetric")}
                className="inline-flex cursor-pointer items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                {isEuclidMode ? "Straight line" : "Real Road"}
              </button>
            </Tooltip>

            {isEuclidMode && activeSnapshot && !isSolving && straightDistanceMeters > 0 && (
              <>
                <span aria-hidden="true" className="text-[var(--text-secondary)]">
                  ·
                </span>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  {formatDistanceKm(straightDistanceMeters)} · straight-line estimate
                </span>
              </>
            )}

            {!isEuclidMode && geoRouteGeometry && isLatestSnapshot && !isSolving && (
              <>
                <span aria-hidden="true" className="text-[var(--text-secondary)]">
                  ·
                </span>
                <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                  {formatDistanceKm(geoRouteGeometry.distanceMeters)}{" "}
                  {geoRouteGeometry.provider === "osrm" ? "road" : "· straight-line estimate"}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Anchored Portal Hover Tooltip for Depot & Customer Pins */}
      {mounted &&
        hoveredCustomerId !== null &&
        hoveredCustomerId !== selectedCustomerId &&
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

      {/* Edge comparison legend (shown only while Edge Diff is active) */}
      {snapshots.length >= 2 && showEdgeDiff && (
        <div className="pointer-events-none absolute left-3 top-[52px] z-20 max-w-[calc(100%-24px)]">
          <EdgeDiffLegend
            visible={showEdgeDiff}
            addedCount={edgeOverlay?.added.size ?? 0}
            removedCount={edgeOverlay?.removed.length ?? 0}
            onClose={() => setShowEdgeDiff(false)}
          />
        </div>
      )}

      {/* Group B: Dedicated Floating Solution Playback Panel */}
      {snapshots.length >= 2 && (
        <div
          className={`pointer-events-none absolute inset-x-3 bottom-[58px] z-20 flex justify-center transition-opacity duration-150 ${
            isMapInteracting ? "opacity-40" : "opacity-100"
          }`}
        >
          <PlaybackPanel
            canvasWidth={canvasWidth}
            collapsed={playbackCollapsed}
            onToggleCollapsed={() => setPlaybackCollapsed((v) => !v)}
            stepLogOpen={stepLogOpen}
            onToggleStepLog={() => setStepLogOpen((v) => !v)}
            onCloseStepLog={() => setStepLogOpen(false)}
          />
        </div>
      )}

      {/* Groups A & C: Independent Bottom-Left Map Legend and Bottom-Right Interaction Toolbar */}
      <div
        className={`pointer-events-none absolute bottom-3 left-3 right-[44px] z-20 flex items-end justify-between gap-2 transition-opacity duration-150 ${
          isMapInteracting ? "opacity-40" : "opacity-100"
        }`}
      >
        <MapLegend
          mode="geo"
          hasSolvedResult={Boolean(activeSnapshot)}
          feasibleCount={statusCounts.feasible}
          tightCount={statusCounts.tight}
          violatedCount={statusCounts.violated}
          unvisitedCount={statusCounts.unvisited}
          canvasWidth={canvasWidth}
          preSolveHintText={
            !hasDepot
              ? "Click anywhere on map to place Depot"
              : toolMode === "place"
                ? "Click map to add a delivery stop"
                : "Drag Depot or pins · Run Solver to optimize"
          }
          hintDismissed={hintDismissed}
          onDismissHint={dismissHintPersistently}
        />

        <div className="ml-auto flex shrink-0 items-center">
          <MapToolbar
            canvasWidth={canvasWidth}
            showEditingControls
            canEdit={canEdit}
            toolMode={toolMode}
            onChangeToolMode={setToolMode}
            showLabels={showLabels}
            onToggleLabels={() => setShowLabels((v) => !v)}
            onZoomOut={() => mapRef.current?.zoomOut({ duration: 220 })}
            onZoomIn={() => mapRef.current?.zoomIn({ duration: 220 })}
            onFit={fitMapBounds}
            fitTooltip="Fit all map pins (F)"
            moreMenuContent={(closeMenu) => (
              <>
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

                {snapshots.length >= 2 && (
                  <>
                    <div className="border-t border-[var(--border-subtle)]" />
                    <button
                      type="button"
                      onClick={() => {
                        setShowEdgeDiff(!showEdgeDiff);
                        closeMenu();
                      }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <GitCompareArrows className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        <span>Edge Diff</span>
                      </span>
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {showEdgeDiff ? "On" : "Off"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStepLogOpen(true);
                        closeMenu();
                      }}
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>Step Log</span>
                    </button>
                  </>
                )}
              </>
            )}
          />
        </div>
      </div>

      {/* Info (i) Attribution Control positioned cleanly 12px inside bottom-right corner (#21) */}
      <div ref={attributionRef} className="pointer-events-auto absolute bottom-3 right-3 z-20">
        <Tooltip content="Map data & attribution">
          <button
            type="button"
            aria-label="Map attribution"
            aria-expanded={attributionOpen}
            data-testid="map-attribution-btn"
            onClick={() => setAttributionOpen((v) => !v)}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] text-[var(--text-secondary-on-subtle)] shadow-[var(--map-overlay-shadow)] backdrop-blur-md transition-colors hover:text-[var(--text-primary)]"
          >
            <Info strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        {attributionOpen && (
          <div
            role="dialog"
            aria-label="Map tile and routing attribution"
            className={`absolute right-0 bottom-full z-30 mb-2 w-64 space-y-1.5 p-2.5 text-[12px] leading-[1.4] text-[var(--text-secondary)] ${mapOverlayClass}`}
          >
            <div className="font-semibold text-[var(--text-primary)]">Map Attribution</div>
            <p>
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
            <p>Street routing via OSRM.</p>
          </div>
        )}
      </div>
    </div>
  );
}
