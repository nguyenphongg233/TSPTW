import type { Coordinate2D, CustomerWindow } from "@tsptw/shared";
import type { LoadedInstance } from "../store/workbench-store";

export type RandomCity = "hanoi" | "hcmc" | "danang";
export type RandomTightness = "tight" | "medium" | "wide";

export interface RandomInstanceOptions {
  mode: "2d" | "geo";
  city?: RandomCity;
  count: 10 | 25 | 50;
  tightness: RandomTightness;
  routeMode: "open" | "closed";
  seed?: number;
}

const CITY_CONFIG: Record<
  RandomCity,
  { label: string; center: [number, number]; latSpan: number; lngSpan: number; zoom: number }
> = {
  hanoi: {
    label: "Hà Nội",
    center: [105.8542, 21.0285],
    latSpan: 0.055,
    lngSpan: 0.075,
    zoom: 12.2,
  },
  hcmc: {
    label: "TP. Hồ Chí Minh",
    center: [106.7009, 10.7769],
    latSpan: 0.06,
    lngSpan: 0.08,
    zoom: 12.1,
  },
  danang: {
    label: "Đà Nẵng",
    center: [108.2022, 16.0544],
    latSpan: 0.05,
    lngSpan: 0.065,
    zoom: 12.3,
  },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function haversineMeters(a: Coordinate2D, b: Coordinate2D): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.y - a.y);
  const dLng = toRad(b.x - a.x);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.y)) * Math.cos(toRad(b.y)) * sinLng * sinLng;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function buildNearestNeighborOrder(
  coords: Coordinate2D[],
  distFn: (a: Coordinate2D, b: Coordinate2D) => number,
): number[] {
  const depot = coords[0]!;
  const remaining = new Set<number>();
  for (let i = 1; i < coords.length; i++) remaining.add(coords[i]!.id);
  const order: number[] = [];
  let current = depot;

  while (remaining.size > 0) {
    let bestId = -1;
    let bestDist = Infinity;
    for (const id of remaining) {
      const candidate = coords[id]!;
      const d = distFn(current, candidate);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    if (bestId === -1) break;
    remaining.delete(bestId);
    order.push(bestId);
    current = coords[bestId]!;
  }
  return order;
}

export function generateRandomInstance(options: RandomInstanceOptions): LoadedInstance {
  const seed = options.seed ?? 42;
  const rand = mulberry32(seed);
  const count = options.count;
  const isGeo = options.mode === "geo";
  const cityKey: RandomCity = options.city ?? "hanoi";
  const city = CITY_CONFIG[cityKey];

  const coords: Coordinate2D[] = [];
  const stopNames: Record<number, string> = {};

  if (isGeo) {
    const [centerLng, centerLat] = city.center;
    coords.push({
      id: 0,
      x: Math.round(centerLng * 100_000) / 100_000,
      y: Math.round(centerLat * 100_000) / 100_000,
    });
    stopNames[0] = `Depot (${city.label})`;
    for (let i = 1; i <= count; i++) {
      const lng = centerLng + (rand() - 0.5) * city.lngSpan;
      const lat = centerLat + (rand() - 0.5) * city.latSpan;
      coords.push({
        id: i,
        x: Math.round(lng * 100_000) / 100_000,
        y: Math.round(lat * 100_000) / 100_000,
      });
      stopNames[i] = `Stop #${i}`;
    }
  } else {
    coords.push({ id: 0, x: 50, y: 50 });
    for (let i = 1; i <= count; i++) {
      coords.push({
        id: i,
        x: Math.round((5 + rand() * 90) * 10) / 10,
        y: Math.round((5 + rand() * 90) * 10) / 10,
      });
    }
  }

  const speedKmh = 28;
  const circuity = 1.3;
  const travelFn = (a: Coordinate2D, b: Coordinate2D): number => {
    if (isGeo) {
      return Math.round((haversineMeters(a, b) * circuity) / (speedKmh / 3.6));
    }
    return Math.round(Math.hypot(b.x - a.x, b.y - a.y));
  };

  const order = buildNearestNeighborOrder(coords, travelFn);
  const serviceById = new Map<number, number>();
  const refArrivalById = new Map<number, number>();

  let currCoord = coords[0]!;
  let currTime = 0;
  for (const id of order) {
    const nextCoord = coords[id]!;
    currTime += travelFn(currCoord, nextCoord);
    refArrivalById.set(id, currTime);
    const service = isGeo
      ? Math.round(180 + rand() * 240)
      : Math.round(rand() * 5);
    serviceById.set(id, service);
    currTime += service;
    currCoord = nextCoord;
  }

  const halfWindowBase = isGeo
    ? options.tightness === "tight"
      ? 450
      : options.tightness === "medium"
        ? 1200
        : 2700
    : options.tightness === "tight"
      ? 12
      : options.tightness === "medium"
        ? 30
        : 75;

  const customers: CustomerWindow[] = [];
  for (let id = 1; id <= count; id++) {
    const arr = refArrivalById.get(id) ?? 0;
    const s = serviceById.get(id) ?? 0;
    const before = Math.round(halfWindowBase * (0.6 + rand() * 0.6));
    const after = Math.round(halfWindowBase * (0.8 + rand() * 0.8));
    const e = Math.max(0, arr - before);
    const l = Math.max(e + s, arr + s + after);
    customers.push({ id, e, l, s });
  }

  if (isGeo) {
    return {
      label: `gen_${cityKey}_${count}_${options.tightness}_${options.routeMode}_s${seed}`,
      n: count,
      customers,
      coords,
      coordinateSource: "geo",
      dirty: true,
      geoMeta: {
        startTimeSec: 28800,
        distanceMetric: "haversine",
        speedKmh,
        circuity,
        routeMode: options.routeMode,
        city: city.label,
        center: city.center,
        zoom: city.zoom,
        stopNames,
      },
    };
  }

  return {
    label: `gen_2d_${count}_${options.tightness}_${options.routeMode}_s${seed}`,
    n: count,
    customers,
    coords,
    coordinateSource: "explicit",
    dirty: true,
  };
}
