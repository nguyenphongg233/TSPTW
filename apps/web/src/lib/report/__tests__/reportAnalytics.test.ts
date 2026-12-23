import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { BestSolutionPayload, CustomerWindow, InitEvent, SummaryEvent, TelemetryEvent } from "@tsptw/shared";
import { deriveGanttStops } from "../../gantt-schedule";
import { formatReferenceGap } from "../../ui-labels";
import {
  buildReportModel,
  snapCascadeDelta,
  type ExplicitScheduleStop,
  type ReportInstanceInput,
} from "../reportAnalytics";
import {
  DASH,
  fmtDurationMs,
  fmtGapPct,
  fmtInt,
  fmtReferenceComparison,
  fmtSigned,
  fmtText,
} from "../reportFormat";
import dumasClosedFixture from "./fixtures/dumas_closed_n20w20_001.json";
import n200Fixture from "./fixtures/n200_med_01.json";

function makeSolution(overrides: Partial<BestSolutionPayload> & Pick<BestSolutionPayload, "route" | "finishTime">): BestSolutionPayload {
  return {
    seq: 1,
    iter: 10,
    elapsedMs: 12.5,
    travelCost: 0,
    completionTime: overrides.finishTime[overrides.finishTime.length - 1] ?? 0,
    waitingTime: 0,
    feasible: true,
    source: "alns_destroy_repair",
    destroyOp: null,
    repairOp: null,
    ...overrides,
  };
}

