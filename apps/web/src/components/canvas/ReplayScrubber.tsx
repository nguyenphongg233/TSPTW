"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { computeEdgeDiff } from "@/lib/edge-diff";
import { useWorkbenchStore } from "@/store/workbench-store";

type PlaybackSpeed = 0.5 | 1 | 2 | 4;
type ScaleMode = "uniform" | "elapsed";

const SPEED_OPTIONS: readonly PlaybackSpeed[] = [0.5, 1, 2, 4];
const BASE_STEP_MS = 800;

interface SourceStyle {
  label: string;
  pillClass: string;
  dotColor: string;
}

const SOURCE_STYLES: Record<string, SourceStyle> = {
  initial_heuristic: {
    label: "initial_heuristic",
    pillClass: "border-[var(--accent-brand)]/40 bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]",
    dotColor: "#047857",
  },
  initial_heuristic_vnd: {
    label: "initial_heuristic_vnd",
    pillClass: "border-[var(--diff-added)]/40 bg-[var(--diff-added-bg)] text-[var(--diff-added)]",
    dotColor: "#155E75",
  },
  partial_init_repair: {
    label: "partial_init_repair",
    pillClass: "border-[var(--diff-added)]/40 bg-[var(--diff-added-bg)] text-[var(--diff-added)]",
    dotColor: "#0EA5E9",
  },
  alns_destroy_repair: {
    label: "alns_destroy_repair",
    pillClass: "border-[var(--status-feasible)]/40 bg-[var(--status-feasible-bg)] text-[var(--status-feasible)]",
    dotColor: "#10B981",
  },
  alns_tw_px: {
    label: "alns_tw_px",
    pillClass: "border-[var(--diff-added)]/40 bg-[var(--diff-added-bg)] text-[var(--diff-added)]",
    dotColor: "#22D3EE",
  },
  tw_px_restart: {
    label: "tw_px_restart",
    pillClass:
      "border-violet-600/40 bg-violet-50 text-violet-800 [data-theme=dark]_&:border-violet-400/40 [data-theme=dark]_&:bg-violet-950/60 [data-theme=dark]_&:text-violet-300",
    dotColor: "#8B5CF6",
  },
  perturbation_restart: {
    label: "perturbation_restart",
    pillClass: "border-[var(--status-tight)]/40 bg-[var(--status-tight-bg)] text-[var(--status-tight)]",
    dotColor: "#F59E0B",
  },
  feasibility_restoration: {
    label: "feasibility_restoration",
    pillClass: "border-[var(--status-violated)]/40 bg-[var(--status-violated-bg)] text-[var(--status-violated)]",
    dotColor: "#F43F5E",
  },
};

function getSourceStyle(source: string): SourceStyle {
  return (
    SOURCE_STYLES[source] ?? {
      label: source,
      pillClass: "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
      dotColor: "#78716C",
    }
  );
}

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatCost(cost: number): string {
  if (!Number.isFinite(cost)) return "—";
  return cost.toLocaleString("en-US");
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return target.closest("[contenteditable='true']") !== null;
}

