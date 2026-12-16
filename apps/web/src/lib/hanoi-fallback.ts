import type { BestSolutionEvent } from "@tsptw/shared";
import type { LoadedInstance } from "@/store/workbench-store";

interface HanoiStopSeed {
  id: number;
  name: string;
  lat: number;
  lng: number;
  e: number;
  l: number;
  s: number;
}

const HANOI_DEPOT = {
  id: 0,
  name: "HUST Depot (Số 1 Đại Cồ Việt)",
  lat: 21.0041,
  lng: 105.8438,
};

const HANOI_20_STOPS: readonly HanoiStopSeed[] = [
  { id: 1, name: "Hồ Hoàn Kiếm", lat: 21.0285, lng: 105.8542, e: 0, l: 2400, s: 180 },
  { id: 2, name: "Nhà Hát Lớn", lat: 21.0243, lng: 105.8576, e: 180, l: 2700, s: 180 },
  { id: 3, name: "Chợ Đồng Xuân", lat: 21.0381, lng: 105.8495, e: 480, l: 3300, s: 240 },
  { id: 4, name: "Lăng Chủ Tịch", lat: 21.0368, lng: 105.8347, e: 720, l: 3600, s: 180 },
  { id: 5, name: "Văn Miếu Quốc Tử Giám", lat: 21.0276, lng: 105.8355, e: 960, l: 4200, s: 180 },
  { id: 6, name: "Ga Hà Nội", lat: 21.0244, lng: 105.8412, e: 1200, l: 4500, s: 180 },
  { id: 7, name: "Hoàng Thành Thăng Long", lat: 21.0352, lng: 105.8404, e: 1440, l: 4800, s: 180 },
  { id: 8, name: "Hồ Tây Phủ Tây Hồ", lat: 21.0575, lng: 105.8186, e: 1800, l: 5400, s: 240 },
  { id: 9, name: "Cầu Giấy", lat: 21.0308, lng: 105.7997, e: 2100, l: 6000, s: 240 },
  { id: 10, name: "KĐT Mỹ Đình", lat: 21.0284, lng: 105.7689, e: 2400, l: 6600, s: 240 },
  { id: 11, name: "Trung Hòa Nhân Chính", lat: 21.0074, lng: 105.8027, e: 2700, l: 7200, s: 180 },
  { id: 12, name: "Ngã Tư Sở", lat: 21.0032, lng: 105.8201, e: 3000, l: 7500, s: 180 },
  { id: 13, name: "Royal City", lat: 21.0021, lng: 105.8152, e: 3300, l: 8100, s: 240 },
  { id: 14, name: "Bệnh viện Bạch Mai", lat: 21.0022, lng: 105.8408, e: 3600, l: 8400, s: 180 },
  { id: 15, name: "Times City", lat: 20.9954, lng: 105.8685, e: 3900, l: 9000, s: 240 },
  { id: 16, name: "Cầu Vĩnh Tuy", lat: 21.0056, lng: 105.8758, e: 4200, l: 9600, s: 180 },
  { id: 17, name: "Long Biên Aeon", lat: 21.0272, lng: 105.8998, e: 4500, l: 10200, s: 240 },
  { id: 18, name: "Gia Lâm Center", lat: 21.0453, lng: 105.8768, e: 4800, l: 10800, s: 180 },
  { id: 19, name: "Hồ Gươm Plaza Hà Đông", lat: 20.9788, lng: 105.7858, e: 5100, l: 11400, s: 240 },
  { id: 20, name: "Bến xe Nước Ngầm", lat: 20.9648, lng: 105.8414, e: 5400, l: 12000, s: 180 },
];

function haversineSec(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  circuity = 1.3,
  speedKmh = 30,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h)) * circuity;
  return Math.max(30, Math.round((km / speedKmh) * 3600));
}

/**
 * Provides an immediately interactive 20-stop Hanoi delivery dataset with an initial feasible snapshot
 * whenever the API backend is unavailable or booting.
 */
export function buildHanoi20FallbackData(): {
  instance: LoadedInstance;
  initialSnapshot: BestSolutionEvent;
} {
  const stopNames: Record<number, string> = {
    0: HANOI_DEPOT.name,
  };
  for (const s of HANOI_20_STOPS) {
    stopNames[s.id] = s.name;
  }

  const route = HANOI_20_STOPS.map((s) => s.id);
  const finishTime: number[] = [];
  let currentTime = 0;
  let travelCost = 0;
  let waitingTime = 0;
  let prev = { lat: HANOI_DEPOT.lat, lng: HANOI_DEPOT.lng };

  for (const stop of HANOI_20_STOPS) {
    const leg = haversineSec(prev, stop);
    travelCost += leg;
    const arrival = currentTime + leg;
    const start = Math.max(arrival, stop.e);
    waitingTime += Math.max(0, start - arrival);
    currentTime = start + stop.s;
    finishTime.push(currentTime);
    prev = stop;
  }
  const returnLeg = haversineSec(prev, HANOI_DEPOT);
  travelCost += returnLeg;

  const instance: LoadedInstance = {
    label: "Hà Nội Delivery (20 stops)",
    n: HANOI_20_STOPS.length,
    customers: HANOI_20_STOPS.map((s) => ({ id: s.id, e: s.e, l: s.l, s: s.s })),
    coords: [
      { id: 0, x: HANOI_DEPOT.lng, y: HANOI_DEPOT.lat },
      ...HANOI_20_STOPS.map((s) => ({ id: s.id, x: s.lng, y: s.lat })),
    ],
    coordinateSource: "geo",
    dirty: false,
    geoMeta: {
      startTimeSec: 28800,
      distanceMetric: "osrm",
      speedKmh: 30,
      circuity: 1.3,
      routeMode: "closed",
      stopNames,
    },
  };

  const initialSnapshot: BestSolutionEvent = {
    v: 1,
    type: "best_solution",
    seq: 1,
    iter: 0,
    elapsedMs: 120,
    travelCost,
    completionTime: currentTime + returnLeg,
    waitingTime,
    feasible: true,
    source: "initial_heuristic",
    destroyOp: null,
    repairOp: null,
    route,
    finishTime,
  };

  return { instance, initialSnapshot };
}
