import type { BestSolutionPayload, GeoRouteResponse } from "@tsptw/shared";
import type { LoadedInstance } from "../store/workbench-store";
import type { GanttStop } from "./gantt-schedule";

export interface RouteExportInput {
  instance: LoadedInstance;
  snapshot: Pick<
    BestSolutionPayload,
    "route" | "finishTime" | "travelCost" | "feasible"
  >;
  stops: GanttStop[];
  geoRouteGeometry?: (GeoRouteResponse & { seq: number }) | null;
}

export interface GeoJsonLineStringFeature {
  type: "Feature";
  properties: {
    kind: "route";
    name: string;
    provider: "osrm" | "straight";
    routeMode: "open" | "closed";
    distanceMeters: number | null;
    durationSeconds: number | null;
    travelCost: number;
    feasible: boolean;
  };
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
}

export interface GeoJsonPointFeature {
  type: "Feature";
  properties: {
    id: number;
    name: string;
    order: number;
    arrival: number;
    wait: number;
    start: number;
    finish: number;
    slack: number;
    e: number;
    l: number;
    s: number;
  };
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
}

export interface GeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: Array<GeoJsonLineStringFeature | GeoJsonPointFeature>;
}

export interface GoogleMapsDirectionsResult {
  url: string | null;
  truncatedCount: number;
}

const MAX_GOOGLE_MAPS_WAYPOINTS = 9;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function formatCoordPair(lat: number, lng: number): string {
  return `${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function isValidCoordPair(pair: [number, number]): boolean {
  return Number.isFinite(pair[0]) && Number.isFinite(pair[1]);
}

function isSameCoord(a: [number, number], b: [number, number]): boolean {
  return Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
}

function buildCoordMap(instance: LoadedInstance): Map<number, [number, number]> {
  const map = new Map<number, [number, number]>();
  for (const pt of instance.coords) {
    if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
      map.set(pt.id, [pt.x, pt.y]);
    }
  }
  return map;
}

function resolveStopName(instance: LoadedInstance, id: number): string {
  const custom = instance.geoMeta?.stopNames?.[id];
  if (custom && custom.trim().length > 0) return custom.trim();
  return id === 0 ? "Depot #0" : `Stop #${id}`;
}

function resolveOrderedRouteIds(
  instance: LoadedInstance,
  route: number[],
  coordMap: Map<number, [number, number]>,
): number[] {
  const isClosed = instance.geoMeta?.routeMode === "closed";
  const lastRouteId = route[route.length - 1];
  const lastCustomer =
    lastRouteId !== undefined
      ? instance.customers.find((c) => c.id === lastRouteId)
      : undefined;
  const hasTrailingSink =
    isClosed &&
    lastRouteId !== undefined &&
    Boolean(lastCustomer) &&
    lastCustomer!.s === 0 &&
    !instance.geoMeta?.stopNames?.[lastRouteId] &&
    instance.n === lastRouteId;

  const trimmed = hasTrailingSink ? route.slice(0, -1) : route;
  return trimmed.filter((id) => id !== 0 && coordMap.has(id));
}

function resolveFallbackLineCoordinates(
  instance: LoadedInstance,
  route: number[],
  coordMap: Map<number, [number, number]>,
): [number, number][] {
  const coords: [number, number][] = [];
  const depot = coordMap.get(0);
  if (depot) {
    coords.push(depot);
  }
  const orderedIds = resolveOrderedRouteIds(instance, route, coordMap);
  for (const id of orderedIds) {
    const pt = coordMap.get(id);
    if (pt) coords.push(pt);
  }
  if (instance.geoMeta?.routeMode === "closed" && depot && coords.length >= 2) {
    const last = coords[coords.length - 1]!;
    if (!isSameCoord(last, depot)) {
      coords.push(depot);
    }
  }
  return coords;
}

function resolveLineCoordinates(
  instance: LoadedInstance,
  snapshot: RouteExportInput["snapshot"],
  geoRouteGeometry: RouteExportInput["geoRouteGeometry"],
  coordMap: Map<number, [number, number]>,
): [number, number][] {
  if (
    geoRouteGeometry &&
    geoRouteGeometry.geometry.type === "LineString" &&
    geoRouteGeometry.geometry.coordinates.length >= 2
  ) {
    const valid = geoRouteGeometry.geometry.coordinates.filter(isValidCoordPair);
    if (valid.length >= 2) {
      return valid;
    }
  }
  return resolveFallbackLineCoordinates(instance, snapshot.route, coordMap);
}

function buildPointFeatures(
  instance: LoadedInstance,
  stops: GanttStop[],
  coordMap: Map<number, [number, number]>,
): GeoJsonPointFeature[] {
  const features: GeoJsonPointFeature[] = [];
  const seenIds = new Set<number>();

  const depot = coordMap.get(0);
  if (depot) {
    seenIds.add(0);
    features.push({
      type: "Feature",
      properties: {
        id: 0,
        name: resolveStopName(instance, 0),
        order: 0,
        arrival: 0,
        wait: 0,
        start: 0,
        finish: 0,
        slack: 0,
        e: 0,
        l: 0,
        s: 0,
      },
      geometry: {
        type: "Point",
        coordinates: [depot[0], depot[1]],
      },
    });
  }

  for (const stop of stops) {
    if (seenIds.has(stop.customerId)) continue;
    const coord = coordMap.get(stop.customerId);
    if (!coord) continue;
    seenIds.add(stop.customerId);
    features.push({
      type: "Feature",
      properties: {
        id: stop.customerId,
        name: resolveStopName(instance, stop.customerId),
        order: stop.order,
        arrival: stop.arrivalTime,
        wait: stop.waitingTime,
        start: stop.serviceStart,
        finish: stop.finishTime,
        slack: stop.slackToLatest,
        e: stop.earliest,
        l: stop.latest,
        s: stop.service,
      },
      geometry: {
        type: "Point",
        coordinates: [coord[0], coord[1]],
      },
    });
  }

  return features;
}

