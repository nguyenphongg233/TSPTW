"use client";

// TODO(server-render): Presentational component taking only ReportModel + ReportSectionFlags so future Playwright SSR PDF rendering requires no refactor.

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NO_TIME_WINDOW_INF } from "@tsptw/shared";
import type {
  AuditStatus,
  ReportModel,
  ScheduleRow,
} from "@/lib/report/reportAnalytics";
import {
  formatClockTime,
  formatDistanceKm,
  formatDurationCompact,
  formatSignedDurationCompact,
} from "@/lib/geo-time";
import {
  fmtDurationMs,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtReferenceComparison,
  fmtSigned,
  fmtSignedPct,
} from "@/lib/report/reportFormat";
import { getEnabledReportBlocks, packReportPages } from "@/lib/report/reportPlanner";
import {
  BLOCK_GAP_MM,
  hasConvergenceCurve,
  MIN_ROUTE_MAP_HEIGHT_MM,
  MM_TO_PX,
  PAGE_USABLE_HEIGHT_MM,
  REPORT_STYLE_OBJECT,
  getDefaultReportSections,
  resolveHeroVisualMode,
  type PlannedAppendixSlice,
  type PlannedPage,
  type ReportBlockId,
  type ReportBlockSpec,
  type ReportSectionFlags,
} from "./reportTokens";
import { ReportRouteSvg } from "./ReportRouteSvg";
import { ReportTimelineProfileSvg } from "./ReportTimelineProfileSvg";
import { ReportConvergenceSvg } from "./ReportConvergenceSvg";
import { ReportHeadroomHistogramSvg } from "./ReportHeadroomHistogramSvg";
import { ReportWeightEvolutionSvg } from "./ReportWeightEvolutionSvg";
import { WindowFitBar } from "./WindowFitBar";
import { OperatorAttributionMiniBar, WaitShareMiniBar } from "./ReportMiniBars";

export interface SolutionReportViewProps {
  model: ReportModel;
  sections?: ReportSectionFlags;
  className?: string;
}

