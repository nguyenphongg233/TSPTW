import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BestSolutionPayload, CustomerWindow, TelemetryEvent } from "@tsptw/shared";
import { ReportHeadroomHistogramSvg } from "@/components/report/ReportHeadroomHistogramSvg";
import {
  OperatorAttributionMiniBar,
  WaitShareMiniBar,
} from "@/components/report/ReportMiniBars";
import { ReportWeightEvolutionSvg } from "@/components/report/ReportWeightEvolutionSvg";
import {
  getDefaultReportSections,
  MIN_ROUTE_MAP_HEIGHT_MM,
  MM_TO_PX,
  PAGE_USABLE_HEIGHT_MM,
} from "@/components/report/reportTokens";
import { WindowFitBar } from "@/components/report/WindowFitBar";
import { buildReportModel } from "../reportAnalytics";
import { getEnabledReportBlocks, packReportPages } from "../reportPlanner";
import dumasClosedFixture from "./fixtures/dumas_closed_n20w20_001.json";
import n200Fixture from "./fixtures/n200_med_01.json";

function buildN200Model(singleSnapshot: boolean) {
  const best = n200Fixture.snapshots[n200Fixture.snapshots.length - 1]!;
  const snapshots = singleSnapshot
    ? n200Fixture.snapshots
    : [
        {
          ...best,
          seq: Math.max(0, best.seq - 1),
          iter: 0,
          elapsedMs: 1,
          travelCost: best.travelCost + 250,
          source: "initial_heuristic" as const,
        },
        { ...best, seq: Math.max(1, best.seq) },
      ];
  return buildReportModel({
    instance: n200Fixture.instance,
    solution: snapshots[snapshots.length - 1]!,
    legTravel: n200Fixture.legTravel,
    snapshots,
    init: n200Fixture.init as never,
    summary: n200Fixture.summary as never,
    meta: { routeMode: "open", tightness: n200Fixture.meta.tightness },
  });
}

function buildInfeasibleModel() {
  const customers: CustomerWindow[] = Array.from({ length: 8 }, (_, idx) => ({
    id: idx + 1,
    e: 0,
    l: 25,
    s: 5,
  }));
  const finishTime = [15, 24, 33, 42, 51, 60, 72, 85];
  const legs = [10, 4, 4, 4, 4, 4, 7, 8];
  const solution: BestSolutionPayload = {
    seq: 1,
    iter: 25,
    elapsedMs: 14,
    route: customers.map((c) => c.id),
    finishTime,
    travelCost: legs.reduce((a, b) => a + b, 0),
    waitingTime: 0,
    completionTime: 85,
    feasible: false,
    source: "alns_destroy_repair",
    destroyOp: null,
    repairOp: null,
  };
  return buildReportModel({
    instance: {
      label: "infeasible_planner_test",
      n: 8,
      customers,
      bks: 40,
    },
    solution,
    legTravel: legs,
  });
}

function buildDumasModel() {
  const best = dumasClosedFixture.snapshots[dumasClosedFixture.snapshots.length - 1]!;
  return buildReportModel({
    instance: dumasClosedFixture.instance,
    solution: best,
    legTravel: dumasClosedFixture.legTravel,
    snapshots: dumasClosedFixture.snapshots,
    init: dumasClosedFixture.init as never,
    summary: dumasClosedFixture.summary as never,
    meta: { routeMode: "closed", tightness: dumasClosedFixture.meta.tightness },
  });
}

