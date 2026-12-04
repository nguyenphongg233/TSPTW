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

  const sample: number[] = [];
  const totalOffDiag = size * (size - 1);
  const stride = Math.max(1, Math.floor(totalOffDiag / 4096));
  let seen = 0;
  for (let i = 0; i < size; i++) {
    const rowOff = i * size;
    for (let j = 0; j < size; j++) {
      if (i === j) continue;
      if (seen % stride === 0) {
        const v = travelMatrix[rowOff + j] ?? 0;
        if (Number.isFinite(v) && v >= 0) {
          sample.push(v);
        }
      }
      seen++;
    }
  }
  sample.sort((a, b) => a - b);
  const median =
    sample.length > 0 ? sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.5))]! : 0;
  const sentinelThreshold = median > 0 ? median * 15 : Infinity;

  const symDist = new Float64Array(size * size);
  const sqDist = new Float64Array(size * size);
  const rowMean = new Float64Array(size);
  let grandSum = 0;

  for (let i = 0; i < size; i++) {
    let rSum = 0;
    const rowOff = i * size;
    for (let j = 0; j < size; j++) {
      if (i === j) {
        symDist[rowOff + j] = 0;
        sqDist[rowOff + j] = 0;
      } else {
        const dij = travelMatrix[rowOff + j] ?? 0;
        const dji = travelMatrix[j * size + i] ?? 0;
        const bigIj = dij > sentinelThreshold;
        const bigJi = dji > sentinelThreshold;
        let d: number;
        if (bigIj && !bigJi) {
          d = dji;
        } else if (!bigIj && bigJi) {
          d = dij;
        } else if (bigIj && bigJi) {
          d = median;
        } else {
          d = 0.5 * (dij + dji);
        }
        symDist[rowOff + j] = d;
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
  let gershgorinBound = 0;
  for (let i = 0; i < size; i++) {
    const rowOff = i * size;
    const ri = rowMean[i]!;
    let absRowSum = 0;
    for (let j = 0; j < size; j++) {
      const val = -0.5 * (sqDist[rowOff + j]! - ri - rowMean[j]! + grandMean);
      gram[rowOff + j] = val;
      absRowSum += Math.abs(val);
    }
    if (absRowSum > gershgorinBound) {
      gershgorinBound = absRowSum;
    }
  }

  const shift = gershgorinBound > 0 ? gershgorinBound : 0;
  if (shift > 0) {
    for (let i = 0; i < size; i++) {
      gram[i * size + i] = gram[i * size + i]! + shift;
    }
  }

  const first = powerIteration(gram, size, 1337, null, 0, 120);
  const lambda1 = Math.max(0, first.eigenvalue - shift);
  const second = powerIteration(gram, size, 7331, first.eigenvector, first.eigenvalue, 120);
  const lambda2 = Math.max(0, second.eigenvalue - shift);

  const rawX = new Float64Array(size);
  const rawY = new Float64Array(size);

  const scale1 = Math.sqrt(lambda1);
  for (let i = 0; i < size; i++) {
    rawX[i] = first.eigenvector[i]! * scale1;
  }

  const useTwFallbackY = lambda2 <= Math.max(1e-9, lambda1 * 1e-4);
  if (!useTwFallbackY) {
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
  const stretchAxesIndependently =
    useTwFallbackY || (spanX > 1e-9 && spanY > 1e-9 && Math.min(spanX, spanY) / maxSpan < 0.08);

  const posX = new Float64Array(size);
  const posY = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    posX[i] =
      spanX < 1e-9
        ? 0.5
        : stretchAxesIndependently
          ? 0.05 + ((rawX[i]! - minX) / spanX) * 0.9
          : 0.05 + ((rawX[i]! - minX + offsetX) / maxSpan) * 0.9;
    posY[i] =
      spanY < 1e-9
        ? 0.5
        : stretchAxesIndependently
          ? 0.1 + ((rawY[i]! - minY) / spanY) * 0.8
          : 0.05 + ((rawY[i]! - minY + offsetY) / maxSpan) * 0.9;
  }

  // Local k-NN stress refinement so vertices with small travel distances sit close together
  // even on non-Euclidean / asymmetric matrices where Classical MDS over-weights far outliers.
  if (size >= 6 && median > 0) {
    const k = Math.min(12, size - 1);
    const nbrIds = new Int32Array(size * k);
    const nbrTarget = new Float64Array(size * k);
    const nbrWeight = new Float64Array(size * k);

    let meanDist = 0;
    let countDist = 0;
    const distScale = Math.max(median * 2.2, 1e-6);

    const bestIdx = new Int32Array(k);
    const bestVal = new Float64Array(k);

    for (let i = 0; i < size; i++) {
      bestVal.fill(Infinity);
      bestIdx.fill(-1);
      const rowOff = i * size;
      let maxSlot = 0;
      let maxVal = Infinity;

      for (let j = 0; j < size; j++) {
        if (i === j) continue;
        const d = symDist[rowOff + j]!;
        if (d < maxVal) {
          bestVal[maxSlot] = d;
          bestIdx[maxSlot] = j;
          maxSlot = 0;
          maxVal = bestVal[0]!;
          for (let s = 1; s < k; s++) {
            if (bestVal[s]! > maxVal) {
              maxVal = bestVal[s]!;
              maxSlot = s;
            }
          }
        }
      }

      const outOff = i * k;
      for (let s = 0; s < k; s++) {
        const j = bestIdx[s]!;
        const d = bestVal[s]!;
        nbrIds[outOff + s] = j;
        const normD = Math.min(0.45, (d / distScale) * 0.55);
        nbrTarget[outOff + s] = normD;
        nbrWeight[outOff + s] = 1 / Math.max(normD, 0.03);
        meanDist += normD;
        countDist++;
      }
    }

    if (countDist > 0 && meanDist > 0) {
      const nextX = new Float64Array(size);
      const nextY = new Float64Array(size);
      const anchorWeight = 1.8;
      const iterations = size <= 450 ? 32 : 20;

      for (let iter = 0; iter < iterations; iter++) {
        const step = 0.55 * (1 - iter / (iterations * 1.35));
        for (let i = 0; i < size; i++) {
          const xi = posX[i]!;
          const yi = posY[i]!;
          let sumX = xi * anchorWeight;
          let sumY = yi * anchorWeight;
          let sumW = anchorWeight;
          const off = i * k;

          for (let s = 0; s < k; s++) {
            const j = nbrIds[off + s]!;
            if (j < 0) continue;
            const xj = posX[j]!;
            const yj = posY[j]!;
            const dx = xi - xj;
            const dy = yi - yj;
            const cur = Math.hypot(dx, dy);
            const target = nbrTarget[off + s]!;
            const w = nbrWeight[off + s]!;

            if (cur > 1e-6) {
              const scale = target / cur;
              sumX += w * (xj + dx * scale);
              sumY += w * (yj + dy * scale);
            } else {
              const angle = ((i * 2654435761 + j * 40503) >>> 0) % 360;
              const rad = (angle * Math.PI) / 180;
              sumX += w * (xj + Math.cos(rad) * target);
              sumY += w * (yj + Math.sin(rad) * target);
            }
            sumW += w;
          }

          nextX[i] = xi + (sumX / sumW - xi) * step;
          nextY[i] = yi + (sumY / sumW - yi) * step;
        }

        for (let i = 0; i < size; i++) {
          posX[i] = nextX[i]!;
          posY[i] = nextY[i]!;
        }
      }

      let rMinX = Infinity;
      let rMaxX = -Infinity;
      let rMinY = Infinity;
      let rMaxY = -Infinity;
      for (let i = 0; i < size; i++) {
        const x = posX[i]!;
        const y = posY[i]!;
        if (x < rMinX) rMinX = x;
        if (x > rMaxX) rMaxX = x;
        if (y < rMinY) rMinY = y;
        if (y > rMaxY) rMaxY = y;
      }
      const rSpanX = rMaxX - rMinX;
      const rSpanY = rMaxY - rMinY;
      const rMaxSpan = Math.max(rSpanX, rSpanY, 1e-9);
      const rOffX = (rMaxSpan - rSpanX) * 0.5;
      const rOffY = (rMaxSpan - rSpanY) * 0.5;

      for (let i = 0; i < size; i++) {
        posX[i] = rSpanX < 1e-9 ? 0.5 : 0.05 + ((posX[i]! - rMinX + rOffX) / rMaxSpan) * 0.9;
        posY[i] = rSpanY < 1e-9 ? 0.5 : 0.05 + ((posY[i]! - rMinY + rOffY) / rMaxSpan) * 0.9;
      }
    }
  }

  const coords: Coordinate2D[] = new Array<Coordinate2D>(size);
  for (let i = 0; i < size; i++) {
    coords[i] = {
      id: i,
      x: Number(posX[i]!.toFixed(6)),
      y: Number(posY[i]!.toFixed(6)),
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
