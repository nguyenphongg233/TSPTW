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
  SlidersHorizontal,
} from "lucide-react";
import { computeEdgeDiff } from "@/lib/edge-diff";
import {
  formatDurationCompact,
  formatSignedDurationCompact,
} from "@/lib/geo-time";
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
    pillClass: "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]",
    dotColor: "#059669",
  },
  initial_heuristic_vnd: {
    label: "initial_heuristic_vnd",
    pillClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    dotColor: "#3B82F6",
  },
  partial_init_repair: {
    label: "partial_init_repair",
    pillClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    dotColor: "#0EA5E9",
  },
  alns_destroy_repair: {
    label: "alns_destroy_repair",
    pillClass: "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]",
    dotColor: "#059669",
  },
  alns_tw_px: {
    label: "alns_tw_px",
    pillClass: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
    dotColor: "#3B82F6",
  },
  tw_px_restart: {
    label: "tw_px_restart",
    pillClass: "bg-[var(--bg-subtle)] text-[var(--text-primary)]",
    dotColor: "#6366F1",
  },
  perturbation_restart: {
    label: "perturbation_restart",
    pillClass: "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]",
    dotColor: "#F59E0B",
  },
  feasibility_restoration: {
    label: "feasibility_restoration",
    pillClass: "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]",
    dotColor: "#F43F5E",
  },
};