describe("reportPlanner — deterministic A4 block & appendix page planner", () => {
  it("packs default sections ON for n200_med_01 (has operator stats) into 3 pages with dedicated Solver Analytics page, and exact 2 pages when solverAnalytics is false", () => {
    const singleSnapModel = buildN200Model(true);
    const multiSnapModel = buildN200Model(false);
    const dumasModel = buildDumasModel();
    const sections = getDefaultReportSections(200);

    const singleBlocks = getEnabledReportBlocks(singleSnapModel, sections);
    const multiBlocks = getEnabledReportBlocks(multiSnapModel, sections);

    const singleRouteSpec = singleBlocks.find((b) => b.id === "route-and-convergence")!;
    const multiRouteSpec = multiBlocks.find((b) => b.id === "route-and-convergence")!;
    const minMapPx = Math.round(MIN_ROUTE_MAP_HEIGHT_MM * MM_TO_PX);

    expect(singleRouteSpec.stretchy).toBe(true);
    expect(singleRouteSpec.minHeightPx).toBe(minMapPx);
    expect(multiRouteSpec.minHeightPx).toBe(minMapPx + 156);
    expect(singleRouteSpec.minHeightPx!).toBeLessThan(multiRouteSpec.minHeightPx!);

    // Default (solverAnalytics: true) -> 3 pages (Page 1 Exec+Visual, Page 2 Headroom+Verification, Page 3 Solver Analytics)
    const pages = packReportPages({ blocks: singleBlocks });
    expect(pages).toHaveLength(3);
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(pages.every((p) => p.totalPages === 3)).toBe(true);
    expect(pages.every((p) => p.kind === "body")).toBe(true);
    expect(pages.every((p) => p.overflowPx === 0)).toBe(true);

    expect(pages[0]!.blocks.map((b) => b.id)).toEqual([
      "executive-overview",
      "route-and-convergence",
    ]);
    expect(pages[1]!.blocks.map((b) => b.id)).toEqual([
      "headroom-and-cascade",
      "bottleneck-tables",
      "audit-and-diagnostics",
    ]);
    expect(pages[2]!.blocks.map((b) => b.id)).toEqual(["solver-analytics"]);

    const usableHeightPx = Math.floor(PAGE_USABLE_HEIGHT_MM * MM_TO_PX);
    const allocatedRouteHeight = pages[0]!.blocks[1]!.allocatedHeightPx!;
    expect(allocatedRouteHeight).toBeGreaterThan(singleRouteSpec.minHeightPx!);
    expect(pages[0]!.usedHeightPx).toBe(usableHeightPx);

    // Map space available on 1-snapshot (0px convergence) vs multi-snapshot (156px convergence)
    const multiPages = packReportPages({ blocks: multiBlocks });
    expect(multiPages).toHaveLength(3);
    const singleMapHeight = allocatedRouteHeight;
    const multiMapHeight = multiPages[0]!.blocks[1]!.allocatedHeightPx! - 156;
    expect(singleMapHeight - multiMapHeight).toBe(156);

    // With solverAnalytics: false -> exact 2 pages
    const twoPageBlocks = getEnabledReportBlocks(singleSnapModel, {
      ...sections,
      solverAnalytics: false,
    });
    const twoPages = packReportPages({ blocks: twoPageBlocks });
    expect(twoPages).toHaveLength(2);
    expect(twoPages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(twoPages.every((p) => p.totalPages === 2)).toBe(true);
    expect(twoPages.every((p) => p.overflowPx === 0)).toBe(true);

    // Closed-TSPTW Dumas benchmark with solverAnalytics: false packs into exact 2 pages
    const dumasBlocks = getEnabledReportBlocks(dumasModel, {
      ...getDefaultReportSections(dumasModel.header.n),
      solverAnalytics: false,
    });
    const dumasPages = packReportPages({ blocks: dumasBlocks });
    expect(dumasPages).toHaveLength(2);
    expect(dumasPages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(dumasPages.every((p) => p.totalPages === 2)).toBe(true);
    expect(dumasPages.every((p) => p.overflowPx === 0)).toBe(true);
    expect(dumasPages[0]!.blocks.map((b) => b.id)).toEqual([
      "executive-overview",
      "route-and-convergence",
    ]);
    expect(dumasPages[1]!.blocks.map((b) => b.id)).toEqual([
      "headroom-and-cascade",
      "bottleneck-tables",
      "audit-and-diagnostics",
    ]);
  });

  it("automatically stays exact 2 pages when solverAnalytics is true but the run has no telemetry, no operator stats, and 1 snapshot", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 5 },
      { id: 2, e: 0, l: 100, s: 5 },
    ];
    const solution: BestSolutionPayload = {
      seq: 1,
      iter: 0,
      elapsedMs: 2,
      route: [1, 2],
      finishTime: [15, 30],
      travelCost: 20,
      waitingTime: 0,
      completionTime: 30,
      feasible: true,
      source: "initial_heuristic",
      destroyOp: null,
      repairOp: null,
    };
    const model = buildReportModel({
      instance: { label: "no_analytics_run", n: 2, customers },
      solution,
      legTravel: [10, 10],
    });
    expect(model.analytics.hasData).toBe(false);

    const sections = { ...getDefaultReportSections(2), solverAnalytics: true };
    const blocks = getEnabledReportBlocks(model, sections);
    expect(blocks.map((b) => b.id)).not.toContain("solver-analytics");

    const pages = packReportPages({ blocks });
    expect(pages).toHaveLength(2);
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(pages.every((p) => p.totalPages === 2)).toBe(true);
    expect(pages.every((p) => p.overflowPx === 0)).toBe(true);
  });

  it("includes violations-callout at the top of Page 2 on an infeasible model and still packs cleanly into exact 2 pages", () => {
    const infeasibleModel = buildInfeasibleModel();
    expect(infeasibleModel.header.feasible).toBe(false);

    const sections = getDefaultReportSections(infeasibleModel.header.n);
    const blocks = getEnabledReportBlocks(infeasibleModel, sections);
    expect(blocks.map((b) => b.id)).toContain("violations-callout");

    const pages = packReportPages({ blocks });
    expect(pages).toHaveLength(2);
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(pages.every((p) => p.totalPages === 2)).toBe(true);
    expect(pages.every((p) => p.overflowPx === 0)).toBe(true);

    expect(pages[0]!.blocks.map((b) => b.id)).toEqual([
      "executive-overview",
      "route-and-convergence",
    ]);
    expect(pages[1]!.blocks.map((b) => b.id)).toEqual([
      "violations-callout",
      "headroom-and-cascade",
      "bottleneck-tables",
      "audit-and-diagnostics",
    ]);
  });

  it("greedily reflows later blocks upward when sections are disabled, reducing page count with zero empty pages", () => {
    const model = buildN200Model(false);
    const defaults = { ...getDefaultReportSections(200), solverAnalytics: false };

    // (a) Disable routeAndConvergence + headroomAndDiagnostics -> executive + audit reflow onto 1 page
    const execAuditBlocks = getEnabledReportBlocks(model, {
      ...defaults,
      routeAndConvergence: false,
      headroomAndDiagnostics: false,
    });
    const execAuditPages = packReportPages({ blocks: execAuditBlocks });
    expect(execAuditPages).toHaveLength(1);
    expect(execAuditPages[0]!.pageNumber).toBe(1);
    expect(execAuditPages[0]!.totalPages).toBe(1);
    expect(execAuditPages[0]!.blocks.map((b) => b.id)).toEqual([
      "executive-overview",
      "audit-and-diagnostics",
    ]);
    expect(execAuditPages[0]!.overflowPx).toBe(0);

    // (b) Disable routeAndConvergence -> headroom + bottleneck reflow onto Page 1; Page 2 holds audit
    const noRouteBlocks = getEnabledReportBlocks(model, {
      ...defaults,
      routeAndConvergence: false,
    });
    const noRoutePages = packReportPages({ blocks: noRouteBlocks });
    expect(noRoutePages).toHaveLength(2);
    expect(noRoutePages[0]!.blocks.map((b) => b.id)).toEqual([
      "executive-overview",
      "headroom-and-cascade",
      "bottleneck-tables",
    ]);
    expect(noRoutePages[1]!.blocks.map((b) => b.id)).toEqual(["audit-and-diagnostics"]);
    expect(noRoutePages.every((p) => p.overflowPx === 0)).toBe(true);

    // (c) Disable headroomAndDiagnostics -> Page 1 has executive + stretchy route; Page 2 has audit
    const noHeadroomBlocks = getEnabledReportBlocks(model, {
      ...defaults,
      headroomAndDiagnostics: false,
    });
    const noHeadroomPages = packReportPages({ blocks: noHeadroomBlocks });
    expect(noHeadroomPages).toHaveLength(2);
    expect(noHeadroomPages[0]!.blocks.map((b) => b.id)).toEqual([
      "executive-overview",
      "route-and-convergence",
    ]);
    expect(noHeadroomPages[1]!.blocks.map((b) => b.id)).toEqual(["audit-and-diagnostics"]);
    expect(noHeadroomPages.every((p) => p.overflowPx === 0)).toBe(true);

    // (d) Only executiveSummary enabled -> single 1-page report
    const execOnlyBlocks = getEnabledReportBlocks(model, {
      executiveSummary: true,
      routeAndConvergence: false,
      headroomAndDiagnostics: false,
      sequenceAndProfile: false,
      auditAndDiagnostics: false,
      solverAnalytics: false,
      appendixSchedule: false,
    });
    const execOnlyPages = packReportPages({ blocks: execOnlyBlocks });
    expect(execOnlyPages).toHaveLength(1);
    expect(execOnlyPages[0]!.blocks.map((b) => b.id)).toEqual(["executive-overview"]);
    expect(execOnlyPages[0]!.pageNumber).toBe(1);
    expect(execOnlyPages[0]!.totalPages).toBe(1);
  });

  it("paginates 200 appendix rows cleanly after Solver Analytics (Page 4+), updates Page x of y, and spills totals row before overflowing", () => {
    const model = buildN200Model(true);
    const sections = { ...getDefaultReportSections(200), appendixSchedule: true };
    const blocks = getEnabledReportBlocks(model, sections);

    const pages = packReportPages({
      blocks,
      appendix: {
        enabled: sections.appendixSchedule,
        totalRows: 200,
      },
    });

    const bodyPages = pages.filter((p) => p.kind === "body");
    const appendixPages = pages.filter((p) => p.kind === "appendix");

    expect(bodyPages).toHaveLength(3);
    expect(appendixPages.length).toBeGreaterThan(1);
    expect(appendixPages[0]!.pageNumber).toBe(4);
    expect(pages.every((p) => p.overflowPx === 0)).toBe(true);

    const expectedTotal = bodyPages.length + appendixPages.length;
    expect(pages.map((p) => p.pageNumber)).toEqual(
      Array.from({ length: expectedTotal }, (_, i) => i + 1),
    );
    expect(pages.every((p) => p.totalPages === expectedTotal)).toBe(true);

    // Verify contiguous [0..200) coverage and isLastSlice only on the final page
    expect(appendixPages[0]!.appendixSlice?.startIndex).toBe(0);
    for (let i = 0; i < appendixPages.length; i++) {
      const slice = appendixPages[i]!.appendixSlice!;
      expect(slice.endIndex).toBeGreaterThan(slice.startIndex);
      if (i > 0) {
        expect(slice.startIndex).toBe(appendixPages[i - 1]!.appendixSlice!.endIndex);
      }
      expect(slice.isLastSlice).toBe(i === appendixPages.length - 1);
    }
    expect(appendixPages[appendixPages.length - 1]!.appendixSlice?.endIndex).toBe(200);

    // Boundary check: 47 rows fit in 990 - 32 = 958px (47*20 = 940px), but 32 + 940 + 28 = 1000px > 990px,
    // so at least 1 row must spill onto a second appendix page with zero overflow.
    const boundaryPages = packReportPages({
      blocks: [],
      usableHeightPx: 990,
      appendix: {
        enabled: true,
        totalRows: 47,
        headerHeightPx: 32,
        rowHeightPx: 20,
        totalsHeightPx: 28,
      },
    });
    expect(boundaryPages).toHaveLength(2);
    expect(boundaryPages.every((p) => p.overflowPx === 0)).toBe(true);
    expect(boundaryPages[0]!.appendixSlice).toEqual({
      startIndex: 0,
      endIndex: 46,
      isLastSlice: false,
    });
    expect(boundaryPages[1]!.appendixSlice).toEqual({
      startIndex: 46,
      endIndex: 47,
      isLastSlice: true,
    });
  });
});

