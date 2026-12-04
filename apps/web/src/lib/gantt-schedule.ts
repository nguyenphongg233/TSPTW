import type { BestSolutionPayload, CustomerWindow } from "@tsptw/shared";

export type StopSlackSeverity = "feasible" | "tight" | "violated";

export interface GanttStop {
  order: number;
  customerId: number;
  earliest: number;
  latest: number;
  service: number;
  arrivalTime: number;
  serviceStart: number;
  finishTime: number;
  waitingTime: number;
  slackToLatest: number;
  windowWidth: number;
  severity: StopSlackSeverity;
}

export type GanttSortMode = "route" | "slack" | "wait" | "id";
export type GanttFilterMode = "all" | "waiting" | "tight" | "violated";

export function deriveGanttStops(
  snapshot: Pick<BestSolutionPayload, "route" | "finishTime">,
  customers: CustomerWindow[],
  routeTravelTimes?: number[],
): GanttStop[] {
  const customerMap = new Map<number, CustomerWindow>();
  for (const c of customers) {
    customerMap.set(c.id, c);
  }

  const stops: GanttStop[] = [];
  let prevFinish = 0;

  for (let i = 0; i < snapshot.route.length; i++) {
    const u = snapshot.route[i]!;
    if (customerMap.size > 0 && !customerMap.has(u) && i === snapshot.route.length - 1) {
      prevFinish = snapshot.finishTime[i] ?? prevFinish;
      continue;
    }
    const cust = customerMap.get(u) ?? { id: u, e: 0, l: 0, s: 0 };
    const finish = snapshot.finishTime[i] ?? prevFinish + cust.s;
    const serviceStart = finish - cust.s;

    let arrivalTime: number;
    if (routeTravelTimes && routeTravelTimes[i] !== undefined) {
      arrivalTime = prevFinish + routeTravelTimes[i]!;
    } else if (serviceStart > cust.e) {
      arrivalTime = serviceStart;
    } else {
      arrivalTime = Math.min(serviceStart, prevFinish);
    }

    const waitingTime = Math.max(0, serviceStart - arrivalTime);
    const slackToLatest = cust.l - finish;
    const windowWidth = Math.max(1, cust.l - cust.e);

    let severity: StopSlackSeverity = "feasible";
    if (slackToLatest < 0) {
      severity = "violated";
    } else if (slackToLatest / windowWidth <= 0.15) {
      severity = "tight";
    }

    stops.push({
      order: stops.length + 1,
      customerId: u,
      earliest: cust.e,
      latest: cust.l,
      service: cust.s,
      arrivalTime,
      serviceStart,
      finishTime: finish,
      waitingTime,
      slackToLatest,
      windowWidth,
      severity,
    });

    prevFinish = finish;
  }

  return stops;
}

export function filterAndSortGanttStops(
  stops: GanttStop[],
  sortMode: GanttSortMode,
  filterMode: GanttFilterMode,
  searchQuery = "",
): GanttStop[] {
  const trimmed = searchQuery.trim();
  const filtered = stops.filter((stop) => {
    if (filterMode === "waiting" && stop.waitingTime <= 0) return false;
    if (filterMode === "tight" && stop.severity !== "tight") return false;
    if (filterMode === "violated" && stop.severity !== "violated") return false;
    if (trimmed.length > 0 && !String(stop.customerId).includes(trimmed)) return false;
    return true;
  });

  if (sortMode === "route") return filtered;

  return [...filtered].sort((a, b) => {
    if (sortMode === "slack") return a.slackToLatest - b.slackToLatest || a.order - b.order;
    if (sortMode === "wait") return b.waitingTime - a.waitingTime || a.order - b.order;
    return a.customerId - b.customerId;
  });
}
