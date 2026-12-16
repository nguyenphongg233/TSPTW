"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Info,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Plus,
  PlusCircle,
  Tag,
} from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";
import { MAP_FLOATING_PANEL_CLASS } from "./floating-styles";

export type MapToolMode = "select" | "place";

export interface MapToolbarProps {
  canvasWidth: number;
  showEditingControls: boolean;
  canEdit: boolean;
  toolMode: MapToolMode;
  onChangeToolMode: (mode: MapToolMode) => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  zoomPercent?: number;
  onFit: () => void;
  fitTooltip: string;
  leadingStatusBadge?: React.ReactNode;
  moreMenuContent?: (closeMenu: () => void) => React.ReactNode;
}

/**
 * Bottom-right floating cluster separating:
 * - Group B: Map Editing Controls (Select, Place Stop, Numbers visibility, More)
 * - Group C: Viewport Controls (Zoom out, zoom%, Zoom in, Fit to bounds)
 * Adapts progressively to actual map canvas width (`>1100`, `850–1100`, `650–850`, `<650`).
 */
export function MapToolbar({
  canvasWidth,
  showEditingControls,
  canEdit,
  toolMode,
  onChangeToolMode,
  showLabels,
  onToggleLabels,
  onZoomOut,
  onZoomIn,
  zoomPercent,
  onFit,
  fitTooltip,
  leadingStatusBadge,
  moreMenuContent,
}: MapToolbarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  const showEditLabels = canvasWidth >= 850;
  const showNumberButtonInline = canvasWidth >= 850;
  const showNumberLabel = canvasWidth >= 1100;
  const showZoomPercent = typeof zoomPercent === "number" && canvasWidth >= 1100;
  const hasGroupBControls = showEditingControls || showNumberButtonInline || Boolean(leadingStatusBadge) || Boolean(moreMenuContent);

  const moreButtonNode = moreMenuContent ? (
    <div ref={moreRef} className="relative shrink-0">
      <Tooltip content="More map options">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-label="More map options"
          data-testid="map-more-btn"
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-md transition-colors ${
            moreOpen
              ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          }`}
        >
          <MoreHorizontal strokeWidth={1.5} className="h-4 w-4" />
        </button>
      </Tooltip>

      {moreOpen && (
        <div
          role="menu"
          className={`absolute bottom-full right-0 z-30 mb-2 w-60 space-y-2 p-2.5 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS}`}
        >
          {!showNumberButtonInline && (
            <button
              type="button"
              onClick={onToggleLabels}
              className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Tag strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Show Stop Numbers</span>
              </span>
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {showLabels ? "On" : "Off"}
              </span>
            </button>
          )}

          {moreMenuContent(() => setMoreOpen(false))}
        </div>
      )}
    </div>
  ) : null;

  return (
    <div
      data-testid="map-bottom-dock"
      role="toolbar"
      aria-label="Map editing and viewport controls"
      className="pointer-events-auto flex max-w-full shrink-0 items-center gap-1.5"
    >
      {/* Group B: Map Editing Controls + Numbers + More */}
      {hasGroupBControls && (
        <div
          data-testid="map-editing-toolbar"
          className={`flex h-9 shrink-0 items-center gap-0.5 px-1.5 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS}`}
        >
          {leadingStatusBadge}

          {showEditingControls && (
            <>
              <Tooltip content="Select & drag stops">
                <button
                  type="button"
                  onClick={() => onChangeToolMode("select")}
                  aria-label="Select tool"
                  aria-pressed={toolMode === "select"}
                  className={`flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 transition-colors ${
                    toolMode === "select"
                      ? "bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                      : "font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <MousePointer2 strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
                  {showEditLabels && <span>Select</span>}
                </button>
              </Tooltip>

              <Tooltip
                content={
                  canEdit
                    ? "Click canvas/map to place Depot or Stop"
                    : "Editing locked while solving"
                }
                wrapTrigger={!canEdit}
              >
                <button
                  type="button"
                  onClick={() => onChangeToolMode("place")}
                  disabled={!canEdit}
                  aria-label="Place stop tool"
                  aria-pressed={toolMode === "place" && canEdit}
                  className={`flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    toolMode === "place" && canEdit
                      ? "bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                      : "font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <PlusCircle strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
                  {showEditLabels && <span>Place Stop</span>}
                </button>
              </Tooltip>
            </>
          )}

          {showNumberButtonInline && (
            <Tooltip content="Toggle stop sequence numbers">
              <button
                type="button"
                aria-pressed={showLabels}
                aria-label="Toggle stop numbers"
                onClick={onToggleLabels}
                className={`flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 transition-colors ${
                  showLabels
                    ? "bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                    : "font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Tag strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
                {showNumberLabel && <span>Numbers</span>}
              </button>
            </Tooltip>
          )}

          {moreButtonNode}
        </div>
      )}

      {/* Group C: Viewport Controls */}
      <div
        data-testid="map-viewport-toolbar"
        className={`flex h-9 shrink-0 items-center gap-0.5 px-1.5 text-[12px] leading-[1.4] ${MAP_FLOATING_PANEL_CLASS}`}
      >
        <Tooltip content="Zoom out">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={onZoomOut}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <Minus strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        {showZoomPercent && (
          <span className="tabular-nums min-w-[38px] text-center text-[11px] font-medium text-[var(--text-secondary)]">
            {zoomPercent}%
          </span>
        )}

        <Tooltip content="Zoom in">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={onZoomIn}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <Plus strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <Tooltip content={fitTooltip}>
          <button
            type="button"
            onClick={onFit}
            aria-label="Fit to bounds"
            className="flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <Maximize2 strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
            <span>Fit</span>
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

/**
 * Reusable lightweight info pill helper exported for MDS 2D layout explanations inside MapToolbar.
 */
export function MdsInfoPill({
  label,
  tooltip,
  compact = false,
}: {
  label: string;
  tooltip: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-label="About 2D layout projection"
        title={label}
        className="flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        <Info className="h-3.5 w-3.5 shrink-0" />
        {!compact && <span>{label}</span>}
      </button>
      {open && (
        <div
          className={`absolute bottom-full left-0 z-30 mb-2 w-64 p-2.5 text-[12px] leading-[1.4] text-[var(--text-secondary)] ${MAP_FLOATING_PANEL_CLASS}`}
        >
          {tooltip}
        </div>
      )}
    </div>
  );
}
