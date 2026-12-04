import type React from "react";
import type {
  HeadroomBucket,
  OperatorAttribution,
  ReportModel,
  WindowFit,
} from "@/lib/report/reportAnalytics";

/**
 * Print/paper design tokens scoped to `.report-root`.
 * Status colors are strictly reserved for constraint/SLA status.
 * Time-utilization uses neutral categorical colors + diagonal hatch so it never reads as status.
 */
export const REPORT_CSS_VARS: Record<string, string> = {
  "--rpt-paper": "#FFFFFF",
  "--rpt-subtle": "#F8FAFC",
  "--rpt-track": "#F1F5F9",
  "--rpt-ink": "#0F172A",
  "--rpt-ink-body": "#1E293B",
  "--rpt-ink-muted": "#475569",
  "--rpt-label": "#64748B",
  "--rpt-hairline": "#E2E8F0",
  "--rpt-border-strong": "#CBD5E1",

  // Status tokens ONLY for status (paired with ✓ / ▲ / ✕ shapes + stroke/hatch differences)
  "--rpt-status-healthy": "#059669",
  "--rpt-status-healthy-ink": "#047857",
  "--rpt-status-healthy-bg": "#ECFDF5",
  "--rpt-status-healthy-border": "#A7F3D0",

  "--rpt-status-moderate": "#10B981",
  "--rpt-status-moderate-bg": "#ECFDF5",

  "--rpt-status-tight": "#D97706",
  "--rpt-status-tight-ink": "#B45309",
  "--rpt-status-tight-bg": "#FFFBEB",
  "--rpt-status-tight-border": "#FDE68A",

  "--rpt-status-critical": "#EA580C",
  "--rpt-status-critical-ink": "#C2410C",
  "--rpt-status-critical-bg": "#FFF7ED",
  "--rpt-status-critical-border": "#FED7AA",

  "--rpt-status-violated": "#E11D48",
  "--rpt-status-violated-ink": "#BE123C",
  "--rpt-status-violated-bg": "#FFF1F2",
  "--rpt-status-violated-border": "#FECDD3",

  "--rpt-status-info": "#2563EB",
  "--rpt-status-info-ink": "#1D4ED8",
  "--rpt-status-info-bg": "#EFF6FF",
  "--rpt-status-info-border": "#BFDBFE",

  // Neutral categorical colors for Time Utilization (Driving / Service / Waiting)
  "--rpt-util-driving": "#6366F1",
  "--rpt-util-service": "#38BDF8",
  "--rpt-util-waiting": "#CBD5E1",
  "--rpt-util-waiting-stroke": "#94A3B8",

  // Decorative route progression gradient (the ONLY gradient in the report)
  "--rpt-route-start": "#14B8A6",
  "--rpt-route-end": "#6366F1",
};

export const REPORT_STYLE_OBJECT = REPORT_CSS_VARS as unknown as React.CSSProperties;

/** A4 geometry constants in millimeters and CSS pixels (96 DPI: 1mm = 3.7795275591px) */
export const MM_TO_PX = 96 / 25.4;
export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const PAGE_PAD_Y_MM = 10;
export const PAGE_PAD_X_MM = 12;
export const PAGE_HEADER_HEIGHT_MM = 8;
export const PAGE_FOOTER_HEIGHT_MM = 7;
export const BLOCK_GAP_MM = 3.5;
export const MIN_ROUTE_MAP_HEIGHT_MM = 90;

export const PAGE_USABLE_WIDTH_MM = A4_WIDTH_MM - PAGE_PAD_X_MM * 2; // 186mm
export const PAGE_USABLE_HEIGHT_MM =
  A4_HEIGHT_MM - PAGE_PAD_Y_MM * 2 - PAGE_HEADER_HEIGHT_MM - PAGE_FOOTER_HEIGHT_MM; // 262mm

export type ReportHeroVisualMode = "auto" | "timeline" | "map";

export interface ReportSectionFlags {
  executiveSummary: boolean;
  routeAndConvergence: boolean;
  headroomAndDiagnostics: boolean;
  sequenceAndProfile?: boolean;
  auditAndDiagnostics: boolean;
  solverAnalytics?: boolean;
  appendixSchedule: boolean;
  heroVisual?: ReportHeroVisualMode;
}

export function getDefaultReportSections(_n?: number): ReportSectionFlags {
  return {
    executiveSummary: true,
    routeAndConvergence: true,
    headroomAndDiagnostics: true,
    sequenceAndProfile: false,
    auditAndDiagnostics: true,
    solverAnalytics: true,
    appendixSchedule: false,
    heroVisual: "auto",
  };
}

export function resolveHeroVisualMode(
  model: ReportModel,
  requested: ReportHeroVisualMode = "auto",
): "timeline" | "map" {
  if (requested === "timeline") return "timeline";
  if (requested === "map") return model.map.hasCoords ? "map" : "timeline";
  const hasNativeCoords =
    (model.profile.coordinateSource === "explicit" || model.profile.coordinateSource === "geo") &&
    model.map.hasCoords;
  return hasNativeCoords && model.header.n <= 200 ? "map" : "timeline";
}

export type ReportBlockId =
  | "executive-overview"
  | "route-and-convergence"
  | "violations-callout"
  | "headroom-and-cascade"
  | "bottleneck-tables"
  | "problem-and-profile"
  | "solution-sequence"
  | "audit-and-diagnostics"
  | "solver-analytics";

export interface ReportBlockSpec {
  id: ReportBlockId;
  stretchy?: boolean;
  minHeightPx?: number;
  fallbackHeightPx: number;
}

export interface PlannedAppendixSlice {
  startIndex: number;
  endIndex: number;
  isLastSlice: boolean;
}

export interface PlannedPage {
  pageNumber: number;
  totalPages: number;
  kind: "body" | "appendix";
  blocks: Array<{
    id: ReportBlockId;
    allocatedHeightPx?: number;
  }>;
  appendixSlice?: PlannedAppendixSlice;
  usedHeightPx: number;
  usableHeightPx: number;
  overflowPx: number;
}

export interface ReportRouteSvgProps {
  model: ReportModel;
  heightPx?: number;
  className?: string;
}

export interface ReportTimelineProfileSvgProps {
  model: ReportModel;
  heightPx?: number;
  className?: string;
}

export interface ReportWeightEvolutionSvgProps {
  model: ReportModel;
  heightPx?: number;
  className?: string;
}

export interface ReportConvergenceSvgProps {
  model: ReportModel;
  heightPx?: number;
  className?: string;
}

export interface ReportHeadroomHistogramSvgProps {
  buckets: HeadroomBucket[];
  totalStops: number;
  className?: string;
}

export interface WindowFitBarProps {
  fit: WindowFit;
  className?: string;
}

export interface OperatorAttributionMiniBarProps {
  operator: OperatorAttribution;
  maxSaved: number;
}

export interface WaitShareMiniBarProps {
  pct: number;
}

export function hasConvergenceCurve(model: ReportModel): boolean {
  return model.convergence.points.length >= 2;
}
