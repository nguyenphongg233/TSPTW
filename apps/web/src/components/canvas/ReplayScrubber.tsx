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
import { formatDurationCompact } from "@/lib/geo-time";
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
    dotColor: "#C8102E",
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
    dotColor: "#C8102E",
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

export function formatSolvedDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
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

export interface DockSnapshotChipsProps {
  stepLogOpen: boolean;
  onToggleStepLog: () => void;
  onCloseStepLog: () => void;
  scaleMode?: ScaleMode;
  onChangeScaleMode?: (mode: ScaleMode) => void;
}

/**
 * Contextual Edge Diff & Step Log chips floating above the bottom dock ONLY when snapshots >= 2.
 */
export function DockSnapshotChips({
  stepLogOpen,
  onToggleStepLog,
  onCloseStepLog,
  scaleMode: controlledScaleMode,
  onChangeScaleMode,
}: DockSnapshotChipsProps) {
  const [localScaleMode, setLocalScaleMode] = useState<ScaleMode>("uniform");
  const scaleMode = controlledScaleMode ?? localScaleMode;
  const setScaleMode = onChangeScaleMode ?? setLocalScaleMode;
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const status = useWorkbenchStore((s) => s.status);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const instance = useWorkbenchStore((s) => s.instance);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const setShowEdgeDiff = useWorkbenchStore((s) => s.setShowEdgeDiff);

  const detailsRef = useRef<HTMLDivElement | null>(null);
  const total = snapshots.length;
  const isSolving = status === "running" || status === "queued";
  const isLive = replayIndex === -1 && isSolving;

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

  useEffect(() => {
    if (!stepLogOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (detailsRef.current && !detailsRef.current.contains(event.target as Node)) {
        onCloseStepLog();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseStepLog();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [stepLogOpen, onCloseStepLog]);

  if (total < 2) return null;

  const sourceStyle = activeSnap ? getSourceStyle(activeSnap.source) : null;
  const addedCount = edgeDiff ? edgeDiff.addedCount : 0;
  const removedCount = edgeDiff ? edgeDiff.removedCount : 0;

  return (
    <div
      data-testid="snapshot-above-chips"
      className="pointer-events-auto flex items-center gap-1.5"
    >
      <button
        type="button"
        data-button-level="tertiary"
        onClick={() => setShowEdgeDiff(!showEdgeDiff)}
        aria-pressed={showEdgeDiff}
        title="Spotlight added and removed edges (D)"
        className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium leading-[1.4] backdrop-blur-md transition-colors ${
          showEdgeDiff
            ? "border-[var(--border-strong)] bg-[var(--bg-surface)]/95 text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
            : "border-transparent bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)]"
        }`}
      >
        <GitCompareArrows strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
        <span>Edge Diff</span>
        <span className="tabular-nums text-[var(--text-secondary)]">
          (+{addedCount} / −{removedCount})
        </span>
      </button>

      <div ref={detailsRef} className="relative">
        <button
          type="button"
          data-button-level="tertiary"
          aria-expanded={stepLogOpen}
          aria-label="Toggle step log"
          onClick={onToggleStepLog}
          className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium leading-[1.4] backdrop-blur-md transition-colors ${
            stepLogOpen
              ? "border-[var(--border-strong)] bg-[var(--bg-surface)]/95 text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
              : "border-transparent bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)]"
          }`}
        >
          <SlidersHorizontal strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span>Step Log</span>
        </button>

        {stepLogOpen && (
          <div
            role="region"
            aria-label="Snapshot technical details"
            className="absolute right-0 bottom-full z-30 mb-2 w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[12px] leading-[1.4] shadow-[var(--shadow-float)]"
          >
            <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
              <span className="font-semibold text-[var(--text-primary)]">
                Snapshot Metadata
              </span>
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
              {activeSnap?.destroyOp && (
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Destroy Op</span>
                  <span className="tabular-nums text-[var(--text-primary)]">
                    {activeSnap.destroyOp}
                  </span>
                </div>
              )}
              {activeSnap?.repairOp && (
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Repair Op</span>
                  <span className="tabular-nums text-[var(--text-primary)]">
                    {activeSnap.repairOp}
                  </span>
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
                        onClick={() => setScaleMode(mode)}
                        className={`cursor-pointer rounded-md px-2 py-0.5 text-[12px] font-medium capitalize transition-colors ${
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
    </div>
  );
}

export interface InlineDockPlaybackProps {
  scaleMode?: ScaleMode;
}

/**
 * Compact playback controls embedded inside the center of the single-row 40px map dock.
 * Hidden automatically when snapshots < 2; collapses to [▶ + scrubber] below 1100px.
 */
export function InlineDockPlayback({ scaleMode = "uniform" }: InlineDockPlaybackProps) {
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const status = useWorkbenchStore((s) => s.status);
  const instance = useWorkbenchStore((s) => s.instance);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const total = snapshots.length;
  const isSolving = status === "running" || status === "queued";
  const isLive = replayIndex === -1 && isSolving;
  const isGeo = instance?.coordinateSource === "geo";

  const displayCost = (cost: number): string =>
    isGeo && Number.isFinite(cost) ? formatDurationCompact(cost) : formatCost(cost);

  const activeIdx =
    total === 0
      ? -1
      : replayIndex < 0 || replayIndex >= total
        ? total - 1
        : replayIndex;

  const activeSnap = activeIdx >= 0 ? (snapshots[activeIdx] ?? null) : null;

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

  const handlePrev = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying(false);
    setReplayIndex(Math.max(0, activeIdx - 1));
  }, [total, activeIdx, setReplayIndex]);

  const handleNext = useCallback(() => {
    if (total <= 1) return;
    setIsPlaying(false);
    setReplayIndex(Math.min(total - 1, activeIdx + 1));
  }, [total, activeIdx, setReplayIndex]);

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
      if (total <= 1) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      draggingRef.current = true;
      pickIndexFromClientX(event.clientX);
    },
    [total, pickIndexFromClientX],
  );

  const handleTrackPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current || total <= 1) return;
      pickIndexFromClientX(event.clientX);
    },
    [total, pickIndexFromClientX],
  );

  const handleTrackPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) {
      draggingRef.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  }, []);

  if (total < 2) return null;

  return (
    <div
      data-testid="dock-playback"
      className="flex min-w-0 flex-1 items-center justify-center gap-2 px-1"
    >
      <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--bg-subtle)] p-0.5">
        <button
          type="button"
          onClick={handlePrev}
          disabled={activeIdx <= 0}
          aria-label="Previous snapshot"
          title="Previous snapshot (Left Arrow)"
          className="hidden h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35 min-[1100px]:inline-flex"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? "Pause replay" : "Play replay"}
          title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)] transition-colors hover:bg-[var(--bg-hover)]"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={handleNext}
          disabled={activeIdx >= total - 1}
          aria-label="Next snapshot"
          title="Next snapshot (Right Arrow)"
          className="hidden h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35 min-[1100px]:inline-flex"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Speed Segmented Control (>= 1100px) */}
      <div
        className="hidden shrink-0 items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[11px] min-[1100px]:inline-flex"
        role="group"
        aria-label="Replay speed"
      >
        {SPEED_OPTIONS.map((opt) => {
          const selected = speed === opt;
          return (
            <button
              key={opt}
              type="button"
              title={`Playback speed ${opt}x`}
              onClick={() => setSpeed(opt)}
              className={`tabular-nums cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] leading-[1.4] transition-colors ${
                selected
                  ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              {opt}x
            </button>
          );
        })}
      </div>

      {/* Interactive Scrubber Track */}
      <div
        ref={trackRef}
        role="slider"
        aria-label="Solution snapshot timeline"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={activeIdx + 1}
        tabIndex={0}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerUp}
        onPointerCancel={handleTrackPointerUp}
        className="relative flex h-6 min-w-[72px] max-w-[180px] flex-1 cursor-pointer items-center px-1.5"
      >
        <div className="relative h-1.5 w-full rounded-full bg-[var(--bg-surface-muted)]">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent-brand)] transition-[width] duration-75"
            style={{ width: `${activePercent}%` }}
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
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsPlaying(false);
                  setReplayIndex(idx);
                }}
                aria-label={`Jump to snapshot ${idx + 1}: cost ${snap.travelCost}`}
                title={`Snapshot ${idx + 1}/${total} · cost ${displayCost(snap.travelCost)} · Solved in ${formatSolvedDuration(snap.elapsedMs)}`}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full transition-transform ${
                  isActive
                    ? "z-20 h-3 w-3 scale-110 bg-[var(--accent-brand)] ring-2 ring-[var(--bg-surface)]"
                    : isImproving
                      ? "z-10 h-2 w-2 bg-[var(--status-feasible)] hover:scale-125"
                      : "z-10 h-1.5 w-1.5 bg-[var(--border-strong)] hover:scale-125"
                }`}
                style={{ left: `${pos}%` }}
              />
            );
          })}
        </div>
      </div>

      {/* Snapshot Counter (>= 1100px) */}
      <span
        title={activeSnap ? `Solved in ${formatSolvedDuration(activeSnap.elapsedMs)}` : undefined}
        className="tabular-nums hidden shrink-0 items-center gap-1 text-[11px] font-medium leading-[1.4] text-[var(--text-secondary)] min-[1100px]:inline-flex"
      >
        {isLive && (
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-solid)]" />
        )}
        <span>
          Snapshot{" "}
          <span className="font-semibold text-[var(--text-primary)]">
            {activeIdx + 1}/{total}
          </span>
        </span>
      </span>
    </div>
  );
}

/**
 * Legacy wrapper export kept for compatibility if referenced elsewhere.
 */
export function ReplayScrubber() {
  return <InlineDockPlayback />;
}
