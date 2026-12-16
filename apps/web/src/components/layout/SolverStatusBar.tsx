"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronUp } from "lucide-react";
import { formatSolverLabel, type SolverConfig } from "@tsptw/shared";
import { formatObjective, type ObjectiveUnit } from "@/lib/chart-format";
import type { WorkbenchStatus } from "@/store/workbench-store";

export interface SolverStatusBarProps {
  status: WorkbenchStatus;
  hasSolvedResult: boolean;
  feasibleFlag: boolean | null;
  violatedCount: number;
  tightCount: number;
  travelCost: number | null;
  completionTime: number | null;
  distanceMeters: number | null;
  isGeoMode: boolean;
  objectiveUnit: ObjectiveUnit;
  runtimeMs: number | null;
  iterations: number | null;
  appliedConfig: SolverConfig;
  activeRunConfig: SolverConfig | null;
}

function getExecutionBadge(status: WorkbenchStatus): {
  label: string;
  dotClass: string;
} {
  switch (status) {
    case "queued":
      return { label: "Queued", dotClass: "bg-[var(--selected)] animate-pulse" };
    case "running":
      return { label: "Running", dotClass: "bg-[var(--selected)] animate-pulse" };
    case "completed":
    case "infeasible":
      return { label: "Completed", dotClass: "bg-[var(--success)]" };
    case "cancelled":
      return { label: "Cancelled", dotClass: "bg-[var(--warning)]" };
    case "failed":
    case "timed_out":
      return { label: status === "timed_out" ? "Timed out" : "Failed", dotClass: "bg-[var(--danger)]" };
    default:
      return { label: "Idle", dotClass: "bg-[var(--text-tertiary)]" };
  }
}

function formatDistance(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters) || meters <= 0) return "—";
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function formatRuntime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Dense research status bar displaying execution state, distinct feasibility,
 * unambiguous backend metrics (Travel, Distance, Makespan, Runtime), and reproducibility seed.
 */
