"use client";

import React from "react";
import { X } from "lucide-react";
import { MAP_FLOATING_PANEL_CLASS } from "./floating-styles";

export type LegendStatusFilter = "feasible" | "tight" | "violated" | null;

export interface MapLegendProps {
  mode: "geo" | "canvas";
  hasSolvedResult: boolean;
  feasibleCount: number;
  tightCount: number;
  violatedCount: number;
  unvisitedCount?: number;
  canvasWidth: number;
  interactiveFilter?: LegendStatusFilter;
  onToggleFilter?: (next: "feasible" | "tight" | "violated") => void;
  hasNodes?: boolean;
  preSolveHintText?: string;
  hintDismissed?: boolean;
  onDismissHint?: () => void;
}

/**
 * Group A — Standalone bottom-left Map Status / Legend card.
 * Positioned independently from PlaybackPanel and MapToolbar so zero collisions occur across
 * 1024px–1920px viewports. Adapts between labeled and compact numeric badges by canvas width.
 */
export function MapLegend({
  mode,
  hasSolvedResult,
  feasibleCount,
  tightCount,
  violatedCount,
  unvisitedCount = 0,
  canvasWidth,
  interactiveFilter = null,
  onToggleFilter,
  hasNodes = true,
  preSolveHintText,
  hintDismissed = false,
  onDismissHint,
}: MapLegendProps) {
  const showLabels = canvasWidth >= 850;

  if (!hasSolvedResult && mode === "geo" && hintDismissed) {
    return null;
  }

  const testId = mode === "geo" ? "geo-status-legend" : "canvas-status-legend";

  return (
    <div
      data-testid={hasSolvedResult ? testId : mode === "geo" ? "geo-hint-pill" : testId}
      role="group"
      aria-label="Map status legend"
      className={`pointer-events-auto flex h-9 max-w-full shrink-0 items-center gap-2 px-2.5 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS}`}
    >
      {hasSolvedResult ? (
        <div className="flex items-center gap-2 text-[var(--text-primary)]">
          {onToggleFilter ? (
            <>
              <button
                type="button"
                aria-pressed={interactiveFilter === "feasible"}
                onClick={() => onToggleFilter("feasible")}
                title={`Feasible stops (${feasibleCount}) — click to isolate`}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-opacity hover:bg-[var(--bg-subtle)] ${
                  interactiveFilter === "feasible"
                    ? "bg-[var(--bg-subtle)] font-semibold"
                    : interactiveFilter !== null
                      ? "opacity-50"
                      : ""
                }`}
              >
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#147A46]" />
                {showLabels && <span>Feasible</span>}
                <span className="tabular-nums font-semibold">{feasibleCount}</span>
              </button>

              <button
                type="button"
                aria-pressed={interactiveFilter === "tight"}
                onClick={() => onToggleFilter("tight")}
                title={`Tight stops (${tightCount}) — click to isolate`}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-opacity hover:bg-[var(--bg-subtle)] ${
                  interactiveFilter === "tight"
                    ? "bg-[var(--bg-subtle)] font-semibold"
                    : interactiveFilter !== null
                      ? "opacity-50"
                      : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[#D98A20]"
                >
                  <svg viewBox="0 0 8 8" className="h-1.5 w-1.5 fill-white">
                    <path d="M4 1.5 L6.8 6.5 H1.2 Z" />
                  </svg>
                </span>
                {showLabels && <span>Tight</span>}
                <span className="tabular-nums font-semibold">{tightCount}</span>
              </button>

              <button
                type="button"
                aria-pressed={interactiveFilter === "violated"}
                onClick={() => onToggleFilter("violated")}
                title={`Violated stops (${violatedCount}) — click to isolate`}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-opacity hover:bg-[var(--bg-subtle)] ${
                  interactiveFilter === "violated"
                    ? "bg-[var(--bg-subtle)] font-semibold"
                    : interactiveFilter !== null
                      ? "opacity-50"
                      : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[#DC2626]"
                >
                  <svg viewBox="0 0 8 8" className="h-1.5 w-1.5 stroke-white" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M2 2 L6 6 M6 2 L2 6" />
                  </svg>
                </span>
                {showLabels && <span>Violated</span>}
                <span className="tabular-nums font-semibold">{violatedCount}</span>
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5" title={`Feasible stops: ${feasibleCount}`}>
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#147A46]" />
                {showLabels && <span>Feasible</span>}
                <span className="tabular-nums font-semibold">{feasibleCount}</span>
              </span>

              <span className="inline-flex items-center gap-1.5" title={`Tight stops: ${tightCount}`}>
                <span
                  aria-hidden="true"
                  className="inline-flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[#D98A20]"
                >
                  <svg viewBox="0 0 8 8" className="h-1.5 w-1.5 fill-white">
                    <path d="M4 1.5 L6.8 6.5 H1.2 Z" />
                  </svg>
                </span>
                {showLabels && <span>Tight</span>}
                <span className="tabular-nums font-semibold">{tightCount}</span>
              </span>

              <span className="inline-flex items-center gap-1.5" title={`Violated stops: ${violatedCount}`}>
                <span
                  aria-hidden="true"
                  className="inline-flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[#DC2626]"
                >
                  <svg viewBox="0 0 8 8" className="h-1.5 w-1.5 stroke-white" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M2 2 L6 6 M6 2 L2 6" />
                  </svg>
                </span>
                {showLabels && <span>Violated</span>}
                <span className="tabular-nums font-semibold">{violatedCount}</span>
              </span>
            </>
          )}

          {unvisitedCount > 0 && (
            <span className="inline-flex items-center gap-1.5" title={`Unvisited stops: ${unvisitedCount}`}>
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full border border-dashed border-[#737373] bg-[var(--bg-surface)]"
              />
              {showLabels && <span>Unvisited</span>}
              <span className="tabular-nums font-semibold">{unvisitedCount}</span>
            </span>
          )}
        </div>
      ) : mode === "canvas" && hasNodes ? (
        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1" title="Early time windows">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            {showLabels && <span>Early</span>}
          </span>
          <span className="inline-flex items-center gap-1" title="Mid-early time windows">
            <span className="h-2 w-2 rounded-full bg-[#3B82F6]" />
            {showLabels && <span>Mid-Early</span>}
          </span>
          <span className="inline-flex items-center gap-1" title="Mid-late time windows">
            <span className="h-2 w-2 rounded-full bg-[#6366F1]" />
            {showLabels && <span>Mid-Late</span>}
          </span>
          <span className="inline-flex items-center gap-1" title="Late time windows">
            <span className="h-2 w-2 rounded-full bg-[#D98A20]" />
            {showLabels && <span>Late</span>}
          </span>
        </div>
      ) : preSolveHintText ? (
        <div className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text-secondary)]">
          <span className="truncate">{preSolveHintText}</span>
          {onDismissHint && (
            <button
              type="button"
              aria-label="Dismiss map hint"
              onClick={onDismissHint}
              className="cursor-pointer rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X strokeWidth={1.5} className="h-3 w-3" />
            </button>
          )}
        </div>
      ) : (
        <span className="text-[var(--text-secondary)]">Ready</span>
      )}
    </div>
  );
}