interface MeasuredLayout {
  heights: Partial<Record<ReportBlockId, number>>;
  routeNonMapOverheadPx: number;
  appendixHeaderPx?: number;
  appendixRowPx?: number;
  appendixTotalsPx?: number;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const REPORT_FONT_FAMILY =
  "var(--font-inter), system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
const CODE_FONT_FAMILY =
  "var(--font-jetbrains-mono), ui-monospace, SFMono-Regular, Menlo, monospace";

const TABULAR_STYLE: React.CSSProperties = {
  fontVariantNumeric: "tabular-nums",
  fontFeatureSettings: '"tnum", "cv11"',
};

const KICKER_STYLE: React.CSSProperties = {
  fontSize: "10px",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: "var(--rpt-label)",
  lineHeight: 1.2,
};

const CONVERGENCE_HEIGHT_PX = 142;
const ROUTE_CONVERGENCE_GAP_PX = 8;

function getFallbackRouteOverheadPx(model: ReportModel): number {
  const headerPx = 18;
  if (!hasConvergenceCurve(model)) return headerPx;
  return headerPx + ROUTE_CONVERGENCE_GAP_PX + CONVERGENCE_HEIGHT_PX;
}

const COMPACT_FLAG_LABELS: Record<string, string> = {
  "Local search (VND)": "VND",
  "Adaptive operator weights": "Adaptive Weights",
  "Elite pool": "Elite Pool",
  "TW partition crossover": "TW Crossover",
};

function formatActiveFlagLabel(label: string): string {
  return COMPACT_FLAG_LABELS[label] ?? label;
}

function severityStatusTokens(severity: ScheduleRow["severity"]): {
  glyph: string;
  label: string;
  ink: string;
} {
  if (severity === "violated") {
    return {
      glyph: "✕",
      label: "Violated",
      ink: "var(--rpt-status-violated-ink)",
    };
  }
  if (severity === "tight") {
    return {
      glyph: "▲",
      label: "Tight",
      ink: "var(--rpt-status-tight-ink)",
    };
  }
  return {
    glyph: "✓",
    label: "Feasible",
    ink: "var(--rpt-status-healthy-ink)",
  };
}

function auditGlyphTokens(status: AuditStatus): {
  glyph: string;
  ink: string;
} {
  if (status === "fail") {
    return {
      glyph: "✕",
      ink: "var(--rpt-status-violated-ink)",
    };
  }
  if (status === "partial") {
    return {
      glyph: "▲",
      ink: "var(--rpt-status-tight-ink)",
    };
  }
  return {
    glyph: "✓",
    ink: "var(--rpt-status-healthy-ink)",
  };
}

function formatTripleStat(
  stat: { min: number; median: number; max: number } | null,
  geo?: ReportModel["geo"],
): string | null {
  if (!stat) return null;
  if (stat.max >= NO_TIME_WINDOW_INF) {
    return "∞ (Pure TSP)";
  }
  if (geo) {
    return `${formatDurationCompact(stat.min)} / ${formatDurationCompact(Math.round(stat.median))} / ${formatDurationCompact(stat.max)}`;
  }
  const medDigits = Number.isInteger(stat.median) ? 0 : 1;
  return `${fmtInt(stat.min)} / ${fmtNum(stat.median, medDigits)} / ${fmtInt(stat.max)}`;
}

function fmtRptClock(val: number, geo: ReportModel["geo"]): string {
  if (val >= NO_TIME_WINDOW_INF) return "∞";
  return geo ? formatClockTime(val, geo.startTimeSec) : fmtInt(val);
}

function fmtRptDur(val: number, geo: ReportModel["geo"]): string {
  if (val >= NO_TIME_WINDOW_INF) return "∞";
  return geo ? formatDurationCompact(val) : fmtInt(val);
}

function fmtRptSignedDur(val: number | null, geo: ReportModel["geo"]): string {
  if (val === null) return "—";
  if (val >= NO_TIME_WINDOW_INF / 2) return "∞";
  return geo ? formatSignedDurationCompact(val) : fmtSigned(val);
}

function fmtStopName(
  stopId: number,
  geo: ReportModel["geo"] | null | undefined,
  maxLen?: number,
): string {
  if (stopId === 0) {
    const depotName = geo?.stopNames?.[0]?.trim();
    if (!depotName) return "Depot";
    return maxLen && depotName.length > maxLen ? `${depotName.slice(0, maxLen - 1)}…` : depotName;
  }
  const named = geo?.stopNames?.[stopId]?.trim();
  if (named && named.length > 0) {
    return maxLen && named.length > maxLen ? `${named.slice(0, maxLen - 1)}…` : named;
  }
  return `#${stopId}`;
}

function isSameMeasuredLayout(a: MeasuredLayout | null, b: MeasuredLayout): boolean {
  if (!a) return false;
  if (Math.abs(a.routeNonMapOverheadPx - b.routeNonMapOverheadPx) >= 1) return false;
  if ((a.appendixHeaderPx ?? 0) !== (b.appendixHeaderPx ?? 0)) return false;
  if ((a.appendixRowPx ?? 0) !== (b.appendixRowPx ?? 0)) return false;
  if ((a.appendixTotalsPx ?? 0) !== (b.appendixTotalsPx ?? 0)) return false;
  const keysA = Object.keys(a.heights) as ReportBlockId[];
  const keysB = Object.keys(b.heights) as ReportBlockId[];
  if (keysA.length !== keysB.length) return false;
  for (const key of keysB) {
    const va = a.heights[key];
    const vb = b.heights[key];
    if (va === undefined || vb === undefined || Math.abs(va - vb) >= 1) return false;
  }
  return true;
}

function ExecutiveOverviewBlock({
  model,
  isMeasurer,
}: {
  model: ReportModel;
  isMeasurer?: boolean;
}) {
  const { header, kpis, quality, time, economics, terms, geo } = model;
  const p = header.provenance;

  const patternId = isMeasurer ? "rpt-wait-hatch-measurer" : "rpt-wait-hatch";
  const clipId = isMeasurer ? "rpt-util-clip-measurer" : "rpt-util-clip";

  const subtitleParts = [
    `N = ${fmtInt(header.n)}`,
    header.routeModeLabel,
    geo ? (geo.distanceMetric === "osrm" ? "OSRM Street" : "Haversine") : null,
    header.tightness && header.tightness.trim().length > 0 ? header.tightness.trim() : null,
    header.solutionKind === "snapshot" ? `Snapshot #${header.snapshotSeq}` : null,
  ].filter((part): part is string => Boolean(part));

  const provenanceParts = [
    p.runId ? `Run ${p.runId}` : null,
    p.solver && p.solver.trim().length > 0 ? p.solver.trim() : null,
    p.seed !== null ? `Seed ${p.seed}` : null,
    p.createdAt ?? model.generatedAt,
  ].filter((part): part is string => Boolean(part && part.trim().length > 0));

  const refComparison = header.feasible
    ? fmtReferenceComparison(
        kpis.travelCost,
        quality.referenceValue,
        quality.referenceLabel,
        quality.deltaVsReferencePct,
      )
    : null;

  const travelSubParts: string[] = [];
  if (geo && geo.totalDistanceMeters !== null) {
    travelSubParts.push(`${formatDistanceKm(geo.totalDistanceMeters)} street`);
  }
  if (refComparison) travelSubParts.push(refComparison);
  if (header.feasible && quality.improvementOverFirstFeasiblePct !== null) {
    travelSubParts.push(`${fmtSignedPct(quality.improvementOverFirstFeasiblePct, 1)} vs init`);
  }
  const travelSubline = travelSubParts.join(" · ");

  const slaPct =
    ((header.n - kpis.violatedCount) / Math.max(1, header.n)) * 100;
  const slaValue = fmtPct(slaPct, kpis.violatedCount === 0 ? 0 : 1);
  const slaSubline = `Min ${terms.buffer.toLowerCase()}: ${fmtRptSignedDur(
    kpis.minBuffer,
    geo,
  )} · ${fmtInt(kpis.tightCount)} tight · ${fmtInt(kpis.violatedCount)} violated`;

  const runtimeHeadline = fmtDurationMs(kpis.runtimeMs ?? kpis.timeToBestMs);
  const runtimeSubParts: string[] = [];
  if (kpis.timeToBestMs !== null) {
    runtimeSubParts.push(`TTB ${fmtDurationMs(kpis.timeToBestMs)}`);
  }
  const iterVal = kpis.iterations ?? kpis.iterationAtSolution;
  if (iterVal !== null && iterVal !== undefined) {
    runtimeSubParts.push(`${fmtInt(iterVal)} iters`);
  }
  const runtimeSubline = runtimeSubParts.join(" · ");

  const barDenom = Math.max(1, time.display.total > 0 ? time.display.total : time.makespan);
  const drvWidthPct = time.display.total > 0 ? (time.display.driving / barDenom) * 100 : 0;
  const svcWidthPct = time.display.total > 0 ? (time.display.service / barDenom) * 100 : 0;
  const waitWidthPct =
    time.display.total > 0 ? Math.max(0, 100 - drvWidthPct - svcWidthPct) : 0;

  const pctDenom = Math.max(1, time.makespan > 0 ? time.makespan : time.display.total);
  const drvPct = (time.display.driving / pctDenom) * 100;
  const svcPct = (time.display.service / pctDenom) * 100;
  const waitPct = (time.display.waiting / pctDenom) * 100;

  const leg = economics.longestLeg;
  const longestLegText = leg
    ? `${fmtRptDur(leg.travel, geo)} (${
        leg.fromStopId === 0 ? "Depot" : fmtStopName(leg.fromStopId, geo, 18)
      } → ${leg.isReturnLeg ? "Depot" : fmtStopName(leg.toStopId, geo, 18)})`
    : "0";

  const pw = economics.peakWaitStop;
  const peakWaitText = pw
    ? `${fmtRptDur(pw.waitTime, geo)} (${fmtStopName(pw.stopId, geo, 20)}, Seq ${pw.seq})`
    : "0";

  const kpiColumns: Array<{
    kicker: string;
    value: string;
    valueColor?: string;
    subline: string;
  }> = [
    {
      kicker: geo ? "Travel Time" : "Travel Cost",
      value: fmtRptDur(kpis.travelCost, geo),
      subline: travelSubline,
    },
    {
      kicker: "Makespan",
      value: fmtRptClock(kpis.completionTime, geo),
      subline: geo
        ? `${fmtRptDur(Math.round(kpis.avgCostPerStop), geo)} avg / stop`
        : `${fmtNum(kpis.avgCostPerStop, 1)} avg cost / stop`,
    },
    {
      kicker: "On-Time SLA",
      value: slaValue,
      valueColor:
        kpis.violatedCount > 0 ? "var(--rpt-status-violated-ink)" : "var(--rpt-ink)",
      subline: slaSubline,
    },
    {
      kicker: "Runtime",
      value: runtimeHeadline,
      subline: runtimeSubline,
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {/* 1. Editorial Masthead (no boxes, no pill badges) */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "14px",
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 auto" }}>
          <div style={KICKER_STYLE}>TSPTW STUDIO · SOLUTION REPORT</div>
          <div
            style={{
              fontSize: "20px",
              fontWeight: 700,
              color: "var(--rpt-ink)",
              letterSpacing: "-0.02em",
              lineHeight: 1.15,
              marginTop: "2px",
              wordBreak: "break-word",
            }}
          >
            {header.instanceName}
          </div>
          <div
            style={{
              ...TABULAR_STYLE,
              fontSize: "10.5px",
              color: "var(--rpt-ink-muted)",
              lineHeight: 1.3,
              marginTop: "3px",
            }}
          >
            {subtitleParts.join(" · ")}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: "4px",
            flexShrink: 0,
            paddingTop: "1px",
          }}
        >
          <span
            style={{
              fontSize: "10px",
              fontWeight: 700,
              letterSpacing: "0.06em",
              lineHeight: 1.2,
              padding: "2px 7px",
              borderRadius: "3px",
              backgroundColor: header.feasible
                ? "var(--rpt-status-healthy-bg)"
                : "var(--rpt-status-violated-bg)",
              border: header.feasible
                ? "1px solid var(--rpt-status-healthy-border)"
                : "1px solid var(--rpt-status-violated-border)",
              color: header.feasible
                ? "var(--rpt-status-healthy-ink)"
                : "var(--rpt-status-violated-ink)",
            }}
          >
            {header.feasible ? "FEASIBLE" : "INFEASIBLE"}
          </span>

          <div
            style={{
              fontSize: "10px",
              color: "var(--rpt-label)",
              lineHeight: 1.2,
              textAlign: "right",
            }}
          >
            {header.terminationStatus === "CANCELLED"
              ? "Cancelled"
              : header.terminationStatus === "FEASIBLE_TIMEOUT"
                ? "Time limit reached · Optimality not proven"
                : header.terminationStatus === "INFEASIBLE"
                  ? "Constraint violations detected"
                  : "Optimality not proven"}
          </div>

          {provenanceParts.length > 0 && (
            <div
              className="font-code"
              style={{
                ...TABULAR_STYLE,
                fontFamily: CODE_FONT_FAMILY,
                fontSize: "10px",
                lineHeight: 1.25,
                color: "var(--rpt-label)",
                textAlign: "right",
              }}
            >
              {provenanceParts.join(" · ")}
            </div>
          )}
        </div>
      </div>

      {/* 2. Flat 4-Column KPI Band (hairline rules, aligned 20px baselines) */}
      <div
        style={{
          borderTop: "1px solid var(--rpt-hairline)",
          borderBottom: "1px solid var(--rpt-hairline)",
          padding: "10px 0",
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
        }}
      >
        {kpiColumns.map((col, idx) => (
          <div
            key={col.kicker}
            style={{
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              gap: "3px",
              borderLeft: idx > 0 ? "1px solid var(--rpt-hairline)" : undefined,
              paddingLeft: idx > 0 ? "11px" : 0,
              paddingRight: idx < 3 ? "9px" : 0,
            }}
          >
            <div style={KICKER_STYLE}>{col.kicker}</div>
            <div
              style={{
                ...TABULAR_STYLE,
                fontSize: "20px",
                fontWeight: 700,
                color: col.valueColor ?? "var(--rpt-ink)",
                lineHeight: 1.15,
                letterSpacing: "-0.015em",
              }}
            >
              {col.value}
            </div>
            {col.subline.length > 0 && (
              <div
                style={{
                  ...TABULAR_STYLE,
                  fontSize: "10px",
                  color: "var(--rpt-label)",
                  lineHeight: 1.25,
                }}
              >
                {col.subline}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* 2b. Initial vs Final Comparison (strict minimization direction) */}
      <div
        style={{
          ...TABULAR_STYLE,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          padding: "5px 9px",
          borderRadius: "4px",
          backgroundColor: "var(--rpt-subtle)",
          border: "1px solid var(--rpt-hairline)",
          fontSize: "10px",
          lineHeight: 1.25,
          color: "var(--rpt-ink-body)",
        }}
      >
        <span style={{ fontWeight: 600, color: "var(--rpt-label)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
          Initial vs Final
        </span>
        {model.comparison.improved ? (
          <span>
            {`Obj: ${fmtRptDur(model.comparison.initial.travelCost, geo)} → ${fmtRptDur(model.comparison.final.travelCost, geo)}`}
            {model.comparison.objectiveImprovementPct !== null
              ? ` (${fmtPct(model.comparison.objectiveImprovementPct, 2)} better)`
              : ""}
            {` · Makespan: ${fmtRptClock(model.comparison.initial.completionTime, geo)} → ${fmtRptClock(model.comparison.final.completionTime, geo)}`}
          </span>
        ) : (
          <span style={{ color: "var(--rpt-ink-muted)" }}>
            No improvement over the initial solution.
          </span>
        )}
      </div>

      {/* 3. Time Utilization & Operational Extremes (unified flat block) */}
      <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
        <svg
          width="100%"
          height="10"
          role="img"
          aria-label="Time utilization stacked bar"
          style={{ display: "block" }}
        >
          <defs>
            <pattern
              id={patternId}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="6" height="6" fill="var(--rpt-util-waiting)" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="6"
                stroke="var(--rpt-util-waiting-stroke)"
                strokeWidth="2"
              />
            </pattern>
            <clipPath id={clipId}>
              <rect x="0" y="0" width="100%" height="10" rx="3" ry="3" />
            </clipPath>
          </defs>
          <rect x="0" y="0" width="100%" height="10" rx="3" ry="3" fill="var(--rpt-track)" />
          <g clipPath={`url(#${clipId})`}>
            {drvWidthPct > 0 && (
              <rect
                x="0%"
                y="0"
                width={`${drvWidthPct}%`}
                height="10"
                fill="var(--rpt-util-driving)"
              />
            )}
            {svcWidthPct > 0 && (
              <rect
                x={`${drvWidthPct}%`}
                y="0"
                width={`${svcWidthPct}%`}
                height="10"
                fill="var(--rpt-util-service)"
              />
            )}
            {waitWidthPct > 0 && (
              <rect
                x={`${drvWidthPct + svcWidthPct}%`}
                y="0"
                width={`${waitWidthPct}%`}
                height="10"
                fill={`url(#${patternId})`}
              />
            )}
          </g>
        </svg>

        <div
          style={{
            ...TABULAR_STYLE,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "6px",
            fontSize: "10.5px",
            color: "var(--rpt-ink-muted)",
            lineHeight: 1.25,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "7px" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <span
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "1.5px",
                  backgroundColor: "var(--rpt-util-driving)",
                  display: "inline-block",
                }}
              />
              {`Driving ${fmtRptDur(time.display.driving, geo)} (${fmtPct(drvPct, 1)})`}
            </span>
            <span style={{ color: "var(--rpt-label)" }}>·</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <span
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "1.5px",
                  backgroundColor: "var(--rpt-util-service)",
                  display: "inline-block",
                }}
              />
              {`Service ${fmtRptDur(time.display.service, geo)} (${fmtPct(svcPct, 1)})`}
            </span>
            <span style={{ color: "var(--rpt-label)" }}>·</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <span
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "1.5px",
                  backgroundColor: "var(--rpt-util-waiting)",
                  border: "1px solid var(--rpt-util-waiting-stroke)",
                  display: "inline-block",
                }}
              />
              {`Waiting ${fmtRptDur(time.display.waiting, geo)} (${fmtPct(waitPct, 1)})`}
            </span>
          </div>

          {time.reconciliation.warning && (
            <span style={{ fontSize: "10px", color: "var(--rpt-label)" }}>
              Reconstructed schedule sum differs slightly from reported totals
            </span>
          )}
        </div>

        <div
          style={{
            ...TABULAR_STYLE,
            borderTop: "1px solid var(--rpt-hairline)",
            paddingTop: "6px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            flexWrap: "wrap",
            gap: "10px",
            fontSize: "10.5px",
            lineHeight: 1.25,
          }}
        >
          <span>
            <span style={{ color: "var(--rpt-label)" }}>Active utilization: </span>
            <strong style={{ fontWeight: 600, color: "var(--rpt-ink)" }}>
              {fmtPct(time.activeUtilizationPct, 1)}
            </strong>
          </span>
          <span>
            <span style={{ color: "var(--rpt-label)" }}>
              {`Avg ${terms.wait.toLowerCase()} / stop: `}
            </span>
            <strong style={{ fontWeight: 600, color: "var(--rpt-ink)" }}>
              {geo ? fmtRptDur(Math.round(economics.avgWaitPerStop), geo) : fmtNum(economics.avgWaitPerStop, 1)}
            </strong>
          </span>
          <span>
            <span style={{ color: "var(--rpt-label)" }}>Longest leg: </span>
            <strong style={{ fontWeight: 600, color: "var(--rpt-ink)" }}>
              {longestLegText}
            </strong>
          </span>
          <span>
            <span style={{ color: "var(--rpt-label)" }}>
              {`Peak ${terms.wait.toLowerCase()}: `}
            </span>
            <strong style={{ fontWeight: 600, color: "var(--rpt-ink)" }}>
              {peakWaitText}
            </strong>
          </span>
        </div>
      </div>
    </div>
  );
}

function RouteAndConvergenceBlock({
  model,
  mapHeightPx,
  activeHero,
}: {
  model: ReportModel;
  mapHeightPx: number;
  activeHero: "timeline" | "map";
}) {
  const showConvergence = hasConvergenceCurve(model);
  const isTimeline = activeHero === "timeline";

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: "5px",
        }}
      >
        <div style={KICKER_STYLE}>
          {isTimeline ? "ROUTE TIMELINE & BUFFER PROFILE" : "ROUTE TOPOLOGY"}
        </div>
        <div
          style={{
            ...TABULAR_STYLE,
            fontSize: "10px",
            color: "var(--rpt-label)",
            lineHeight: 1.25,
          }}
        >
          {isTimeline
            ? `${model.header.routeModeLabel} · Seq 1 → ${fmtInt(model.header.n)}`
            : model.geo
              ? `${model.header.routeModeLabel} · ${fmtInt(model.header.n)} stops · Geographic (${model.geo.distanceMetric === "osrm" ? "OSRM Street" : "Haversine"})`
              : `${model.header.routeModeLabel} · ${fmtInt(model.header.n)} stops`}
        </div>
      </div>

      <div
        data-route-map-slot="true"
        style={{
          height: `${mapHeightPx}px`,
          width: "100%",
          flexShrink: 0,
        }}
      >
        {isTimeline ? (
          <ReportTimelineProfileSvg model={model} heightPx={mapHeightPx} />
        ) : (
          <ReportRouteSvg model={model} heightPx={mapHeightPx} />
        )}
      </div>

      {showConvergence && (
        <div
          style={{
            marginTop: `${ROUTE_CONVERGENCE_GAP_PX}px`,
            height: `${CONVERGENCE_HEIGHT_PX}px`,
            width: "100%",
            flexShrink: 0,
          }}
        >
          <ReportConvergenceSvg model={model} heightPx={CONVERGENCE_HEIGHT_PX} />
        </div>
      )}
    </div>
  );
}

