import type { TelemetryEvent } from "@tsptw/shared";

export type ObjectiveUnit = "distance" | "duration";
export type ObjectiveStyle = "kpi" | "axis" | "tooltip" | "table" | "delta";

export function getObjectiveUnit(
  coordinateSource?: string | null,
): ObjectiveUnit {
  return coordinateSource === "geo" ? "duration" : "distance";
}

export function getObjectiveCaption(unit: ObjectiveUnit): string {
  return unit === "duration" ? "Total travel time" : "Total distance";
}

function formatDurationExactParts(absSec: number): string {
  const s = Math.round(absSec);
  if (s === 0) return "0s";
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    if (secs === 0 && mins === 0) return `${hours}h`;
    if (secs === 0) return `${hours}h ${mins}m`;
    return `${hours}h ${mins}m ${secs}s`;
  }
  if (mins > 0) {
    if (secs === 0) return `${mins}m`;
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

function formatDurationClockAxis(sec: number, showSeconds: boolean): string {
  const s = Math.max(0, Math.round(sec));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    return showSeconds
      ? `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
      : `${hours}:${String(mins).padStart(2, "0")}`;
  }
  if (mins > 0 || showSeconds) {
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${secs}s`;
}

export function formatObjective(
  value: number | null | undefined,
  unit: ObjectiveUnit,
  style: ObjectiveStyle = "table",
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";

  if (unit === "duration") {
    if (style === "delta") {
      const rounded = Math.round(value);
      if (rounded === 0) return "0s";
      const sign = rounded < 0 ? "−" : "+";
      return `${sign}${formatDurationExactParts(Math.abs(rounded))}`;
    }
    if (style === "axis") {
      return formatDurationClockAxis(value, Math.abs(value) < 3600);
    }
    return formatDurationExactParts(Math.abs(value));
  }

  if (style === "delta") {
    const rounded = Math.abs(value) < 1e-9 ? 0 : value;
    if (rounded === 0) return "0";
    const abs = Math.abs(rounded);
    const digits = Number.isInteger(abs) ? 0 : 1;
    const formatted = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(abs);
    if (formatted === "0" || formatted === "0.0") return "0";
    return rounded < 0 ? `−${formatted}` : `+${formatted}`;
  }

  const digits = Number.isInteger(value) ? 0 : Math.abs(value) < 10 ? 2 : 1;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export interface AxisTick {
  value: number;
  label: string;
}

export interface AxisTicksResult {
  domainMin: number;
  domainMax: number;
  ticks: AxisTick[];
}

function decimalsForStep(step: number): number {
  if (step >= 1 || !Number.isFinite(step) || step <= 0) return 0;
  const exp = Math.floor(Math.log10(step));
  const dec = Math.max(0, -exp);
  const scaled = step * Math.pow(10, dec);
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6 && dec < 4) {
    return dec + 1;
  }
  return Math.min(4, dec);
}

function dedupeAndClampTicks(raw: AxisTick[], maxTicks = 6): AxisTick[] {
  const seen = new Set<string>();
  const unique: AxisTick[] = [];
  for (const t of raw) {
    if (!seen.has(t.label)) {
      seen.add(t.label);
      unique.push(t);
    }
  }
  if (unique.length <= maxTicks) return unique;
  const step = Math.ceil(unique.length / maxTicks);
  const clamped: AxisTick[] = [];
  for (let i = 0; i < unique.length; i += step) {
    clamped.push(unique[i]!);
  }
  const last = unique[unique.length - 1]!;
  if (clamped[clamped.length - 1]?.value !== last.value) {
    if (clamped.length >= maxTicks) {
      clamped[clamped.length - 1] = last;
    } else {
      clamped.push(last);
    }
  }
  return clamped;
}

export function niceTicks(
  minVal: number,
  maxVal: number,
  targetCount = 5,
): AxisTicksResult {
  let lo = Number.isFinite(minVal) ? minVal : 0;
  let hi = Number.isFinite(maxVal) ? maxVal : lo + 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (Math.abs(hi - lo) < 1e-9) {
    const pad = Math.max(1, Math.abs(lo) * 0.05);
    lo -= pad;
    hi += pad;
  }

  const desired = Math.max(4, Math.min(6, targetCount));
  const rawRange = hi - lo;
  const rawStep = rawRange / Math.max(1, desired - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const residual = rawStep / mag;
  const niceMults = [1, 2, 2.5, 5, 10];
  let mult = 10;
  for (const m of niceMults) {
    if (residual <= m + 1e-9) {
      mult = m;
      break;
    }
  }
  const step = mult * mag;
  const domainMin = Math.floor(lo / step) * step;
  const domainMax = Math.ceil(hi / step) * step;
  const decimals = decimalsForStep(step);
  const fmt = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  const raw: AxisTick[] = [];
  const count = Math.round((domainMax - domainMin) / step);
  for (let i = 0; i <= count; i++) {
    const v = Number((domainMin + i * step).toFixed(decimals + 2));
    raw.push({
      value: v,
      label: fmt.format(Math.abs(v) < 1e-9 ? 0 : v),
    });
  }

  return {
    domainMin,
    domainMax,
    ticks: dedupeAndClampTicks(raw, 6),
  };
}

const DURATION_NICE_STEPS_SEC = [
  1, 5, 10, 15, 30, 60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200,
];

export function niceDurationTicks(
  minSec: number,
  maxSec: number,
  targetCount = 5,
): AxisTicksResult {
  let lo = Number.isFinite(minSec) ? Math.max(0, minSec) : 0;
  let hi = Number.isFinite(maxSec) ? Math.max(lo + 5, maxSec) : lo + 60;
  const desired = Math.max(4, Math.min(6, targetCount));
  const rawStep = (hi - lo) / Math.max(1, desired - 1);

  let step = DURATION_NICE_STEPS_SEC[DURATION_NICE_STEPS_SEC.length - 1]!;
  for (const candidate of DURATION_NICE_STEPS_SEC) {
    if (candidate >= rawStep) {
      step = candidate;
      break;
    }
  }
  if (rawStep > step) {
    step = Math.ceil(rawStep / 3600) * 3600;
  }

  const domainMin = Math.floor(lo / step) * step;
  const domainMax = Math.ceil(hi / step) * step;
  const showSeconds = step < 60;

  const raw: AxisTick[] = [];
  for (let v = domainMin; v <= domainMax + 1e-6; v += step) {
    const rounded = Math.round(v);
    raw.push({
      value: rounded,
      label: formatDurationClockAxis(rounded, showSeconds),
    });
  }

  return {
    domainMin,
    domainMax,
    ticks: dedupeAndClampTicks(raw, 6),
  };
}

const RUNTIME_NICE_STEPS_MS = [
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000,
];

export function formatRuntimeMs(ms: number | null | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms <= 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) {
    const sec = ms / 1000;
    const text = sec >= 10 ? sec.toFixed(0) : Number(sec.toFixed(1)).toString();
    return `${text} s`;
  }
  const mins = Math.floor(ms / 60000);
  const remSec = Math.round((ms % 60000) / 1000);
  return remSec === 0 ? `${mins} min` : `${mins}m ${remSec}s`;
}

export function formatRuntimeAxisTick(ms: number): string {
  if (ms <= 0) return "0";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) {
    const sec = ms / 1000;
    const text = Number.isInteger(sec) ? String(sec) : Number(sec.toFixed(1)).toString();
    return `${text} s`;
  }
  const min = ms / 60000;
  const text = Number.isInteger(min) ? String(min) : Number(min.toFixed(1)).toString();
  return `${text} min`;
}

