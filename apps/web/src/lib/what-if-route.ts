import type { Coordinate2D, CoordinateSource, CustomerWindow } from "@tsptw/shared";
import type { GanttStop, StopSlackSeverity } from "./gantt-schedule";
import type { GeoInstanceMeta } from "../store/workbench-store";

export function moveRouteStop(route: number[], fromIdx: number, toIdx: number): number[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= route.length ||
    toIdx >= route.length ||
    fromIdx === toIdx
  ) {
    return [...route];
  }
  const next = [...route];
  const [moved] = next.splice(fromIdx, 1);
  if (moved === undefined) return next;
  next.splice(toIdx, 0, moved);
  return next;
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

function computeLegTravel(
  from: Coordinate2D | undefined,
  to: Coordinate2D | undefined,
  coordinateSource: CoordinateSource,
  geoMeta?: GeoInstanceMeta,
): number {
  if (!from || !to) return 0;
  if (coordinateSource === "geo") {
    const meters = haversineMeters(from, to);
    const circuity = geoMeta?.circuity ?? 1.3;
    const speedKmh = Math.max(1, geoMeta?.speedKmh ?? 28);
    return Math.round((meters * circuity) / (speedKmh / 3.6));
  }
  return Math.round(Math.hypot(to.x - from.x, to.y - from.y));
}

export interface ManualRouteEvaluation {
  stops: GanttStop[];
  totalTravel: number;
  totalWaiting: number;
  makespan: number;
  violatedCount: number;
  tightCount: number;
  feasible: boolean;
}

export function evaluateManualRoute(params: {
  route: number[];
  customers: CustomerWindow[];
  coords: Coordinate2D[];
  coordinateSource: CoordinateSource;
  geoMeta?: GeoInstanceMeta;
  closed?: boolean;
}): ManualRouteEvaluation {
  const { route, customers, coords, coordinateSource, geoMeta, closed } = params;
  const customerMap = new Map<number, CustomerWindow>();
  for (const c of customers) customerMap.set(c.id, c);

  const coordMap = new Map<number, Coordinate2D>();
  for (const pt of coords) coordMap.set(pt.id, pt);

  const depotCoord = coordMap.get(0) ?? coords[0];
  let prevCoord = depotCoord;
  let prevFinish = 0;
  let totalTravel = 0;
  let totalWaiting = 0;
  let violatedCount = 0;
  let tightCount = 0;

  const stops: GanttStop[] = [];
  for (let i = 0; i < route.length; i++) {
    const id = route[i]!;
    if (id === 0) continue;
    if (customerMap.size > 0 && !customerMap.has(id) && i === route.length - 1) {
      continue;
    }
    const cust = customerMap.get(id) ?? { id, e: 0, l: 0, s: 0 };
    const currCoord = coordMap.get(id);
    const travel = computeLegTravel(prevCoord, currCoord, coordinateSource, geoMeta);
    const arrivalTime = prevFinish + travel;
    const serviceStart = Math.max(arrivalTime, cust.e);
    const waitingTime = Math.max(0, serviceStart - arrivalTime);
    const finishTime = serviceStart + cust.s;
    const slackToLatest = cust.l - finishTime;
    const windowWidth = Math.max(1, cust.l - cust.e);

    let severity: StopSlackSeverity = "feasible";
    if (slackToLatest < 0) {
      severity = "violated";
      violatedCount += 1;
    } else if (slackToLatest / windowWidth <= 0.15) {
      severity = "tight";
      tightCount += 1;
    }

    totalTravel += travel;
    totalWaiting += waitingTime;

    stops.push({
      order: stops.length + 1,
      customerId: id,
      earliest: cust.e,
      latest: cust.l,
      service: cust.s,
      arrivalTime,
      serviceStart,
      finishTime,
      waitingTime,
      slackToLatest,
      windowWidth,
      severity,
    });

    prevCoord = currCoord ?? prevCoord;
    prevFinish = finishTime;
  }

  const isClosed = closed ?? geoMeta?.routeMode === "closed";
  if (isClosed && prevCoord && depotCoord && stops.length > 0) {
    const returnTravel = computeLegTravel(prevCoord, depotCoord, coordinateSource, geoMeta);
    totalTravel += returnTravel;
    prevFinish += returnTravel;
  }

  return {
    stops,
    totalTravel,
    totalWaiting,
    makespan: prevFinish,
    violatedCount,
    tightCount,
    feasible: violatedCount === 0,
  };
}

export interface BottleneckAnalysis {
  topWaiting: GanttStop[];
  topTight: GanttStop[];
}

export function analyzeBottlenecks(stops: GanttStop[], limit = 3): BottleneckAnalysis {
  const topWaiting = [...stops]
    .filter((s) => s.waitingTime > 0)
    .sort((a, b) => b.waitingTime - a.waitingTime || a.order - b.order)
    .slice(0, limit);

  const topTight = [...stops]
    .filter((s) => s.severity === "violated" || s.severity === "tight")
    .sort((a, b) => a.slackToLatest - b.slackToLatest || a.order - b.order)
    .slice(0, limit);

  return { topWaiting, topTight };
}
