"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GitCompareArrows,
  Pause,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { computeEdgeDiff } from "@/lib/edge-diff";
import { formatDurationCompact } from "@/lib/geo-time";
import { useWorkbenchStore } from "@/store/workbench-store";
import { MAP_FLOATING_PANEL_CLASS } from "./floating-styles";
import { formatSolvedDuration, StepLogPopover, type ScaleMode } from "./StepLogPopover";

type PlaybackSpeed = 0.5 | 1 | 2 | 4;

const SPEED_OPTIONS: readonly PlaybackSpeed[] = [0.5, 1, 2, 4];
const BASE_STEP_MS = 800;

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

export interface PlaybackPanelProps {
  canvasWidth: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  stepLogOpen: boolean;
  onToggleStepLog: () => void;
  onCloseStepLog: () => void;
  className?: string;
}

/**
 * Group B — Dedicated floating solution playback bar with timeline scrubber, speed control,
 * Edge Diff toggle, Step Log metadata popover, and collapsed compact pill mode.
 * Renders above the bottom legend/toolbar row so it never competes horizontally for width.
 */
export function PlaybackPanel({
  canvasWidth,
  collapsed,
  onToggleCollapsed,
  stepLogOpen,
  onToggleStepLog,
  onCloseStepLog,
  className = "",
}: PlaybackPanelProps) {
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
  const isGeo = instance?.coordinateSource === "geo";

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

  const displayCost = (cost: number): string =>
    isGeo && Number.isFinite(cost) ? formatDurationCompact(cost) : cost.toLocaleString("en-US");

  const showFullSpeedGroup = canvasWidth >= 760;
  const showDiffCounts = canvasWidth >= 820;
  const addedCount = edgeDiff ? edgeDiff.addedCount : 0;
  const removedCount = edgeDiff ? edgeDiff.removedCount : 0;

  if (collapsed) {
    return (
      <div
        data-testid="playback-panel"
        data-collapsed="true"
        className={`pointer-events-auto relative flex h-8 max-w-[calc(100%-24px)] items-center gap-1.5 px-2 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS} ${className}`}
      >
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? "Pause replay" : "Play replay"}
          title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--border-subtle)]"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>

        <span className="tabular-nums text-[12px] font-medium text-[var(--text-secondary)]">
          Snapshot{" "}
          <strong className="font-semibold text-[var(--text-primary)]">
            {activeIdx + 1}/{total}
          </strong>
        </span>

        {showEdgeDiff && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--info-soft-text)]">
            Diff
          </span>
        )}

        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label="Expand playback timeline"
          title="Expand playback controls"
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="playback-panel"
      data-collapsed="false"
      className={`pointer-events-auto relative flex h-9 max-w-[calc(100%-24px)] items-center gap-1.5 px-2 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS} ${className}`}
    >
      {/* Transport */}
      <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--bg-subtle)] p-0.5">
        <button
          type="button"
          onClick={handlePrev}
          disabled={activeIdx <= 0}
          aria-label="Previous snapshot"
          title="Previous snapshot (Left Arrow)"
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35"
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
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Speed */}
      {showFullSpeedGroup ? (
        <div
          className="inline-flex shrink-0 items-center rounded-lg bg-[var(--bg-subtle)] p-0.5"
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
      ) : (
        <button
          type="button"
          onClick={() => {
            const nextIdx = (SPEED_OPTIONS.indexOf(speed) + 1) % SPEED_OPTIONS.length;
            setSpeed(SPEED_OPTIONS[nextIdx] ?? 1);
          }}
          title="Cycle playback speed"
          className="tabular-nums inline-flex h-6 shrink-0 cursor-pointer items-center rounded-md bg-[var(--bg-subtle)] px-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)]"
        >
          {speed}x
        </button>
      )}

      {/* Timeline Scrubber */}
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
        className="relative flex h-6 min-w-[84px] w-[140px] flex-1 cursor-pointer items-center px-1.5"
      >
        <div className="relative h-1.5 w-full rounded-full bg-[var(--bg-subtle)]">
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

      {/* Snapshot Counter */}
      <span
        title={activeSnap ? `Solved in ${formatSolvedDuration(activeSnap.elapsedMs)}` : undefined}
        className="tabular-nums inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]"
      >
        {isLive && (
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-solid)]" />
        )}
        <span className="font-semibold text-[var(--text-primary)]">
          {activeIdx + 1}/{total}
        </span>
      </span>

      <div className="h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

      {/* Comparison & Metadata Actions */}
      <button
        type="button"
        data-testid="playback-diff-btn"
        onClick={() => setShowEdgeDiff(!showEdgeDiff)}
        aria-pressed={showEdgeDiff}
        title="Compare added & removed edges vs previous snapshot (D)"
        className={`inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors ${
          showEdgeDiff
            ? "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        }`}
      >
        <GitCompareArrows strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
        {showDiffCounts && (
          <span className="tabular-nums">
            Diff +{addedCount}/−{removedCount}
          </span>
        )}
      </button>

      <div className="relative shrink-0">
        <button
          type="button"
          aria-expanded={stepLogOpen}
          aria-label="Toggle snapshot step log"
          title="Snapshot metadata & step log"
          onClick={onToggleStepLog}
          className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors ${
            stepLogOpen
              ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          }`}
        >
          <SlidersHorizontal strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
          {showDiffCounts && <span>Log</span>}
        </button>

        <StepLogPopover
          open={stepLogOpen}
          onClose={onCloseStepLog}
          scaleMode={scaleMode}
          onChangeScaleMode={setScaleMode}
        />
      </div>

      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-label="Collapse playback timeline"
        title="Minimize playback bar"
        className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
