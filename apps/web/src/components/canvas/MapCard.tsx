"use client";

import React from "react";
import { GeoRouteMap } from "./GeoRouteMap";
import { GeoSearchBox } from "./GeoSearchBox";
import { RouteCanvas, type EdgeOverlayData } from "./RouteCanvas";

export interface MapCardProps {
  isGeoMode: boolean;
  isSolving: boolean;
  edgeOverlay: EdgeOverlayData | null;
  fitTrigger: number;
  bannerOverlay?: React.ReactNode;
}

/**
 * Edge-to-edge Map Card (16px radius) hosting GeoRouteMap or RouteCanvas
 * with a unified single-row 40px bottom dock inside each map surface.
 */
export function MapCard({
  isGeoMode,
  isSolving,
  edgeOverlay,
  fitTrigger,
  bannerOverlay,
}: MapCardProps) {
  return (
    <section
      aria-label="Interactive route map"
      data-testid="map-card"
      className="relative isolate z-0 h-full min-h-0 flex-1 overflow-hidden rounded-[12px] border border-[var(--border-strong)] bg-transparent"
    >
      {isSolving && (
        <div
          aria-label="Optimization in progress"
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[3px] overflow-hidden bg-[var(--accent-soft-bg)]"
        >
          <div className="h-full w-1/3 animate-statstrip-bar rounded-full bg-[var(--accent-solid)]" />
        </div>
      )}
      {bannerOverlay && (
        <div className="pointer-events-none absolute top-3 right-3 z-30 flex justify-end">
          {bannerOverlay}
        </div>
      )}
      {isGeoMode && <GeoSearchBox />}
      <div className="h-full w-full">
        {isGeoMode ? (
          <GeoRouteMap edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
        ) : (
          <RouteCanvas edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
        )}
      </div>
    </section>
  );
}