export function buildGeoJsonFeatureCollection({
  instance,
  snapshot,
  stops,
  geoRouteGeometry,
}: RouteExportInput): GeoJsonFeatureCollection {
  const coordMap = buildCoordMap(instance);
  const lineCoords = resolveLineCoordinates(
    instance,
    snapshot,
    geoRouteGeometry,
    coordMap,
  );
  const pointFeatures = buildPointFeatures(instance, stops, coordMap);

  const features: Array<GeoJsonLineStringFeature | GeoJsonPointFeature> = [];
  if (lineCoords.length >= 2) {
    features.push({
      type: "Feature",
      properties: {
        kind: "route",
        name: instance.label,
        provider: geoRouteGeometry?.provider ?? "straight",
        routeMode: instance.geoMeta?.routeMode ?? "open",
        distanceMeters: geoRouteGeometry?.distanceMeters ?? null,
        durationSeconds: geoRouteGeometry?.durationSeconds ?? null,
        travelCost: snapshot.travelCost,
        feasible: snapshot.feasible,
      },
      geometry: {
        type: "LineString",
        coordinates: lineCoords,
      },
    });
  }

  features.push(...pointFeatures);

  return {
    type: "FeatureCollection",
    features,
  };
}

export function buildGpxXml({
  instance,
  snapshot,
  stops,
  geoRouteGeometry,
}: RouteExportInput): string {
  const coordMap = buildCoordMap(instance);
  const lineCoords = resolveLineCoordinates(
    instance,
    snapshot,
    geoRouteGeometry,
    coordMap,
  );
  const points = buildPointFeatures(instance, stops, coordMap);
  const escapedTrackName = escapeXml(instance.label);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TSPTW Optimization Workbench" xmlns="http://www.topografix.com/GPX/1/1">',
    "  <metadata>",
    `    <name>${escapedTrackName}</name>`,
    "  </metadata>",
  ];

  for (const pt of points) {
    const [lon, lat] = pt.geometry.coordinates;
    const escapedName = escapeXml(pt.properties.name);
    const desc = `Order ${pt.properties.order} | Window [${pt.properties.e}, ${pt.properties.l}] | Service ${pt.properties.s}`;
    lines.push(`  <wpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">`);
    lines.push(`    <name>${escapedName}</name>`);
    lines.push(`    <desc>${escapeXml(desc)}</desc>`);
    lines.push("  </wpt>");
  }

  lines.push("  <trk>");
  lines.push(`    <name>${escapedTrackName}</name>`);
  lines.push("    <trkseg>");
  for (const [lon, lat] of lineCoords) {
    lines.push(`      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"/>`);
  }
  lines.push("    </trkseg>");
  lines.push("  </trk>");
  lines.push("</gpx>");

  return `${lines.join("\n")}\n`;
}

export function buildGoogleMapsDirectionsUrl({
  instance,
  snapshot,
}: {
  instance: LoadedInstance;
  snapshot: Pick<BestSolutionPayload, "route">;
}): GoogleMapsDirectionsResult {
  const coordMap = buildCoordMap(instance);
  const depot = coordMap.get(0);
  const stopIds = resolveOrderedRouteIds(instance, snapshot.route, coordMap);
  const stopCoords = stopIds
    .map((id) => coordMap.get(id))
    .filter((pt): pt is [number, number] => Boolean(pt));

  const isClosed = instance.geoMeta?.routeMode === "closed";

  let origin: [number, number] | undefined;
  let destination: [number, number] | undefined;
  let intermediate: [number, number][] = [];

  if (depot) {
    if (stopCoords.length === 0) {
      return { url: null, truncatedCount: 0 };
    }
    origin = depot;
    if (isClosed) {
      destination = depot;
      intermediate = stopCoords;
    } else {
      destination = stopCoords[stopCoords.length - 1];
      intermediate = stopCoords.slice(0, -1);
    }
  } else {
    if (stopCoords.length < 2) {
      return { url: null, truncatedCount: 0 };
    }
    origin = stopCoords[0];
    destination = stopCoords[stopCoords.length - 1];
    intermediate = stopCoords.slice(1, -1);
  }

  if (!origin || !destination) {
    return { url: null, truncatedCount: 0 };
  }

  const truncatedCount = Math.max(0, intermediate.length - MAX_GOOGLE_MAPS_WAYPOINTS);
  const keptWaypoints =
    truncatedCount > 0 ? intermediate.slice(0, MAX_GOOGLE_MAPS_WAYPOINTS) : intermediate;

  const params = new URLSearchParams();
  params.set("api", "1");
  params.set("origin", formatCoordPair(origin[1], origin[0]));
  params.set("destination", formatCoordPair(destination[1], destination[0]));
  if (keptWaypoints.length > 0) {
    params.set(
      "waypoints",
      keptWaypoints.map((pt) => formatCoordPair(pt[1], pt[0])).join("|"),
    );
  }
  params.set("travelmode", "driving");

  return {
    url: `https://www.google.com/maps/dir/?${params.toString()}`,
    truncatedCount,
  };
}