function ViolationsCalloutBlock({ model }: { model: ReportModel }) {
  if (model.header.feasible) return null;

  const topViolations = model.tables.violations.slice(0, 5);
  const depotBreach =
    model.depotReturn && model.depotReturn.severity === "violated"
      ? {
          arrival: model.depotReturn.arrival,
          closes: model.depotReturn.closes,
          lateness: Math.max(0, model.depotReturn.arrival - model.depotReturn.closes),
        }
      : null;

  return (
    <div
      style={{
        borderLeft: "2.5px solid var(--rpt-status-violated)",
        backgroundColor: "var(--rpt-status-violated-bg)",
        padding: "7px 10px",
      }}
    >
      <div
        style={{
          fontSize: "11px",
          fontWeight: 700,
          color: "var(--rpt-status-violated-ink)",
          lineHeight: 1.25,
          marginBottom: "4px",
        }}
      >
        No feasible solution found — constraint violations
      </div>

      <ul
        style={{
          ...TABULAR_STYLE,
          margin: 0,
          paddingLeft: "15px",
          fontSize: "10.5px",
          lineHeight: 1.35,
          color: "var(--rpt-ink-body)",
        }}
      >
        {topViolations.map((v) => (
          <li key={`${v.seq}-${v.stopId}`}>
            {`${fmtStopName(v.stopId, model.geo)} (Seq ${v.seq}): finished ${fmtRptClock(v.finish, model.geo)} vs closes ${fmtRptClock(
              v.closes,
              model.geo,
            )} (+${fmtRptDur(v.lateness, model.geo)} late)`}
          </li>
        ))}
        {depotBreach && (
          <li>
            {`Depot return: arrived ${fmtRptClock(depotBreach.arrival, model.geo)} vs closes ${fmtRptClock(
              depotBreach.closes,
              model.geo,
            )} (+${fmtRptDur(depotBreach.lateness, model.geo)} late)`}
          </li>
        )}
      </ul>

      <div
        style={{
          fontSize: "10px",
          color: "var(--rpt-ink-muted)",
          lineHeight: 1.25,
          marginTop: "4px",
        }}
      >
        Lists violations in the returned schedule; this does not prove the instance is infeasible.
      </div>
    </div>
  );
}