describe("Phase 2 SVG report visuals — static markup & grayscale contract", () => {
  it("renders ReportHeadroomHistogramSvg, WindowFitBar, and ReportMiniBars with >= 10px text and distinct shapes/patterns", () => {
    const model = buildN200Model(false);

    const histSvg = renderToStaticMarkup(
      React.createElement(ReportHeadroomHistogramSvg, {
        buckets: model.headroom.buckets,
        totalStops: model.header.n,
      }),
    );
    expect(histSvg).toContain('viewBox="0 0 680 116"');
    expect(histSvg).toContain("Violated");
    expect(histSvg).toContain("Critical");
    expect(histSvg).toContain("Tight");
    expect(histSvg).toContain("Moderate");
    expect(histSvg).toContain("Comfortable");
    expect(histSvg).not.toMatch(/font-size="[0-9](\.[0-9]+)?"/);

    const feasibleFitSvg = renderToStaticMarkup(
      React.createElement(WindowFitBar, {
        fit: { fitRatio: 0.4, clampedPos: 0.4, status: "feasible", waits: true },
      }),
    );
    expect(feasibleFitSvg).toContain('viewBox="0 0 64 14"');
    expect(feasibleFitSvg).toContain("<circle");
    expect(feasibleFitSvg).toContain("<line");

    const violatedFitSvg = renderToStaticMarkup(
      React.createElement(WindowFitBar, {
        fit: { fitRatio: 1.35, clampedPos: 1, status: "violated", waits: false },
      }),
    );
    expect(violatedFitSvg).toContain("var(--rpt-status-violated)");
    expect(violatedFitSvg).not.toContain("<line");

    const opHtml = renderToStaticMarkup(
      React.createElement(OperatorAttributionMiniBar, {
        operator: {
          name: "Segment Removal",
          kind: "destroy",
          totalSaved: 42,
          hitCount: 5,
        },
        maxSaved: 84,
      }),
    );
    expect(opHtml).toContain("Segment Removal");
    expect(opHtml).toContain("−42 (5×)");

    const waitHtml = renderToStaticMarkup(
      React.createElement(WaitShareMiniBar, { pct: 37.5 }),
    );
    expect(waitHtml).toContain("37.5%");
    expect(waitHtml).toContain('viewBox="0 0 48 6"');

    // ReportWeightEvolutionSvg returns null when no telemetry exists
    const emptyWeightSvg = renderToStaticMarkup(
      React.createElement(ReportWeightEvolutionSvg, { model }),
    );
    expect(emptyWeightSvg).toBe("");

    // ReportWeightEvolutionSvg renders crisp multi-series chart with >= 10px text and dashed repair strokes
    const telemetry: TelemetryEvent[] = [0, 100, 250, 500].map((elapsedMs, i) => ({
      v: 1,
      type: "telemetry",
      iter: (i + 1) * 50,
      elapsedMs,
      currentCost: 100 - i * 2,
      bestCost: 90,
      temp: 10,
      uninsertedCount: 0,
      elitePoolSize: 4,
      destroyWeights: [1.0 + i * 0.4, 0.9, 1.2 + i * 0.1, 0.7],
      repairWeights: [2.0 + i * 0.6, 0.8, 1.0],
      twpxStats: { attempts: 12, improvements: 2 },
    }));
    const best = n200Fixture.snapshots[n200Fixture.snapshots.length - 1]!;
    const telemetryModel = buildReportModel({
      instance: n200Fixture.instance,
      solution: best,
      legTravel: n200Fixture.legTravel,
      snapshots: n200Fixture.snapshots,
      telemetry,
      init: n200Fixture.init as never,
      summary: n200Fixture.summary as never,
      meta: { routeMode: "open", tightness: n200Fixture.meta.tightness },
    });
    const weightSvg = renderToStaticMarkup(
      React.createElement(ReportWeightEvolutionSvg, { model: telemetryModel }),
    );
    expect(weightSvg).toContain('viewBox="0 0 700 205"');
    expect(weightSvg).toContain("#4F46E5");
    expect(weightSvg).toContain('stroke-dasharray="5 2.5"');
    expect(weightSvg).not.toContain("more");
    expect(weightSvg).toContain("#0284C7");
    expect(weightSvg).toContain("var(--rpt-subtle)");
    expect(weightSvg).not.toMatch(/font-size="[0-9](\.[0-9]+)?"/);
  });
});
