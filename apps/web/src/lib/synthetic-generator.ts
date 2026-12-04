import type { Coordinate2D, CustomerWindow } from "@tsptw/shared";
import type { LoadedInstance } from "../store/workbench-store";

export type SyntheticTightness = "loose" | "medium" | "tight";

const SLACK_RANGE: Record<SyntheticTightness, readonly [number, number]> = {
  tight: [40, 100],
  medium: [150, 300],
  loose: [400, 800],
};

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function euclideanTravel(a: Coordinate2D, b: Coordinate2D): number {
  return Math.round(Math.hypot(a.x - b.x, a.y - b.y));
}

export function generateSynthetic2DInstance(
  n: number,
  tightness: SyntheticTightness,
  seed: number,
): LoadedInstance {
  const clampedN = Math.max(1, Math.min(1000, Math.round(n)));
  const normalizedSeed = Math.max(0, Math.floor(Number.isFinite(seed) ? seed : 42)) >>> 0;
  const rng = createMulberry32(normalizedSeed);

  const coords: Coordinate2D[] = [{ id: 0, x: 500, y: 500 }];
  for (let id = 1; id <= clampedN; id++) {
    coords.push({
      id,
      x: randomInt(rng, 60, 940),
      y: randomInt(rng, 60, 940),
    });
  }

  const unvisited: number[] = [];
  for (let id = 1; id <= clampedN; id++) {
    unvisited.push(id);
  }

  const plantedTour: number[] = [];
  let currentId = 0;

  while (unvisited.length > 0) {
    const currentCoord = coords[currentId]!;
    const scored = unvisited.map((candidateId, idx) => ({
      candidateId,
      idx,
      dist: euclideanTravel(currentCoord, coords[candidateId]!),
    }));
    scored.sort((a, b) => a.dist - b.dist);

    const k = Math.min(3, scored.length);
    const roll = rng();
    const pickRank = k === 1 ? 0 : roll < 0.65 ? 0 : roll < 0.9 || k === 2 ? 1 : 2;
    const chosen = scored[pickRank]!;

    plantedTour.push(chosen.candidateId);
    unvisited.splice(chosen.idx, 1);
    currentId = chosen.candidateId;
  }

  const [minSlack, maxSlack] = SLACK_RANGE[tightness];
  const windowById = new Map<number, CustomerWindow>();

  let currentTime = 0;
  let prevId = 0;

  for (const customerId of plantedTour) {
    const travel = euclideanTravel(coords[prevId]!, coords[customerId]!);
    const arrival = currentTime + travel;
    const service = randomInt(rng, 5, 25);
    const totalSlack = randomInt(rng, minSlack, maxSlack);

    const beforeRatio = 0.25 + rng() * 0.35;
    const beforeSlack = Math.floor(totalSlack * beforeRatio);
    const afterSlack = Math.max(0, totalSlack - beforeSlack);

    const earliest = Math.max(0, arrival - beforeSlack);
    const finish = arrival + service;
    const latest = Math.max(earliest + service, finish + afterSlack);

    windowById.set(customerId, {
      id: customerId,
      e: earliest,
      l: latest,
      s: service,
    });

    currentTime = finish;
    prevId = customerId;
  }

  const customers: CustomerWindow[] = [];
  for (let id = 1; id <= clampedN; id++) {
    customers.push(windowById.get(id)!);
  }

  return {
    label: `synthetic_n${clampedN}_${tightness}_s${normalizedSeed}`,
    n: clampedN,
    customers,
    coords,
    coordinateSource: "explicit",
    bks: null,
    isAsymmetric: false,
    dirty: true,
  };
}