export function niceRuntimeTicks(maxMs: number, targetCount = 5): AxisTicksResult {
  const safeMax = Number.isFinite(maxMs) && maxMs > 0 ? maxMs : 100;
  const desired = Math.max(4, Math.min(6, targetCount));
  const rawStep = safeMax / Math.max(1, desired - 1);

  let step = RUNTIME_NICE_STEPS_MS[RUNTIME_NICE_STEPS_MS.length - 1]!;
  for (const candidate of RUNTIME_NICE_STEPS_MS) {
    if (candidate >= rawStep) {
      step = candidate;
      break;
    }
  }
  if (rawStep > step) {
    step = Math.ceil(rawStep / 60000) * 60000;
  }

  let domainMax = Math.ceil(safeMax / step) * step;
  if (domainMax < safeMax) domainMax += step;
  if (domainMax === 0) domainMax = step;

  const raw: AxisTick[] = [];
  for (let v = 0; v <= domainMax + 1e-6; v += step) {
    raw.push({
      value: Math.round(v),
      label: formatRuntimeAxisTick(v),
    });
  }

  return {
    domainMin: 0,
    domainMax,
    ticks: dedupeAndClampTicks(raw, 6),
  };
}

export function formatCompactCount(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs < 1000) return String(Math.round(n));
  if (abs < 1_000_000) {
    const k = n / 1000;
    const str = Math.abs(k) >= 100 ? k.toFixed(0) : Number(k.toFixed(1)).toString();
    return `${str}k`;
  }
  const m = n / 1_000_000;
  return `${Number(m.toFixed(2)).toString()}M`;
}

export const OPERATOR_ORDER = [
  "Random Removal",
  "Segment Removal",
  "Related Removal",
  "Elite Edge Removal",
  "Greedy Insertion",
  "Two Regret Insertion",
  "Three Regret Insertion",
] as const;

