import type { LoadedInstance } from "../store/workbench-store";

export type UiMode = "simple" | "advanced";

export function isGeneratedSuite(suite?: string | null): boolean {
  if (!suite) return true;
  const s = suite.toLowerCase();
  return s === "generated" || s.startsWith("generated_") || s === "custom";
}

export function getReferenceLabel(
  instanceOrSuite?: Pick<LoadedInstance, "presetRef"> | string | null,
): "Baseline" | "BKS" {
  const suite =
    typeof instanceOrSuite === "string"
      ? instanceOrSuite
      : (instanceOrSuite?.presetRef?.suite ?? null);
  return isGeneratedSuite(suite) ? "Baseline" : "BKS";
}

export function getReferenceTooltip(
  instanceOrSuite?: Pick<LoadedInstance, "presetRef"> | string | null,
): string {
  return getReferenceLabel(instanceOrSuite) === "Baseline"
    ? "Reference solution from our solver (internal baseline)"
    : "Published Best Known Solution (BKS) from TSPTW literature";
}

export interface ReferenceGapDisplay {
  label: "Baseline" | "BKS";
  gapPct: number;
  shortText: string;
  fullText: string;
  tone: "better" | "match" | "worse";
}

export function formatReferenceGap(
  cost: number | null | undefined,
  refCost: number | null | undefined,
  instanceOrSuite?: Pick<LoadedInstance, "presetRef"> | string | null,
): ReferenceGapDisplay | null {
  if (
    cost === null ||
    cost === undefined ||
    refCost === null ||
    refCost === undefined ||
    !Number.isFinite(cost) ||
    !Number.isFinite(refCost) ||
    refCost <= 0
  ) {
    return null;
  }

  const label = getReferenceLabel(instanceOrSuite);
  const gapPct = ((cost - refCost) / refCost) * 100;

  if (Math.abs(gapPct) < 0.005) {
    return {
      label,
      gapPct: 0,
      shortText: `= ${label}`,
      fullText: `Matches ${label}`,
      tone: "match",
    };
  }

  const absText = Math.abs(gapPct) < 0.05 ? Math.abs(gapPct).toFixed(2) : Math.abs(gapPct).toFixed(1);
  if (gapPct < 0) {
    return {
      label,
      gapPct,
      shortText: `−${absText}% vs ${label}`,
      fullText: `−${absText}% vs ${label}`,
      tone: "better",
    };
  }

  return {
    label,
    gapPct,
    shortText: `+${absText}% vs ${label}`,
    fullText: `+${absText}% vs ${label}`,
    tone: "worse",
  };
}

export interface TerminologyMap {
  slack: string;
  earliest: string;
  latest: string;
  service: string;
  waiting: string;
  benchmarksNav: string;
  historyNav: string;
  leaderboardTab: string;
  benchmarksHeading: string;
}

export function getTerminology(uiMode: UiMode): TerminologyMap {
  if (uiMode === "advanced") {
    return {
      slack: "Slack",
      earliest: "Earliest",
      latest: "Latest",
      service: "Service",
      waiting: "Waiting",
      benchmarksNav: "Benchmarks",
      historyNav: "History",
      leaderboardTab: "120s Benchmark Leaderboard (ALNS v2 vs SOTA)",
      benchmarksHeading: "Featured Scenarios & BKS Benchmarks",
    };
  }
  return {
    slack: "Time buffer",
    earliest: "Opens",
    latest: "Closes",
    service: "Service time",
    waiting: "Wait time",
    benchmarksNav: "Sample Data",
    historyNav: "Runs",
    leaderboardTab: "Benchmark Leaderboard",
    benchmarksHeading: "Sample Data & Templates",
  };
}
