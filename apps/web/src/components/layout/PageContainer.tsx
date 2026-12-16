"use client";

import React from "react";

export interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Single horizontal gutter wrapper shared across every page and full-bleed band.
 * Keeps all titles, tabs, cards, and footers aligned to panelEdge +/- var(--page-gutter).
 */
export function PageContainer({ children, className = "", style }: PageContainerProps) {
  return (
    <div style={style} className={`w-full px-gutter ${className}`}>
      {children}
    </div>
  );
}
