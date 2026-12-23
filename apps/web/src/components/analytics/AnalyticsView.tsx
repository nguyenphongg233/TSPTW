"use client";

import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Award, GitMerge, Layers, Pin, Zap } from "lucide-react";
import type { BestSolutionEvent, OperatorStat } from "@tsptw/shared";
import { BottleneckAdvisorCard } from "@/components/analytics/BottleneckAdvisorCard";
import { ConvergenceChart } from "@/components/charts/ConvergenceChart";
import { OperatorWeightsChart } from "@/components/charts/OperatorWeightsChart";
import {
  formatCompactCount,
  formatObjective,
  formatRuntimeMs,
  getObjectiveUnit,
  getOperatorColorCss,
} from "@/lib/chart-format";
import { deriveGanttStops } from "@/lib/gantt-schedule";
import { getModifiedParams } from "@/lib/solver-params";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import { selectActiveSnapshot, useWorkbenchStore } from "@/store/workbench-store";

type OpSortCol = "name" | "kind" | "uses" | "bestFound" | "finalWeight" | "totalScore";
type SortDir = "asc" | "desc";

interface MergedOperatorRow {
  id: string;
  rawName: string;
  kind: "Destroy" | "Repair";
  colorCss: string;
  uses: number;
  bestFound: number;
  finalWeight: number;
  totalScore: number;
}

function getSourceChipLabel(source: string): string {
  if (source === "alns_tw_px" || source === "tw_px_restart") return "TW-PX";
  if (source === "alns_destroy_repair") return "ALNS";
  if (source === "ortools_gls") return "OR-Tools GLS";
  if (source === "ortools_cpsat") return "OR-Tools CP-SAT";
  if (source.startsWith("initial")) return "Initial";
  if (source === "perturbation_restart") return "Restart";
  if (source === "feasibility_restoration") return "Restore";
  return source.replace(/_/g, " ");
}

function formatOperatorPair(snap: BestSolutionEvent): string {
  if (snap.destroyOp && snap.repairOp) {
    return `${snap.destroyOp} → ${snap.repairOp}`;
  }
  if (snap.destroyOp) return snap.destroyOp;
  if (snap.repairOp) return snap.repairOp;
  return "—";
}

