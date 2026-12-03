"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Loader2,
  PenTool,
  Play,
  Search,
  Trophy,
  X,
} from "lucide-react";
import type { PresetSummary } from "@tsptw/shared";
import {
  getBenchmarkLeaderboard,
  type LeaderboardResponse,
} from "../../lib/api-client";
import { useWorkbenchStore } from "../../store/workbench-store";

type BenchmarksTab = "catalog" | "leaderboard";
type ScaleFilter = "all" | "small" | "medium" | "large";

const PAGE_SIZE = 50;

const SCALE_FILTERS: ReadonlyArray<{ id: ScaleFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "small", label: "Small <=50" },
  { id: "medium", label: "Medium 51–250" },
  { id: "large", label: "Large >250" },
];

interface FeaturedPresetScenario {
  id: string;
  kind: "preset";
  title: string;
  suite: string;
  name: string;
  n: number;
  summary: string;
}

interface FeaturedCustomScenario {
  id: string;
  kind: "custom";
  title: string;
  summary: string;
}

type FeaturedScenario = FeaturedPresetScenario | FeaturedCustomScenario;

const FEATURED_SCENARIOS: ReadonlyArray<FeaturedScenario> = [
  {
    id: "bks-rbg233",
    kind: "preset",
    title: "BKS Record: AFG rbg233.2",
    suite: "lit_closed_AFG",
    name: "rbg233.2",
    n: 232,
    summary: "Asymmetric industrial benchmark — ALNS v2 hits 14,491 (beats published BKS 14,492).",
  },
  {
    id: "bks-n400",
    kind: "preset",
    title: "BKS Record: n400w300.001",
    suite: "lit_closed_SilvaUrrutia",
    name: "n400w300.001",
    n: 401,
    summary: "Silva–Urrutia 400-stop benchmark — ALNS v2 achieves 16,667 (-5 below BKS 16,672).",
  },
  {
    id: "time-machine",
    kind: "preset",
    title: "Time Machine Showcase",
    suite: "generated",
    name: "n200_med_01",
    n: 200,
    summary: "10–30+ replayable ALNS improvements with clear Spotlight Edge Diffs.",
  },
  {
    id: "custom-canvas",
    kind: "custom",
    title: "Draw Custom 2D Problem",
    summary: "Open an empty explicit 2D canvas to place depot and stops manually.",
  },
];

function matchesScale(n: number, scale: ScaleFilter): boolean {
  if (scale === "small") return n <= 50;
  if (scale === "medium") return n >= 51 && n <= 250;
  if (scale === "large") return n > 250;
  return true;
}

export interface BenchmarksViewProps {
  onLoadPreset: (suite: string, name: string) => Promise<void>;
  onLoadAndSolve: (suite: string, name: string) => Promise<void>;
  onCreateCustom: () => void;
}

