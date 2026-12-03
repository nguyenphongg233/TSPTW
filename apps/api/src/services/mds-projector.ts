import type { Coordinate2D, CustomerWindow } from "@tsptw/shared";

function deterministicInitialVector(size: number, seed: number): Float64Array {
  const v = new Float64Array(size);
  let state = seed >>> 0;
  let normSq = 0;
  for (let i = 0; i < size; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const val = (state / 0xffffffff) * 2 - 1;
    v[i] = val;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < size; i++) {
    v[i] = v[i]! / norm;
  }
  return v;
}

function powerIteration(
  gram: Float64Array,
  size: number,
  seed: number,
  deflatedVec: Float64Array | null,
  deflatedVal: number,
  maxIter = 80,
  tol = 1e-6,
): { eigenvalue: number; eigenvector: Float64Array } {
  let v: Float64Array<ArrayBufferLike> = deterministicInitialVector(size, seed);
  let next: Float64Array<ArrayBufferLike> = new Float64Array(size);
  let eigenvalue = 0;

  for (let it = 0; it < maxIter; it++) {
    if (deflatedVec) {
      let dotDef = 0;
      for (let i = 0; i < size; i++) dotDef += v[i]! * deflatedVec[i]!;
      for (let i = 0; i < size; i++) v[i] = v[i]! - dotDef * deflatedVec[i]!;
    }

    let projDef = 0;
    if (deflatedVec && deflatedVal > 0) {
      for (let i = 0; i < size; i++) projDef += deflatedVec[i]! * v[i]!;
    }

    for (let i = 0; i < size; i++) {
      let sum = 0;
      const rowOffset = i * size;
      for (let j = 0; j < size; j++) {
        sum += gram[rowOffset + j]! * v[j]!;
      }
      if (deflatedVec && deflatedVal > 0) {
        sum -= deflatedVal * deflatedVec[i]! * projDef;
      }
      next[i] = sum;
    }

    let rq = 0;
    let normSq = 0;
    for (let i = 0; i < size; i++) {
      const w = next[i]!;
      rq += v[i]! * w;
      normSq += w * w;
    }
    const norm = Math.sqrt(normSq);
    if (norm < 1e-12) {
      return { eigenvalue: 0, eigenvector: v };
    }

    let diffSq = 0;
    for (let i = 0; i < size; i++) {
      const nv = next[i]! / norm;
      const d = nv - v[i]!;
      diffSq += d * d;
      next[i] = nv;
    }

    eigenvalue = rq;
    const tmp = v;
    v = next;
    next = tmp;

    if (Math.sqrt(diffSq) < tol) {
      break;
    }
  }

  return { eigenvalue, eigenvector: v };
}

export const CIRCULAR_LAYOUT_MAX_N = 60;

export function projectCircular(n: number): Coordinate2D[] {
  const size = n + 1;
  if (size <= 1) {
    return [{ id: 0, x: 0.5, y: 0.5 }];
  }
  const cx = 0.5;
  const cy = 0.5;
  const radius = 0.4;
  const coords: Coordinate2D[] = new Array<Coordinate2D>(size);
  for (let i = 0; i < size; i++) {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / size;
    coords[i] = {
      id: i,
      x: Number((cx + radius * Math.cos(angle)).toFixed(6)),
      y: Number((cy + radius * Math.sin(angle)).toFixed(6)),
    };
  }
  return coords;
}

export function projectMds(
  travelMatrix: number[],
  customers: CustomerWindow[],
  options: { forceMds?: boolean } = {},
): Coordinate2D[] {
  const n = customers.length;
  const size = n + 1;

  if (size <= 1) {
    return [{ id: 0, x: 0.5, y: 0.5 }];
  }

  if (!options.forceMds && n <= CIRCULAR_LAYOUT_MAX_N) {
    return projectCircular(n);
  }

  const sqDist = new Float64Array(size * size);
  const rowMean = new Float64Array(size);
  let grandSum = 0;

  for (let i = 0; i < size; i++) {
    let rSum = 0;
    const rowOff = i * size;
    for (let j = 0; j < size; j++) {
      if (i === j) {
        sqDist[rowOff + j] = 0;
      } else {
        const d = 0.5 * ((travelMatrix[rowOff + j] ?? 0) + (travelMatrix[j * size + i] ?? 0));
        const d2 = d * d;
        sqDist[rowOff + j] = d2;
        rSum += d2;
      }
    }
    rowMean[i] = rSum / size;
    grandSum += rSum;
  }

  const grandMean = grandSum / (size * size);
  const gram = new Float64Array(size * size);
  for (let i = 0; i < size; i++) {
    const rowOff = i * size;
    const ri = rowMean[i]!;
    for (let j = 0; j < size; j++) {
      gram[rowOff + j] = -0.5 * (sqDist[rowOff + j]! - ri - rowMean[j]! + grandMean);
    }
  }

  const first = powerIteration(gram, size, 1337, null, 0);
  const lambda1 = Math.max(0, first.eigenvalue);
  const second = powerIteration(gram, size, 7331, first.eigenvector, lambda1);
  const lambda2 = second.eigenvalue;

  const rawX = new Float64Array(size);
  const rawY = new Float64Array(size);

  const scale1 = Math.sqrt(lambda1);
  for (let i = 0; i < size; i++) {
    rawX[i] = first.eigenvector[i]! * scale1;
  }

  if (lambda2 > 1e-9) {
    const scale2 = Math.sqrt(lambda2);
    for (let i = 0; i < size; i++) {
      rawY[i] = second.eigenvector[i]! * scale2;
    }
  } else {
    rawY[0] = 0;
    let maxMid = 1;
    for (let i = 0; i < n; i++) {
      const c = customers[i]!;
      const mid = 0.5 * (c.e + c.l);
      rawY[i + 1] = mid;
      if (mid > maxMid) maxMid = mid;
    }
    for (let i = 0; i < size; i++) {
      rawY[i] = rawY[i]! / maxMid;
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < size; i++) {
    const x = rawX[i]!;
    const y = rawY[i]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const maxSpan = Math.max(spanX, spanY, 1e-9);
  const offsetX = (maxSpan - spanX) * 0.5;
  const offsetY = (maxSpan - spanY) * 0.5;

  const coords: Coordinate2D[] = new Array<Coordinate2D>(size);
  for (let i = 0; i < size; i++) {
    const nx = spanX < 1e-9 ? 0.5 : 0.05 + ((rawX[i]! - minX + offsetX) / maxSpan) * 0.9;
    const ny = spanY < 1e-9 ? 0.5 : 0.05 + ((rawY[i]! - minY + offsetY) / maxSpan) * 0.9;
    coords[i] = {
      id: i,
      x: Number(nx.toFixed(6)),
      y: Number(ny.toFixed(6)),
    };
  }
  return coords;
}

export class MdsCache {
  private readonly cache = new Map<string, Coordinate2D[]>();

  constructor(private readonly maxEntries = 256) {}

  getOrCompute(
    key: string,
    travelMatrix: number[],
    customers: CustomerWindow[],
  ): { coords: Coordinate2D[]; cacheHit: boolean } {
    const existing = this.cache.get(key);
    if (existing) {
      this.cache.delete(key);
      this.cache.set(key, existing);
      return { coords: existing, cacheHit: true };
    }
    const coords = projectMds(travelMatrix, customers);
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, coords);
    return { coords, cacheHit: false };
  }
}