export function AnalyticsView() {
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const initEvent = useWorkbenchStore((s) => s.initEvent);
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const pinnedBaseline = useWorkbenchStore((s) => s.pinnedBaseline);
  const clearPinnedBaseline = useWorkbenchStore((s) => s.clearPinnedBaseline);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const requestFocusConfigParam = useWorkbenchStore((s) => s.requestFocusConfigParam);
  const language = usePreferencesStore((s) => s.prefs.language);

  const ganttStops = useMemo(() => {
    if (!activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [activeSnapshot, instance]);

  const [selectedImprovementIdx, setSelectedImprovementIdx] = useState<number | null>(null);
  const [showAllImprovements, setShowAllImprovements] = useState(false);
  const [showAllOperators, setShowAllOperators] = useState(false);
  const [opSortCol, setOpSortCol] = useState<OpSortCol>("totalScore");
  const [opSortDir, setOpSortDir] = useState<SortDir>("desc");

  const unit = getObjectiveUnit(instance?.coordinateSource);

  const sortedSnapshots = useMemo(
    () => [...snapshots].sort((a, b) => a.elapsedMs - b.elapsedMs || a.seq - b.seq),
    [snapshots],
  );

  const improvementRows = useMemo(() => {
    let bestIdx = 0;
    for (let i = 1; i < sortedSnapshots.length; i++) {
      if (sortedSnapshots[i]!.travelCost < sortedSnapshots[bestIdx]!.travelCost) {
        bestIdx = i;
      }
    }
    return sortedSnapshots.map((snap, idx) => {
      const prev = idx > 0 ? sortedSnapshots[idx - 1]! : null;
      const delta = prev ? snap.travelCost - prev.travelCost : null;
      return {
        idx,
        snap,
        sourceLabel: getSourceChipLabel(snap.source),
        opText: formatOperatorPair(snap),
        delta,
        isBest: idx === bestIdx && sortedSnapshots.length > 0,
      };
    });
  }, [sortedSnapshots]);

  const bestSnapshot =
    sortedSnapshots.length > 0 ? sortedSnapshots[sortedSnapshots.length - 1]! : null;

  const operatorRows = useMemo<MergedOperatorRow[]>(() => {
    const lastTelem = telemetry[telemetry.length - 1];
    const dStats: ReadonlyArray<OperatorStat> = summary?.destroyStats ?? [];
    const rStats: ReadonlyArray<OperatorStat> = summary?.repairStats ?? [];

    const out: MergedOperatorRow[] = [];

    if (dStats.length > 0 || rStats.length > 0) {
      dStats.forEach((st, i) => {
        out.push({
          id: `d-${i}-${st.name}`,
          rawName: st.name,
          kind: "Destroy",
          colorCss: getOperatorColorCss(st.name),
          uses: st.uses,
          bestFound: st.bestFound,
          finalWeight: st.finalWeight,
          totalScore: st.totalScore,
        });
      });
      rStats.forEach((st, i) => {
        out.push({
          id: `r-${i}-${st.name}`,
          rawName: st.name,
          kind: "Repair",
          colorCss: getOperatorColorCss(st.name),
          uses: st.uses,
          bestFound: st.bestFound,
          finalWeight: st.finalWeight,
          totalScore: st.totalScore,
        });
      });
    } else if (initEvent) {
      initEvent.destroyOperators.forEach((name, i) => {
        out.push({
          id: `d-${i}-${name}`,
          rawName: name,
          kind: "Destroy",
          colorCss: getOperatorColorCss(name),
          uses: 0,
          bestFound: 0,
          finalWeight: lastTelem?.destroyWeights[i] ?? 1.0,
          totalScore: 0,
        });
      });
      initEvent.repairOperators.forEach((name, i) => {
        out.push({
          id: `r-${i}-${name}`,
          rawName: name,
          kind: "Repair",
          colorCss: getOperatorColorCss(name),
          uses: 0,
          bestFound: 0,
          finalWeight: lastTelem?.repairWeights[i] ?? 1.0,
          totalScore: 0,
        });
      });
    }

    return out;
  }, [summary, initEvent, telemetry]);

  const sortedOperators = useMemo(() => {
    const list = [...operatorRows];
    list.sort((a, b) => {
      let cmp = 0;
      if (opSortCol === "name") cmp = a.rawName.localeCompare(b.rawName);
      else if (opSortCol === "kind") cmp = a.kind.localeCompare(b.kind);
      else if (opSortCol === "uses") cmp = a.uses - b.uses;
      else if (opSortCol === "bestFound") cmp = a.bestFound - b.bestFound;
      else if (opSortCol === "finalWeight") cmp = a.finalWeight - b.finalWeight;
      else cmp = a.totalScore - b.totalScore;
      return opSortDir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [operatorRows, opSortCol, opSortDir]);

  const maxOpScore = useMemo(
    () => Math.max(1, ...operatorRows.map((r) => r.totalScore)),
    [operatorRows],
  );

  const summaryStrip = useMemo(() => {
    const vndWins = sortedSnapshots.filter(
      (s) =>
        s.source === "initial_heuristic_vnd" ||
        (s.source === "alns_destroy_repair" && config.useLocalSearch),
    ).length;

    const lastTelem = telemetry[telemetry.length - 1];
    const pxAcc = lastTelem?.twpxStats.improvements ?? 0;
    const pxAtt = lastTelem?.twpxStats.attempts ?? 0;
    const pxPct = pxAtt > 0 ? Math.round((pxAcc / pxAtt) * 100) : 0;
    const pxBestWins = sortedSnapshots.filter(
      (s) => s.source === "alns_tw_px" || s.source === "tw_px_restart",
    ).length;

    const eliteStored = summary?.elitePoolSize ?? lastTelem?.elitePoolSize ?? 0;

    const topOp =
      operatorRows.length > 0
        ? [...operatorRows].sort(
            (a, b) => b.bestFound - a.bestFound || b.totalScore - a.totalScore || b.finalWeight - a.finalWeight,
          )[0]!
        : null;

    return {
      vndWins,
      pxAcc,
      pxAtt,
      pxPct,
      pxBestWins,
      eliteStored,
      topOp,
    };
  }, [sortedSnapshots, telemetry, summary, operatorRows, config.useLocalSearch]);

  const modifiedParams = useMemo(() => getModifiedParams(config), [config]);

  const visibleImprovements = showAllImprovements
    ? improvementRows
    : improvementRows.slice(0, 8);

  const visibleOperators = showAllOperators
    ? sortedOperators
    : sortedOperators.slice(0, 8);

  const toggleOpSort = (col: OpSortCol) => {
    if (opSortCol === col) {
      setOpSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setOpSortCol(col);
      setOpSortDir(col === "name" || col === "kind" ? "asc" : "desc");
    }
  };

  return (
    <div data-analytics-root className="w-full space-y-4 px-6 py-5">
      {pinnedBaseline && activeSnapshot && (() => {
        const currWaiting = activeSnapshot.waitingTime ?? ganttStops.reduce((acc, s) => acc + s.waitingTime, 0);
        const currTight = ganttStops.filter((s) => s.severity === "tight").length;
        const currViolated = ganttStops.filter((s) => s.severity === "violated").length;
        const deltaCost = activeSnapshot.travelCost - pinnedBaseline.travelCost;
        const deltaWait = currWaiting - pinnedBaseline.totalWaiting;
        const deltaMakespan = activeSnapshot.completionTime - pinnedBaseline.makespan;
        const fmtDelta = (v: number) => (v > 0 ? `+${Math.round(v).toLocaleString()}` : Math.round(v).toLocaleString());
        return (
          <section
            data-testid="baseline-comparison-card"
            className="rounded-[12px] border border-[var(--border-accent)] bg-[var(--bg-surface)] p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Pin className="h-4 w-4 text-[var(--accent-soft-text)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {getUiLabel(language, "baselineComparison")} ({pinnedBaseline.solver} → {(config.solver)})
                </h3>
              </div>
              <button
                type="button"
                onClick={clearPinnedBaseline}
                className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
              >
                {getUiLabel(language, "unpinBaselineBtn")}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs md:grid-cols-4">
              <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5">
                <div className="text-[var(--text-secondary)]">Travel Cost</div>
                <div className="font-mono-tabular mt-0.5 font-semibold text-[var(--text-primary)]">
                  {formatObjective(pinnedBaseline.travelCost, unit)} → {formatObjective(activeSnapshot.travelCost, unit)}
                </div>
                <div className={`font-mono-tabular mt-0.5 font-semibold ${deltaCost < 0 ? "text-[var(--success-soft-text)]" : deltaCost > 0 ? "text-[var(--danger-soft-text)]" : "text-[var(--text-secondary)]"}`}>
                  Δ {fmtDelta(deltaCost)}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5">
                <div className="text-[var(--text-secondary)]">Makespan</div>
                <div className="font-mono-tabular mt-0.5 font-semibold text-[var(--text-primary)]">
                  {Math.round(pinnedBaseline.makespan).toLocaleString()} → {Math.round(activeSnapshot.completionTime).toLocaleString()}
                </div>
                <div className={`font-mono-tabular mt-0.5 font-semibold ${deltaMakespan < 0 ? "text-[var(--success-soft-text)]" : deltaMakespan > 0 ? "text-[var(--danger-soft-text)]" : "text-[var(--text-secondary)]"}`}>
                  Δ {fmtDelta(deltaMakespan)}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5">
                <div className="text-[var(--text-secondary)]">Total Waiting</div>
                <div className="font-mono-tabular mt-0.5 font-semibold text-[var(--text-primary)]">
                  {Math.round(pinnedBaseline.totalWaiting).toLocaleString()} → {Math.round(currWaiting).toLocaleString()}
                </div>
                <div className={`font-mono-tabular mt-0.5 font-semibold ${deltaWait < 0 ? "text-[var(--success-soft-text)]" : deltaWait > 0 ? "text-[var(--danger-soft-text)]" : "text-[var(--text-secondary)]"}`}>
                  Δ {fmtDelta(deltaWait)}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5">
                <div className="text-[var(--text-secondary)]">Tight / Violated</div>
                <div className="font-mono-tabular mt-0.5 font-semibold text-[var(--text-primary)]">
                  {pinnedBaseline.tightCount}/{pinnedBaseline.violatedCount} → {currTight}/{currViolated}
                </div>
                <div className="mt-0.5 text-[var(--text-secondary)]">
                  {pinnedBaseline.feasible ? "Feasible" : "Violated"} → {activeSnapshot.feasible ? "Feasible" : "Violated"}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      <BottleneckAdvisorCard stops={ganttStops} />

      {/* Row 1: Summary Strip (ONE flat card, 4 equal cells separated by 1px vertical hairlines) */}
      <section
        data-analytics-card="summary"
        className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      >
        <div className="grid grid-cols-1 min-[1100px]:grid-cols-[1fr_1px_1fr_1px_1fr_1px_1fr]">
          {/* Cell 1: 4-VND */}
          <div
            data-summary-cell="vnd"
            className="flex h-[76px] min-w-0 flex-col justify-between px-5 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Zap strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate whitespace-nowrap">4-VND</span>
              </span>
              <button
                type="button"
                onClick={() => requestFocusConfigParam("useLocalSearch")}
                className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                Edit
              </button>
            </div>
            <div
              title={`${summaryStrip.vndWins.toLocaleString()} local-search improvements`}
              className="font-mono-tabular truncate whitespace-nowrap text-base font-semibold text-[var(--text-primary)]"
            >
              {formatCompactCount(summaryStrip.vndWins)}{" "}
              {summaryStrip.vndWins === 1 ? "win" : "wins"}
            </div>
            <div
              title={`Local search ${config.useLocalSearch ? `enabled · candidate k=${config.candidateListSize}` : "disabled"}`}
              className="truncate whitespace-nowrap text-xs text-[var(--text-secondary)]"
            >
              {config.useLocalSearch ? `Enabled · k=${config.candidateListSize}` : "Local search off"}
            </div>
          </div>

          <div className="h-px bg-[var(--border-subtle)]/60 min-[1100px]:h-auto min-[1100px]:w-px" />

          {/* Cell 2: TW-PX */}
          <div
            data-summary-cell="twpx"
            className="flex h-[76px] min-w-0 flex-col justify-between px-5 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <GitMerge strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate whitespace-nowrap">TW-PX</span>
              </span>
              <button
                type="button"
                onClick={() => requestFocusConfigParam("enablePartitionCrossover")}
                className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                Edit
              </button>
            </div>
            <div
              title={
                summaryStrip.pxAtt > 0
                  ? `${summaryStrip.pxAcc.toLocaleString()} accepted of ${summaryStrip.pxAtt.toLocaleString()} attempts`
                  : "No partition crossover attempts recorded"
              }
              className="font-mono-tabular truncate whitespace-nowrap text-base font-semibold text-[var(--text-primary)]"
            >
              {summaryStrip.pxAtt > 0
                ? `${summaryStrip.pxPct}% · ${formatCompactCount(summaryStrip.pxAcc)} / ${formatCompactCount(summaryStrip.pxAtt)}`
                : "0 / 0"}
            </div>
            <div
              title={`${summaryStrip.pxBestWins} new best routes discovered via TW-PX`}
              className="truncate whitespace-nowrap text-xs text-[var(--text-secondary)]"
            >
              {summaryStrip.pxBestWins}{" "}
              {summaryStrip.pxBestWins === 1 ? "best win" : "best wins"}
            </div>
          </div>

          <div className="h-px bg-[var(--border-subtle)]/60 min-[1100px]:h-auto min-[1100px]:w-px" />

          {/* Cell 3: Elite pool */}
          <div
            data-summary-cell="elite"
            className="flex h-[76px] min-w-0 flex-col justify-between px-5 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Layers strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate whitespace-nowrap">Elite pool</span>
              </span>
              <button
                type="button"
                onClick={() => requestFocusConfigParam("elitePoolSize")}
                className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                Edit
              </button>
            </div>
            <div
              title={`Configured pool capacity: ${config.elitePoolSize} routes`}
              className="font-mono-tabular truncate whitespace-nowrap text-base font-semibold text-[var(--text-primary)]"
            >
              Pool size {config.elitePoolSize}
            </div>
            <div
              title={`${summaryStrip.eliteStored} routes currently in archive · ${Math.round(config.eliteRestartProb * 100)}% restart probability`}
              className="truncate whitespace-nowrap text-xs text-[var(--text-secondary)]"
            >
              {config.useElitePool
                ? `${summaryStrip.eliteStored} stored · ${Math.round(config.eliteRestartProb * 100)}% restart`
                : "Pool disabled"}
            </div>
          </div>

          <div className="h-px bg-[var(--border-subtle)]/60 min-[1100px]:h-auto min-[1100px]:w-px" />

          {/* Cell 4: Top operator */}
          <div
            data-summary-cell="top-operator"
            className="flex h-[76px] min-w-0 flex-col justify-between px-5 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Award strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate whitespace-nowrap">Top operator</span>
              </span>
            </div>
            <div
              title={summaryStrip.topOp ? summaryStrip.topOp.rawName : "No operator statistics"}
              className="truncate whitespace-nowrap text-base font-semibold text-[var(--text-primary)]"
            >
              {summaryStrip.topOp ? summaryStrip.topOp.rawName : "—"}
            </div>
            <div
              title={
                summaryStrip.topOp
                  ? `${summaryStrip.topOp.bestFound} best wins · weight ${summaryStrip.topOp.finalWeight.toFixed(2)}`
                  : undefined
              }
              className="truncate whitespace-nowrap text-xs text-[var(--text-secondary)]"
            >
              {summaryStrip.topOp
                ? `(${summaryStrip.topOp.bestFound} ${summaryStrip.topOp.bestFound === 1 ? "win" : "wins"}) · w ${summaryStrip.topOp.finalWeight.toFixed(2)}`
                : "No stats yet"}
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Charts Row (2 equal columns, equal height) */}
      <div className="grid grid-cols-1 items-stretch gap-4 min-[1100px]:grid-cols-2">
        <ConvergenceChart
          selectedIndex={selectedImprovementIdx}
          onSelectImprovement={setSelectedImprovementIdx}
        />
        <OperatorWeightsChart />
      </div>

      {/* Row 3: Tables Row (2 equal columns, equal height, borderless hairline tables, no inner scroll) */}
      <div className="grid grid-cols-1 items-stretch gap-4 min-[1100px]:grid-cols-2">
        {/* Improvements Card */}
        <section
          data-analytics-card="improvements"
          className="flex flex-col rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Improvements
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
              {improvementRows.length} total
              {bestSnapshot ? ` · Best at ${formatRuntimeMs(bestSnapshot.elapsedMs)}` : ""}
            </span>
          </div>

          {improvementRows.length === 0 ? (
            <p className="py-4 text-xs text-[var(--text-secondary)]">
              No feasible improvements recorded yet.
            </p>
          ) : (
            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs font-medium text-[var(--text-secondary)]">
                  <th className="w-[74px] py-2 pr-2 font-medium">#</th>
                  <th className="w-[66px] py-2 pr-2 font-medium">Source</th>
                  <th className="py-2 pr-2 font-medium">Operators</th>
                  <th className="w-[58px] py-2 pl-2 text-right font-medium">Time</th>
                  <th className="w-[82px] py-2 pl-2 text-right font-medium">Cost</th>
                  <th className="w-[68px] py-2 pl-2 text-right font-medium">Δ</th>
                </tr>
              </thead>
              <tbody>
                {visibleImprovements.map((row) => {
                  const isSelected = selectedImprovementIdx === row.idx;
                  return (
                    <tr
                      key={`imp-${row.snap.seq}-${row.idx}`}
                      onClick={() => {
                        setSelectedImprovementIdx(row.idx);
                        setReplayIndex(row.idx);
                      }}
                      className={`cursor-pointer border-b border-[var(--border-row)] transition-colors last:border-b-0 ${
                        isSelected
                          ? "bg-[var(--accent-soft-bg)]"
                          : "hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <td className="font-mono-tabular py-2 pr-2 text-[var(--text-secondary)]">
                        <span className="inline-flex items-center gap-1.5">
                          <span>#{row.snap.seq}</span>
                          {row.isBest && (
                            <span className="rounded bg-[var(--accent-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]">
                              Best
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-2 pr-2">
                        <span className="inline-flex rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                          {row.sourceLabel}
                        </span>
                      </td>
                      <td
                        title={row.opText}
                        className="truncate py-2 pr-2 text-[var(--text-primary)]"
                      >
                        {row.opText}
                      </td>
                      <td className="font-mono-tabular py-2 pl-2 text-right text-[var(--text-secondary)]">
                        {formatRuntimeMs(row.snap.elapsedMs)}
                      </td>
                      <td className="font-mono-tabular py-2 pl-2 text-right font-medium text-[var(--text-primary)]">
                        {formatObjective(row.snap.travelCost, unit, "table")}
                      </td>
                      <td
                        className={`font-mono-tabular py-2 pl-2 text-right ${
                          row.delta !== null && row.delta < 0
                            ? "text-[var(--success-soft-text)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {row.delta === null
                          ? "—"
                          : formatObjective(row.delta, unit, "delta")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {improvementRows.length > 8 && (
            <div className="mt-3 pt-1">
              <button
                type="button"
                onClick={() => setShowAllImprovements((prev) => !prev)}
                className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                {showAllImprovements
                  ? "Show first 8 improvements"
                  : `Show all ${improvementRows.length} improvements`}
              </button>
            </div>
          )}
        </section>

        {/* Operators Card (single merged table) */}
        <section
          data-analytics-card="operators"
          className="flex flex-col rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Operators
            </h2>
            <span className="text-xs text-[var(--text-secondary)]">
              {sortedOperators.length} heuristics · Uses, wins &amp; adaptive scores
            </span>
          </div>

          {sortedOperators.length === 0 ? (
            <p className="py-4 text-xs text-[var(--text-secondary)]">
              Operator statistics are recorded in ALNS mode.
            </p>
          ) : (
            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs font-medium text-[var(--text-secondary)]">
                  {(
                    [
                      { id: "name", label: "Operator", cls: "py-2 pr-2" },
                      {
                        id: "kind",
                        label: "Type",
                        cls: "w-[74px] min-[1400px]:w-[88px] py-2 pr-2",
                      },
                      {
                        id: "uses",
                        label: "Uses",
                        cls: "w-[58px] min-[1400px]:w-[82px] py-2 pl-2 text-right",
                      },
                      {
                        id: "bestFound",
                        label: "Best",
                        cls: "w-[48px] min-[1400px]:w-[62px] py-2 pl-2 text-right",
                      },
                      {
                        id: "finalWeight",
                        label: "Weight",
                        cls: "w-[58px] min-[1400px]:w-[72px] py-2 pl-2 text-right",
                      },
                      {
                        id: "totalScore",
                        label: "Score",
                        cls: "w-[112px] min-[1400px]:w-[140px] py-2 pl-2 pr-4 text-right",
                      },
                    ] as const
                  ).map((col) => {
                    const isActive = opSortCol === col.id;
                    return (
                      <th key={col.id} className={`${col.cls} font-medium`}>
                        <button
                          type="button"
                          onClick={() => toggleOpSort(col.id)}
                          className={`inline-flex items-center gap-1 hover:text-[var(--text-primary)] ${
                            isActive ? "text-[var(--text-primary)]" : ""
                          }`}
                        >
                          <span>{col.label}</span>
                          {isActive &&
                            (opSortDir === "asc" ? (
                              <ArrowUp strokeWidth={1.75} className="h-3 w-3" />
                            ) : (
                              <ArrowDown strokeWidth={1.75} className="h-3 w-3" />
                            ))}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleOperators.map((row) => {
                  const pct = Math.max(
                    4,
                    Math.round((row.totalScore / maxOpScore) * 100),
                  );
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-[var(--border-row)] last:border-b-0 hover:bg-[var(--bg-hover)]"
                    >
                      <td title={row.rawName} className="py-2 pr-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: row.colorCss }}
                          />
                          <span className="truncate text-[var(--text-primary)]">
                            {row.rawName}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <span className="inline-flex rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                          {row.kind}
                        </span>
                      </td>
                      <td
                        title={row.uses.toLocaleString()}
                        className="font-mono-tabular py-2 pl-2 text-right text-[var(--text-secondary)]"
                      >
                        {formatCompactCount(row.uses)}
                      </td>
                      <td className="font-mono-tabular py-2 pl-2 text-right text-[var(--text-primary)]">
                        {row.bestFound}
                      </td>
                      <td className="font-mono-tabular py-2 pl-2 text-right text-[var(--text-secondary)]">
                        {row.finalWeight.toFixed(2)}
                      </td>
                      <td
                        title={Math.round(row.totalScore).toLocaleString()}
                        className="py-2 pl-2 pr-4 text-right"
                      >
                        <div className="flex items-center justify-end gap-2">
                          <span className="font-mono-tabular text-[var(--text-primary)]">
                            {formatCompactCount(row.totalScore)}
                          </span>
                          <span className="block h-1 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: row.colorCss,
                              }}
                            />
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {sortedOperators.length > 8 && (
            <div className="mt-3 pt-1">
              <button
                type="button"
                onClick={() => setShowAllOperators((prev) => !prev)}
                className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                {showAllOperators
                  ? "Show first 8 operators"
                  : `Show all ${sortedOperators.length} operators`}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Run configuration summary */}
      <section
        data-analytics-card="run-config"
        className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Run configuration:
          </span>
          {modifiedParams.length === 0 ? (
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
              Defaults
            </span>
          ) : (
            modifiedParams.map(({ entry, formatted }) => (
              <span
                key={entry.key}
                title={`${entry.label}: ${formatted} (default: ${entry.defaultValue})`}
                className="font-mono-tabular rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs text-[var(--text-primary)]"
              >
                {entry.key} = {formatted}
              </span>
            ))
          )}
        </div>
        <button
          type="button"
          onClick={() => requestFocusConfigParam("timeLimitSec")}
          className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
        >
          Edit parameters
        </button>
      </section>
    </div>
  );
}