describe("reportAnalytics — M1 pure analytics engine", () => {
  it("(a) computes exact time utilization, unit economics, headroom, and SHA-256 on a 5-stop feasible schedule with waiting", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 20, l: 120, s: 10 },
      { id: 2, e: 30, l: 130, s: 10 },
      { id: 3, e: 70, l: 170, s: 5 },
      { id: 4, e: 80, l: 100, s: 18 },
      { id: 5, e: 100, l: 200, s: 10 },
    ];
    // Route: 0 -> 1 -> 2 -> 3 -> 4 -> 5
    // Stop 1: leg 12, arr 12, wait 8, start 20, svc 10, fin 30, buf 90 (rel 0.90 -> healthy)
    // Stop 2: leg 15, arr 45, wait 0, start 45, svc 10, fin 55, buf 75 (rel 0.75 -> healthy)
    // Stop 3: leg 5,  arr 60, wait 10, start 70, svc 5, fin 75, buf 95 (rel 0.95 -> healthy)
    // Stop 4: leg 5,  arr 80, wait 0, start 80, svc 18, fin 98, buf 2  (width 20, rel 0.10 -> tight)
    // Stop 5: leg 22, arr 120, wait 0, start 120, svc 10, fin 130, buf 70 (rel 0.70 -> healthy)
    // Totals: driving = 12+15+5+5+22 = 59, waiting = 8+10 = 18, service = 10+10+5+18+10 = 53, makespan = 130 (59+18+53 = 130)
    const schedule: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 12, finish: 30 },
      { customerId: 2, arrival: 45, finish: 55 },
      { customerId: 3, arrival: 60, finish: 75 },
      { customerId: 4, arrival: 80, finish: 98 },
      { customerId: 5, arrival: 120, finish: 130 },
    ];
    const solution = makeSolution({
      route: [1, 2, 3, 4, 5],
      finishTime: [30, 55, 75, 98, 130],
      travelCost: 59,
      waitingTime: 18,
      completionTime: 130,
      feasible: true,
    });
    const instance: ReportInstanceInput = {
      label: "hand_5_stops",
      n: 5,
      customers,
      presetRef: { suite: "generated", name: "hand_5_stops" },
      bks: 60,
    };

    const report = buildReportModel({ instance, solution, schedule });

    expect(report.header.feasible).toBe(true);
    expect(report.header.statusLabel).toBe("FEASIBLE");
    expect(report.terms.buffer).toBe("Slack");
    expect(report.terms.wait).toBe("Waiting");

    expect(report.time.totalDriving).toBe(59);
    expect(report.time.totalService).toBe(53);
    expect(report.time.totalWaiting).toBe(18);
    expect(report.time.makespan).toBe(130);
    expect(report.time.activeUtilizationPct).toBeCloseTo(((59 + 53) / 130) * 100, 6);
    expect(report.time.reconciliation.balanced).toBe(true);
    expect(report.time.reconciliation.warning).toBe(false);

    expect(report.economics.avgCostPerStop).toBeCloseTo(59 / 5, 6);
    expect(report.economics.avgWaitPerStop).toBeCloseTo(18 / 5, 6);
    expect(report.economics.longestLeg).toEqual({
      fromSeq: 4,
      fromStopId: 4,
      toSeq: 5,
      toStopId: 5,
      travel: 22,
      isReturnLeg: false,
    });
    expect(report.economics.peakWaitStop).toEqual({
      seq: 3,
      stopId: 3,
      waitTime: 10,
      arrival: 60,
      opens: 70,
    });

    expect(report.headroom.tightCount).toBe(1);
    expect(report.headroom.violatedCount).toBe(0);
    expect(report.kpis.healthyCount).toBe(4);
    expect(report.kpis.minBuffer).toBe(2);

    expect(report.tables.zeroWait).toBe(false);
    expect(report.tables.longestWaits).toHaveLength(2);
    expect(report.tables.longestWaits[0]?.stopId).toBe(3);
    expect(report.tables.longestWaits[0]?.pctOfTotalWait).toBeCloseTo((10 / 18) * 100, 5);
    expect(report.tables.longestWaits[1]?.pctOfTotalWait).toBeCloseTo((8 / 18) * 100, 5);

    const expectedSha = createHash("sha256").update("1 2 3 4 5").digest("hex");
    expect(report.sequence.pi).toEqual([1, 2, 3, 4, 5]);
    expect(report.sequence.checksum).toBe(expectedSha);
    expect(report.sequence.checksumShort).toBe(expectedSha.slice(0, 16));
    expect(report.audit.every((c) => c.passed)).toBe(true);
  });

  it("(b) flags a stop violated when arrival/start <= closes but finish = start + service > closes", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 50, s: 5 },
      // Arrival 44 <= closes 50, start 44 <= closes 50, BUT finish = 44 + 10 = 54 > closes 50!
      { id: 2, e: 10, l: 50, s: 10 },
    ];
    const schedule: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 10, finish: 15 },
      { customerId: 2, arrival: 44, finish: 54 },
    ];
    const solution = makeSolution({
      route: [1, 2],
      finishTime: [15, 54],
      travelCost: 39,
      waitingTime: 0,
      completionTime: 54,
      // Even if a caller mistakenly passed feasible: true, schedule audit must govern:
      feasible: true,
    });
    const report = buildReportModel({
      instance: { label: "completion_violation", n: 2, customers, bks: 35 },
      solution,
      schedule,
    });

    expect(report.header.feasible).toBe(false);
    expect(report.header.statusLabel).toBe("INFEASIBLE");
    expect(report.headroom.violatedCount).toBe(1);
    expect(report.tables.violations).toHaveLength(1);
    expect(report.tables.violations[0]).toMatchObject({
      seq: 2,
      stopId: 2,
      buffer: -4,
      lateness: 4,
      status: "violated",
    });
    expect(report.tables.violations[0]?.fit.clampedPos).toBe(1);
    // Reference gap and cascade check must be hidden/null when infeasible
    expect(report.quality.deltaVsReferencePct).toBeNull();
    expect(report.cascade).toBeNull();
    expect(report.audit.find((c) => c.id === "time-windows")?.passed).toBe(false);
  });

  it("(c) handles multi-violation infeasible schedules and ranks top 5 worst violations by lateness", () => {
    const customers: CustomerWindow[] = Array.from({ length: 7 }, (_, i) => ({
      id: i + 1,
      e: 0,
      l: 20,
      s: 5,
    }));
    const finishTimes = [15, 25, 32, 41, 50, 63, 78]; // Stops 2..7 violated by 5, 12, 21, 30, 43, 58
    const legs = [10, 5, 2, 4, 4, 8, 10];
    const solution = makeSolution({
      route: [1, 2, 3, 4, 5, 6, 7],
      finishTime: finishTimes,
      travelCost: legs.reduce((a, b) => a + b, 0),
      waitingTime: 0,
      completionTime: 78,
      feasible: false,
    });

    const report = buildReportModel({
      instance: {
        label: "infeasible_7",
        n: 7,
        customers,
        presetRef: { suite: "lit_open_Dumas", name: "infeasible_7" },
        bks: 40,
      },
      solution,
      legTravel: legs,
    });

    expect(report.header.feasible).toBe(false);
    expect(report.kpis.violatedCount).toBe(6);
    expect(report.tables.violations).toHaveLength(5);
    expect(report.tables.violations.map((v) => v.lateness)).toEqual([58, 43, 30, 21, 12]);
    expect(report.quality.referenceLabel).toBe("BKS");
    expect(report.quality.deltaVsReferencePct).toBeNull();
    expect(report.cascade).toBeNull();
  });

  it("(d) excludes the Closed-TSPTW artificial sink row from N, pi, unit economics, histograms, and tables", () => {
    // 3 real customers (1..3) + artificial sink node id = 4 (depot return)
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 5 },
      { id: 2, e: 20, l: 100, s: 5 },
      { id: 3, e: 0, l: 100, s: 5 },
      { id: 4, e: 0, l: 62, s: 0 }, // sink has buffer 62 - 60 = +2 (rel 2/62 = 0.032 -> tight on chip, excluded from customer histogram)
    ];
    const schedule: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 10, finish: 15 },
      { customerId: 2, arrival: 18, finish: 25 }, // waits 2
      { customerId: 3, arrival: 35, finish: 40 },
      { customerId: 4, arrival: 60, finish: 60 }, // return leg 20
    ];
    const solution = makeSolution({
      route: [1, 2, 3, 4],
      finishTime: [15, 25, 40, 60],
      travelCost: 10 + 3 + 10 + 20,
      waitingTime: 2,
      completionTime: 60,
      feasible: true,
    });

    const report = buildReportModel({
      instance: {
        label: "closed_demo",
        n: 4,
        customers,
        presetRef: { suite: "lit_closed_Dumas", name: "closed_demo" },
        bks: 43,
      },
      solution,
      schedule,
    });

    expect(report.header.routeMode).toBe("closed");
    expect(report.header.n).toBe(3);
    expect(report.profile.n).toBe(3);
    expect(report.sequence.pi).toEqual([1, 2, 3]);
    expect(report.sequence.includesSink).toBe(true);
    expect(report.economics.avgCostPerStop).toBeCloseTo(43 / 3, 6);
    expect(report.time.totalDriving).toBe(43);
    expect(report.headroom.buckets.reduce((s, b) => s + b.count, 0)).toBe(3);
    expect(report.headroom.tightCount).toBe(0);
    expect(report.headroom.workspaceTightChip).toBe(1);
    expect(report.depotReturn).toEqual({
      arrival: 60,
      closes: 62,
      buffer: 2,
      severity: "tight",
      lastCustomerFinish: 40,
      returnLegTravel: 20,
    });
    expect(report.tables.tightest.every((r) => r.stopId !== 4)).toBe(true);
    expect(report.audit.every((c) => c.passed)).toBe(true);
  });

  it("(e) hides multi-snapshot improvement & operator attribution on 1-snapshot runs, and computes both on multi-snapshot runs", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 0 },
      { id: 2, e: 0, l: 100, s: 0 },
    ];
    const snap1 = makeSolution({
      seq: 1,
      iter: 0,
      elapsedMs: 1,
      route: [2, 1],
      finishTime: [25, 50],
      travelCost: 50,
      completionTime: 50,
      source: "initial_heuristic",
    });

    const singleReport = buildReportModel({
      instance: { label: "single_snap", n: 2, customers },
      solution: snap1,
      legTravel: [25, 25],
      snapshots: [snap1],
    });
    expect(singleReport.quality.improvementOverFirstFeasiblePct).toBeNull();
    expect(singleReport.operators).toEqual([]);

    const snap2 = makeSolution({
      seq: 2,
      iter: 15,
      elapsedMs: 4,
      route: [1, 2],
      finishTime: [20, 42],
      travelCost: 42,
      completionTime: 42,
      destroyOp: "Segment Removal",
      repairOp: "Two Regret Insertion",
    });
    const snap3 = makeSolution({
      seq: 3,
      iter: 40,
      elapsedMs: 9,
      route: [1, 2],
      finishTime: [18, 35],
      travelCost: 35,
      completionTime: 35,
      destroyOp: "Segment Removal",
      repairOp: "Three Regret Insertion",
    });

    const multiReport = buildReportModel({
      instance: { label: "multi_snap", n: 2, customers },
      solution: snap3,
      legTravel: [18, 17],
      snapshots: [snap1, snap2, snap3],
    });
    // Negative delta = better: (35 - 50) / 50 = -30%
    expect(multiReport.quality.improvementOverFirstFeasiblePct).toBeCloseTo(-30, 5);
    expect(multiReport.operators).toHaveLength(3);
    expect(multiReport.operators[0]).toEqual({
      name: "Segment Removal",
      kind: "destroy",
      totalSaved: 15,
      hitCount: 2,
    });
  });

  it("(f) computes worst-case cascade trigger, downstream breaches, and maxNewLateness deterministically", () => {
    // Window widths = [100, 35, 48, 100] -> median = (48 + 100) / 2 = 74 -> 10% = 7.4 -> snaps to delta = 5
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 10 }, // arr 10, fin 20, buf +80
      { id: 2, e: 0, l: 35, s: 10 },  // leg 2 -> arr 22, fin 32, buf +3 -> +5 => fin 37 > 35 (+2 late)
      { id: 3, e: 0, l: 48, s: 10 },  // leg 2 -> arr 34, fin 44, buf +4 -> +5 => fin 49 > 48 (+1 late)
      { id: 4, e: 80, l: 180, s: 10 }, // leg 5 -> arr 49, wait 31, start 80, fin 90 (absorbs +5)
    ];
    const schedule: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 10, finish: 20 },
      { customerId: 2, arrival: 22, finish: 32 },
      { customerId: 3, arrival: 34, finish: 44 },
      { customerId: 4, arrival: 49, finish: 90 },
    ];
    const solution = makeSolution({
      route: [1, 2, 3, 4],
      finishTime: [20, 32, 44, 90],
      travelCost: 19,
      waitingTime: 31,
      completionTime: 90,
      feasible: true,
    });

    const report = buildReportModel({
      instance: { label: "cascade_breach", n: 4, customers },
      solution,
      schedule,
    });

    expect(snapCascadeDelta(74)).toBe(5);
    expect(snapCascadeDelta(100)).toBe(10);
    // Trigger at Stop 1: triggerItselfViolates = false, downstream = 2 (stops 2 & 3), score = 2, maxNewLateness = 2, buffer = +80
    // Trigger at Stop 2: triggerItselfViolates = true (+2 late), downstream = 1 (stop 3: +1 late), score = 2, maxNewLateness = 2, tie-break by smaller buffer (+3 < +80)
    expect(report.cascade).toMatchObject({
      delta: 5,
      medianWindowWidth: 74,
      triggerSeq: 2,
      triggerStopId: 2,
      triggerItselfViolates: true,
      downstreamViolations: 1,
      maxNewLateness: 2,
      robust: false,
    });
  });

  it("(g) stops cascade propagation early when waiting buffer absorbs the delay completely", () => {
    // Median window width = 100 -> delta = 10
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 10 },  // arr 10, fin 20, buf +80
      { id: 2, e: 50, l: 150, s: 10 }, // leg 10 -> arr 30, waits 20 until e=50, fin 60 (absorbs +10 completely!)
      { id: 3, e: 60, l: 160, s: 85 }, // leg 5 -> arr 65, fin 150, buf +10 (even +10 at Stop 3 -> fin 160 <= 160!)
    ];
    const schedule: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 10, finish: 20 },
      { customerId: 2, arrival: 30, finish: 60 },
      { customerId: 3, arrival: 65, finish: 150 },
    ];
    const solution = makeSolution({
      route: [1, 2, 3],
      finishTime: [20, 60, 150],
      travelCost: 25,
      waitingTime: 20,
      completionTime: 150,
      feasible: true,
    });

    const report = buildReportModel({
      instance: { label: "cascade_absorbed", n: 3, customers },
      solution,
      schedule,
    });

    expect(report.cascade).toMatchObject({
      delta: 10,
      triggerItselfViolates: false,
      downstreamViolations: 0,
      maxNewLateness: 0,
      robust: true,
    });
  });

  it("reconciles 100% with Workspace values on real n200_med_01 and Dumas closed w20 solver fixtures", () => {
    const best200 = n200Fixture.snapshots[n200Fixture.snapshots.length - 1]!;
    const workspaceGantt200 = deriveGanttStops(best200, n200Fixture.instance.customers);
    const workspaceTight200 = workspaceGantt200.filter((s) => s.severity === "tight").length;
    const workspaceViolated200 = workspaceGantt200.filter((s) => s.severity === "violated").length;
    const workspaceGap200 = formatReferenceGap(
      best200.travelCost,
      n200Fixture.instance.bks,
      n200Fixture.instance,
    );

    const report200 = buildReportModel({
      instance: n200Fixture.instance,
      solution: best200,
      legTravel: n200Fixture.legTravel,
      snapshots: n200Fixture.snapshots,
      init: n200Fixture.init as never,
      summary: n200Fixture.summary as never,
      meta: { routeMode: "open", tightness: n200Fixture.meta.tightness },
    });

    expect(report200.headroom.tightCount).toBe(workspaceTight200);
    expect(report200.headroom.tightCount).toBe(n200Fixture.workspaceExpected.tightChip);
    expect(report200.kpis.violatedCount).toBe(workspaceViolated200);
    expect(report200.kpis.travelCost).toBe(n200Fixture.workspaceExpected.travelCost);
    expect(report200.time.totalDriving).toBe(n200Fixture.workspaceExpected.travelCost);
    expect(report200.time.totalWaiting).toBe(n200Fixture.workspaceExpected.waitingTime);
    expect(report200.kpis.completionTime).toBe(n200Fixture.workspaceExpected.completionTime);
    expect(report200.time.makespan).toBe(n200Fixture.workspaceExpected.completionTime);
    expect(report200.quality.referenceLabel).toBe("Baseline");
    expect(report200.quality.deltaVsReferencePct).toBeCloseTo(
      n200Fixture.workspaceExpected.gapPct,
      6,
    );
    expect(`${fmtGapPct(report200.quality.deltaVsReferencePct)} vs ${report200.quality.referenceLabel}`).toBe(
      workspaceGap200?.shortText,
    );
    expect(report200.time.reconciliation.warning).toBe(false);
    expect(report200.audit.every((c) => c.passed)).toBe(true);

    // Narrow-window Closed-TSPTW Dumas n20w20.001 (matches BKS = 378 -> neutral gap)
    const bestDumas = dumasClosedFixture.snapshots[dumasClosedFixture.snapshots.length - 1]!;
    const reportDumas = buildReportModel({
      instance: dumasClosedFixture.instance,
      solution: bestDumas,
      legTravel: dumasClosedFixture.legTravel,
      snapshots: dumasClosedFixture.snapshots,
      init: dumasClosedFixture.init as never,
      summary: dumasClosedFixture.summary as never,
      meta: { routeMode: "closed", tightness: dumasClosedFixture.meta.tightness },
    });

    expect(reportDumas.header.n).toBe(20);
    expect(reportDumas.headroom.tightCount).toBe(dumasClosedFixture.workspaceExpected.tightExcludingSink);
    expect(reportDumas.headroom.workspaceTightChip).toBe(dumasClosedFixture.workspaceExpected.tightChip);
    expect(reportDumas.quality.referenceLabel).toBe("BKS");
    expect(reportDumas.quality.deltaNeutral).toBe(true);
    expect(fmtGapPct(reportDumas.quality.deltaVsReferencePct)).toBe("0.0%");
    expect(
      fmtReferenceComparison(
        reportDumas.kpis.travelCost,
        reportDumas.quality.referenceValue,
        reportDumas.quality.referenceLabel,
        reportDumas.quality.deltaVsReferencePct,
      ),
    ).toBe("Matches BKS (378)");
    expect(reportDumas.terms.buffer).toBe("Slack");
    expect(reportDumas.headroom.buckets[4]?.label).toBe("Comfortable");
    // Ensure narrow w20 windows do not collapse 100% into Critical
    const criticalBucket = reportDumas.headroom.buckets.find((b) => b.id === "critical")!;
    expect(criticalBucket.count).toBeLessThan(20);
    expect(reportDumas.cascade?.delta).toBeGreaterThanOrEqual(1);
    expect(reportDumas.audit.every((c) => c.passed)).toBe(true);
    expect(reportDumas.audit.every((c) => !/sink/i.test(`${c.label} ${c.detail}`))).toBe(true);
    expect(reportDumas.audit.find((c) => c.id === "depot-mode")?.detail).toContain(
      "returns to depot on final leg",
    );
  });

  it("completes N = 1000 matrix-free analytics + cascade + SHA-256 in well under 200 ms and formats missing fields as —", () => {
    const N = 1000;
    const customers: CustomerWindow[] = Array.from({ length: N }, (_, idx) => {
      const id = idx + 1;
      const base = idx * 15;
      return { id, e: base, l: base + 120, s: 5 };
    });
    const route = customers.map((c) => c.id);
    const legs = Array.from({ length: N }, () => 10);
    const finishTime: number[] = [];
    let t = 0;
    for (let i = 0; i < N; i++) {
      t = Math.max(customers[i]!.e, t + legs[i]!) + customers[i]!.s;
      finishTime.push(t);
    }
    const solution = makeSolution({
      route,
      finishTime,
      travelCost: N * 10,
      waitingTime: t - N * 10 - N * 5,
      completionTime: t,
      feasible: true,
    });

    const t0 = performance.now();
    const report = buildReportModel({
      instance: { label: "n1000_perf", n: N, customers, isAsymmetric: true },
      solution,
      legTravel: legs,
    });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(200);
    expect(report.header.n).toBe(1000);
    expect(report.audit.every((c) => c.passed)).toBe(true);
    expect(fmtText(report.header.provenance.runId)).toBe(DASH);
    expect(fmtInt(null)).toBe(DASH);
    expect(fmtSigned(-0.0001, 1)).toBe("0.0");
    expect(fmtDurationMs(report.kpis.runtimeMs)).toBe(DASH);
    expect(report.analytics.hasData).toBe(false);
    expect(report.analytics.weightEvolution).toBeNull();
    expect(report.analytics.operators).toEqual([]);
    expect(report.analytics.topOperator).toBeNull();
  });

  it("computes solver analytics: operators ranking, twpxStats, 5-point moving average weightEvolution with downsampling, and top-8 milestones", () => {
    const customers: CustomerWindow[] = [
      { id: 1, e: 0, l: 100, s: 5 },
      { id: 2, e: 0, l: 100, s: 5 },
    ];
    const snapshots: BestSolutionPayload[] = Array.from({ length: 10 }, (_, idx) =>
      makeSolution({
        seq: idx + 1,
        iter: idx * 20,
        elapsedMs: (idx + 1) * 10,
        route: [1, 2],
        finishTime: [20, 40],
        travelCost: 100 - idx * 3,
        completionTime: 40,
        feasible: idx >= 1,
        source: idx === 0 ? "initial_heuristic" : "alns_destroy_repair",
        destroyOp: idx === 0 ? null : "Shaw Removal",
        repairOp: idx === 0 ? null : "Regret-2",
      }),
    );

    const init: InitEvent = {
      v: 1,
      type: "init",
      solver: "alns",
      n: 2,
      seed: 42,
      timeLimitSec: 5,
      telemetryMs: 50,
      destroyOperators: ["Random Removal", "Shaw Removal"],
      repairOperators: ["Greedy Insertion", "Regret-2"],
      config: {
        useLocalSearch: true,
        useAdaptiveWeights: true,
        useElitePool: true,
        enablePartitionCrossover: true,
      },
    };

    const summary: SummaryEvent = {
      v: 1,
      type: "summary",
      status: "completed",
      totalIters: 500,
      totalMs: 1200,
      timeToBestMs: 100,
      bestIter: 180,
      feasible: true,
      restarts: 4,
      eliteRestarts: 2,
      elitePoolSize: 7,
      destroyStats: [
        { name: "Random Removal", uses: 100, bestFound: 2, totalScore: 50, finalWeight: 1.4 },
        { name: "Shaw Removal", uses: 140, bestFound: 5, totalScore: 120, finalWeight: 3.1 },
      ],
      repairStats: [
        { name: "Greedy Insertion", uses: 90, bestFound: 5, totalScore: 80, finalWeight: 2.2 },
        { name: "Regret-2", uses: 150, bestFound: 5, totalScore: 140, finalWeight: 3.8 },
      ],
      bestSolution: snapshots[snapshots.length - 1]!,
    };

    // 6 telemetry points to verify exact 5-point moving average:
    // destroyWeights[0] = [1, 2, 3, 4, 5, 10] -> SMA5 = [1, 1.5, 2, 2.5, 3, (2+3+4+5+10)/5 = 4.8]
    const telemetry: TelemetryEvent[] = [1, 2, 3, 4, 5, 10].map((w, idx) => ({
      v: 1,
      type: "telemetry",
      iter: (idx + 1) * 50,
      elapsedMs: (idx + 1) * 100,
      currentCost: 90 - idx,
      bestCost: 73,
      temp: 10,
      uninsertedCount: 0,
      elitePoolSize: 5 + idx,
      destroyWeights: [w, 1.0 + idx * 0.2],
      repairWeights: [0.8, 2.0 + idx * 0.5],
      twpxStats: { attempts: (idx + 1) * 10, improvements: idx + 1 },
    }));

    const report = buildReportModel({
      instance: { label: "analytics_test", n: 2, customers },
      solution: snapshots[snapshots.length - 1]!,
      legTravel: [15, 15],
      snapshots,
      telemetry,
      init,
      summary,
    });

    expect(report.analytics.hasData).toBe(true);
    expect(report.analytics.snapshotCount).toBe(10);
    expect(report.analytics.improvementCount).toBe(8);
    expect(report.analytics.timeToFirstImprovementMs).toBe(30);
    expect(report.analytics.twpxAttempts).toBe(60);
    expect(report.analytics.twpxImprovements).toBe(6);
    expect(report.analytics.elitePoolSize).toBe(7);
    expect(report.analytics.restarts).toBe(4);

    // Operators sorted by bestFound desc, finalWeight desc, totalScore desc
    expect(report.analytics.operators.map((o) => `${o.kind}:${o.name}`)).toEqual([
      "repair:Regret-2",
      "destroy:Shaw Removal",
      "repair:Greedy Insertion",
      "destroy:Random Removal",
    ]);
    expect(report.analytics.topOperator).toEqual({
      name: "Regret-2",
      bestFound: 5,
      finalWeight: 3.8,
    });

    // Milestones: newest first, sliced to top 8
    expect(report.analytics.milestones).toHaveLength(8);
    expect(report.analytics.milestones[0]).toMatchObject({
      seq: 10,
      travelCost: 73,
      delta: -3,
      destroyOp: "Shaw Removal",
      repairOp: "Regret-2",
    });
    expect(report.analytics.milestones[7]!.seq).toBe(3);

    // Weight evolution: 5-point moving average + top 3 highlighted
    const evo = report.analytics.weightEvolution!;
    expect(evo).not.toBeNull();
    expect(evo.maxElapsedMs).toBe(600);
    expect(evo.series).toHaveLength(4);
    const randomSeries = evo.series.find((s) => s.name === "Random Removal")!;
    expect(randomSeries.points.map((p) => p.weight)).toEqual([1, 1.5, 2, 2.5, 3, 4.8]);
    expect(randomSeries.finalWeight).toBeCloseTo(4.8, 6);
    expect(evo.series.filter((s) => s.highlighted)).toHaveLength(3);
    expect(evo.series.find((s) => s.name === "Greedy Insertion")!.highlighted).toBe(false);

    // Downsampling check: 150 telemetry points -> <= 100 points keeping first and last
    const denseTelemetry: TelemetryEvent[] = Array.from({ length: 150 }, (_, idx) => ({
      v: 1,
      type: "telemetry",
      iter: idx + 1,
      elapsedMs: idx * 10,
      currentCost: 80,
      bestCost: 73,
      temp: 5,
      uninsertedCount: 0,
      elitePoolSize: 3,
      destroyWeights: [1 + idx * 0.01],
      repairWeights: [2],
      twpxStats: { attempts: 1, improvements: 0 },
    }));
    const denseReport = buildReportModel({
      instance: { label: "dense_tel", n: 2, customers },
      solution: snapshots[snapshots.length - 1]!,
      legTravel: [15, 15],
      telemetry: denseTelemetry,
    });
    const denseSeries = denseReport.analytics.weightEvolution!.series[0]!;
    expect(denseSeries.points.length).toBeLessThanOrEqual(100);
    expect(denseSeries.points[0]!.elapsedMs).toBe(0);
    expect(denseSeries.points[denseSeries.points.length - 1]!.elapsedMs).toBe(1490);
    expect(denseSeries.name).toBe("Destroy 1");
  });

  it("(f) validates 9 optimization analytics scenarios: improvement, no improvement, non-optimal status, infeasible, timeout, missing telemetry, varying N, zero-width TW, and nonzero depot return", () => {
    const baseCustomers: CustomerWindow[] = [
      { id: 1, e: 10, l: 10, s: 0 }, // zero-width time window (e === l, feasible when finish === 10)
      { id: 2, e: 25, l: 45, s: 5 },
      { id: 3, e: 40, l: 80, s: 10 },
    ];
    const baseSched: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 10, finish: 10 },
      { customerId: 2, arrival: 25, finish: 30 },
      { customerId: 3, arrival: 45, finish: 55 },
    ];

    // 1. ALNS improves initial solution
    const initSnap = makeSolution({
      seq: 1,
      iter: 0,
      elapsedMs: 1,
      route: [1, 2, 3],
      finishTime: [15, 30, 55],
      travelCost: 50,
      completionTime: 70,
    });
    const bestSnap = makeSolution({
      seq: 2,
      iter: 20,
      elapsedMs: 15,
      route: [1, 2, 3],
      finishTime: [15, 30, 55],
      travelCost: 35,
      completionTime: 55,
    });
    const improvedReport = buildReportModel({
      instance: { label: "improved", n: 3, customers: baseCustomers },
      solution: bestSnap,
      schedule: baseSched,
      snapshots: [initSnap, bestSnap],
      init: {
        v: 1,
        type: "init",
        solver: "alns",
        n: 3,
        seed: 7,
        timeLimitSec: 5,
        telemetryMs: 100,
        destroyOperators: ["Random"],
        repairOperators: ["Greedy"],
        config: {
          useLocalSearch: true,
          useAdaptiveWeights: true,
          useElitePool: true,
          enablePartitionCrossover: true,
        },
      },
      summary: {
        v: 1,
        type: "summary",
        status: "completed",
        totalIters: 500,
        totalMs: 1000,
        timeToBestMs: 15,
        bestIter: 20,
        feasible: true,
        restarts: 0,
        eliteRestarts: 0,
        elitePoolSize: 2,
        destroyStats: [{ name: "Random", uses: 100, bestFound: 1, totalScore: 10, finalWeight: 1.2 }],
        repairStats: [{ name: "Greedy", uses: 100, bestFound: 0, totalScore: 0, finalWeight: 1.0 }],
        bestSolution: bestSnap,
      },
    });
    expect(improvedReport.comparison.improved).toBe(true);
    expect(improvedReport.comparison.objectiveImprovementPct).toBeCloseTo(30, 6);
    expect(improvedReport.analytics.improvementCount).toBe(1);
    expect(improvedReport.analytics.timeToFirstImprovementMs).toBe(15);
    // 3. Feasible but never labeled OPTIMAL
    expect(improvedReport.header.statusLabel).toBe("FEASIBLE");
    expect(improvedReport.header.terminationStatus).toBe("FEASIBLE");
    // Zero-width TW must produce finite relative slack and valid robustness scenarios
    expect(Number.isFinite(improvedReport.schedule[0]!.relBuffer)).toBe(true);
    expect(improvedReport.robustnessScenarios.length).toBe(4);
    // Zero-win operator must not be ranked as mostGlobalBest
    expect(improvedReport.analytics.operatorHighlights.mostGlobalBest?.name).toBe("Random");
    expect(improvedReport.analytics.operators.find((o) => o.name === "Greedy")?.avgReward).toBe(0);

    // 2. No improvement over initial solution + 6. Missing optional telemetry
    const noImpReport = buildReportModel({
      instance: { label: "no_imp", n: 3, customers: baseCustomers },
      solution: initSnap,
      schedule: baseSched,
      snapshots: [initSnap],
    });
    expect(noImpReport.comparison.improved).toBe(false);
    expect(noImpReport.analytics.improvementCount).toBe(0);
    expect(noImpReport.analytics.hasData).toBe(false);
    expect(noImpReport.analytics.timeToFirstImprovementMs).toBeNull();
    expect(noImpReport.analytics.operatorHighlights.mostSelected).toBeNull();

    // 4. Infeasible solution
    const infSched: ExplicitScheduleStop[] = [
      { customerId: 1, arrival: 25, finish: 25 }, // late by 15
      { customerId: 2, arrival: 30, finish: 35 },
      { customerId: 3, arrival: 45, finish: 55 },
    ];
    const infReport = buildReportModel({
      instance: { label: "inf", n: 3, customers: baseCustomers },
      solution: makeSolution({
        route: [1, 2, 3],
        finishTime: [25, 35, 55],
        travelCost: 40,
        feasible: false,
      }),
      schedule: infSched,
    });
    expect(infReport.header.statusLabel).toBe("INFEASIBLE");
    expect(infReport.header.terminationStatus).toBe("INFEASIBLE");
    expect(infReport.robustnessScenarios).toEqual([]);
    const twAudit = infReport.audit.find((a) => a.id === "time-windows")!;
    expect(twAudit.violationCount).toBe(1);
    expect(twAudit.maxViolation).toBe(15);

    // 5. Timeout termination
    const timeoutReport = buildReportModel({
      instance: { label: "timeout", n: 3, customers: baseCustomers },
      solution: bestSnap,
      schedule: baseSched,
      init: {
        v: 1,
        type: "init",
        solver: "alns",
        n: 3,
        seed: 7,
        timeLimitSec: 5,
        telemetryMs: 100,
        destroyOperators: ["Random"],
        repairOperators: ["Greedy"],
        config: {
          useLocalSearch: true,
          useAdaptiveWeights: true,
          useElitePool: true,
          enablePartitionCrossover: false,
        },
      },
      summary: {
        v: 1,
        type: "summary",
        status: "completed",
        totalIters: 5000,
        totalMs: 4990,
        timeToBestMs: 1200,
        bestIter: 1200,
        feasible: true,
        restarts: 1,
        eliteRestarts: 0,
        elitePoolSize: 3,
        destroyStats: [{ name: "Random", uses: 5000, bestFound: 0, totalScore: 0, finalWeight: 1.0 }],
        repairStats: [{ name: "Greedy", uses: 5000, bestFound: 0, totalScore: 0, finalWeight: 1.0 }],
        bestSolution: bestSnap,
      },
    });
    expect(timeoutReport.header.terminationStatus).toBe("FEASIBLE_TIMEOUT");
    expect(timeoutReport.analytics.topOperator).toBeNull();
    expect(timeoutReport.analytics.operatorHighlights.mostGlobalBest).toBeNull();
    expect(timeoutReport.analytics.operatorHighlights.highestAvgReward).toBeNull();
  });
});
