"use client";

import React from "react";

export interface MapToolbarProps {
  children: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

/**
 * Floating translucent toolbar pill anchored over the Route Map card (radius 10px).
 */
export function MapToolbar({ children, className = "", ariaLabel }: MapToolbarProps) {
  return (
    <div
      role={ariaLabel ? "toolbar" : undefined}
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] px-2.5 py-1.5 text-xs shadow-[var(--map-overlay-shadow)] backdrop-blur-sm ${className}`}
    >
      {children}
    </div>
  );
}