function HeadroomAndCascadeBlock({ model }: { model: ReportModel }) {
  const c = model.cascade;

  let cascadeSentence = "";
  if (c && !c.robust) {
    const breachClause =
      c.triggerItselfViolates && c.downstreamViolations > 0
        ? `breaches its own window and ${c.downstreamViolations} later window${
            c.downstreamViolations === 1 ? "" : "s"
          }`
        : c.triggerItselfViolates
          ? "breaches its own window"
          : `breaches ${c.downstreamViolations} later window${
              c.downstreamViolations === 1 ? "" : "s"
            }`;
    cascadeSentence = `Cascade check: a +${fmtRptDur(c.delta, model.geo)} delay at ${fmtStopName(
      c.triggerStopId,
      model.geo,
    )} (Seq ${c.triggerSeq}, worst case) ${breachClause} (max +${fmtRptDur(c.maxNewLateness, model.geo)} late).`;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: "8px",
        }}
      >
        <div style={KICKER_STYLE}>Time-Window Headroom</div>
        <div
          style={{
            fontSize: "10px",
            color: "var(--rpt-label)",
            lineHeight: 1.25,
          }}
        >
          {`Slack = Latest − Finish · Rel. Slack = Slack / max(1, Latest − Earliest)`}
        </div>
      </div>

      <ReportHeadroomHistogramSvg
        buckets={model.headroom.buckets}
        totalStops={model.header.n}
      />

      {c !== null && (
        <div
          style={{
            ...TABULAR_STYLE,
            borderLeft: c.robust
              ? "2.5px solid var(--rpt-status-healthy)"
              : "2.5px solid var(--rpt-status-tight)",
            backgroundColor: c.robust
              ? "rgba(236, 253, 245, 0.7)"
              : "rgba(255, 251, 235, 0.7)",
            padding: "6px 10px",
            fontSize: "10.5px",
            fontWeight: 500,
            lineHeight: 1.32,
            color: c.robust
              ? "var(--rpt-status-healthy-ink)"
              : "var(--rpt-status-tight-ink)",
          }}
        >
          {c.delta >= NO_TIME_WINDOW_INF / 2 ||
          (model.kpis.minBuffer !== null && model.kpis.minBuffer >= NO_TIME_WINDOW_INF / 2)
            ? "Pure TSP mode active: unbounded time windows (s = 0, e = 0, l = ∞) across all stops."
            : c.robust
              ? `Robust: a +${fmtRptDur(c.delta, model.geo)} delay at any single stop causes no time-window breach.`
              : cascadeSentence}
          <div style={{ fontSize: "9.5px", fontWeight: 400, marginTop: "2px", opacity: 0.9 }}>
            Model: single-stop delay propagated downstream with wait absorption &amp; depot-return check.
          </div>
        </div>
      )}

      {model.robustnessScenarios.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "2px" }}>
          <thead>
            <tr>
              <th
                style={{
                  fontSize: "9.5px",
                  fontWeight: 600,
                  color: "var(--rpt-label)",
                  textAlign: "left",
                  padding: "3px 6px",
                  backgroundColor: "var(--rpt-subtle)",
                  borderTop: "1px solid var(--rpt-hairline)",
                  borderBottom: "1px solid var(--rpt-border-strong)",
                }}
              >
                Delay Scenario
              </th>
              <th
                style={{
                  fontSize: "9.5px",
                  fontWeight: 600,
                  color: "var(--rpt-label)",
                  textAlign: "right",
                  padding: "3px 6px",
                  backgroundColor: "var(--rpt-subtle)",
                  borderTop: "1px solid var(--rpt-hairline)",
                  borderBottom: "1px solid var(--rpt-border-strong)",
                }}
              >
                Feasible Stops
              </th>
              <th
                style={{
                  fontSize: "9.5px",
                  fontWeight: 600,
                  color: "var(--rpt-label)",
                  textAlign: "right",
                  padding: "3px 6px",
                  backgroundColor: "var(--rpt-subtle)",
                  borderTop: "1px solid var(--rpt-hairline)",
                  borderBottom: "1px solid var(--rpt-border-strong)",
                }}
              >
                Violated
              </th>
              <th
                style={{
                  fontSize: "9.5px",
                  fontWeight: 600,
                  color: "var(--rpt-label)",
                  textAlign: "right",
                  padding: "3px 6px",
                  backgroundColor: "var(--rpt-subtle)",
                  borderTop: "1px solid var(--rpt-hairline)",
                  borderBottom: "1px solid var(--rpt-border-strong)",
                }}
              >
                Max Violation
              </th>
              <th
                style={{
                  fontSize: "9.5px",
                  fontWeight: 600,
                  color: "var(--rpt-label)",
                  textAlign: "right",
                  padding: "3px 6px",
                  backgroundColor: "var(--rpt-subtle)",
                  borderTop: "1px solid var(--rpt-hairline)",
                  borderBottom: "1px solid var(--rpt-border-strong)",
                }}
              >
                Route Status
              </th>
            </tr>
          </thead>
          <tbody>
            {model.robustnessScenarios.map((sc) => (
              <tr key={sc.label}>
                <td
                  style={{
                    ...TABULAR_STYLE,
                    fontSize: "10px",
                    fontWeight: 600,
                    color: "var(--rpt-ink)",
                    padding: "2.5px 6px",
                    borderBottom: "1px solid var(--rpt-hairline)",
                  }}
                >
                  {sc.label}
                </td>
                <td
                  style={{
                    ...TABULAR_STYLE,
                    fontSize: "10px",
                    textAlign: "right",
                    color: "var(--rpt-ink-body)",
                    padding: "2.5px 6px",
                    borderBottom: "1px solid var(--rpt-hairline)",
                  }}
                >
                  {fmtInt(sc.feasibleStops)}
                </td>
                <td
                  style={{
                    ...TABULAR_STYLE,
                    fontSize: "10px",
                    textAlign: "right",
                    color: sc.violatedStops > 0 ? "var(--rpt-status-violated-ink)" : "var(--rpt-ink-body)",
                    fontWeight: sc.violatedStops > 0 ? 600 : 400,
                    padding: "2.5px 6px",
                    borderBottom: "1px solid var(--rpt-hairline)",
                  }}
                >
                  {fmtInt(sc.violatedStops)}
                </td>
                <td
                  style={{
                    ...TABULAR_STYLE,
                    fontSize: "10px",
                    textAlign: "right",
                    color: sc.maxViolation > 0 ? "var(--rpt-status-violated-ink)" : "var(--rpt-label)",
                    padding: "2.5px 6px",
                    borderBottom: "1px solid var(--rpt-hairline)",
                  }}
                >
                  {sc.maxViolation > 0 ? fmtRptDur(sc.maxViolation, model.geo) : "0"}
                </td>
                <td
                  style={{
                    fontSize: "10px",
                    textAlign: "right",
                    fontWeight: 600,
                    color: sc.routeFeasible ? "var(--rpt-status-healthy-ink)" : "var(--rpt-status-violated-ink)",
                    padding: "2.5px 6px",
                    borderBottom: "1px solid var(--rpt-hairline)",
                  }}
                >
                  {sc.routeFeasible ? "Feasible" : sc.returnDeadlineBreached ? "Return late" : "Violated"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function BottleneckTablesBlock({ model }: { model: ReportModel }) {
  const { terms, tables } = model;

  const thStyle: React.CSSProperties = {
    fontSize: "10px",
    fontWeight: 600,
    color: "var(--rpt-label)",
    padding: "4px 4px",
    backgroundColor: "var(--rpt-subtle)",
    borderTop: "1px solid var(--rpt-hairline)",
    borderBottom: "1px solid var(--rpt-border-strong)",
    whiteSpace: "nowrap",
    lineHeight: 1.2,
  };

  const tdStyle: React.CSSProperties = {
    ...TABULAR_STYLE,
    fontSize: "10.5px",
    color: "var(--rpt-ink-body)",
    padding: "3.5px 4px",
    borderBottom: "1px solid var(--rpt-hairline)",
    whiteSpace: "nowrap",
    lineHeight: 1.25,
    verticalAlign: "middle",
  };

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: "14px",
        alignItems: "start",
      }}
    >
      {/* Left — Tightest stops */}
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            marginBottom: "5px",
          }}
        >
          <span style={KICKER_STYLE}>Tightest Stops</span>
          <span style={{ fontSize: "10px", color: "var(--rpt-label)" }}>
            {`Top ${Math.min(8, tables.tightest.length)}`}
          </span>
        </div>

        {tables.tightest.length === 0 ? (
          <div
            style={{
              fontSize: "10.5px",
              color: "var(--rpt-label)",
              padding: "12px 0",
              borderTop: "1px solid var(--rpt-hairline)",
            }}
          >
            No customer stops in schedule
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "right", width: "9%" }}>Seq</th>
                <th style={{ ...thStyle, textAlign: "left", width: "22%" }}>Stop</th>
                <th style={{ ...thStyle, textAlign: "right", width: "20%" }}>Window</th>
                <th style={{ ...thStyle, textAlign: "right", width: "16%", paddingRight: "8px" }}>Finish</th>
                <th style={{ ...thStyle, textAlign: "left", width: "14%" }}>Fit</th>
                <th style={{ ...thStyle, textAlign: "right", width: "19%" }}>{terms.buffer}</th>
              </tr>
            </thead>
            <tbody>
              {tables.tightest.slice(0, 8).map((row) => {
                const sev = severityStatusTokens(row.status);
                const stopText = fmtStopName(row.stopId, model.geo);
                const isInf = row.closes >= NO_TIME_WINDOW_INF;
                return (
                  <tr key={`${row.seq}-${row.stopId}`}>
                    <td style={{ ...tdStyle, textAlign: "right", color: "var(--rpt-label)" }}>
                      {fmtInt(row.seq)}
                    </td>
                    <td
                      title={stopText}
                      style={{
                        ...tdStyle,
                        textAlign: "left",
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {stopText}
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        textAlign: "right",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {`${fmtRptClock(row.opens, model.geo)}–${fmtRptClock(row.closes, model.geo)}`}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right", paddingRight: "8px" }}>
                      {fmtRptClock(row.finish, model.geo)}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "left", overflow: "hidden" }}>
                      <WindowFitBar fit={row.fit} />
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        textAlign: "right",
                        fontWeight: 600,
                        color: sev.ink,
                      }}
                    >
                      {isInf ? "∞" : fmtRptSignedDur(row.buffer, model.geo)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Right — Longest waits */}
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            marginBottom: "5px",
          }}
        >
          <span style={KICKER_STYLE}>Longest Waits</span>
          <span style={{ fontSize: "10px", color: "var(--rpt-label)" }}>
            {tables.zeroWait
              ? "0 stops"
              : `${tables.waitsApproximate ? "Approx. · " : ""}Top ${Math.min(
                  8,
                  tables.longestWaits.length,
                )}`}
          </span>
        </div>

        {tables.zeroWait ? (
          <div
            style={{
              borderTop: "1px solid var(--rpt-hairline)",
              borderBottom: "1px solid var(--rpt-hairline)",
              padding: "14px 4px",
              fontSize: "10.5px",
              color: "var(--rpt-label)",
            }}
          >
            Zero waiting across the entire route
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "right", width: "9%" }}>Seq</th>
                <th style={{ ...thStyle, textAlign: "left", width: "26%" }}>Stop</th>
                <th style={{ ...thStyle, textAlign: "right", width: "16%" }}>Arrival</th>
                <th style={{ ...thStyle, textAlign: "right", width: "16%" }}>{terms.opens}</th>
                <th style={{ ...thStyle, textAlign: "right", width: "14%" }}>{terms.wait}</th>
                <th style={{ ...thStyle, textAlign: "right", width: "19%" }}>% Wait</th>
              </tr>
            </thead>
            <tbody>
              {tables.longestWaits.slice(0, 8).map((row) => {
                const stopText = fmtStopName(row.stopId, model.geo);
                return (
                  <tr key={`${row.seq}-${row.stopId}`}>
                    <td style={{ ...tdStyle, textAlign: "right", color: "var(--rpt-label)" }}>
                      {fmtInt(row.seq)}
                    </td>
                    <td
                      title={stopText}
                      style={{
                        ...tdStyle,
                        textAlign: "left",
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {stopText}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>{fmtRptClock(row.arrival, model.geo)}</td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>{fmtRptClock(row.opens, model.geo)}</td>
                    <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600 }}>
                      {fmtRptDur(row.wait, model.geo)}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      <WaitShareMiniBar pct={row.pctOfTotalWait} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function AuditAndDiagnosticsBlock({ model }: { model: ReportModel }) {
  const { audit, solver, profile, sequence, operators, geo } = model;
  const showOperatorAttribution = operators.length > 0;
  const topOperators = showOperatorAttribution ? operators.slice(0, 3) : [];
  const maxSaved =
    topOperators.length > 0
      ? Math.max(1, ...topOperators.map((op) => op.totalSaved))
      : 1;

  const windowWidthText = formatTripleStat(profile.windowWidth, geo);
  const serviceText = formatTripleStat(profile.service, geo);

  const specRows: Array<{ label: string; value: string }> = [
    solver.solver && solver.solver.trim().length > 0
      ? { label: "Solver", value: solver.solver.trim() }
      : null,
    solver.timeLimitSec !== null
      ? { label: "Time Limit", value: `${solver.timeLimitSec}s` }
      : null,
    solver.seed !== null ? { label: "Seed", value: String(solver.seed) } : null,
    solver.iterations !== null
      ? { label: "Iterations", value: fmtInt(solver.iterations) }
      : null,
    geo
      ? {
          label: "Routing",
          value: geo.distanceMetric === "osrm" ? "Street (OSRM)" : `Haversine (${geo.speedKmh} km/h)`,
        }
      : null,
    geo ? { label: "Shift Start", value: formatClockTime(0, geo.startTimeSec) } : null,
    windowWidthText ? { label: "Window Width", value: windowWidthText } : null,
    serviceText ? { label: "Service Time", value: serviceText } : null,
  ].filter((row): row is { label: string; value: string } => row !== null);

  const activeFlags = solver.flags
    .filter((flag) => flag.enabled === true)
    .map((flag) => formatActiveFlagLabel(flag.label));

  return (
    <div
      style={{
        borderTop: "1px solid var(--rpt-hairline)",
        paddingTop: "10px",
        display: "grid",
        gridTemplateColumns: "1.05fr 0.95fr",
        gap: "16px",
        alignItems: "start",
      }}
    >
      {/* Left — Constraint Verification */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
        <div style={KICKER_STYLE}>Constraint Verification</div>

        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          {audit.map((check) => {
            const glyphToken = auditGlyphTokens(check.status);
            return (
              <div
                key={check.id}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "6px",
                  paddingBottom: "4px",
                  borderBottom: "1px solid var(--rpt-hairline)",
                }}
              >
                <span
                  style={{
                    fontSize: "10.5px",
                    fontWeight: 700,
                    color: glyphToken.ink,
                    lineHeight: 1.3,
                    width: "12px",
                    flexShrink: 0,
                  }}
                >
                  {glyphToken.glyph}
                </span>
                <div style={{ minWidth: 0, flex: "1 1 auto", lineHeight: 1.3 }}>
                  <span
                    style={{
                      fontSize: "10.5px",
                      fontWeight: 600,
                      color: "var(--rpt-ink)",
                    }}
                  >
                    {check.label}
                  </span>
                  <span
                    style={{
                      ...TABULAR_STYLE,
                      fontSize: "10px",
                      color: "var(--rpt-ink-muted)",
                    }}
                  >
                    {` — ${check.detail}`}
                    {check.violationCount > 0
                      ? ` (${fmtInt(check.violationCount)} violation${check.violationCount === 1 ? "" : "s"}${check.maxViolation > 0 ? `, max ${fmtRptDur(check.maxViolation, geo)}` : ""})`
                      : " (0 violations)"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right — Instance & Solver Profile */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
        <div style={KICKER_STYLE}>Instance & Solver Profile</div>

        {specRows.length > 0 && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "4px 12px",
            }}
          >
            {specRows.map((row) => (
              <div
                key={row.label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "6px",
                  minWidth: 0,
                  overflow: "hidden",
                  paddingBottom: "3px",
                  borderBottom: "1px solid var(--rpt-hairline)",
                }}
              >
                <span style={{ fontSize: "10px", color: "var(--rpt-label)", whiteSpace: "nowrap", flexShrink: 0 }}>
                  {row.label}
                </span>
                <span
                  title={row.value}
                  style={{
                    ...TABULAR_STYLE,
                    fontSize: "10.5px",
                    fontWeight: 600,
                    color: "var(--rpt-ink)",
                    textAlign: "right",
                    whiteSpace: "nowrap",
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        )}

        {activeFlags.length > 0 && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
              paddingBottom: "3px",
              borderBottom: "1px solid var(--rpt-hairline)",
            }}
          >
            <span style={{ fontSize: "10px", color: "var(--rpt-label)", whiteSpace: "nowrap" }}>
              Active Flags
            </span>
            <span
              style={{
                fontSize: "10px",
                fontWeight: 500,
                color: "var(--rpt-ink-body)",
                textAlign: "right",
              }}
            >
              {activeFlags.join(" · ")}
            </span>
          </div>
        )}

        {sequence.checksumShort && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
            }}
          >
            <span style={{ fontSize: "10px", color: "var(--rpt-label)" }}>Solution Hash</span>
            <span
              className="font-code"
              style={{
                ...TABULAR_STYLE,
                fontFamily: CODE_FONT_FAMILY,
                fontSize: "10px",
                color: "var(--rpt-ink-muted)",
              }}
            >
              {sequence.checksumShort}
            </span>
          </div>
        )}

        {showOperatorAttribution && (
          <div
            style={{
              borderTop: "1px solid var(--rpt-hairline)",
              paddingTop: "6px",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
            }}
          >
            <div style={KICKER_STYLE}>Top Operators</div>
            <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
              {topOperators.map((op) => (
                <OperatorAttributionMiniBar
                  key={`${op.kind}:${op.name}`}
                  operator={op}
                  maxSaved={maxSaved}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function formatMilestoneSource(source: string): string {
  const s = source.trim().toLowerCase();
  if (s === "alns_tw_px" || s === "tw_px_restart") return "TW-PX";
  if (s === "alns_destroy_repair" || s === "alns_vnd") return "ALNS";
  if (s.startsWith("initial_heuristic") || s.startsWith("partial_init")) return "Init";
  if (s === "perturbation_restart") return "Restart";
  if (s === "feasibility_restoration") return "Restore";
  return source
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function SolverAnalyticsBlock({ model }: { model: ReportModel }) {
  const a = model.analytics;
  if (!a || !a.hasData) return null;

  const hasTwpx = a.twpxAttempts !== null;
  const secondColumn = hasTwpx
    ? {
        kicker: "TW-PX Crossover",
        value: `${fmtInt(a.twpxImprovements ?? 0)} / ${fmtInt(a.twpxAttempts ?? 0)}`,
        subline: `${fmtPct(
          ((a.twpxImprovements ?? 0) / Math.max(1, a.twpxAttempts ?? 0)) * 100,
          1,
        )} acceptance`,
      }
    : {
        kicker: "Restarts",
        value: fmtInt(a.restarts ?? 0),
        subline: "adaptive restarts",
      };

  const engineColumns: Array<{ kicker: string; value: string; subline: string }> = [
    {
      kicker: "Improvements",
      value: fmtInt(a.improvementCount),
      subline:
        a.timeToFirstImprovementMs !== null
          ? `1st @ ${fmtDurationMs(a.timeToFirstImprovementMs)} · ${fmtInt(a.snapshotCount)} snaps`
          : `${fmtInt(a.snapshotCount)} snap${a.snapshotCount === 1 ? "" : "s"} recorded`,
    },
    secondColumn,
    {
      kicker: "Elite Pool",
      value: a.elitePoolSize !== null ? fmtInt(a.elitePoolSize) : "—",
      subline:
        a.elitePoolSize !== null ? "retained solutions" : "not reported",
    },
    {
      kicker: "Most Global-Best Wins",
      value: a.operatorHighlights.mostGlobalBest
        ? a.operatorHighlights.mostGlobalBest.name.replace(/ Removal$| Insertion$/, "")
        : "Insufficient data",
      subline: a.operatorHighlights.mostGlobalBest
        ? `${fmtInt(a.operatorHighlights.mostGlobalBest.bestFound)} wins`
        : "no winning operator recorded",
    },
  ];

  const maxScore =
    a.operators.length > 0
      ? Math.max(1, ...a.operators.map((op) => Math.max(0, op.totalScore)))
      : 1;

  const recentMilestones = a.milestones.slice(-7);

  const thStyle: React.CSSProperties = {
    fontSize: "10px",
    fontWeight: 600,
    color: "var(--rpt-label)",
    padding: "4px 6px",
    backgroundColor: "var(--rpt-subtle)",
    borderTop: "1px solid var(--rpt-hairline)",
    borderBottom: "1px solid var(--rpt-border-strong)",
    whiteSpace: "nowrap",
    lineHeight: 1.2,
  };

  const tdStyle: React.CSSProperties = {
    ...TABULAR_STYLE,
    fontSize: "10.5px",
    color: "var(--rpt-ink-body)",
    padding: "3.5px 6px",
    borderBottom: "1px solid var(--rpt-hairline)",
    whiteSpace: "nowrap",
    lineHeight: 1.25,
    verticalAlign: "middle",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* 1. Flat 4-Column Solver Engine Band */}
      <div
        style={{
          borderTop: "1px solid var(--rpt-hairline)",
          borderBottom: "1px solid var(--rpt-hairline)",
          padding: "10px 0",
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
        }}
      >
        {engineColumns.map((col, idx) => (
          <div
            key={col.kicker}
            style={{
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              gap: "3px",
              borderLeft: idx > 0 ? "1px solid var(--rpt-hairline)" : undefined,
              paddingLeft: idx > 0 ? "11px" : 0,
              paddingRight: idx < 3 ? "9px" : 0,
            }}
          >
            <div style={KICKER_STYLE}>{col.kicker}</div>
            <div
              style={{
                ...TABULAR_STYLE,
                fontSize: "18px",
                fontWeight: 700,
                color: "var(--rpt-ink)",
                lineHeight: 1.15,
                letterSpacing: "-0.015em",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {col.value}
            </div>
            <div
              style={{
                ...TABULAR_STYLE,
                fontSize: "10px",
                color: "var(--rpt-label)",
                lineHeight: 1.25,
              }}
            >
              {col.subline}
            </div>
          </div>
        ))}
      </div>

      {/* 2. Weight Evolution (5-Point Moving Average) */}
      {a.weightEvolution !== null && (
        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
            }}
          >
            <div style={KICKER_STYLE}>WEIGHT EVOLUTION · 5-POINT MOVING AVERAGE</div>
            <div
              style={{
                fontSize: "10px",
                color: "var(--rpt-label)",
                lineHeight: 1.25,
              }}
            >
              All operators · solid = Destroy, dashed = Repair
            </div>
          </div>
          <ReportWeightEvolutionSvg model={model} heightPx={205} />
        </div>
      )}

      {/* 3. Operators Performance Table */}
      {a.operators.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
            }}
          >
            <span style={KICKER_STYLE}>OPERATORS PORTFOLIO</span>
            <span
              style={{
                ...TABULAR_STYLE,
                fontSize: "10px",
                color: "var(--rpt-label)",
                lineHeight: 1.25,
              }}
            >
              {`${fmtInt(a.operators.length)} operators`}
            </span>
          </div>

          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "left" }}>Operator</th>
                <th style={{ ...thStyle, textAlign: "left" }}>Type</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Uses</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Share</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Best Wins</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Avg Reward</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Weight</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Score</th>
              </tr>
            </thead>
            <tbody>
              {a.operators.map((op) => {
                const isDestroy = op.kind === "destroy";
                const barWidth =
                  op.totalScore > 0
                    ? Math.max(2, Math.min(44, (op.totalScore / maxScore) * 44))
                    : 0;
                const scoreDigits = Number.isInteger(op.totalScore) ? 0 : 1;
                return (
                  <tr key={`${op.kind}:${op.name}`}>
                    <td style={{ ...tdStyle, textAlign: "left", fontWeight: 600, color: "var(--rpt-ink)" }}>
                      {op.name}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "left" }}>
                      <span
                        style={{
                          display: "inline-block",
                          fontSize: "10px",
                          fontWeight: 600,
                          lineHeight: 1.2,
                          padding: "1px 5px",
                          borderRadius: "2px",
                          color: isDestroy ? "#B45309" : "#1D4ED8",
                          backgroundColor: isDestroy ? "#FFFBEB" : "#EFF6FF",
                        }}
                      >
                        {isDestroy ? "Destroy" : "Repair"}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>{fmtInt(op.uses)}</td>
                    <td style={{ ...tdStyle, textAlign: "right", color: "var(--rpt-label)" }}>
                      {op.selectionSharePct !== null ? fmtPct(op.selectionSharePct, 1) : "—"}
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        textAlign: "right",
                        fontWeight: op.bestFound > 0 ? 600 : 400,
                        color: op.bestFound > 0 ? "var(--rpt-ink)" : "var(--rpt-label)",
                      }}
                    >
                      {fmtInt(op.bestFound)}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      {op.avgReward !== null ? fmtNum(op.avgReward, 2) : "—"}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      {fmtNum(op.finalWeight, 3)}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "flex-end",
                          gap: "5px",
                        }}
                      >
                        <span>{fmtNum(op.totalScore, scoreDigits)}</span>
                        <svg
                          width="44"
                          height="5"
                          viewBox="0 0 44 5"
                          aria-hidden="true"
                          style={{ display: "block", flexShrink: 0 }}
                        >
                          <rect x="0" y="0" width="44" height="5" rx="2" fill="var(--rpt-track)" />
                          {barWidth > 0 && (
                            <rect
                              x="0"
                              y="0"
                              width={barWidth}
                              height="5"
                              rx="2"
                              fill={isDestroy ? "#D97706" : "#2563EB"}
                            />
                          )}
                        </svg>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "12px",
              fontSize: "9.5px",
              color: "var(--rpt-label)",
              paddingTop: "2px",
            }}
          >
            <span>
              <strong style={{ color: "var(--rpt-ink-body)" }}>Most Selected:</strong>{" "}
              {a.operatorHighlights.mostSelected
                ? `${a.operatorHighlights.mostSelected.name} (${fmtInt(a.operatorHighlights.mostSelected.uses)})`
                : "Insufficient data"}
            </span>
            <span>
              <strong style={{ color: "var(--rpt-ink-body)" }}>Highest Avg Reward:</strong>{" "}
              {a.operatorHighlights.highestAvgReward
                ? `${a.operatorHighlights.highestAvgReward.name} (${fmtNum(a.operatorHighlights.highestAvgReward.avgReward, 2)})`
                : "Insufficient data"}
            </span>
          </div>
        </div>
      )}

      <div
        style={{
          fontSize: "9.5px",
          color: "var(--rpt-label)",
          lineHeight: 1.3,
          borderTop: "1px dashed var(--rpt-hairline)",
          paddingTop: "5px",
        }}
      >
        Telemetry note: accepted/rejected candidate counts, per-phase runtime breakdown, and elite pool diversity are not emitted by the current solver telemetry stream and are intentionally omitted.
      </div>

      {/* 4. Improvement Milestones */}
      {recentMilestones.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
            }}
          >
            <span style={KICKER_STYLE}>IMPROVEMENT MILESTONES</span>
            <span
              style={{
                ...TABULAR_STYLE,
                fontSize: "10px",
                color: "var(--rpt-label)",
                lineHeight: 1.25,
              }}
            >
              {a.milestones.length > 7
                ? `Latest 7 of ${fmtInt(a.milestones.length)}`
                : `${fmtInt(a.milestones.length)} recorded`}
            </span>
          </div>

          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "right" }}>Seq</th>
                <th style={{ ...thStyle, textAlign: "left" }}>Source</th>
                <th style={{ ...thStyle, textAlign: "left" }}>Operator Pair</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Time</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Cost</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Delta</th>
              </tr>
            </thead>
            <tbody>
              {recentMilestones.map((m) => {
                const sourceLabel = formatMilestoneSource(m.source);
                const pairText =
                  m.destroyOp && m.repairOp
                    ? `${m.destroyOp} → ${m.repairOp}`
                    : sourceLabel;
                const deltaVal = m.delta;
                const isImprovement = deltaVal !== null && deltaVal < 0;
                return (
                  <tr key={`${m.seq}-${m.elapsedMs}`}>
                    <td style={{ ...tdStyle, textAlign: "right", color: "var(--rpt-label)" }}>
                      {`#${fmtInt(m.seq)}`}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "left", fontWeight: 600, color: "var(--rpt-ink)" }}>
                      {sourceLabel}
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        textAlign: "left",
                        color: "var(--rpt-ink-muted)",
                        maxWidth: "240px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {pairText}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      {fmtDurationMs(m.elapsedMs)}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: "var(--rpt-ink)" }}>
                      {fmtRptDur(m.travelCost, model.geo)}
                    </td>
                    <td
                      style={{
                        ...tdStyle,
                        textAlign: "right",
                        fontWeight: isImprovement ? 600 : 400,
                        color: isImprovement ? "#047857" : "var(--rpt-label)",
                      }}
                    >
                      {deltaVal !== null ? fmtRptSignedDur(deltaVal, model.geo) : "Init"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const APPENDIX_TH_STYLE: React.CSSProperties = {
  fontSize: "10px",
  fontWeight: 600,
  color: "var(--rpt-label)",
  padding: "4px 5px",
  borderTop: "1px solid var(--rpt-hairline)",
  borderBottom: "1.5px solid var(--rpt-border-strong)",
  backgroundColor: "var(--rpt-subtle)",
  whiteSpace: "nowrap",
  lineHeight: 1.2,
};

const APPENDIX_TD_STYLE: React.CSSProperties = {
  ...TABULAR_STYLE,
  fontSize: "10px",
  color: "var(--rpt-ink-body)",
  padding: "2.5px 5px",
  borderBottom: "1px solid var(--rpt-hairline)",
  whiteSpace: "nowrap",
  lineHeight: 1.25,
};

function AppendixTableHead({
  terms,
  hasGeoNames,
}: {
  terms: ReportModel["terms"];
  hasGeoNames: boolean;
}) {
  return (
    <tr>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "5%" : "7%" }}>Seq</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "left", width: hasGeoNames ? "24%" : "8%" }}>Stop</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "8%" : "10%" }}>{terms.opens}</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "8%" : "10%" }}>{terms.closes}</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "9%" : "10%" }}>Arrival</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "7%" : "9%" }}>{terms.wait}</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "6%" : "8%" }}>Svc</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "9%" : "10%" }}>Finish</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "right", width: hasGeoNames ? "11%" : "12%" }}>{terms.buffer}</th>
      <th style={{ ...APPENDIX_TH_STYLE, textAlign: "left", width: hasGeoNames ? "13%" : "16%" }}>Status</th>
    </tr>
  );
}

