import { describe, expect, it } from "vitest";
import {
  buildGeoJsonFeatureCollection,
  buildGoogleMapsDirectionsUrl,
  buildGpxXml,
} from "../route-export";
import type { LoadedInstance } from "../../store/workbench-store";
import type { GanttStop } from "../gantt-schedule";

function createSampleGeoInstance(
  count = 2,
  routeMode: "open" | "closed" = "open",
  stopNames?: Record<number, string>,
): LoadedInstance {
  const customers = Array.from({ length: count }, (_, idx) => ({
    id: idx + 1,
    e: idx * 300,
    l: (idx + 1) * 1800,
    s: 300,
  }));
  const coords = [
    { id: 0, x: 105.8542, y: 21.0285 },
    ...Array.from({ length: count }, (_, idx) => ({
      id: idx + 1,
      x: Math.round((105.8542 + (idx + 1) * 0.005) * 10000) / 10000,
      y: Math.round((21.0285 + (idx + 1) * 0.004) * 10000) / 10000,
    })),
  ];

  return {
    label: "Hanoi A&B <Test> Depot",
    n: count,
    customers,
    coords,
    coordinateSource: "geo",
    geoMeta: {
      startTimeSec: 28800,
      distanceMetric: "osrm",
      speedKmh: 30,
      circuity: 1.3,
      routeMode,
      stopNames: stopNames ?? {
        0: "Depot & Hub <Main>",
        1: "Store A & B",
        2: "Shop > North",
      },
    },
  };
}

function createSampleStops(count = 2): GanttStop[] {
  return Array.from({ length: count }, (_, idx) => ({
    order: idx + 1,
    customerId: idx + 1,
    earliest: idx * 300,
    latest: (idx + 1) * 1800,
    service: 300,
    arrivalTime: idx * 400 + 200,
    serviceStart: idx * 400 + 250,
    finishTime: idx * 400 + 550,
    waitingTime: 50,
    slackToLatest: 1250 - idx * 100,
    windowWidth: 1800,
    severity: "feasible",
  }));
}

describe("route-export helpers", () => {
  it("builds a GeoJSON FeatureCollection using OSRM geometry when present", () => {
    const instance = createSampleGeoInstance(2, "open");
    const stops = createSampleStops(2);
    const snapshot = {
      route: [1, 2],
      finishTime: [550, 950],
      travelCost: 900,
      feasible: true,
    };
    const osrmCoords: [number, number][] = [
      [105.8542, 21.0285],
      [105.857, 21.031],
      [105.8642, 21.0365],
    ];

    const collection = buildGeoJsonFeatureCollection({
      instance,
      snapshot,
      stops,
      geoRouteGeometry: {
        seq: 1,
        provider: "osrm",
        distanceMeters: 1850,
        durationSeconds: 320,
        geometry: {
          type: "LineString",
          coordinates: osrmCoords,
        },
      },
    });

    expect(collection.type).toBe("FeatureCollection");
    expect(collection.features).toHaveLength(4);

    const line = collection.features[0];
    expect(line?.geometry.type).toBe("LineString");
    expect(line?.geometry.coordinates).toEqual(osrmCoords);
    expect(line?.properties).toMatchObject({
      kind: "route",
      provider: "osrm",
      distanceMeters: 1850,
      durationSeconds: 320,
      feasible: true,
    });

    const depotPoint = collection.features[1];
    expect(depotPoint?.geometry.type).toBe("Point");
    expect(depotPoint?.properties).toMatchObject({
      id: 0,
      name: "Depot & Hub <Main>",
      order: 0,
    });

    const firstStop = collection.features[2];
    expect(firstStop?.properties).toMatchObject({
      id: 1,
      name: "Store A & B",
      order: 1,
      arrival: 200,
      wait: 50,
      start: 250,
      finish: 550,
      slack: 1250,
      e: 0,
      l: 1800,
      s: 300,
    });
  });

  it("falls back to ordered straight coordinates and closes closed routes", () => {
    const instance = createSampleGeoInstance(2, "closed");
    const stops = createSampleStops(2);
    const snapshot = {
      route: [1, 2],
      finishTime: [550, 950],
      travelCost: 900,
      feasible: true,
    };

    const collection = buildGeoJsonFeatureCollection({
      instance,
      snapshot,
      stops,
      geoRouteGeometry: null,
    });

    const line = collection.features[0];
    expect(line?.geometry.type).toBe("LineString");
    expect(line?.geometry.coordinates).toEqual([
      [105.8542, 21.0285],
      [105.8592, 21.0325],
      [105.8642, 21.0365],
      [105.8542, 21.0285],
    ]);
  });

  it("builds valid GPX 1.1 XML with escaped special characters", () => {
    const instance = createSampleGeoInstance(2, "open");
    const stops = createSampleStops(2);
    const snapshot = {
      route: [1, 2],
      finishTime: [550, 950],
      travelCost: 900,
      feasible: true,
    };

    const xml = buildGpxXml({
      instance,
      snapshot,
      stops,
      geoRouteGeometry: null,
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<gpx version="1.1"');
    expect(xml).toContain("<name>Hanoi A&amp;B &lt;Test&gt; Depot</name>");
    expect(xml).toContain("<name>Depot &amp; Hub &lt;Main&gt;</name>");
    expect(xml).toContain("<name>Store A &amp; B</name>");
    expect(xml).toContain("<name>Shop &gt; North</name>");
    expect(xml).toContain('<wpt lat="21.028500" lon="105.854200">');
    expect(xml).toContain('<trkpt lat="21.032500" lon="105.859200"/>');
    expect(xml).toContain("</trkseg>");
    expect(xml).toContain("</trk>");
    expect(xml).toContain("</gpx>");
  });

  it("builds Google Maps directions URL without truncation for <= 11 nodes (open route)", () => {
    const instance = createSampleGeoInstance(10, "open");
    const snapshot = {
      route: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    };

    const result = buildGoogleMapsDirectionsUrl({ instance, snapshot });
    expect(result.truncatedCount).toBe(0);
    expect(result.url).not.toBeNull();

    const parsed = new URL(result.url!);
    expect(parsed.origin).toBe("https://www.google.com");
    expect(parsed.pathname).toBe("/maps/dir/");
    expect(parsed.searchParams.get("api")).toBe("1");
    expect(parsed.searchParams.get("travelmode")).toBe("driving");
    expect(parsed.searchParams.get("origin")).toBe("21.028500,105.854200");
    expect(parsed.searchParams.get("destination")).toBe("21.068500,105.904200");
    const waypoints = parsed.searchParams.get("waypoints")?.split("|") ?? [];
    expect(waypoints).toHaveLength(9);
  });

  it("truncates Google Maps waypoints to 9 when route exceeds 11 nodes", () => {
    const instance = createSampleGeoInstance(13, "open");
    const snapshot = {
      route: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
    };

    const result = buildGoogleMapsDirectionsUrl({ instance, snapshot });
    expect(result.truncatedCount).toBe(3);
    expect(result.url).not.toBeNull();

    const parsed = new URL(result.url!);
    const waypoints = parsed.searchParams.get("waypoints")?.split("|") ?? [];
    expect(waypoints).toHaveLength(9);
  });

  it("returns null URL when fewer than two usable route nodes exist", () => {
    const instance = createSampleGeoInstance(0, "open");
    const result = buildGoogleMapsDirectionsUrl({
      instance,
      snapshot: { route: [] },
    });
    expect(result).toEqual({ url: null, truncatedCount: 0 });
  });
});