function getSourceStyle(source: string): SourceStyle {
  return (
    SOURCE_STYLES[source] ?? {
      label: source,
      pillClass: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
      dotColor: "#64748B",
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

function formatDelta(delta: number): string {
  if (delta < 0) return `−${Math.abs(delta).toLocaleString("en-US")}`;
  if (delta > 0) return `+${delta.toLocaleString("en-US")}`;
  return "0";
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
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const setShowEdgeDiff = useWorkbenchStore((s) => s.setShowEdgeDiff);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [scaleMode, setScaleMode] = useState<ScaleMode>("uniform");
  const [detailsOpen, setDetailsOpen] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const detailsRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const total = snapshots.length;
  const isSolving = status === "running" || status === "queued";
  const isLive = replayIndex === -1 && isSolving;
  const isDisabled = total <= 1;
  const isGeo = instance?.coordinateSource === "geo";

  const displayCost = (cost: number): string =>
    isGeo && Number.isFinite(cost) ? formatDurationCompact(cost) : formatCost(cost);

  const displayDelta = (delta: number): string =>
    isGeo && Number.isFinite(delta) ? formatSignedDurationCompact(delta) : formatDelta(delta);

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
    if (!detailsOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (detailsRef.current && !detailsRef.current.contains(event.target as Node)) {
        setDetailsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailsOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [detailsOpen]);

  useEffect(() => {
    if (uiMode !== "advanced" && detailsOpen) {
      setDetailsOpen(false);
    }
  }, [uiMode, detailsOpen]);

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
  const sourceStyle = activeSnap ? getSourceStyle(activeSnap.source) : null;
  const addedCount = edgeDiff ? edgeDiff.addedCount : 0;
  const removedCount = edgeDiff ? edgeDiff.removedCount : 0;

  return (
    <div className="flex h-14 w-full shrink-0 items-center justify-between gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] select-none">
      {/* Left & Center Group: Transport + Speed + Interactive Slider */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--bg-subtle)] p-0.5">
          <button
            type="button"
            onClick={handlePrev}
            disabled={isDisabled || activeIdx <= 0}
            aria-label="Previous snapshot"
            title={
              isDisabled
                ? "Run the solver to record snapshots"
                : "Previous snapshot (Left Arrow)"
            }
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isDisabled}
            aria-label={isPlaying ? "Pause replay" : "Play replay"}
            title={
              isDisabled
                ? "Run the solver to record snapshots"
                : isPlaying
                  ? "Pause (Space)"
                  : "Play (Space)"
            }
            className="inline-flex h-7 w-8 cursor-pointer items-center justify-center rounded-md bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)] transition-colors hover:bg-[var(--accent-soft-bg)]/80 disabled:cursor-not-allowed disabled:opacity-35"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={isDisabled || activeIdx >= total - 1}
            aria-label="Next snapshot"
            title={
              isDisabled
                ? "Run the solver to record snapshots"
                : "Next snapshot (Right Arrow)"
            }
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Speed Segmented Control */}
        <div
          className="inline-flex shrink-0 items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-xs"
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
                title={isDisabled ? "Run the solver to record snapshots" : `Playback speed ${opt}x`}
                onClick={() => setSpeed(opt)}
                className={`font-mono-tabular cursor-pointer rounded-md px-1.5 py-0.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  selected
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                    : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt}x
              </button>
            );
          })}
        </div>

        {isLive && (
          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--success-soft-text)]"
            aria-live="polite"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--success-soft-text)]" />
            LIVE
          </span>
        )}

        {/* Interactive Snapshot Slider */}
        <div
          ref={trackRef}
          role="slider"
          aria-label="Solution snapshot timeline"
          aria-valuemin={total > 0 ? 1 : 0}
          aria-valuemax={total}
          aria-valuenow={total > 0 ? activeIdx + 1 : 0}
          aria-disabled={isDisabled}
          tabIndex={isDisabled ? -1 : 0}
          title={isDisabled ? "Run the solver to record snapshots" : undefined}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          className={`relative flex h-7 min-w-[110px] flex-1 items-center px-2 ${
            isDisabled ? "cursor-not-allowed" : "cursor-pointer"
          }`}
        >
          <div className="relative h-1.5 w-full rounded-full bg-[var(--bg-surface-muted)]">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent-brand)] transition-[width] duration-75"
              style={{ width: `${total > 1 ? activePercent : 0}%` }}
            />

            {snapshots.map((snap, idx) => {
              const pos = dotPositions[idx] ?? 0;
              const isActive = idx === activeIdx;
              const prev = idx > 0 ? snapshots[idx - 1] : null;
              const isImproving = prev ? snap.travelCost < prev.travelCost : false;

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
                  aria-label={`Jump to snapshot ${idx + 1}: cost ${snap.travelCost}`}
                  title={`Snapshot ${idx + 1}/${total} · cost ${displayCost(snap.travelCost)} · ${formatElapsed(snap.elapsedMs)}`}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                    isActive
                      ? "z-20 h-3 w-3 scale-110 bg-[var(--accent-brand)] ring-2 ring-[var(--bg-surface)]"
                      : isImproving
                        ? "z-10 h-2 w-2 bg-[var(--status-feasible)] hover:scale-125"
                        : "z-10 h-1.5 w-1.5 bg-[var(--border-strong)] hover:scale-125"
                  } ${isDisabled ? "cursor-not-allowed" : "cursor-pointer"}`}
                  style={{ left: `${pos}%` }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Group: Snapshot Counter, Cost Transition, Δ, Edge Diff (+a / −r), Details (Advanced) */}
      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
        <span className="font-mono-tabular rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
          Snapshot{" "}
          <span className="font-semibold text-[var(--text-primary)]">
            {total > 0 ? activeIdx + 1 : 0}/{total}
          </span>
        </span>

        <span className="font-mono-tabular inline-flex items-center gap-1.5 text-xs">
          {activeSnap && prevSnap ? (
            <>
              <span className="text-[var(--text-muted)]">{displayCost(prevSnap.travelCost)}</span>
              <span className="text-[var(--text-muted)]">→</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {displayCost(activeSnap.travelCost)}
              </span>
              {costDelta !== null && (
                <span
                  className={`rounded-md px-1.5 py-0.5 font-semibold ${
                    costDelta < 0
                      ? "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                      : costDelta > 0
                        ? "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                        : "bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)]"
                  }`}
                >
                  Δ {displayDelta(costDelta)}
                </span>
              )}
            </>
          ) : activeSnap ? (
            <span className="font-semibold text-[var(--text-primary)]">
              {displayCost(activeSnap.travelCost)}
            </span>
          ) : (
            <span className="text-[var(--text-muted)]">—</span>
          )}
        </span>

        <button
          type="button"
          onClick={handleToggleEdgeDiff}
          aria-pressed={showEdgeDiff}
          title="Spotlight added (blue) and removed (rose dashed) edges (D)"
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
            showEdgeDiff
              ? "border-[var(--info-soft-text)]/20 bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]"
              : "border-transparent bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)] hover:text-[var(--text-primary)]"
          }`}
        >
          <GitCompareArrows className="h-3.5 w-3.5" />
          <span>Edge Diff</span>
          <span className="font-mono-tabular">
            (+{addedCount} / −{removedCount})
          </span>
        </button>

        {uiMode === "advanced" && (
          <div ref={detailsRef} className="relative">
            <button
              type="button"
              aria-expanded={detailsOpen}
              aria-label="Toggle step log"
              onClick={() => setDetailsOpen((prev) => !prev)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                detailsOpen
                  ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Step Log</span>
            </button>

            {detailsOpen && (
              <div
                role="region"
                aria-label="Snapshot technical details"
                className="absolute right-0 bottom-full z-30 mb-2 w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs shadow-[var(--shadow-float)]"
              >
                <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Snapshot Metadata
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleFirst}
                      disabled={isDisabled || activeIdx <= 0}
                      title={
                        isDisabled
                          ? "Run the solver to record snapshots"
                          : "Jump to First Snapshot"
                      }
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35"
                    >
                      <SkipBack className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleLastOrLive}
                      disabled={isDisabled || (isSolving ? isLive : activeIdx >= total - 1)}
                      title={
                        isDisabled
                          ? "Run the solver to record snapshots"
                          : isSolving
                            ? "Jump to Live"
                            : "Jump to Last Snapshot"
                      }
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Iteration</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {activeSnap ? activeSnap.iter.toLocaleString("en-US") : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Elapsed</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {activeSnap ? formatElapsed(activeSnap.elapsedMs) : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Source</span>
                    {sourceStyle ? (
                      <span
                        className={`font-mono-tabular inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${sourceStyle.pillClass}`}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: sourceStyle.dotColor }}
                        />
                        {sourceStyle.label}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </div>
                  {activeSnap?.destroyOp && (
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Destroy Op</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {activeSnap.destroyOp}
                      </span>
                    </div>
                  )}
                  {activeSnap?.repairOp && (
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Repair Op</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {activeSnap.repairOp}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
                    <span className="text-[var(--text-muted)]">Timeline Scale</span>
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
                            disabled={isDisabled}
                            title={
                              isDisabled ? "Run the solver to record snapshots" : undefined
                            }
                            onClick={() => setScaleMode(mode)}
                            className={`cursor-pointer rounded-md px-2 py-0.5 text-xs font-medium capitalize transition-colors disabled:opacity-40 ${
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
            )}
          </div>
        )}
      </div>
    </div>
  );
}
