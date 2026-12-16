"use client";

import React, { useEffect, useRef } from "react";
import { SkipBack, SkipForward } from "lucide-react";
import { computeEdgeDiff } from "@/lib/edge-diff";
import { formatDurationCompact } from "@/lib/geo-time";
import { useWorkbenchStore } from "@/store/workbench-store";
import { MAP_FLOATING_PANEL_CLASS } from "./floating-styles";

export type ScaleMode = "uniform" | "elapsed";

interface SourceStyle {
  label: string;
  pillClass: string;
  dotColor: string;
}

const SOURCE_STYLES: Record<string, SourceStyle> = {
  initial_heuristic: {
    label: "initial_heuristic",
    pillClass: "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]",
    dotColor: "#C8102E",
  },
  initial_heuristic_vnd: {
    label: "initial_heuristic_vnd",
    pillClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    dotColor: "#3478F6",
  },
  partial_init_repair: {
    label: "partial_init_repair",
    pillClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    dotColor: "#0EA5E9",
  },
  alns_destroy_repair: {
    label: "alns_destroy_repair",
    pillClass: "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]",
    dotColor: "#147A46",
  },
  alns_tw_px: {
    label: "alns_tw_px",
    pillClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    dotColor: "#3478F6",
  },
  tw_px_restart: {
    label: "tw_px_restart",
    pillClass: "bg-[var(--bg-subtle)] text-[var(--text-primary)]",
    dotColor: "#6366F1",
  },
  perturbation_restart: {
    label: "perturbation_restart",
    pillClass: "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]",
    dotColor: "#D98A20",
  },
  feasibility_restoration: {
    label: "feasibility_restoration",
    pillClass: "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]",
    dotColor: "#DC2626",
  },
};

function getSourceStyle(source: string): SourceStyle {
  return (
    SOURCE_STYLES[source] ?? {
      label: source,
      pillClass: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
      dotColor: "#737373",
    }
  );
}

export function formatSolvedDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export interface StepLogPopoverProps {
  open: boolean;
  onClose: () => void;
  scaleMode: ScaleMode;
  onChangeScaleMode: (mode: ScaleMode) => void;
}

/**
 * Floating snapshot inspection card surfacing backend iteration, runtime, operator provenance,
 * edge diff summary, and timeline scale mode.
 */
export function StepLogPopover({
  open,
  onClose,
  scaleMode,
  onChangeScaleMode,
}: StepLogPopoverProps) {
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const status = useWorkbenchStore((s) => s.status);
  const instance = useWorkbenchStore((s) => s.instance);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const total = snapshots.length;
  const isSolving = status === "running" || status === "queued";
  const isLive = replayIndex === -1 && isSolving;
  const isGeo = instance?.coordinateSource === "geo";

  const activeIdx =
    total === 0
      ? -1
      : replayIndex < 0 || replayIndex >= total
        ? total - 1
        : replayIndex;

  const activeSnap = activeIdx >= 0 ? (snapshots[activeIdx] ?? null) : null;
  const prevSnap = activeIdx > 0 ? (snapshots[activeIdx - 1] ?? null) : null;
  const edgeDiff = activeSnap
    ? computeEdgeDiff(prevSnap ? prevSnap.route : null, activeSnap.route, instance?.n ?? activeSnap.route.length)
    : null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || total < 2) return null;

  const sourceStyle = activeSnap ? getSourceStyle(activeSnap.source) : null;
  const costText = activeSnap
    ? isGeo
      ? formatDurationCompact(activeSnap.travelCost)
      : activeSnap.travelCost.toLocaleString("en-US")
    : "—";

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label="Snapshot technical details"
      data-testid="step-log-popover"
      className={`pointer-events-auto absolute bottom-full right-0 z-30 mb-2 w-72 p-3 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS}`}
    >
      <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
        <span className="font-semibold text-[var(--text-primary)]">Snapshot Step Log</span>
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setReplayIndex(0)}
            disabled={activeIdx <= 0}
            title="Jump to First Snapshot"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setReplayIndex(isSolving ? -1 : total - 1)}
            disabled={isSolving ? isLive : activeIdx >= total - 1}
            title={isSolving ? "Jump to Live" : "Jump to Last Snapshot"}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">Objective</span>
          <span className="tabular-nums font-medium text-[var(--text-primary)]">{costText}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">Iteration</span>
          <span className="tabular-nums text-[var(--text-primary)]">
            {activeSnap ? activeSnap.iter.toLocaleString("en-US") : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">Timing</span>
          <span className="tabular-nums text-[var(--text-primary)]">
            {activeSnap ? `Solved in ${formatSolvedDuration(activeSnap.elapsedMs)}` : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-secondary)]">Source</span>
          {sourceStyle ? (
            <span
              className={`tabular-nums inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${sourceStyle.pillClass}`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: sourceStyle.dotColor }}
              />
              {sourceStyle.label}
            </span>
          ) : (
            <span className="text-[var(--text-secondary)]">—</span>
          )}
        </div>
        {edgeDiff && (
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Edge Delta</span>
            <span className="tabular-nums font-mono text-[11px] text-[var(--text-primary)]">
              <span className="text-[#3478F6]">+{edgeDiff.addedCount}</span>
              {" / "}
              <span className="text-[#DC2626]">−{edgeDiff.removedCount}</span>
            </span>
          </div>
        )}
        {activeSnap?.destroyOp && (
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Destroy Op</span>
            <span className="tabular-nums text-[var(--text-primary)]">{activeSnap.destroyOp}</span>
          </div>
        )}
        {activeSnap?.repairOp && (
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Repair Op</span>
            <span className="tabular-nums text-[var(--text-primary)]">{activeSnap.repairOp}</span>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
          <span className="text-[var(--text-secondary)]">Timeline Scale</span>
          <div
            className="inline-flex items-center rounded-lg bg-[var(--bg-subtle)] p-0.5"
            role="group"
            aria-label="Timeline scale mode"
          >
            {(["uniform", "elapsed"] as const).map((mode) => {
              const selected = scaleMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeScaleMode(mode)}
                  className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    selected
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                      : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {mode === "uniform" ? "Uniform" : "Elapsed"}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
