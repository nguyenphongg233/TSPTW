"use client";

import React, { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { buildHanoi20FallbackData } from "@/lib/hanoi-fallback";
import { getMapBasemapConfig } from "@/lib/map-config";

const DARK_BASEMAP_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

export interface AuthHanoiMapProps {
  className?: string;
  compact?: boolean;
}

function buildPartialCoords(
  fullCoords: ReadonlyArray<[number, number]>,
  progress: number,
): [number, number][] {
  if (fullCoords.length <= 1 || progress >= 1) {
    return fullCoords.slice();
  }
  const totalLegs = fullCoords.length - 1;
  const scaled = Math.max(0, progress) * totalLegs;
  const completeLegs = Math.floor(scaled);
  const frac = scaled - completeLegs;
  const result = fullCoords.slice(0, completeLegs + 1);
  if (completeLegs < totalLegs && frac > 0) {
    const start = fullCoords[completeLegs]!;
    const end = fullCoords[completeLegs + 1]!;
    result.push([
      start[0] + (end[0] - start[0]) * frac,
      start[1] + (end[1] - start[1]) * frac,
    ]);
  }
  return result;
}

export function AuthHanoiMap({ className = "", compact = false }: AuthHanoiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let rafId: number | null = null;
    let mapInstance: { remove: () => void } | null = null;
    let depotMarker: { remove: () => void } | null = null;

    const { instance, initialSnapshot } = buildHanoi20FallbackData();
    const coordById = new Map<number, [number, number]>();
    for (const pt of instance.coords) {
      coordById.set(pt.id, [pt.x, pt.y]);
    }
    const depotCoord = coordById.get(0) ?? [105.8438, 21.0041];
    const orderedCoords: [number, number][] = [depotCoord];
    for (const stopId of initialSnapshot.route) {
      const c = coordById.get(stopId);
      if (c) orderedCoords.push(c);
    }
    orderedCoords.push(depotCoord);

    const stopFeatures = initialSnapshot.route
      .map((stopId, idx) => {
        const c = coordById.get(stopId);
        if (!c) return null;
        return {
          type: "Feature" as const,
          properties: { order: idx + 1 },
          geometry: { type: "Point" as const, coordinates: c },
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of orderedCoords) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }

    const isDark =
      typeof document !== "undefined" &&
      document.documentElement.dataset.theme === "dark";
    const styleUrl = isDark ? DARK_BASEMAP_URL : getMapBasemapConfig().styleUrl;
    const casingColor = isDark ? "#180E11" : "#FFFFFF";
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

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
          center: [105.84, 21.02],
          zoom: compact ? 10.6 : 12.1,
          interactive: false,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          fadeDuration: 0,
        });
        mapInstance = map;

        map.fitBounds(
          [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
          {
            padding: compact
              ? { top: 20, right: 28, bottom: 20, left: 28 }
              : { top: 84, right: 64, bottom: 96, left: 64 },
            duration: 0,
          },
        );

        map.on("load", () => {
          if (cancelled) return;

          const startCoords = prefersReducedMotion ? orderedCoords : [depotCoord];

          map.addSource("auth-route", {
            type: "geojson",
            data: {
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates: startCoords,
              },
            },
          });

          map.addLayer({
            id: "auth-route-casing",
            type: "line",
            source: "auth-route",
            layout: {
              "line-cap": "round",
              "line-join": "round",
            },
            paint: {
              "line-color": casingColor,
              "line-width": compact ? 4.5 : 6.5,
              "line-opacity": 0.95,
            },
          });

          map.addLayer({
            id: "auth-route-line",
            type: "line",
            source: "auth-route",
            layout: {
              "line-cap": "round",
              "line-join": "round",
            },
            paint: {
              "line-color": "#C8102E",
              "line-width": compact ? 2.2 : 3,
              "line-opacity": 0.95,
            },
          });

          map.addSource("auth-stops", {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: stopFeatures,
            },
          });

          map.addLayer({
            id: "auth-stops-circle",
            type: "circle",
            source: "auth-stops",
            paint: {
              "circle-radius": compact ? 3.5 : 5.5,
              "circle-color": isDark ? "#231519" : "#FFFFFF",
              "circle-stroke-color": "#C8102E",
              "circle-stroke-width": compact ? 1.5 : 2,
            },
          });

          const el = document.createElement("div");
          el.setAttribute("aria-hidden", "true");
          el.textContent = "D";
          el.style.width = compact ? "20px" : "24px";
          el.style.height = compact ? "20px" : "24px";
          el.style.borderRadius = "6px";
          el.style.background = isDark ? "#F7EDF0" : "#181818";
          el.style.color = isDark ? "#181818" : "#FFFFFF";
          el.style.border = `2px solid ${casingColor}`;
          el.style.fontSize = "12px";
          el.style.fontWeight = "600";
          el.style.display = "flex";
          el.style.alignItems = "center";
          el.style.justifyContent = "center";
          el.style.boxShadow = "0 2px 6px rgba(24, 24, 24, 0.22)";
          el.style.fontFamily = "var(--font-jetbrains-mono), ui-monospace, monospace";

          depotMarker = new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat(depotCoord)
            .addTo(map);

          if (!prefersReducedMotion) {
            const durationMs = 900;
            const startedAt = performance.now();
            const source = map.getSource("auth-route") as
              | { setData: (data: unknown) => void }
              | undefined;

            const tick = (now: number) => {
              if (cancelled || !source) return;
              const rawT = Math.min(1, (now - startedAt) / durationMs);
              const eased = 1 - Math.pow(1 - rawT, 3);
              source.setData({
                type: "Feature",
                properties: {},
                geometry: {
                  type: "LineString",
                  coordinates: buildPartialCoords(orderedCoords, eased),
                },
              });
              if (rawT < 1) {
                rafId = requestAnimationFrame(tick);
              }
            };
            rafId = requestAnimationFrame(tick);
          }
        });
      } catch {
        // Silently retain neutral fallback background if WebGL is unavailable.
      }
    })();

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      depotMarker?.remove();
      mapInstance?.remove();
    };
  }, [compact]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`h-full w-full bg-[#F4F2EE] dark:bg-[#180E11] ${className}`}
    />
  );
}
