import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BestSolutionPayload, Coordinate2D, CustomerWindow } from "@tsptw/shared";
import { buildReportModel } from "@/lib/report/reportAnalytics";
import dumasClosedFixture from "@/lib/report/__tests__/fixtures/dumas_closed_n20w20_001.json";
import n200Fixture from "@/lib/report/__tests__/fixtures/n200_med_01.json";
import { SolutionReportView } from "../SolutionReportView";
import { getDefaultReportSections } from "../reportTokens";

function countReportPages(html: string): number {
  return (html.match(/class="report-page"/g) ?? []).length;
}

const FORBIDDEN_STRINGS = [
  "ROUTE OPTIMIZATION DELIVERABLE",
  "Single-snapshot solution",
  "full vertical budget",
  "sink node",
  "Run ID: —",
  "Run —",
  "≈ 0%",
];

function expectEditorialClean(html: string) {
  for (const forbidden of FORBIDDEN_STRINGS) {
    expect(html).not.toContain(forbidden);
  }
  expect(html).not.toMatch(/<(button|input|select|textarea)\b/i);
}

describe("SolutionReportView — Editorial A4 PDF SSR verification", () => {
  it("renders n200_med_01 (1 snapshot) as 3 A4 pages with Solver Analytics (2 pages when disabled)", () => {
    const best = n200Fixture.snapshots[n200Fixture.snapshots.length - 1]!;
    const coords: Coordinate2D[] = [
      { id: 0, x: 500, y: 500 },
      ...n200Fixture.instance.customers.map((c, idx) => ({
        id: c.id,
        x: Math.cos((idx / 200) * Math.PI * 2) * 350 + 500,
        y: Math.sin((idx / 200) * Math.PI * 2) * 350 + 500,
      })),
    ];

    const model = buildReportModel({
      instance: { ...n200Fixture.instance, coords },
      solution: best,
      legTravel: n200Fixture.legTravel,
      snapshots: n200Fixture.snapshots,
      init: n200Fixture.init as never,
      summary: n200Fixture.summary as never,
      meta: { routeMode: "open", tightness: "med" },
    });

    const html = renderToStaticMarkup(React.createElement(SolutionReportView, { model }));

    expect(countReportPages(html)).toBe(3);
    expect(html).toContain("n200_med_01");
    expect(html).toContain("25,370");
    expect(html).toContain("30,351");
    expect(html).toContain("FEASIBLE");
    expect(html).toContain("ROUTE TIMELINE &amp; BUFFER PROFILE");
    expect(html).toContain("TIME-WINDOW CORRIDOR");
    expect(html).toContain("Time-Window Headroom");
    expect(html).toContain("Comfortable");
    expect(html).toContain("Cascade check");
    expect(html).toContain("OPERATORS PORTFOLIO");
    expect(html).toContain("IMPROVEMENT MILESTONES");
    expect(html).toContain("n200_med_01 · Solver Analytics");
    expect(html).toContain("Page 1 of 3");
    expect(html).toContain("Page 2 of 3");
    expect(html).toContain("Page 3 of 3");
    expectEditorialClean(html);

    const noAnalyticsHtml = renderToStaticMarkup(
      React.createElement(SolutionReportView, {
        model,
        sections: { ...getDefaultReportSections(), solverAnalytics: false },
      }),
    );
    expect(countReportPages(noAnalyticsHtml)).toBe(2);
    expect(noAnalyticsHtml).toContain("Page 1 of 2");
    expect(noAnalyticsHtml).toContain("Page 2 of 2");
    expect(noAnalyticsHtml).not.toContain("OPERATORS PORTFOLIO");
    expectEditorialClean(noAnalyticsHtml);

    const mapOverrideHtml = renderToStaticMarkup(
      React.createElement(SolutionReportView, {
        model,
        sections: { ...getDefaultReportSections(), heroVisual: "map" },
      }),
    );
    expect(countReportPages(mapOverrideHtml)).toBe(3);
    expect(mapOverrideHtml).toContain("ROUTE TOPOLOGY");
    expect(mapOverrideHtml).toContain("Projected layout (MDS)");
    expectEditorialClean(mapOverrideHtml);
  });

  it("renders Closed-TSPTW Dumas w20 as 2 pages without analytics (4 with analytics + appendix), Matches BKS (378), and reflows to 1 page", () => {
    const best = dumasClosedFixture.snapshots[dumasClosedFixture.snapshots.length - 1]!;
    const dumasCoords: Coordinate2D[] = [
      { id: 0, x: 50, y: 50 },
      ...dumasClosedFixture.instance.customers.map((c, idx) => ({
        id: c.id,
        x: Math.cos((idx / 20) * Math.PI * 2) * 40 + 50,
        y: Math.sin((idx / 20) * Math.PI * 2) * 40 + 50,
      })),
    ];
    const model = buildReportModel({
      instance: {
        ...dumasClosedFixture.instance,
        coords: dumasCoords,
        coordinateSource: "explicit",
      },
      solution: best,
      legTravel: dumasClosedFixture.legTravel,
      snapshots: dumasClosedFixture.snapshots,
      init: dumasClosedFixture.init as never,
      summary: dumasClosedFixture.summary as never,
      meta: { routeMode: "closed", tightness: "w20" },
      uiMode: "advanced",
    });

    const twoPageHtml = renderToStaticMarkup(
      React.createElement(SolutionReportView, {
        model,
        sections: { ...getDefaultReportSections(), solverAnalytics: false },
      }),
    );
    expect(countReportPages(twoPageHtml)).toBe(2);
    expect(twoPageHtml).toContain("ROUTE TOPOLOGY");
    expect(twoPageHtml).toContain("Matches BKS (378)");
    expect(twoPageHtml).toContain("Comfortable");
    expect(twoPageHtml).toContain("Page 1 of 2");
    expect(twoPageHtml).toContain("Page 2 of 2");
    expectEditorialClean(twoPageHtml);

    const withAppendixHtml = renderToStaticMarkup(
      React.createElement(SolutionReportView, {
        model,
        sections: {
          ...getDefaultReportSections(),
          solverAnalytics: true,
          appendixSchedule: true,
        },
      }),
    );
    expect(countReportPages(withAppendixHtml)).toBe(4);
    expect(withAppendixHtml).toContain("OPERATORS PORTFOLIO");
    expect(withAppendixHtml).toContain("Appendix: Dispatch Schedule");
    expect(withAppendixHtml).toContain("Page 3 of 4");
    expect(withAppendixHtml).toContain("Page 4 of 4");
    expectEditorialClean(withAppendixHtml);

    const reflowedHtml = renderToStaticMarkup(
      React.createElement(SolutionReportView, {
        model,
        sections: {
          ...getDefaultReportSections(),
          routeAndConvergence: false,
          headroomAndDiagnostics: false,
          solverAnalytics: false,
        },
      }),
    );
    expect(countReportPages(reflowedHtml)).toBe(1);
    expect(reflowedHtml).toContain("Page 1 of 1");
  });

  it("renders INFEASIBLE run as exact 2 A4 pages with violations strip, hiding reference gap and cascade check", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 40, s: 10 },
      { id: 2, e: 0, l: 50, s: 15 },
    ];
    const solution: BestSolutionPayload = {
      seq: 1,
      iter: 5,
      elapsedMs: 10,
      travelCost: 60,
      completionTime: 85,
      waitingTime: 0,
      feasible: false,
      source: "initial_heuristic",
      destroyOp: null,
      repairOp: null,
      route: [1, 2],
      finishTime: [30, 85],
    };
    const model = buildReportModel({
      instance: {
        label: "infeasible_case",
        n: 2,
        customers,
        presetRef: { suite: "generated", name: "infeasible_case" },
        bks: 50,
      },
      solution,
      legTravel: [20, 40],
    });

    const html = renderToStaticMarkup(React.createElement(SolutionReportView, { model }));
    expect(countReportPages(html)).toBe(2);
    expect(html).toContain("INFEASIBLE");
    expect(html).toContain("No feasible solution found — constraint violations");
    expect(html).toContain(
      "Lists violations in the returned schedule; this does not prove the instance is infeasible.",
    );
    expect(html).not.toContain("vs Baseline");
    expect(html).not.toContain("Matches Baseline");
    expect(html).not.toContain("Cascade check:");
    expectEditorialClean(html);
  });

  it("batches SVG paths on N = 1000 and packs into exact 2 A4 pages", () => {
    const N = 1000;
    const customers: CustomerWindow[] = Array.from({ length: N }, (_, i) => ({
      id: i + 1,
      e: 0,
      l: 50_000,
      s: 2,
    }));
    const coords: Coordinate2D[] = Array.from({ length: N + 1 }, (_, id) => ({
      id,
      x: (id * 37) % 1000,
      y: (id * 91) % 1000,
    }));
    const route = customers.map((c) => c.id);
    const legs = Array.from({ length: N }, () => 5);
    const finishTime = customers.map((_, i) => (i + 1) * 7);
    const solution: BestSolutionPayload = {
      seq: 1,
      iter: 100,
      elapsedMs: 1200,
      travelCost: N * 5,
      completionTime: N * 7,
      waitingTime: 0,
      feasible: true,
      source: "alns_destroy_repair",
      destroyOp: null,
      repairOp: null,
      route,
      finishTime,
    };

    const model = buildReportModel({
      instance: {
        label: "n1000_batch",
        n: N,
        customers,
        coords,
        coordinateSource: "mds",
        isAsymmetric: true,
      },
      solution,
      legTravel: legs,
    });

    const html = renderToStaticMarkup(React.createElement(SolutionReportView, { model }));
    expect(countReportPages(html)).toBe(2);
    expect(html).toContain("ROUTE TIMELINE &amp; BUFFER PROFILE");
    // Ensure SVG paths are batched (< 30 <path> elements) and circles stay sparse for density
    const pathCount = (html.match(/<path\b/g) ?? []).length;
    expect(pathCount).toBeGreaterThan(0);
    expect(pathCount).toBeLessThan(30);
    const circleCount = (html.match(/<circle\b/g) ?? []).length;
    expect(circleCount).toBeLessThan(100);
    expectEditorialClean(html);
  });
});
