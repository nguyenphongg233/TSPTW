"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { formatObjective, type ObjectiveUnit } from "@/lib/chart-format";
import type { WorkbenchStatus } from "@/store/workbench-store";

export interface StatPillProps {
  isSolving: boolean;
  hasSolvedResult: boolean;
  status: WorkbenchStatus;
  errorMessage: string | null;
  solverName: string;
  travelCost: number | null;
  waitingTime: number | null;
  serviceTime: number | null;
  completionTime: number | null;
  objectiveUnit: ObjectiveUnit;
  distanceMeters: number | null;
  isGeoMode: boolean;
  distanceSourceLabel: string;
  feasibleFlag: boolean | null;
  violatedCount: number;
  tightCount: number;
  stopCount: number;
  runtimeMs: number | null;
  iterations: number | null;
  onRetry: () => void;
  onJumpToViolated: () => void;
}

function useAnimatedValue(
  target: number | null,
  shouldAnimate: boolean,
  durationMs = 400,
): number | null {
  const [display, setDisplay] = useState<number | null>(target);
  const prevTargetRef = useRef<number | null>(target);

  useEffect(() => {
    if (target === null || !Number.isFinite(target)) {
      prevTargetRef.current = null;
      setDisplay(null);
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (!shouldAnimate || reducedMotion || prevTargetRef.current === target) {
      prevTargetRef.current = target;
      setDisplay(target);
      return;
    }

    const startValue = prevTargetRef.current ?? 0;
    prevTargetRef.current = target;
    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startValue + (target - startValue) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, shouldAnimate, durationMs]);

  return display;
}

function formatDistanceValue(
  meters: number | null | undefined,
  isGeoMode: boolean,
  travelCost: number | null,
  objectiveUnit: ObjectiveUnit,
): string {
  if (!isGeoMode) {
    return formatObjective(travelCost, objectiveUnit, "kpi");
  }
  if (meters === null || meters === undefined || !Number.isFinite(meters) || meters <= 0) {
    return "—";
  }
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${Math.round(meters)} m`;
}

function formatSolvedRuntime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatViolationsLabel(count: number): string {
  return `${count} ${count === 1 ? "violation" : "violations"}`;
}

function formatExecutionLabel(status: WorkbenchStatus): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "infeasible":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "failed":
      return "Failed";
    case "timed_out":
      return "Timed out";
    default:
      return "Idle";
  }
}

/**
 * Plain read-only RESULT summary strip placed in TabRow RIGHT-1.
 * Explicitly separates solver execution status from solution feasibility and reveals all 6
 * distinct backend metrics on click/hover.
 */
export function StatPill({
  isSolving,
  hasSolvedResult,
  status,
  errorMessage,
  solverName,
  travelCost,
  waitingTime,
  serviceTime,
  completionTime,
  objectiveUnit,
  distanceMeters,
  isGeoMode,
  distanceSourceLabel,
  feasibleFlag,
  violatedCount,
  tightCount,
  stopCount,
  runtimeMs,
  iterations,
  onRetry,
  onJumpToViolated,
}: StatPillProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const prevSolvingRef = useRef(isSolving);
  const [justCompleted, setJustCompleted] = useState(false);

  useEffect(() => {
    if (prevSolvingRef.current && !isSolving && hasSolvedResult) {
      setJustCompleted(true);
      const timer = window.setTimeout(() => setJustCompleted(false), 500);
      prevSolvingRef.current = isSolving;
      return () => window.clearTimeout(timer);
    }
    prevSolvingRef.current = isSolving;
  }, [isSolving, hasSolvedResult]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const animatedTravel = useAnimatedValue(
    hasSolvedResult ? travelCost : null,
    justCompleted,
  );
  const animatedDistance = useAnimatedValue(
    hasSolvedResult ? distanceMeters : null,
    justCompleted,
  );

  const isFailed =
    Boolean(errorMessage) || status === "failed" || status === "timed_out";
  const hasViolation =
    !isFailed && (status === "infeasible" || feasibleFlag === false || violatedCount > 0);
  const isTight = !isFailed && !hasViolation && hasSolvedResult && tightCount > 0;
  const isFeasible =
    !isFailed && !hasViolation && !isTight && hasSolvedResult && feasibleFlag === true;

  const travelDisplay = isSolving && !hasSolvedResult
    ? null
    : hasSolvedResult
      ? formatObjective(animatedTravel ?? travelCost, objectiveUnit, "kpi")
      : "—";

  const distanceDisplay = isSolving && !hasSolvedResult
    ? null
    : hasSolvedResult
      ? formatDistanceValue(
          animatedDistance ?? distanceMeters,
          isGeoMode,
          animatedTravel ?? travelCost,
          objectiveUnit,
        )
      : "—";

  const execLabel = formatExecutionLabel(status);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="Solution summary"
      data-testid="stat-pill"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      className="relative inline-flex items-center"
    >
      <div
        aria-live="polite"
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-8 cursor-pointer items-center gap-2 text-[12px] leading-[1.4] text-[var(--text-primary)]"
      >
        {/* Travel Time / Cost */}
        <span
          className="inline-flex items-center gap-1"
          title={isGeoMode ? "Total travel time (excludes waiting and service)" : "Objective travel cost"}
        >
          <Clock strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span className="hidden text-[11px] font-medium text-[var(--text-secondary)] xl:inline">
            Travel
          </span>
          {travelDisplay === null ? (
            <span className="inline-block h-3.5 w-14 animate-pulse rounded bg-[var(--bg-subtle)]" />
          ) : (
            <span
              data-header-objective
              className="tabular-nums font-semibold text-[var(--text-primary)]"
            >
              {travelDisplay}
            </span>
          )}
        </span>

        {isGeoMode && (
          <>
            <span aria-hidden="true" className="hidden text-[var(--text-secondary)] sm:inline">
              ·
            </span>
            <span className="hidden items-center gap-1 sm:inline-flex" title={`Total distance (${distanceSourceLabel})`}>
              <span className="text-[11px] font-medium text-[var(--text-secondary)] hidden xl:inline">
                Dist
              </span>
              {distanceDisplay === null ? (
                <span className="inline-block h-3.5 w-12 animate-pulse rounded bg-[var(--bg-subtle)]" />
              ) : (
                <span className="tabular-nums font-medium text-[var(--text-primary)]">
                  {distanceDisplay}
                </span>
              )}
            </span>
          </>
        )}

        <span aria-hidden="true" className="text-[var(--text-secondary)]">
          ·
        </span>

        {/* Execution vs Feasibility Status */}
        {isSolving && !hasSolvedResult ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--info-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--info-soft-text)]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--selected)]" />
            <span>{execLabel}</span>
          </span>
        ) : isFailed ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-soft-text)]/25 bg-[var(--danger-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--danger-soft-text)]">
              <XCircle strokeWidth={1.75} className="h-3 w-3" />
              <span>{execLabel}</span>
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRetry();
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[var(--accent-soft-text)] hover:underline"
            >
              <RefreshCw strokeWidth={1.5} className="h-3 w-3" />
              <span>Retry</span>
            </button>
          </span>
        ) : hasViolation ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              data-testid="stat-feasibility-chip"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-soft-text)]/25 bg-[var(--danger-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--danger-soft-text)]"
            >
              <XCircle strokeWidth={1.75} className="h-3 w-3" />
              <span>{isSolving ? "Running · Violated" : "Infeasible"}</span>
            </span>
            <button
              type="button"
              title="Time-window violations"
              data-testid="stat-violations"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToViolated();
              }}
              className="cursor-pointer tabular-nums text-[12px] font-semibold text-[var(--danger-soft-text)] hover:underline"
            >
              {formatViolationsLabel(violatedCount)}
            </button>
          </span>
        ) : isTight ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              data-testid="stat-feasibility-chip"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--warning-soft-text)]/25 bg-[var(--warning-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--warning-soft-text)]"
            >
              <AlertTriangle strokeWidth={1.75} className="h-3 w-3" />
              <span>{isSolving ? "Running · Tight" : `Feasible · ${tightCount} tight`}</span>
            </span>
          </span>
        ) : isFeasible ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              data-testid="stat-feasibility-chip"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--status-feasible)]/25 bg-[var(--success-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--success-soft-text)]"
            >
              <CheckCircle2 strokeWidth={1.75} className="h-3 w-3" />
              <span>{isSolving ? "Running · Feasible" : "Feasible"}</span>
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span
              data-testid="stat-feasibility-chip"
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--neutral-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--neutral-soft-text)]"
            >
              Idle · Not solved
            </span>
          </span>
        )}

        {isSolving && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[var(--info-soft-bg)]"
          >
            <span className="animate-statstrip-bar block h-full w-1/3 rounded-full bg-[var(--selected)]" />
          </span>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Solution timing and engine details"
          className="absolute right-0 top-full z-40 mt-1.5 w-80 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[12px] leading-[1.4] shadow-[var(--shadow-float)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Solution Metrics · {execLabel}
            </span>
            <span className="font-medium text-[var(--text-secondary)]">{solverName}</span>
          </div>
          <dl className="mt-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">
                {isGeoMode ? "Total travel time" : "Total travel cost"}
              </dt>
              <dd className="tabular-nums font-semibold text-[var(--text-primary)]">
                {travelDisplay ?? "—"}
              </dd>
            </div>
            {isGeoMode && (
              <div className="flex items-center justify-between">
                <dt className="text-[var(--text-secondary)]">Total distance ({distanceSourceLabel})</dt>
                <dd className="tabular-nums font-medium text-[var(--text-primary)]">
                  {distanceDisplay ?? "—"}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">Completion / makespan</dt>
              <dd className="tabular-nums text-[var(--text-primary)]">
                {hasSolvedResult ? formatObjective(completionTime, objectiveUnit, "kpi") : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">Waiting time</dt>
              <dd className="tabular-nums text-[var(--text-primary)]">
                {hasSolvedResult ? formatObjective(waitingTime, objectiveUnit, "kpi") : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">Service duration total</dt>
              <dd className="tabular-nums text-[var(--text-primary)]">
                {hasSolvedResult ? formatObjective(serviceTime, objectiveUnit, "kpi") : "—"}
              </dd>
            </div>
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">Solver runtime</dt>
              <dd className="tabular-nums text-[var(--text-primary)]">
                {hasSolvedResult
                  ? `Solved in ${formatSolvedRuntime(runtimeMs)} · ${iterations?.toLocaleString() ?? "—"} iters`
                  : `${stopCount} stops ready`}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[var(--text-secondary)]">Feasibility</dt>
              <dd className="tabular-nums text-[var(--text-primary)]">
                {violatedCount} violated · {tightCount} tight
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
