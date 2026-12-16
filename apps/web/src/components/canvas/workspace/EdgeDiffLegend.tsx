"use client";

import React from "react";
import { GitCompareArrows, X } from "lucide-react";
import { MAP_FLOATING_PANEL_CLASS } from "./floating-styles";

export interface EdgeDiffLegendProps {
  visible: boolean;
  addedCount: number;
  removedCount: number;
  onClose: () => void;
  className?: string;
}

/**
 * Dedicated route-comparison legend defining added, removed, and unchanged edges
 * only while Edge Diff mode is enabled.
 */
export function EdgeDiffLegend({
  visible,
  addedCount,
  removedCount,
  onClose,
  className = "",
}: EdgeDiffLegendProps) {
  if (!visible) return null;

  return (
    <div
      data-testid="edge-diff-legend"
      className={`pointer-events-auto flex flex-wrap items-center gap-2.5 px-2.5 py-1.5 text-[12px] leading-[1.4] text-[var(--text-primary)] ${MAP_FLOATING_PANEL_CLASS} ${className}`}
    >
      <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
        <GitCompareArrows strokeWidth={1.5} className="h-3.5 w-3.5" />
        <span>Diff</span>
      </span>

      <span className="inline-flex items-center gap-1.5" title="Edges added vs previous snapshot">
        <span aria-hidden="true" className="h-[2.5px] w-4 rounded-full bg-[#3478F6]" />
        <span className="tabular-nums font-medium">Added +{addedCount}</span>
      </span>

      <span className="inline-flex items-center gap-1.5" title="Edges removed vs previous snapshot">
        <span
          aria-hidden="true"
          className="h-0 w-4 border-t-[2px] border-dashed border-[#DC2626]"
        />
        <span className="tabular-nums font-medium">Removed −{removedCount}</span>
      </span>

      <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]" title="Edges kept from previous snapshot">
        <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-[var(--border-strong)]" />
        <span>Unchanged</span>
      </span>

      <button
        type="button"
        onClick={onClose}
        aria-label="Hide edge comparison"
        title="Exit Edge Diff"
        className="ml-0.5 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        <X strokeWidth={1.5} className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