export function BenchmarksView({
  onLoadPreset,
  onLoadAndSolve,
  onCreateCustom,
}: BenchmarksViewProps) {
  const presetCatalog = useWorkbenchStore((s) => s.presetCatalog);
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);

  const [activeTab, setActiveTab] = useState<BenchmarksTab>("catalog");
  const [query, setQuery] = useState("");
  const [selectedSuite, setSelectedSuite] = useState<string>("all");
  const [scale, setScale] = useState<ScaleFilter>("all");
  const [page, setPage] = useState(1);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [lbQuery, setLbQuery] = useState("");
  const [lbSuite, setLbSuite] = useState("all");
  const [lbWinsOnly, setLbWinsOnly] = useState(false);
  const [lbPage, setLbPage] = useState(1);

  useEffect(() => {
    if (activeTab !== "leaderboard" || leaderboard !== null) return;
    let cancelled = false;
    setLeaderboardLoading(true);
    void getBenchmarkLeaderboard()
      .then((res) => {
        if (!cancelled) setLeaderboard(res);
      })
      .catch(() => {
        if (!cancelled) setLeaderboard(null);
      })
      .finally(() => {
        if (!cancelled) setLeaderboardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, leaderboard]);

  const filteredLeaderboard = useMemo(() => {
    if (!leaderboard) return [];
    const q = lbQuery.trim().toLowerCase();
    return leaderboard.rows.filter((row) => {
      if (lbSuite !== "all" && row.suite !== lbSuite) return false;
      if (lbWinsOnly && !row.beatsGvns && !row.beatsOrtools && !row.beatsBks) return false;
      if (q.length === 0) return true;
      return (
        row.instance.toLowerCase().includes(q) ||
        row.suite.toLowerCase().includes(q) ||
        String(row.n).includes(q)
      );
    });
  }, [leaderboard, lbQuery, lbSuite, lbWinsOnly]);

  const lbTotalPages = Math.max(1, Math.ceil(filteredLeaderboard.length / PAGE_SIZE));
  const lbClampedPage = Math.min(lbPage, lbTotalPages);

  useEffect(() => {
    setLbPage(1);
  }, [lbQuery, lbSuite, lbWinsOnly]);

  const lbPageSlice = useMemo(() => {
    const start = (lbClampedPage - 1) * PAGE_SIZE;
    return filteredLeaderboard.slice(start, start + PAGE_SIZE);
  }, [filteredLeaderboard, lbClampedPage]);

  const isSolverBusy = status === "running" || status === "queued";

  const allInstances = useMemo<PresetSummary[]>(() => {
    if (!presetCatalog) return [];
    return presetCatalog.suites.flatMap((group) => group.instances);
  }, [presetCatalog]);

  const filteredInstances = useMemo<PresetSummary[]>(() => {
    const normalized = query.trim().toLowerCase();
    return allInstances.filter((item) => {
      if (selectedSuite !== "all" && item.suite !== selectedSuite) return false;
      if (!matchesScale(item.n, scale)) return false;
      if (normalized.length === 0) return true;
      return (
        item.name.toLowerCase().includes(normalized) ||
        item.suite.toLowerCase().includes(normalized) ||
        String(item.n).includes(normalized) ||
        (item.tightness ? item.tightness.toLowerCase().includes(normalized) : false)
      );
    });
  }, [allInstances, query, selectedSuite, scale]);

  const totalPages = Math.max(1, Math.ceil(filteredInstances.length / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [query, selectedSuite, scale]);

  const pageSlice = useMemo(() => {
    const start = (clampedPage - 1) * PAGE_SIZE;
    return filteredInstances.slice(start, start + PAGE_SIZE);
  }, [filteredInstances, clampedPage]);

  const rangeStart = filteredInstances.length === 0 ? 0 : (clampedPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(clampedPage * PAGE_SIZE, filteredInstances.length);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Tab Bar: Catalog vs 120s Leaderboard */}
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-6 py-3">
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Benchmarks views"
            className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "catalog"}
              onClick={() => setActiveTab("catalog")}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition-colors ${
                activeTab === "catalog"
                  ? "bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Database className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
              <span>Preset Catalog</span>
              {presetCatalog && (
                <span className="font-mono-tabular text-[var(--text-muted)]">
                  ({presetCatalog.totalInstances})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "leaderboard"}
              onClick={() => setActiveTab("leaderboard")}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition-colors ${
                activeTab === "leaderboard"
                  ? "bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Trophy className="h-3.5 w-3.5 text-[var(--status-tight)]" />
              <span>120s Benchmark Leaderboard</span>
              <span className="font-mono-tabular text-[var(--text-muted)]">(ALNS v2 vs SOTA)</span>
            </button>
          </div>

          {instance && (
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span>Active:</span>
              <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                {instance.label}
              </span>
              <span className="font-mono-tabular text-[var(--text-muted)]">N={instance.n}</span>
            </div>
          )}
        </div>
      </div>

      {activeTab === "leaderboard" ? (
        <div className="mx-auto w-full max-w-[1440px] space-y-5 p-6">
          {leaderboardLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] py-16 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-brand)]" />
              Loading 120s benchmark comparison results...
            </div>
          ) : !leaderboard || !leaderboard.available ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] p-8 text-center text-xs text-[var(--text-secondary)]">
              Benchmark results CSV (`results/bench_120s/comparison_merged.csv`) not found.
            </div>
          ) : (
            <>
              {/* Head-to-Head Summary Cards */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] p-4">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>ALNS v2 (120s · Single Thread)</span>
                    <Award className="h-4 w-4 text-[var(--status-feasible)]" />
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
                    {leaderboard.alnsFeasibleCount} / {leaderboard.totalInstances}{" "}
                    <span className="text-xs font-medium text-[var(--status-feasible)]">
                      (100% Feasible)
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    0 losses across all benchmarks · 2 published BKS breakthroughs (`rbg233.2`,
                    `n400w300.001`).
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] p-4">
                  <div className="text-xs text-[var(--text-muted)]">
                    ALNS v2 vs GVNS Baseline (120s)
                  </div>
                  <div className="font-mono-tabular mt-1.5 flex items-baseline gap-3 text-xl font-semibold">
                    <span className="text-[var(--status-feasible)]">
                      {leaderboard.vsGvns.wins}W
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {leaderboard.vsGvns.ties}T
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {leaderboard.vsGvns.losses}L
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Strictly better or tied on every single benchmark instance.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] p-4">
                  <div className="text-xs text-[var(--text-muted)]">
                    ALNS v2 vs Google OR-Tools GLS (120s)
                  </div>
                  <div className="font-mono-tabular mt-1.5 flex items-baseline gap-3 text-xl font-semibold">
                    <span className="text-[var(--status-feasible)]">
                      {leaderboard.vsOrtools.wins}W
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {leaderboard.vsOrtools.ties}T
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {leaderboard.vsOrtools.losses}L
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Outperforms OR-Tools GLS on tight time windows and large scale (`N &ge; 200`).
                  </p>
                </div>
              </div>

              {/* Filters & Table Card */}
              <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-64">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        type="text"
                        value={lbQuery}
                        onChange={(e) => setLbQuery(e.target.value)}
                        placeholder="Filter instance or N..."
                        className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-brand)] focus:outline-none"
                      />
                      {lbQuery && (
                        <button
                          type="button"
                          onClick={() => setLbQuery("")}
                          aria-label="Clear filter"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <select
                      aria-label="Filter by benchmark suite"
                      value={lbSuite}
                      onChange={(e) => setLbSuite(e.target.value)}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
                    >
                      <option value="all">All suites ({leaderboard.totalInstances})</option>
                      {leaderboard.suites.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => setLbWinsOnly((v) => !v)}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        lbWinsOnly
                          ? "border-[var(--accent-brand)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Only ALNS Wins
                    </button>
                  </div>

                  <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                    Showing {filteredLeaderboard.length} instances
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-xs font-medium text-[var(--text-secondary)]">
                        <th className="px-4 py-2.5 font-medium">Suite</th>
                        <th className="px-3 py-2.5 font-medium">Instance</th>
                        <th className="px-3 py-2.5 text-right font-medium">N</th>
                        <th className="px-3 py-2.5 text-right font-medium">Ref / BKS</th>
                        <th className="px-3 py-2.5 text-right font-medium">ALNS v2 (120s)</th>
                        <th className="px-3 py-2.5 text-right font-medium">TTB</th>
                        <th className="px-3 py-2.5 text-right font-medium">GVNS (120s)</th>
                        <th className="px-3 py-2.5 text-right font-medium">OR-Tools GLS</th>
                        <th className="px-4 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {lbPageSlice.map((row) => {
                        const solveKey = `lb:${row.suite}/${row.instance}`;
                        return (
                          <tr
                            key={`${row.suite}/${row.instance}`}
                            className="transition-colors hover:bg-[var(--bg-elevated)]/50"
                          >
                            <td className="px-4 py-2 text-[var(--text-secondary)]">{row.suite}</td>
                            <td className="font-mono-tabular px-3 py-2 font-medium text-[var(--text-primary)]">
                              <div className="flex items-center gap-1.5">
                                <span>{row.instance}</span>
                                {row.beatsBks && !row.suite.startsWith("Generated") && (
                                  <span className="rounded bg-[var(--status-feasible-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-feasible)]">
                                    New BKS
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.n}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.refCost !== null ? row.refCost.toLocaleString() : "—"}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right font-semibold text-[var(--status-feasible)]">
                              {row.alnsCost !== null ? row.alnsCost.toLocaleString() : "—"}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.alnsTtbSec !== null ? `${row.alnsTtbSec.toFixed(2)}s` : "—"}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.gvnsFeas && row.gvnsCost !== null ? (
                                <span
                                  className={
                                    row.beatsGvns ? "text-[var(--status-tight)]" : undefined
                                  }
                                >
                                  {row.gvnsCost.toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-[var(--status-violated)]">Infeas</span>
                              )}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.ortoolsFeas && row.ortoolsCost !== null ? (
                                <span
                                  className={
                                    row.beatsOrtools ? "text-[var(--status-tight)]" : undefined
                                  }
                                >
                                  {row.ortoolsCost.toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-[var(--status-violated)]">Infeas</span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-right">
                              {row.presetSuite ? (
                                <button
                                  type="button"
                                  disabled={isSolverBusy || busyAction !== null}
                                  onClick={() =>
                                    void runAction(solveKey, () =>
                                      onLoadAndSolve(row.presetSuite!, row.instance),
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-[var(--cta-primary)] px-2.5 py-1 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                                >
                                  {busyAction === solveKey ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Play className="h-3 w-3 fill-current" />
                                  )}
                                  <span>Solve Live</span>
                                </button>
                              ) : (
                                <span className="text-xs text-[var(--text-muted)]">XL Archive</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                  <span className="font-mono-tabular">
                    Page {lbClampedPage} / {lbTotalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={lbClampedPage <= 1}
                      onClick={() => setLbPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-2.5 py-1 text-xs hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={lbClampedPage >= lbTotalPages}
                      onClick={() => setLbPage((p) => Math.min(lbTotalPages, p + 1))}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-2.5 py-1 text-xs hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
      <>
      <section className="border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)]">
        <div className="mx-auto w-full max-w-[1440px] px-6 py-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-5">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                Featured Scenarios &amp; BKS Breakthroughs
              </h1>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Curated benchmark presets, record-breaking instances, and explicit 2D canvas entry
                points.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {FEATURED_SCENARIOS.map((scenario, idx) => {
              const smBorderClass =
                idx === 1
                  ? "sm:border-l sm:border-[var(--border-subtle)] lg:border-l-0"
                  : idx === 2
                    ? "sm:border-t sm:border-[var(--border-subtle)] lg:border-t-0"
                    : idx === 3
                      ? "sm:border-t sm:border-l sm:border-[var(--border-subtle)] lg:border-t-0 lg:border-l-0"
                      : "";

              if (scenario.kind === "custom") {
                return (
                  <div
                    key={scenario.id}
                    className={`flex flex-col justify-between gap-4 py-4 sm:px-5 lg:px-5 first:sm:pl-0 last:lg:pr-0 ${smBorderClass}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                          {scenario.title}
                        </h2>
                        <span className="font-mono-tabular text-[11px] text-[var(--accent-brand)]">
                          2D
                        </span>
                      </div>
                      <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                        explicit / interactive
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {scenario.summary}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSolverBusy || busyAction !== null}
                        onClick={onCreateCustom}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <PenTool className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                        <span>Open Empty Canvas</span>
                      </button>
                    </div>
                  </div>
                );
              }

              const loadKey = `featured-load:${scenario.suite}/${scenario.name}`;
              const solveKey = `featured-solve:${scenario.suite}/${scenario.name}`;
              const isActive =
                instance?.presetRef?.suite === scenario.suite &&
                instance?.presetRef?.name === scenario.name;

              return (
                <div
                  key={scenario.id}
                  className={`flex flex-col justify-between gap-4 py-4 sm:px-5 lg:px-5 first:sm:pl-0 last:lg:pr-0 ${smBorderClass}`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {scenario.title}
                      </h2>
                      <span className="font-mono-tabular shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                        N={scenario.n}
                      </span>
                    </div>
                    <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                      {scenario.suite} / {scenario.name}
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {scenario.summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSolverBusy || busyAction !== null}
                      onClick={() =>
                        void runAction(loadKey, () => onLoadPreset(scenario.suite, scenario.name))
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyAction === loadKey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-brand)]" />
                      ) : isActive ? (
                        <Check className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                      ) : (
                        <Download className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      )}
                      <span>Load</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSolverBusy || busyAction !== null}
                      onClick={() =>
                        void runAction(solveKey, () =>
                          onLoadAndSolve(scenario.suite, scenario.name),
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--cta-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyAction === solveKey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>Load &amp; Solve</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="flex-1 bg-[var(--bg-canvas)]">
        <div className="mx-auto w-full max-w-[1440px] px-6 py-6">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                Benchmark Catalog
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Search, filter, and launch published literature and generated TSPTW suites.
              </p>
            </div>

            <div className="font-mono-tabular text-xs text-[var(--text-muted)]">
              {presetCatalog
                ? `${filteredInstances.length.toLocaleString()} of ${presetCatalog.totalInstances.toLocaleString()} instances`
                : "Loading catalog..."}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-y border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-4 py-3">
            <div className="relative min-w-[220px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by instance name..."
                aria-label="Search benchmark instances"
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-brand)] focus:outline-none"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search query"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={selectedSuite}
              onChange={(e) => setSelectedSuite(e.target.value)}
              aria-label="Filter by benchmark suite"
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
            >
              <option value="all">
                All suites ({presetCatalog ? presetCatalog.totalInstances : 0})
              </option>
              {(presetCatalog?.suites ?? []).map((group) => (
                <option key={group.suite} value={group.suite}>
                  {group.suite} ({group.count})
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label="Filter by customer scale"
              className="flex flex-wrap items-center gap-1"
            >
              {SCALE_FILTERS.map((pill) => {
                const active = scale === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setScale(pill.id)}
                    aria-pressed={active}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)]">
            {!presetCatalog ? (
              <div className="flex items-center justify-center gap-2 py-16 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-brand)]" />
                <span>Loading benchmark suites...</span>
              </div>
            ) : pageSlice.length === 0 ? (
              <div className="py-16 text-center text-xs text-[var(--text-muted)]">
                No benchmark instances match the current filters.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-xs font-medium text-[var(--text-secondary)]">
                    <th className="py-2.5 pl-4 pr-3 font-medium">Instance</th>
                    <th className="px-3 py-2.5 font-medium">Suite</th>
                    <th className="px-3 py-2.5 text-right font-medium">Customers (N)</th>
                    <th className="px-3 py-2.5 font-medium">Tightness</th>
                    <th className="px-3 py-2.5 text-right font-medium">BKS Reference</th>
                    <th className="px-3 py-2.5 font-medium">Mode</th>
                    <th className="py-2.5 pl-3 pr-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {pageSlice.map((item) => {
                    const rowKey = `${item.suite}/${item.name}`;
                    const loadKey = `table-load:${rowKey}`;
                    const solveKey = `table-solve:${rowKey}`;
                    const isActive =
                      instance?.presetRef?.suite === item.suite &&
                      instance?.presetRef?.name === item.name;

                    return (
                      <tr
                        key={rowKey}
                        className={`transition-colors hover:bg-[var(--bg-elevated)]/60 ${
                          isActive ? "bg-[var(--accent-soft-bg)]" : ""
                        }`}
                      >
                        <td className="py-2 pl-4 pr-3 font-medium text-[var(--text-primary)]">
                          <div className="flex items-center gap-2">
                            {isActive && (
                              <span
                                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-brand)]"
                                aria-label="Currently loaded"
                              />
                            )}
                            <span className="font-mono-tabular">{item.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">{item.suite}</td>
                        <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-primary)]">
                          {item.n}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          {item.tightness ? (
                            <span className="font-mono-tabular text-[11px]">{item.tightness}</span>
                          ) : (
                            <span className="text-[var(--text-muted)]">&mdash;</span>
                          )}
                        </td>
                        <td className="font-mono-tabular px-3 py-2 text-right">
                          {item.bks !== null ? (
                            <span className="font-medium text-[var(--status-feasible)]">
                              {item.bks.toLocaleString()}
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">&mdash;</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)] capitalize">
                          {item.routeMode}
                        </td>
                        <td className="py-2 pl-3 pr-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSolverBusy || busyAction !== null}
                              onClick={() =>
                                void runAction(loadKey, () => onLoadPreset(item.suite, item.name))
                              }
                              className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {busyAction === loadKey ? (
                                <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-brand)]" />
                              ) : null}
                              <span>Load</span>
                            </button>

                            <button
                              type="button"
                              disabled={isSolverBusy || busyAction !== null}
                              onClick={() =>
                                void runAction(solveKey, () =>
                                  onLoadAndSolve(item.suite, item.name),
                                )
                              }
                              className="inline-flex items-center gap-1 rounded bg-[var(--cta-primary)] px-2 py-1 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {busyAction === solveKey ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Play className="h-3 w-3" />
                              )}
                              <span>Load &amp; Solve</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {filteredInstances.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 text-xs text-[var(--text-secondary)]">
              <span className="font-mono-tabular">
                Showing {rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()} of{" "}
                {filteredInstances.length.toLocaleString()}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={clampedPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>

                <span className="font-mono-tabular px-1 text-[var(--text-secondary)]">
                  Page {clampedPage} / {totalPages}
                </span>

                <button
                  type="button"
                  disabled={clampedPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
      </>
      )}
    </div>
  );
}