function AppendixTableRow({
  row,
  geo = null,
}: {
  row: ScheduleRow;
  geo?: ReportModel["geo"];
}) {
  const sev = severityStatusTokens(row.severity);
  const stopText = fmtStopName(row.stopId, geo);
  return (
    <tr
      style={{
        backgroundColor:
          row.severity === "violated" ? "var(--rpt-status-violated-bg)" : "transparent",
      }}
    >
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right", color: "var(--rpt-label)" }}>
        {fmtInt(row.seq)}
      </td>
      <td
        title={stopText}
        style={{
          ...APPENDIX_TD_STYLE,
          textAlign: "left",
          fontWeight: 600,
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {stopText}
      </td>
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right" }}>{fmtRptClock(row.opens, geo)}</td>
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right" }}>{fmtRptClock(row.closes, geo)}</td>
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right" }}>{fmtRptClock(row.arrival, geo)}</td>
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right" }}>{fmtRptDur(row.wait, geo)}</td>
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right" }}>{fmtRptDur(row.service, geo)}</td>
      <td style={{ ...APPENDIX_TD_STYLE, textAlign: "right", fontWeight: 600 }}>
        {fmtRptClock(row.finish, geo)}
      </td>
      <td
        style={{
          ...APPENDIX_TD_STYLE,
          textAlign: "right",
          fontWeight: 600,
          color: sev.ink,
        }}
      >
        {fmtRptSignedDur(row.buffer, geo)}
      </td>
      <td
        style={{
          ...APPENDIX_TD_STYLE,
          textAlign: "left",
          fontWeight: 600,
          color: sev.ink,
        }}
      >
        {`${sev.glyph} ${sev.label}`}
      </td>
    </tr>
  );
}

function AppendixTotalsRow({ model }: { model: ReportModel }) {
  const { terms, time, geo } = model;
  return (
    <tr style={{ backgroundColor: "var(--rpt-subtle)" }}>
      <td
        colSpan={10}
        style={{
          ...TABULAR_STYLE,
          fontSize: "10px",
          fontWeight: 700,
          color: "var(--rpt-ink)",
          padding: "5px 6px",
          borderTop: "1.5px solid var(--rpt-border-strong)",
          borderBottom: "1px solid var(--rpt-border-strong)",
          lineHeight: 1.3,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <span>Schedule summary totals</span>
          <span>
            {`Total ${terms.wait.toLowerCase()}: ${fmtRptDur(
              time.totalWaiting,
              geo,
            )} · Total service: ${fmtRptDur(time.totalService, geo)}`}
            {model.depotReturn
              ? ` · Last customer finish: ${fmtRptClock(model.depotReturn.lastCustomerFinish, geo)} · Return leg: ${fmtRptDur(model.depotReturn.returnLegTravel, geo)} · Depot return: ${fmtRptClock(model.depotReturn.arrival, geo)}`
              : ` · Final completion: ${fmtRptClock(time.makespan, geo)}`}
          </span>
        </div>
      </td>
    </tr>
  );
}

function AppendixSliceTable({
  model,
  rows,
  slice,
}: {
  model: ReportModel;
  rows: ScheduleRow[];
  slice: PlannedAppendixSlice;
}) {
  const sliceRows = rows.slice(slice.startIndex, slice.endIndex);
  const hasGeoNames = Boolean(model.geo && Object.keys(model.geo.stopNames).length > 0);
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <thead>
        <AppendixTableHead terms={model.terms} hasGeoNames={hasGeoNames} />
      </thead>
      <tbody>
        {sliceRows.map((row) => (
          <AppendixTableRow key={`${row.routeIndex}-${row.stopId}`} row={row} geo={model.geo} />
        ))}
      </tbody>
      {slice.isLastSlice && (
        <tfoot>
          <AppendixTotalsRow model={model} />
        </tfoot>
      )}
    </table>
  );
}

const SAMPLE_SCHEDULE_ROW: ScheduleRow = {
  routeIndex: 0,
  seq: 1,
  stopId: 1,
  isSink: false,
  opens: 100,
  closes: 250,
  service: 15,
  arrival: 95,
  start: 100,
  wait: 5,
  finish: 115,
  leg: 95,
  buffer: 135,
  windowWidth: 150,
  relBuffer: 0.9,
  severity: "feasible",
  bucket: "healthy",
};

function PageHeaderStrip({
  instanceName,
  isAppendix,
  isSolverAnalytics,
}: {
  instanceName: string;
  isAppendix: boolean;
  isSolverAnalytics?: boolean;
}) {
  const rightLabel = isAppendix
    ? `${instanceName} · Appendix: Dispatch Schedule`
    : isSolverAnalytics
      ? `${instanceName} · Solver Analytics`
      : instanceName;

  return (
    <header
      style={{
        height: "8mm",
        minHeight: "8mm",
        borderBottom: "1px solid var(--rpt-hairline)",
        marginBottom: "3.5mm",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px",
        fontSize: "10px",
        color: "var(--rpt-label)",
        boxSizing: "border-box",
        flexShrink: 0,
      }}
    >
      <span style={KICKER_STYLE}>TSPTW STUDIO · SOLUTION REPORT</span>
      <span style={{ ...TABULAR_STYLE, fontWeight: 500, textAlign: "right" }}>
        {rightLabel}
      </span>
    </header>
  );
}

function PageFooterStrip({
  model,
  pageNumber,
  totalPages,
}: {
  model: ReportModel;
  pageNumber: number;
  totalPages: number;
}) {
  const leftParts = [
    "TSPTW Studio",
    model.header.instanceName,
    model.header.routeModeLabel,
    model.header.provenance.runId ? `Run ${model.header.provenance.runId}` : null,
  ].filter((part): part is string => Boolean(part && part.trim().length > 0));

  const rightParts = [
    model.generatedAt ? `Generated ${model.generatedAt}` : null,
    `Page ${pageNumber} of ${totalPages}`,
  ].filter((part): part is string => Boolean(part));

  return (
    <footer
      style={{
        ...TABULAR_STYLE,
        marginTop: "auto",
        height: "7mm",
        minHeight: "7mm",
        borderTop: "1px solid var(--rpt-hairline)",
        paddingTop: "6px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px",
        fontSize: "10px",
        color: "var(--rpt-label)",
        boxSizing: "border-box",
        flexShrink: 0,
      }}
    >
      <span>{leftParts.join(" · ")}</span>
      <span>{rightParts.join(" · ")}</span>
    </footer>
  );
}

export function SolutionReportView({
  model,
  sections: sectionsProp,
  className,
}: SolutionReportViewProps) {
  const sections = useMemo(
    () => sectionsProp ?? getDefaultReportSections(model.header.n),
    [sectionsProp, model.header.n],
  );
  const activeHero = resolveHeroVisualMode(model, sections.heroVisual);

  const enabledBlocks = useMemo(
    () => getEnabledReportBlocks(model, sections),
    [model, sections],
  );

  const blockSpecMap = useMemo(() => {
    const map = new Map<ReportBlockId, ReportBlockSpec>();
    for (const spec of enabledBlocks) map.set(spec.id, spec);
    return map;
  }, [enabledBlocks]);

  const customerScheduleRows = useMemo(
    () => model.schedule.filter((r) => !r.isSink),
    [model.schedule],
  );

  const minRouteMapHeightPx = Math.round(MIN_ROUTE_MAP_HEIGHT_MM * MM_TO_PX);
  const blockGapPx = Math.round(BLOCK_GAP_MM * MM_TO_PX);
  // Header has marginBottom 3.5mm + reserve 2.5mm breathing room above Footer border
  const measuredBodyUsableHeightPx = Math.floor(
    (PAGE_USABLE_HEIGHT_MM - BLOCK_GAP_MM - 2.5) * MM_TO_PX,
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const measurerRef = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<MeasuredLayout | null>(null);
  const [insidePrintRoot, setInsidePrintRoot] = useState(false);

  useIsomorphicLayoutEffect(() => {
    if (rootRef.current && rootRef.current.closest("#tsptw-print-root")) {
      setInsidePrintRoot(true);
    }
  }, []);

  useIsomorphicLayoutEffect(() => {
    let cancelled = false;

    const measure = () => {
      const container = measurerRef.current;
      if (!container || cancelled) return;

      const fallbackOverhead = getFallbackRouteOverheadPx(model);
      const blockNodes = container.querySelectorAll<HTMLElement>("[data-measure-block]");
      const nextHeights: Partial<Record<ReportBlockId, number>> = {};
      let nextRouteOverhead = fallbackOverhead;
      let anyPositiveHeight = false;

      blockNodes.forEach((node) => {
        const blockId = node.getAttribute("data-measure-block") as ReportBlockId | null;
        if (!blockId) return;
        const rect = node.getBoundingClientRect();
        if (rect.height <= 0) return;
        anyPositiveHeight = true;

        if (blockId === "route-and-convergence") {
          const mapSlot = node.querySelector<HTMLElement>("[data-route-map-slot]");
          const mapSlotHeight = mapSlot ? mapSlot.getBoundingClientRect().height : 0;
          const overhead =
            mapSlotHeight > 0
              ? Math.max(0, Math.ceil(rect.height - mapSlotHeight))
              : fallbackOverhead;
          nextRouteOverhead = overhead;
          nextHeights[blockId] = overhead + minRouteMapHeightPx;
        } else {
          nextHeights[blockId] = Math.ceil(rect.height);
        }
      });

      let appendixHeaderPx: number | undefined;
      let appendixRowPx: number | undefined;
      let appendixTotalsPx: number | undefined;

      if (sections.appendixSchedule) {
        const theadEl = container.querySelector<HTMLElement>(
          "[data-measure-appendix-thead]",
        );
        const rowEl = container.querySelector<HTMLElement>("[data-measure-appendix-row]");
        const totalsEl = container.querySelector<HTMLElement>(
          "[data-measure-appendix-totals]",
        );
        const hHead = theadEl ? theadEl.getBoundingClientRect().height : 0;
        const hRow = rowEl ? rowEl.getBoundingClientRect().height : 0;
        const hTotals = totalsEl ? totalsEl.getBoundingClientRect().height : 0;
        if (hHead > 0 && hRow > 0) {
          anyPositiveHeight = true;
          appendixHeaderPx = Math.ceil(hHead);
          appendixRowPx = Math.ceil(hRow);
          if (hTotals > 0) appendixTotalsPx = Math.ceil(hTotals);
        }
      }

      if (!anyPositiveHeight) return;

      const candidate: MeasuredLayout = {
        heights: nextHeights,
        routeNonMapOverheadPx: nextRouteOverhead,
        appendixHeaderPx,
        appendixRowPx,
        appendixTotalsPx,
      };

      setMeasured((prev) => (isSameMeasuredLayout(prev, candidate) ? prev : candidate));
    };

    measure();

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [model, sections, enabledBlocks, minRouteMapHeightPx]);

  const plannedPages: PlannedPage[] = useMemo(() => {
    const appendixEnabled = Boolean(
      sections.appendixSchedule && customerScheduleRows.length > 0,
    );
    return packReportPages({
      blocks: enabledBlocks,
      measuredHeightsPx: measured?.heights,
      usableHeightPx: measured ? measuredBodyUsableHeightPx : undefined,
      blockGapPx,
      appendix: {
        enabled: appendixEnabled,
        totalRows: customerScheduleRows.length,
        headerHeightPx: measured?.appendixHeaderPx,
        rowHeightPx: measured?.appendixRowPx,
        totalsHeightPx: measured?.appendixTotalsPx,
      },
    });
  }, [
    enabledBlocks,
    measured,
    measuredBodyUsableHeightPx,
    blockGapPx,
    sections.appendixSchedule,
    customerScheduleRows.length,
  ]);

  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      for (const page of plannedPages) {
        if (page.overflowPx > 2) {
          console.warn(
            `[SolutionReportView] Planned page ${page.pageNumber} (${page.kind}) overflowed usable A4 height by ${page.overflowPx.toFixed(1)}px.`,
          );
        }
      }
    }
  }, [plannedPages]);

  const renderBodyBlock = (
    blockId: ReportBlockId,
    allocatedHeightPx?: number,
    isMeasurer?: boolean,
  ): React.ReactNode => {
    switch (blockId) {
      case "executive-overview":
        return <ExecutiveOverviewBlock model={model} isMeasurer={isMeasurer} />;
      case "route-and-convergence": {
        if (isMeasurer) {
          return (
            <RouteAndConvergenceBlock
              model={model}
              mapHeightPx={minRouteMapHeightPx}
              activeHero={activeHero}
            />
          );
        }
        const fallbackOverhead = getFallbackRouteOverheadPx(model);
        const fallbackHeight =
          blockSpecMap.get("route-and-convergence")?.fallbackHeightPx ??
          fallbackOverhead + minRouteMapHeightPx;
        const nonMapOverheadPx = measured
          ? measured.routeNonMapOverheadPx
          : fallbackOverhead;
        const targetBlockHeight = allocatedHeightPx ?? fallbackHeight;
        const computedMapHeightPx = Math.max(
          minRouteMapHeightPx,
          Math.floor(targetBlockHeight - nonMapOverheadPx),
        );
        return (
          <RouteAndConvergenceBlock
            model={model}
            mapHeightPx={computedMapHeightPx}
            activeHero={activeHero}
          />
        );
      }
      case "violations-callout":
        return <ViolationsCalloutBlock model={model} />;
      case "headroom-and-cascade":
        return <HeadroomAndCascadeBlock model={model} />;
      case "bottleneck-tables":
        return <BottleneckTablesBlock model={model} />;
      case "problem-and-profile":
      case "solution-sequence":
        return null;
      case "audit-and-diagnostics":
        return <AuditAndDiagnosticsBlock model={model} />;
      case "solver-analytics":
        return <SolverAnalyticsBlock model={model} />;
      default: {
        const _exhaustive: never = blockId;
        return _exhaustive;
      }
    }
  };

  const sampleAppendixRow = customerScheduleRows[0] ?? SAMPLE_SCHEDULE_ROW;

  const pagesToRender: PlannedPage[] =
    plannedPages.length > 0
      ? plannedPages
      : [
          {
            pageNumber: 1,
            totalPages: 1,
            kind: "body",
            blocks: [],
            usedHeightPx: 0,
            usableHeightPx: measuredBodyUsableHeightPx,
            overflowPx: 0,
          },
        ];

  return (
    <div
      ref={rootRef}
      className={`report-root ${className ?? ""}`.trim()}
      style={REPORT_STYLE_OBJECT}
    >
      <style>{`
        @media print {
          [data-report-measurer="true"] {
            display: none !important;
          }
          .report-page {
            margin: 0 !important;
            box-shadow: none !important;
          }
        }
      `}</style>

      {/* Off-screen block & appendix row measurer (never printed) */}
      {!insidePrintRoot && (
        <div
          ref={measurerRef}
          aria-hidden="true"
          data-report-measurer="true"
          className="print:hidden"
          style={{
            position: "fixed",
            left: "-99999px",
            top: 0,
            width: "186mm",
            visibility: "hidden",
            pointerEvents: "none",
            fontFamily: REPORT_FONT_FAMILY,
            ...TABULAR_STYLE,
          }}
        >
          {enabledBlocks.map((spec) => (
            <div key={spec.id} data-measure-block={spec.id}>
              {renderBodyBlock(spec.id, undefined, true)}
            </div>
          ))}

          {sections.appendixSchedule && (
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                tableLayout: "fixed",
              }}
            >
              <thead data-measure-appendix-thead="true">
                <AppendixTableHead
                  terms={model.terms}
                  hasGeoNames={Boolean(model.geo && Object.keys(model.geo.stopNames).length > 0)}
                />
              </thead>
              <tbody data-measure-appendix-row="true">
                <AppendixTableRow row={sampleAppendixRow} geo={model.geo} />
              </tbody>
              <tfoot data-measure-appendix-totals="true">
                <AppendixTotalsRow model={model} />
              </tfoot>
            </table>
          )}
        </div>
      )}

      {/* Paginated A4 pages */}
      {pagesToRender.map((page) => {
        const isLastPage = page.pageNumber === page.totalPages;
        const isAppendix = page.kind === "appendix";
        const isSolverAnalytics = page.blocks.some((item) => item.id === "solver-analytics");
        const hasEditorialMasthead =
          page.pageNumber === 1 &&
          page.blocks.some((item) => item.id === "executive-overview");

        return (
          <section
            key={`${page.kind}-${page.pageNumber}`}
            className="report-page"
            data-report-page={page.pageNumber}
            data-report-page-kind={page.kind}
            style={{
              width: "210mm",
              height: "297mm",
              padding: "10mm 12mm",
              backgroundColor: "var(--rpt-paper)",
              color: "var(--rpt-ink)",
              boxSizing: "border-box",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              fontFamily: REPORT_FONT_FAMILY,
              ...TABULAR_STYLE,
              pageBreakAfter: isLastPage ? "auto" : "always",
              breakAfter: isLastPage ? "auto" : "page",
            }}
          >
            {!hasEditorialMasthead && (
              <PageHeaderStrip
                instanceName={model.header.instanceName}
                isAppendix={isAppendix}
                isSolverAnalytics={isSolverAnalytics}
              />
            )}

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: `${blockGapPx}px`,
                flex: "1 1 auto",
                minHeight: 0,
                overflow: "hidden",
                marginBottom: "2.5mm",
              }}
            >
              {isAppendix && page.appendixSlice ? (
                <AppendixSliceTable
                  model={model}
                  rows={customerScheduleRows}
                  slice={page.appendixSlice}
                />
              ) : page.blocks.length > 0 ? (
                page.blocks.map((item) => (
                  <div key={item.id} data-report-block={item.id}>
                    {renderBodyBlock(item.id, item.allocatedHeightPx, false)}
                  </div>
                ))
              ) : (
                <div
                  style={{
                    fontSize: "12px",
                    color: "var(--rpt-label)",
                    padding: "16px 0",
                  }}
                >
                  No report sections enabled.
                </div>
              )}
            </div>

            <PageFooterStrip
              model={model}
              pageNumber={page.pageNumber}
              totalPages={page.totalPages}
            />
          </section>
        );
      })}
    </div>
  );
}