export function ReplayScrubber() {
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const status = useWorkbenchStore((s) => s.status);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const instance = useWorkbenchStore((s) => s.instance);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const setShowEdgeDiff = useWorkbenchStore((s) => s.setShowEdgeDiff);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [scaleMode, setScaleMode] = useState<ScaleMode>("uniform");

  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const total = snapshots.length;
  const isSolving = status === "running" || status === "queued";
  const isLive = replayIndex === -1 && isSolving;
  const isDisabled = total <= 1;

  const activeIdx =
    total === 0
      ? -1
      : replayIndex < 0 || replayIndex >= total
        ? total - 1
        : replayIndex;

  const activeSnap = activeIdx >= 0 ? (snapshots[activeIdx] ?? null) : null;
  const prevSnap = activeIdx > 0 ? (snapshots[activeIdx - 1] ?? null) : null;

  const edgeDiff = useMemo(() => {
    if (!activeSnap) return null;
    const nodeCount = instance?.n ?? activeSnap.route.length;
    return computeEdgeDiff(prevSnap ? prevSnap.route : null, activeSnap.route, nodeCount);
  }, [activeSnap, prevSnap, instance?.n]);

  const dotPositions = useMemo(() => {
    if (total === 0) return [] as number[];
    if (total === 1) return [0];

    if (scaleMode === "elapsed") {
      const firstMs = snapshots[0]?.elapsedMs ?? 0;
      const lastMs = snapshots[total - 1]?.elapsedMs ?? 0;
      const span = lastMs - firstMs;
      if (span > 0 && Number.isFinite(span)) {
        return snapshots.map((snap) => {
          const ratio = (snap.elapsedMs - firstMs) / span;
          return Math.max(0, Math.min(100, ratio * 100));
        });
      }
    }

    return snapshots.map((_, idx) => (idx / (total - 1)) * 100);
  }, [snapshots, total, scaleMode]);

  const activePercent = activeIdx >= 0 ? (dotPositions[activeIdx] ?? 0) : 0;

  useEffect(() => {
    if (total <= 1 && isPlaying) {
      setIsPlaying(false);
    }
  }, [total, isPlaying]);

  useEffect(() => {
    if (!isPlaying) return;

    const intervalMs = Math.max(50, Math.round(BASE_STEP_MS / speed));
    const timer = window.setInterval(() => {
      const state = useWorkbenchStore.getState();
      const count = state.snapshots.length;
      if (count <= 1) {
        setIsPlaying(false);
        return;
      }

      const currentIdx =
        state.replayIndex < 0 || state.replayIndex >= count
          ? count - 1
          : state.replayIndex;
      const nextIdx = currentIdx + 1;

      if (nextIdx >= count - 1) {
        state.setReplayIndex(count - 1);
        setIsPlaying(false);
      } else {
        state.setReplayIndex(nextIdx);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, speed]);

  const handleFirst = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying(false);
    setReplayIndex(0);
  }, [total, setReplayIndex]);

  const handlePrev = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying(false);
    const nextIdx = Math.max(0, activeIdx - 1);
    setReplayIndex(nextIdx);
  }, [total, activeIdx, setReplayIndex]);

  const handleNext = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying(false);
    const nextIdx = Math.min(total - 1, activeIdx + 1);
    setReplayIndex(nextIdx);
  }, [total, activeIdx, setReplayIndex]);

  const handleLastOrLive = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying(false);
    setReplayIndex(isSolving ? -1 : total - 1);
  }, [total, isSolving, setReplayIndex]);

  const handleTogglePlay = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying((prev) => {
      if (prev) return false;
      const state = useWorkbenchStore.getState();
      const count = state.snapshots.length;
      const currentIdx =
        state.replayIndex < 0 || state.replayIndex >= count
          ? count - 1
          : state.replayIndex;
      if (currentIdx >= count - 1) {
        state.setReplayIndex(0);
      } else if (state.replayIndex < 0) {
        state.setReplayIndex(currentIdx);
      }
      return true;
    });
  }, [total]);

  const handleToggleEdgeDiff = useCallback(() => {
    setShowEdgeDiff(!showEdgeDiff);
  }, [showEdgeDiff, setShowEdgeDiff]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;

      if (event.code === "Space") {
        if (total <= 1) return;
        event.preventDefault();
        handleTogglePlay();
      } else if (event.code === "ArrowLeft") {
        if (total <= 1) return;
        event.preventDefault();
        handlePrev();
      } else if (event.code === "ArrowRight") {
        if (total <= 1) return;
        event.preventDefault();
        handleNext();
      } else if (event.code === "KeyD") {
        event.preventDefault();
        const cur = useWorkbenchStore.getState().showEdgeDiff;
        useWorkbenchStore.getState().setShowEdgeDiff(!cur);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [total, handleTogglePlay, handlePrev, handleNext]);

  const pickIndexFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;

      const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      let bestIdx = 0;
      let bestDist = Infinity;

      for (let i = 0; i < dotPositions.length; i++) {
        const dist = Math.abs((dotPositions[i] ?? 0) - pct);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      setIsPlaying(false);
      setReplayIndex(bestIdx);
    },
    [total, dotPositions, setReplayIndex],
  );

  const handleTrackPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (isDisabled) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      draggingRef.current = true;
      pickIndexFromClientX(event.clientX);
    },
    [isDisabled, pickIndexFromClientX],
  );

  const handleTrackPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current || isDisabled) return;
      pickIndexFromClientX(event.clientX);
    },
    [isDisabled, pickIndexFromClientX],
  );

  const handleTrackPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) {
      draggingRef.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  }, []);

  const costDelta =
    activeSnap && prevSnap ? activeSnap.travelCost - prevSnap.travelCost : null;
  const costPct =
    costDelta !== null && prevSnap && prevSnap.travelCost > 0
      ? (costDelta / prevSnap.travelCost) * 100
      : null;

  const sourceStyle = activeSnap ? getSourceStyle(activeSnap.source) : null;

  return (
    <div
      className="flex flex-col border-t px-3 py-2 select-none"
      style={{
        backgroundColor: "var(--bg-workbench)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      {/* Attribution Strip — Compact Single Row */}
      <div className="flex items-center justify-between gap-2 pb-1.5 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {/* Snapshot Counter */}
          <span
            className="font-mono-tabular inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold"
            style={{
              backgroundColor: "var(--bg-elevated)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <span style={{ color: "var(--text-muted)" }}>Snapshot</span>
            <span>
              {total > 0 ? activeIdx + 1 : 0} / {total}
            </span>
          </span>

          {/* Iter & Elapsed */}
          <span
            className="font-mono-tabular shrink-0 whitespace-nowrap text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            iter{" "}
            <span style={{ color: "var(--text-primary)" }}>
              {activeSnap ? activeSnap.iter.toLocaleString("en-US") : "—"}
            </span>
          </span>
          <span
            className="font-mono-tabular shrink-0 whitespace-nowrap text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            {activeSnap ? formatElapsed(activeSnap.elapsedMs) : "—"}
          </span>

          {/* Cost Transition */}
          <span
            className="font-mono-tabular inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            {activeSnap && prevSnap ? (
              <>
                <span style={{ color: "var(--text-muted)" }}>
                  {formatCost(prevSnap.travelCost)}
                </span>
                <span style={{ color: "var(--text-muted)" }}>→</span>
                <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                  {formatCost(activeSnap.travelCost)}
                </span>
                {costDelta !== null && (
                  <span
                    className="font-medium"
                    style={{
                      color:
                        costDelta < 0
                          ? "var(--status-feasible)"
                          : costDelta > 0
                            ? "var(--status-violated)"
                            : "var(--text-muted)",
                    }}
                  >
                    Δ{costDelta > 0 ? `+${costDelta}` : costDelta}
                    {costPct !== null && Number.isFinite(costPct) && Math.abs(costPct) >= 0.05
                      ? ` (${costPct > 0 ? "+" : ""}${costPct.toFixed(1)}%)`
                      : ""}
                  </span>
                )}
              </>
            ) : activeSnap ? (
              <>
                <span style={{ color: "var(--text-muted)" }}>cost</span>
                <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                  {formatCost(activeSnap.travelCost)}
                </span>
                <span style={{ color: "var(--text-muted)" }}>(baseline)</span>
              </>
            ) : (
              <span style={{ color: "var(--text-muted)" }}>cost —</span>
            )}
          </span>

          {/* Edge Diff Summary Badges */}
          <span
            className="font-mono-tabular inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs"
            title="Directed edge changes relative to previous snapshot"
          >
            <span className="inline-flex items-center rounded border border-[var(--diff-added)]/40 bg-[var(--diff-added-bg)] px-1.5 py-0.5 font-semibold text-[var(--diff-added)]">
              +{edgeDiff ? edgeDiff.addedCount : 0}
            </span>
            <span className="inline-flex items-center rounded border border-[var(--diff-removed)]/40 bg-[var(--diff-removed-bg)] px-1.5 py-0.5 font-semibold text-[var(--diff-removed)]">
              -{edgeDiff ? edgeDiff.removedCount : 0}
            </span>
            <span style={{ color: "var(--text-muted)" }}>edges</span>
          </span>

          {/* Source & Operator Pill */}
          {sourceStyle && (
            <span
              className={`font-mono-tabular inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium ${sourceStyle.pillClass}`}
              title={[
                sourceStyle.label,
                activeSnap?.destroyOp ? `Destroy: ${activeSnap.destroyOp}` : null,
                activeSnap?.repairOp ? `Repair: ${activeSnap.repairOp}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: sourceStyle.dotColor }}
              />
              <span>{sourceStyle.label}</span>
              {(activeSnap?.destroyOp || activeSnap?.repairOp) && (
                <span className="hidden opacity-80 2xl:inline">
                  · {[activeSnap?.destroyOp, activeSnap?.repairOp].filter(Boolean).join(" / ")}
                </span>
              )}
            </span>
          )}
        </div>

        {/* Edge Diff Toggle Pill */}
        <button
          type="button"
          onClick={handleToggleEdgeDiff}
          aria-pressed={showEdgeDiff}
          className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
            showEdgeDiff
              ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
              : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
          title="Spotlight added (blue) and removed (red dashed) edges, dimming unchanged stops (D)"
        >
          <GitCompareArrows className="h-3.5 w-3.5" />
          <span>Edge Diff</span>
          <kbd
            className="font-mono-tabular rounded border px-1 text-[11px]"
            style={{
              backgroundColor: showEdgeDiff ? "rgba(255, 255, 255, 0.16)" : "var(--bg-workbench)",
              borderColor: showEdgeDiff ? "rgba(255, 255, 255, 0.35)" : "var(--border-subtle)",
              color: showEdgeDiff ? "#FFFFFF" : "var(--text-secondary)",
            }}
          >
            D
          </kbd>
        </button>
      </div>

      {/* Transport & Timeline Row */}
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Transport Controls */}
        <div
          className="inline-flex items-center gap-0.5 rounded-md border p-0.5"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <button
            type="button"
            onClick={handleFirst}
            disabled={isDisabled || activeIdx <= 0}
            aria-label="First snapshot"
            title="First snapshot (|<)"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handlePrev}
            disabled={isDisabled || activeIdx <= 0}
            aria-label="Previous snapshot"
            title="Previous snapshot (Left Arrow)"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isDisabled}
            aria-label={isPlaying ? "Pause replay" : "Play replay"}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
            className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded transition-colors disabled:cursor-not-allowed disabled:opacity-35"
            style={{
              backgroundColor: isPlaying ? "var(--cta-primary)" : "transparent",
              color: isPlaying ? "var(--cta-primary-text)" : "var(--text-primary)",
            }}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={isDisabled || activeIdx >= total - 1}
            aria-label="Next snapshot"
            title="Next snapshot (Right Arrow)"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleLastOrLive}
            disabled={isDisabled || (isSolving ? isLive : activeIdx >= total - 1)}
            aria-label={isSolving ? "Jump to Live" : "Last snapshot"}
            title={isSolving ? "Jump to Live (>|)" : "Last snapshot (>|)"}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Live Badge */}
        {isLive && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-feasible)]/40 bg-[var(--status-feasible-bg)] px-2 py-0.5 text-xs font-semibold tracking-wider text-[var(--status-feasible)]"
            aria-live="polite"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--status-feasible)]" />
            LIVE
          </span>
        )}

        {/* Interactive Range & Dot Timeline Track */}
        <div
          ref={trackRef}
          role="slider"
          aria-label="Solution snapshot timeline"
          aria-valuemin={total > 0 ? 1 : 0}
          aria-valuemax={total}
          aria-valuenow={total > 0 ? activeIdx + 1 : 0}
          aria-disabled={isDisabled}
          tabIndex={isDisabled ? -1 : 0}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          className={`relative flex h-7 min-w-[140px] flex-1 items-center px-2 ${
            isDisabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"
          }`}
        >
          {/* Base Rail */}
          <div
            className="relative h-1.5 w-full rounded-full"
            style={{ backgroundColor: "var(--border-subtle)" }}
          >
            {/* Active Progress Fill */}
            <div
              className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-75"
              style={{
                width: `${total > 1 ? activePercent : 0}%`,
                backgroundColor: "var(--accent-brand)",
              }}
            />

            {/* Snapshot Dots */}
            {snapshots.map((snap, idx) => {
              const pos = dotPositions[idx] ?? 0;
              const style = getSourceStyle(snap.source);
              const isActive = idx === activeIdx;

              return (
                <button
                  key={snap.seq}
                  type="button"
                  disabled={isDisabled}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isDisabled) return;
                    setIsPlaying(false);
                    setReplayIndex(idx);
                  }}
                  aria-label={`Jump to snapshot ${idx + 1}: ${snap.source}, cost ${snap.travelCost}`}
                  title={`#${idx + 1} · ${snap.source} · cost ${formatCost(snap.travelCost)} · ${formatElapsed(snap.elapsedMs)}`}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                    isActive
                      ? "z-20 h-3 w-3 scale-110 ring-2 ring-white/90"
                      : "z-10 h-2 w-2 hover:scale-125"
                  } ${isDisabled ? "cursor-not-allowed" : "cursor-pointer"}`}
                  style={{
                    left: `${pos}%`,
                    backgroundColor: style.dotColor,
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Speed Selector */}
        <div
          className="inline-flex items-center rounded-md border p-0.5 text-xs"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
          role="group"
          aria-label="Replay speed"
        >
          {SPEED_OPTIONS.map((opt) => {
            const selected = speed === opt;
            return (
              <button
                key={opt}
                type="button"
                disabled={isDisabled}
                onClick={() => setSpeed(opt)}
                className="font-mono-tabular cursor-pointer rounded px-1.5 py-0.5 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                style={{
                  backgroundColor: selected ? "var(--cta-primary)" : "transparent",
                  color: selected ? "var(--cta-primary-text)" : "var(--text-secondary)",
                }}
              >
                {opt}x
              </button>
            );
          })}
        </div>

        {/* Scale Mode Toggle */}
        <div
          className="inline-flex items-center rounded-md border p-0.5 text-xs"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
          role="group"
          aria-label="Timeline scale mode"
        >
          {(["uniform", "elapsed"] as const).map((mode) => {
            const selected = scaleMode === mode;
            return (
              <button
                key={mode}
                type="button"
                disabled={isDisabled}
                onClick={() => setScaleMode(mode)}
                className="cursor-pointer rounded px-1.5 py-0.5 font-medium capitalize transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                style={{
                  backgroundColor: selected ? "var(--bg-hover)" : "transparent",
                  color: selected ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                {mode === "uniform" ? "Uniform" : "Elapsed"}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