export function SolverStatusBar({
  status,
  hasSolvedResult,
  feasibleFlag,
  violatedCount,
  tightCount,
  travelCost,
  completionTime,
  distanceMeters,
  isGeoMode,
  objectiveUnit,
  runtimeMs,
  iterations,
  appliedConfig,
  activeRunConfig,
}: SolverStatusBarProps) {
  const exec = getExecutionBadge(status);
  const effectiveRunConfig = activeRunConfig ?? appliedConfig;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!detailsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!detailsContainerRef.current?.contains(event.target as Node)) {
        setDetailsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDetailsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [detailsOpen]);

  const feasibilityBadge = useMemo(() => {
    if (!hasSolvedResult) return null;
    if (feasibleFlag === false || violatedCount > 0 || status === "infeasible") {
      return {
        label: `Infeasible · ${violatedCount} ${violatedCount === 1 ? "violation" : "violations"}`,
        className: "text-[var(--danger-soft-text)]",
      };
    }
    if (tightCount > 0) {
      return {
        label: `Feasible · ${tightCount} tight`,
        className: "text-[var(--warning-soft-text)]",
      };
    }
    return {
      label: "Feasible · 0 violations",
      className: "text-[var(--success-soft-text)]",
    };
  }, [hasSolvedResult, feasibleFlag, violatedCount, tightCount, status]);

  const isRunningOrQueued = status === "running" || status === "queued";
  const runtimeLabel = isRunningOrQueued ? "Elapsed" : "Runtime";
  const runtimeValue = isRunningOrQueued
    ? formatRuntime(runtimeMs)
    : `Solved in ${formatRuntime(runtimeMs)}`;

  return (
    <footer
      data-testid="solver-status-bar"
      aria-label="Solver execution and reproducibility status bar"
      className="relative z-30 flex h-8 shrink-0 items-center justify-between gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-gutter text-[12px] leading-[1.4] text-[var(--text-secondary)] select-none"
    >
      {/* Left: Execution Status + Feasibility */}
      <div className="flex min-w-0 items-center gap-3">
        <span
          data-testid="status-bar-execution"
          className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[var(--text-primary)]"
        >
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${exec.dotClass}`} />
          <span>{exec.label}</span>
        </span>

        {feasibilityBadge && (
          <>
            <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-[var(--border-subtle)]" />
            <span
              data-testid="status-bar-feasibility"
              className={`truncate tabular-nums font-medium ${feasibilityBadge.className}`}
            >
              {feasibilityBadge.label}
            </span>
          </>
        )}
      </div>

      {/* Center: Explicit Backend Metrics + Narrow-Viewport Details Popover */}
      {hasSolvedResult && (
        <div
          ref={detailsContainerRef}
          data-testid="status-bar-metrics"
          className="relative flex min-w-0 items-center gap-3"
        >
          <span
            className="hidden sm:inline"
            title={isGeoMode ? "Total travel time (travelCost)" : "Total travel cost (travelCost)"}
          >
            <span>{isGeoMode ? "Travel" : "Cost"}:</span>{" "}
            <strong className="tabular-nums font-semibold text-[var(--text-primary)]">
              {formatObjective(travelCost, objectiveUnit, "kpi")}
            </strong>
          </span>

          {isGeoMode && (
            <>
              <span aria-hidden="true" className="hidden h-3.5 w-px bg-[var(--border-subtle)] md:inline-block" />
              <span className="hidden md:inline" title="Total route street/estimate distance">
                <span>Dist:</span>{" "}
                <strong className="tabular-nums font-semibold text-[var(--text-primary)]">
                  {formatDistance(distanceMeters)}
                </strong>
              </span>
            </>
          )}

          <span aria-hidden="true" className="hidden h-3.5 w-px bg-[var(--border-subtle)] lg:inline-block" />
          <span className="hidden lg:inline" title="Tour completion time / makespan (completionTime)">
            <span>Makespan:</span>{" "}
            <strong className="tabular-nums font-semibold text-[var(--text-primary)]">
              {formatObjective(completionTime, objectiveUnit, "kpi")}
            </strong>
          </span>

          <span aria-hidden="true" className="hidden h-3.5 w-px bg-[var(--border-subtle)] xl:inline-block" />
          <span className="hidden xl:inline" title="Wall-clock solver runtime (totalMs)">
            <span>{runtimeLabel}:</span>{" "}
            <strong className="tabular-nums font-semibold text-[var(--text-primary)]">
              {runtimeValue}
            </strong>
            {iterations !== null && (
              <span className="tabular-nums text-[var(--text-secondary)]">
                {" "}· {iterations.toLocaleString()} iters
              </span>
            )}
          </span>

          <button
            type="button"
            data-testid="status-bar-details-toggle"
            onClick={() => setDetailsOpen((prev) => !prev)}
            aria-expanded={detailsOpen}
            aria-label="Toggle full run metrics"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)] xl:hidden"
          >
            <span>Details</span>
            <ChevronUp
              className={`h-3 w-3 transition-transform ${detailsOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>

          {detailsOpen && (
            <div
              role="dialog"
              aria-label="Full solver run metrics"
              data-testid="status-bar-details-popover"
              className="absolute bottom-full left-1/2 z-50 mb-2 w-[260px] -translate-x-1/2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-[12px] shadow-[var(--shadow-floating)]"
            >
              <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                <span className="font-semibold text-[var(--text-primary)]">Run Metrics</span>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  {formatSolverLabel(effectiveRunConfig.solver)} · Seed {effectiveRunConfig.seed}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                <dt className="text-[var(--text-secondary)]">{isGeoMode ? "Travel" : "Cost"}</dt>
                <dd className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatObjective(travelCost, objectiveUnit, "kpi")}
                </dd>
                {isGeoMode && (
                  <>
                    <dt className="text-[var(--text-secondary)]">Distance</dt>
                    <dd className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatDistance(distanceMeters)}
                    </dd>
                  </>
                )}
                <dt className="text-[var(--text-secondary)]">Makespan</dt>
                <dd className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatObjective(completionTime, objectiveUnit, "kpi")}
                </dd>
                <dt className="text-[var(--text-secondary)]">{runtimeLabel}</dt>
                <dd className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatRuntime(runtimeMs)}
                </dd>
                {iterations !== null && (
                  <>
                    <dt className="text-[var(--text-secondary)]">Iterations</dt>
                    <dd className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {iterations.toLocaleString()}
                    </dd>
                  </>
                )}
              </dl>
            </div>
          )}
        </div>
      )}

      {/* Right: Active / Applied Reproducibility Summary */}
      <div className="flex shrink-0 items-center">
        <span
          data-testid="status-bar-run-config"
          className="tabular-nums text-[12px] text-[var(--text-secondary)]"
          title={
            activeRunConfig
              ? "Immutable snapshot from the active/latest solver run"
              : "Applied configuration queued for the next run"
          }
        >
          {formatSolverLabel(effectiveRunConfig.solver)} · Seed {effectiveRunConfig.seed}
        </span>
      </div>
    </footer>
  );
}
