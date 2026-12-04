export const DASH = "—";

function isNum(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function fmtInt(value: number | null | undefined): string {
  if (!isNum(value)) return DASH;
  const rounded = Math.round(value);
  const abs = Math.abs(rounded).toLocaleString("en-US");
  return rounded < 0 ? `−${abs}` : abs;
}

export function fmtNum(value: number | null | undefined, digits = 1): string {
  if (!isNum(value)) return DASH;
  const fixed = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const isZero = Number(Math.abs(value).toFixed(digits)) === 0;
  return value < 0 && !isZero ? `−${fixed}` : fixed;
}

export function fmtSigned(value: number | null | undefined, digits = 0): string {
  if (!isNum(value)) return DASH;
  const isZero = Number(Math.abs(value).toFixed(digits)) === 0;
  if (isZero) return digits === 0 ? "0" : (0).toFixed(digits);
  const body =
    digits === 0
      ? Math.abs(Math.round(value)).toLocaleString("en-US")
      : Math.abs(value).toLocaleString("en-US", {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        });
  return value < 0 ? `−${body}` : `+${body}`;
}

export function fmtPct(value: number | null | undefined, digits = 1): string {
  if (!isNum(value)) return DASH;
  return `${fmtNum(value, digits)}%`;
}

export function fmtSignedPct(value: number | null | undefined, digits = 1): string {
  if (!isNum(value)) return DASH;
  return `${fmtSigned(value, digits)}%`;
}

export function fmtGapPct(value: number | null | undefined, neutralBelow = 0.005): string {
  if (!isNum(value)) return DASH;
  if (Math.abs(value) < neutralBelow) return "0.0%";
  return fmtSignedPct(value, Math.abs(value) < 1 ? 2 : 1);
}

export function fmtReferenceComparison(
  cost: number,
  refValue: number | null,
  refLabel: "Baseline" | "BKS",
  deltaPct: number | null,
): string | null {
  if (refValue === null || deltaPct === null) return null;
  if (cost === refValue || Math.abs(deltaPct) < 0.005) {
    return `Matches ${refLabel} (${fmtInt(refValue)})`;
  }
  return `${fmtGapPct(deltaPct)} vs ${refLabel} (${fmtInt(refValue)})`;
}

export function fmtDurationMs(value: number | null | undefined): string {
  if (!isNum(value)) return DASH;
  if (value < 1) return `${value.toFixed(2)} ms`;
  if (value < 1000) return `${value.toFixed(value < 10 ? 1 : 0)} ms`;
  return `${(value / 1000).toFixed(value < 10_000 ? 2 : 1)} s`;
}

export function fmtText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return DASH;
  const text = String(value).trim();
  return text.length > 0 ? text : DASH;
}
