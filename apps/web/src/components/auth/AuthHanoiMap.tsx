"use client";

import React, { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";

const POSITRON_BASEMAP_URL =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const DARK_BASEMAP_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

export interface AuthHanoiMapProps {
  className?: string;
}

export function AuthHanoiMap({ className = "" }: AuthHanoiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let mapInstance: { remove: () => void } | null = null;

    const isDark =
      typeof document !== "undefined" &&
      document.documentElement.dataset.theme === "dark";
    const styleUrl = isDark ? DARK_BASEMAP_URL : POSITRON_BASEMAP_URL;

    void (async () => {
      try {
        const maplibregl = await import("maplibre-gl");
        if (cancelled || !containerRef.current) return;

        if (typeof maplibregl.setWorkerUrl === "function") {
          maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
        }

        const map = new maplibregl.Map({
          container: containerRef.current,
          style: styleUrl,
          center: [105.845, 21.022],
          zoom: 13.2,
          interactive: false,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          fadeDuration: 0,
        });
        mapInstance = map;
      } catch {
        // Silently retain neutral fallback background if WebGL is unavailable.
      }
    })();

    return () => {
      cancelled = true;
      mapInstance?.remove();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`h-full w-full bg-[#F3F2EF] grayscale opacity-70 dark:bg-[#180E11] dark:opacity-50 ${className}`}
    />
  );
}