export const OPERATOR_COLOR_VAR: Record<string, string> = {
  "Random Removal": "var(--series-1)",
  "Segment Removal": "var(--series-2)",
  "Related Removal": "var(--series-3)",
  "Elite Edge Removal": "var(--series-4)",
  "Greedy Insertion": "var(--series-5)",
  "Two Regret Insertion": "var(--series-6)",
  "Three Regret Insertion": "var(--series-7)",
};

export const OPERATOR_HEX_LIGHT: Record<string, string> = {
  "Random Removal": "#2563EB",
  "Segment Removal": "#0284C7",
  "Related Removal": "#0D9488",
  "Elite Edge Removal": "#4F46E5",
  "Greedy Insertion": "#7C3AED",
  "Two Regret Insertion": "#9333EA",
  "Three Regret Insertion": "#C026D3",
};

export const OPERATOR_HEX_DARK: Record<string, string> = {
  "Random Removal": "#60A5FA",
  "Segment Removal": "#38BDF8",
  "Related Removal": "#2DD4BF",
  "Elite Edge Removal": "#818CF8",
  "Greedy Insertion": "#A78BFA",
  "Two Regret Insertion": "#C084FC",
  "Three Regret Insertion": "#E879F9",
};

export function getOperatorColorCss(name: string): string {
  return OPERATOR_COLOR_VAR[name] ?? "var(--series-1)";
}

export function resolveOperatorHex(name: string, theme: "light" | "dark"): string {
  const map = theme === "dark" ? OPERATOR_HEX_DARK : OPERATOR_HEX_LIGHT;
  return map[name] ?? (theme === "dark" ? "#60A5FA" : "#2563EB");
}

export interface SmoothedTelemetryPoint {
  elapsedMs: number;
  iter: number;
  destroyWeights: number[];
  repairWeights: number[];
}

export interface SmoothedTelemetryResult {
  points: SmoothedTelemetryPoint[];
  window: number;
  rawCount: number;
}

export function adaptiveSmoothAndBucket(
  samples: TelemetryEvent[],
  maxPoints = 120,
): SmoothedTelemetryResult {
  if (samples.length === 0) {
    return { points: [], window: 5, rawCount: 0 };
  }

  const window = Math.max(5, Math.ceil(samples.length / 40));
  const half = Math.floor(window / 2);

  const smoothed: SmoothedTelemetryPoint[] = samples.map((pt, idx) => {
    const start = Math.max(0, idx - half);
    const end = Math.min(samples.length - 1, idx + half);
    const count = end - start + 1;
    const dLen = pt.destroyWeights.length;
    const rLen = pt.repairWeights.length;
    const dAcc = new Array<number>(dLen).fill(0);
    const rAcc = new Array<number>(rLen).fill(0);
    for (let j = start; j <= end; j++) {
      const s = samples[j]!;
      for (let d = 0; d < dLen; d++) dAcc[d]! += s.destroyWeights[d] ?? 0;
      for (let r = 0; r < rLen; r++) rAcc[r]! += s.repairWeights[r] ?? 0;
    }
    return {
      elapsedMs: pt.elapsedMs,
      iter: pt.iter,
      destroyWeights: dAcc.map((v) => v / count),
      repairWeights: rAcc.map((v) => v / count),
    };
  });

  if (smoothed.length <= maxPoints) {
    return { points: smoothed, window, rawCount: samples.length };
  }

  const buckets: SmoothedTelemetryPoint[] = [];
  buckets.push(smoothed[0]!);
  const interiorTarget = maxPoints - 2;
  const interior = smoothed.slice(1, -1);
  const bucketSize = interior.length / interiorTarget;

  for (let b = 0; b < interiorTarget; b++) {
    const start = Math.floor(b * bucketSize);
    const end = Math.min(interior.length, Math.floor((b + 1) * bucketSize));
    if (start >= end) continue;
    const slice = interior.slice(start, end);
    const dLen = slice[0]!.destroyWeights.length;
    const rLen = slice[0]!.repairWeights.length;
    const dAcc = new Array<number>(dLen).fill(0);
    const rAcc = new Array<number>(rLen).fill(0);
    let msSum = 0;
    let iterSum = 0;
    for (const item of slice) {
      msSum += item.elapsedMs;
      iterSum += item.iter;
      for (let d = 0; d < dLen; d++) dAcc[d]! += item.destroyWeights[d] ?? 0;
      for (let r = 0; r < rLen; r++) rAcc[r]! += item.repairWeights[r] ?? 0;
    }
    const len = slice.length;
    buckets.push({
      elapsedMs: msSum / len,
      iter: Math.round(iterSum / len),
      destroyWeights: dAcc.map((v) => v / len),
      repairWeights: rAcc.map((v) => v / len),
    });
  }

  buckets.push(smoothed[smoothed.length - 1]!);
  return { points: buckets, window, rawCount: samples.length };
}
