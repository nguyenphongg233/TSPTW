"use client";

import React from "react";
import { Minimize2, Map as MapIcon } from "lucide-react";
import { MAP_FLOATING_PANEL_CLASS } from "./floating-styles";

export interface MiniMapCardProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  width: number;
  height: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onClickCanvas: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  bottomOffsetClass: string;
}

/**
 * Quiet, collapsible overview minimap card matching the unified floating surface grammar.
 */
export function MiniMapCard({
  canvasRef,
  width,
  height,
  collapsed,
  onToggleCollapsed,
  onClickCanvas,
  bottomOffsetClass,
}: MiniMapCardProps) {
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        title="Expand overview minimap"
        aria-label="Expand overview minimap"
        data-testid="minimap-expand-btn"
        className={`pointer-events-auto absolute right-3 z-20 flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] ${MAP_FLOATING_PANEL_CLASS} ${bottomOffsetClass}`}
      >
        <MapIcon strokeWidth={1.5} className="h-3.5 w-3.5" />
      </button>
    );
  }

  return (
    <div
      data-testid="minimap-card"
      className={`pointer-events-auto absolute right-3 z-20 overflow-hidden transition-all ${MAP_FLOATING_PANEL_CLASS} ${bottomOffsetClass}`}
      title="Overview minimap — click to pan"
    >
      <div className="flex h-6 items-center justify-between border-b border-[var(--border-subtle)] px-2 text-[11px] font-medium text-[var(--text-secondary)]">
        <span>Overview</span>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label="Collapse overview minimap"
          title="Collapse minimap"
          className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <Minimize2 strokeWidth={1.5} className="h-3 w-3" />
        </button>
      </div>
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        onClick={onClickCanvas}
        style={{ width, height }}
        className="block cursor-pointer"
      />
    </div>
  );
}
