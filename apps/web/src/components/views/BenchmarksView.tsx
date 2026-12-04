"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  Loader2,
  PenTool,
  Play,
  Search,
  X,
} from "lucide-react";
import type { PresetSummary } from "@tsptw/shared";
import {
  PageHeader,
  PageShell,
  SelectListbox,
  type SelectOption,
} from "@/components/ui/primitives";
import {
  getBenchmarkLeaderboard,
  type LeaderboardResponse,
} from "../../lib/api-client";
import {
  getReferenceLabel,
  getReferenceTooltip,
  isGeneratedSuite,
} from "../../lib/ui-labels";
import { useWorkbenchStore } from "../../store/workbench-store";

type BenchmarksTab = "catalog" | "leaderboard";
type ScaleFilter = "all" | "small" | "medium" | "large";
type CatalogSortField = "name" | "suite" | "n" | "bks";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 50;

const SCALE_FILTERS: ReadonlyArray<{ id: ScaleFilter; label: string; title?: string }> = [
  { id: "all", label: "All" },
  { id: "small", label: "Small", title: "Up to 50 stops (N <= 50)" },
  { id: "medium", label: "Medium", title: "51 to 250 stops" },
  { id: "large", label: "Large", title: "More than 250 stops (N > 250)" },
];

function pluralize(count: number, singular: string, plural: string): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

interface FeaturedPresetScenario {
  id: string;
  kind: "preset";
  title: string;
  simpleTitle?: string;
  suite: string;
  name: string;
  n: number;
  badge: string;
  badgeTone: "emerald" | "slate";
  summary: string;
}

interface FeaturedCustomScenario {
  id: string;
  kind: "custom";
  title: string;
  badge: string;
  badgeTone: "emerald" | "slate";
  summary: string;
}

type FeaturedScenario = FeaturedPresetScenario | FeaturedCustomScenario;

const FEATURED_SCENARIOS: ReadonlyArray<FeaturedScenario> = [
  {
    id: "bks-rbg233",
    kind: "preset",
    title: "AFG rbg233.2",
    suite: "lit_closed_AFG",
    name: "rbg233.2",
    n: 232,
    badge: "−1 vs BKS",
    badgeTone: "emerald",
    summary: "Asymmetric industrial benchmark — ALNS v2 hits 14,491, beating published BKS 14,492.",
  },
  {
    id: "bks-n400",
    kind: "preset",
    title: "Silva–Urrutia n400w300.001",
    suite: "lit_closed_SilvaUrrutia",
    name: "n400w300.001",
    n: 401,
    badge: "−5 vs BKS",
    badgeTone: "emerald",
    summary: "400-stop literature benchmark — ALNS v2 achieves 16,667, five units below BKS 16,672.",
  },
  {
    id: "time-machine",
    kind: "preset",
    title: "Time Machine Showcase",
    simpleTitle: "Watch the solver improve (replay demo)",
    suite: "generated",
    name: "n200_med_01",
    n: 200,
    badge: "N=200",
    badgeTone: "slate",
    summary: "10–30+ replayable ALNS improvements with clear Spotlight Edge Diffs.",
  },
  {
    id: "custom-canvas",
    kind: "custom",
    title: "Draw Custom 2D Problem",
    badge: "2D Interactive",
    badgeTone: "slate",
    summary: "Open an empty explicit 2D canvas to place depot and stops manually.",
  },
];

function matchesScale(n: number, scale: ScaleFilter): boolean {
  if (scale === "small") return n <= 50;
  if (scale === "medium") return n >= 51 && n <= 250;
  if (scale === "large") return n > 250;
  return true;
}

function tightnessPillClass(tightness: string): string {
  const t = tightness.toLowerCase();
  if (t.includes("tight") || t.includes("narrow")) {
    return "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]";
  }
  if (t.includes("wide") || t.includes("loose")) {
    return "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]";
  }
  return "bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)]";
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
  const uiMode = useWorkbenchStore((s) => s.uiMode);

  const [activeTab, setActiveTab] = useState<BenchmarksTab>("catalog");
  const [query, setQuery] = useState("");
  const [selectedSuite, setSelectedSuite] = useState<string>("all");
  const [scale, setScale] = useState<ScaleFilter>("all");
  const [sortField, setSortField] = useState<CatalogSortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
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
    const filtered = allInstances.filter((item) => {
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

    if (!sortField) return filtered;

    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortField === "name") return a.name.localeCompare(b.name) * dir;
      if (sortField === "suite") {
        const s = a.suite.localeCompare(b.suite);
        return (s !== 0 ? s : a.name.localeCompare(b.name)) * dir;
      }
      if (sortField === "n") {
        return (a.n - b.n) * dir;
      }
      const aVal = a.bks;
      const bVal = b.bks;
      if (aVal === null && bVal === null) return 0;
      if (aVal === null) return 1;
      if (bVal === null) return -1;
      return (aVal - bVal) * dir;
    });
  }, [allInstances, query, selectedSuite, scale, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredInstances.length / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [query, selectedSuite, scale, sortField, sortDir]);

  const pageSlice = useMemo(() => {
    const start = (clampedPage - 1) * PAGE_SIZE;
    return filteredInstances.slice(start, start + PAGE_SIZE);
  }, [filteredInstances, clampedPage]);

  const rangeStart = filteredInstances.length === 0 ? 0 : (clampedPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(clampedPage * PAGE_SIZE, filteredInstances.length);

  const toggleSort = (field: CatalogSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  };

  const renderSortIcon = (field: CatalogSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-[var(--text-tertiary)] opacity-60" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-[var(--accent)]" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[var(--accent)]" />
    );
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const catalogSuiteOptions = useMemo<SelectOption[]>(() => {
    const base: SelectOption[] = [
      {
        value: "all",
        label: `All suites (${presetCatalog ? presetCatalog.totalInstances.toLocaleString() : 0})`,
      },
    ];
    for (const group of presetCatalog?.suites ?? []) {
      base.push({
        value: group.suite,
        label: `${group.suite} (${group.count.toLocaleString()})`,
      });
    }
    return base;
  }, [presetCatalog]);

  const leaderboardSuiteOptions = useMemo<SelectOption[]>(() => {
    if (!leaderboard) return [{ value: "all", label: "All suites" }];
    return [
      { value: "all", label: `All suites (${leaderboard.totalInstances.toLocaleString()})` },
      ...leaderboard.suites.map((s) => ({ value: s, label: s })),
    ];
  }, [leaderboard]);

  const lbRangeStart = filteredLeaderboard.length === 0 ? 0 : (lbClampedPage - 1) * PAGE_SIZE + 1;
  const lbRangeEnd = Math.min(lbClampedPage * PAGE_SIZE, filteredLeaderboard.length);

  return (
    <PageShell>
      <div className="space-y-4">
        <PageHeader
          title={uiMode === "advanced" ? "Benchmarks" : "Sample data"}
          description="Curated routing templates, literature benchmarks, and solver reference comparisons."
          actions={
            instance ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                <span>Active:</span>
                <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                  {instance.label}
                </span>
                <span className="font-mono-tabular text-[var(--text-tertiary)]">
                  N={instance.n}
                </span>
              </div>
            ) : undefined
          }
        />

        {/* Underline Tabs: Library | Leaderboard */}
        <div
          role="tablist"
          aria-label="Benchmarks views"
          className="flex items-center gap-6 border-b border-[var(--border-subtle)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "catalog"}
            onClick={() => setActiveTab("catalog")}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-[13px] font-medium transition-colors ${
              activeTab === "catalog"
                ? "border-[var(--accent)] text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>Library</span>
            {presetCatalog && (
              <span className="font-mono-tabular text-xs text-[var(--text-tertiary)]">
                {presetCatalog.totalInstances.toLocaleString()}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "leaderboard"}
            onClick={() => setActiveTab("leaderboard")}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-[13px] font-medium transition-colors ${
              activeTab === "leaderboard"
                ? "border-[var(--accent)] text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>Leaderboard</span>
          </button>
        </div>
      </div>

      {activeTab === "leaderboard" ? (
        <div className="space-y-6">
          {leaderboardLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-16 text-xs text-[var(--text-tertiary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              Loading 120s benchmark comparison results...
            </div>
          ) : !leaderboard || !leaderboard.available ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--text-secondary)]">
              Benchmark results CSV (<code className="font-code">results/bench_120s/comparison_merged.csv</code>) not found.
            </div>
          ) : (
            <>
              {/* Head-to-Head Summary Cards */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)]">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>ALNS v2 (120s · Single Thread)</span>
                    <Award className="h-4 w-4 text-[var(--success)]" />
                  </div>
                  <div className="font-mono-tabular mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
                    {leaderboard.alnsFeasibleCount.toLocaleString()} /{" "}
                    {leaderboard.totalInstances.toLocaleString()}{" "}
                    <span className="text-xs font-medium text-[var(--success-soft-text)]">
                      (100% Feasible)
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    0 losses across all benchmarks · 2 published BKS breakthroughs (rbg233.2,
                    n400w300.001).
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)]">
                  <div className="text-xs text-[var(--text-secondary)]">
                    ALNS v2 vs GVNS Baseline (120s)
                  </div>
                  <div className="font-mono-tabular mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base font-semibold">
                    <span className="text-[var(--success-soft-text)]">
                      {pluralize(leaderboard.vsGvns.wins, "win", "wins")}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {pluralize(leaderboard.vsGvns.ties, "tie", "ties")}
                    </span>
                    <span className="text-[var(--text-tertiary)]">
                      {pluralize(leaderboard.vsGvns.losses, "loss", "losses")}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Strictly better or tied on every single benchmark instance.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)]">
                  <div className="text-xs text-[var(--text-secondary)]">
                    ALNS v2 vs Google OR-Tools GLS (120s)
                  </div>
                  <div className="font-mono-tabular mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base font-semibold">
                    <span className="text-[var(--success-soft-text)]">
                      {pluralize(leaderboard.vsOrtools.wins, "win", "wins")}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {pluralize(leaderboard.vsOrtools.ties, "tie", "ties")}
                    </span>
                    <span className="text-[var(--text-tertiary)]">
                      {pluralize(leaderboard.vsOrtools.losses, "loss", "losses")}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Outperforms OR-Tools GLS on tight time windows and large scale (N &ge; 200).
                  </p>
                </div>
              </div>

              {/* Filters & Table Card */}
              <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-64">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]" />
                      <input
                        type="text"
                        data-shortcut-search="true"
                        value={lbQuery}
                        onChange={(e) => setLbQuery(e.target.value)}
                        placeholder="Filter instance or N..."
                        className="h-8 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      {lbQuery && (
                        <button
                          type="button"
                          onClick={() => setLbQuery("")}
                          aria-label="Clear filter"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <SelectListbox
                      value={lbSuite}
                      options={leaderboardSuiteOptions}
                      onChange={setLbSuite}
                      ariaLabel="Filter by benchmark suite"
                      className="w-52"
                    />

                    <button
                      type="button"
                      onClick={() => setLbWinsOnly((v) => !v)}
                      aria-pressed={lbWinsOnly}
                      className={`h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                        lbWinsOnly
                          ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                          : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Only ALNS Wins
                    </button>
                  </div>

                  <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                    Showing {pluralize(filteredLeaderboard.length, "instance", "instances")}
                  </span>
                </div>

                <div className="max-h-[65vh] overflow-auto">
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                      <tr className="border-b border-[var(--border-subtle)] bg-transparent text-xs font-medium text-[var(--text-secondary)]">
                        <th className="px-4 py-2.5 font-medium">Suite</th>
                        <th className="px-3 py-2.5 font-medium">Instance</th>
                        <th className="w-[80px] px-3 py-2.5 text-right font-medium">N</th>
                        <th
                          className="w-[140px] px-3 py-2.5 text-right font-medium"
                          title="BKS = Published Best Known Solution (literature); Baseline = Internal solver reference (generated)"
                        >
                          <span className="inline-flex items-center justify-end gap-1">
                            <span>Reference</span>
                            <Info className="h-3 w-3 text-[var(--text-tertiary)]" />
                          </span>
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">ALNS v2 (120s)</th>
                        <th className="px-3 py-2.5 text-right font-medium">TTB</th>
                        <th className="px-3 py-2.5 text-right font-medium">GVNS (120s)</th>
                        <th className="px-3 py-2.5 text-right font-medium">OR-Tools GLS</th>
                        <th className="w-[132px] px-4 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-row)] text-[13px]">
                      {lbPageSlice.map((row) => {
                        const solveKey = `lb:${row.suite}/${row.instance}`;
                        const suiteForLabel = row.presetSuite ?? row.suite;
                        const refLabel = getReferenceLabel(suiteForLabel);
                        const refTooltip = getReferenceTooltip(suiteForLabel);
                        const isGenerated = isGeneratedSuite(suiteForLabel);
                        const isActive =
                          row.presetSuite !== null &&
                          instance?.presetRef?.suite === row.presetSuite &&
                          instance?.presetRef?.name === row.instance;

                        return (
                          <tr
                            key={`${row.suite}/${row.instance}`}
                            className={`group h-11 transition-colors hover:bg-[var(--bg-hover)] ${
                              isActive ? "bg-[var(--accent-soft-bg)]/50" : ""
                            }`}
                          >
                            <td className="px-4 py-2 text-[var(--text-secondary)]">{row.suite}</td>
                            <td className="font-mono-tabular px-3 py-2 font-medium text-[var(--text-primary)]">
                              <div className="flex items-center gap-1.5">
                                <span>{row.instance}</span>
                                {row.beatsBks && !isGenerated && (
                                  <span className="rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                                    New BKS
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.n}
                            </td>
                            <td
                              className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]"
                              title={refTooltip}
                            >
                              {row.refCost !== null ? (
                                <span className="inline-flex items-baseline justify-end gap-1.5">
                                  <span>{row.refCost.toLocaleString()}</span>
                                  <span className="text-xs text-[var(--text-tertiary)]">
                                    {refLabel}
                                  </span>
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right font-medium text-[var(--success-soft-text)]">
                              {row.alnsCost !== null ? row.alnsCost.toLocaleString() : "—"}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.alnsTtbSec !== null ? `${row.alnsTtbSec.toFixed(2)}s` : "—"}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.gvnsFeas && row.gvnsCost !== null ? (
                                <span
                                  className={
                                    row.beatsGvns ? "text-[var(--warning-soft-text)]" : undefined
                                  }
                                >
                                  {row.gvnsCost.toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-[var(--danger-soft-text)]">Infeas</span>
                              )}
                            </td>
                            <td className="font-mono-tabular px-3 py-2 text-right text-[var(--text-secondary)]">
                              {row.ortoolsFeas && row.ortoolsCost !== null ? (
                                <span
                                  className={
                                    row.beatsOrtools ? "text-[var(--warning-soft-text)]" : undefined
                                  }
                                >
                                  {row.ortoolsCost.toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-[var(--danger-soft-text)]">Infeas</span>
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
                                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] group-hover:border-[var(--border-accent)] group-hover:bg-[var(--accent-soft-bg)] group-hover:text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-45"
                                >
                                  {busyAction === solveKey ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Play className="h-3 w-3" />
                                  )}
                                  <span>Solve Live</span>
                                </button>
                              ) : (
                                <span className="text-xs text-[var(--text-tertiary)]">
                                  XL Archive
                                </span>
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
                    {filteredLeaderboard.length === 0
                      ? "0 instances"
                      : `${lbRangeStart.toLocaleString()}–${lbRangeEnd.toLocaleString()} of ${filteredLeaderboard.length.toLocaleString()}`}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={lbClampedPage <= 1}
                      onClick={() => setLbPage((p) => Math.max(1, p - 1))}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={lbClampedPage >= lbTotalPages}
                      onClick={() => setLbPage((p) => Math.min(lbTotalPages, p + 1))}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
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
        <div className="space-y-6">
          {/* Featured Scenarios */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_SCENARIOS.map((scenario) => {
              const badgeClass =
                scenario.badgeTone === "emerald"
                  ? "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                  : "bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)]";

              if (scenario.kind === "custom") {
                return (
                  <div
                    key={scenario.id}
                    className="group flex h-full flex-col justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2
                          title={scenario.title}
                          className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]"
                        >
                          {scenario.title}
                        </h2>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${badgeClass}`}
                        >
                          {scenario.badge}
                        </span>
                      </div>
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        explicit / interactive
                      </p>
                      <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {scenario.summary}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSolverBusy || busyAction !== null}
                        onClick={onCreateCustom}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <PenTool className="h-3.5 w-3.5" />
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
              const displayTitle =
                uiMode === "simple" && scenario.simpleTitle ? scenario.simpleTitle : scenario.title;

              return (
                <div
                  key={scenario.id}
                  className={`group flex h-full flex-col justify-between gap-4 rounded-xl border bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)] transition-colors hover:border-[var(--border-strong)] ${
                    isActive ? "border-[var(--border-accent)]" : "border-[var(--border-subtle)]"
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2
                        title={displayTitle}
                        className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]"
                      >
                        {displayTitle}
                      </h2>
                      <span
                        className={`font-mono-tabular shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${badgeClass}`}
                      >
                        {scenario.badge}
                      </span>
                    </div>
                    <p
                      title={`${scenario.suite} / ${scenario.name} · N=${scenario.n}`}
                      className="font-mono-tabular truncate text-xs text-[var(--text-secondary)]"
                    >
                      {scenario.suite} / {scenario.name} · N={scenario.n}
                    </p>
                    <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {scenario.summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSolverBusy || busyAction !== null}
                      onClick={() =>
                        void runAction(solveKey, () =>
                          onLoadAndSolve(scenario.suite, scenario.name),
                        )
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyAction === solveKey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>Load &amp; Solve</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSolverBusy || busyAction !== null}
                      onClick={() =>
                        void runAction(loadKey, () => onLoadPreset(scenario.suite, scenario.name))
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busyAction === loadKey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                      ) : isActive ? (
                        <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>Load</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Single-Card Catalog */}
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-60 sm:w-72">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]" />
                  <input
                    type="text"
                    data-shortcut-search="true"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by instance name..."
                    aria-label="Search benchmark instances"
                    className="h-8 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  {query.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Clear search query"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <SelectListbox
                  value={selectedSuite}
                  options={catalogSuiteOptions}
                  onChange={setSelectedSuite}
                  ariaLabel="Filter by benchmark suite"
                  className="w-52"
                />

                <div
                  role="group"
                  aria-label="Filter by customer scale"
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-xs"
                >
                  {SCALE_FILTERS.map((pill) => {
                    const active = scale === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        title={pill.title}
                        onClick={() => setScale(pill.id)}
                        aria-pressed={active}
                        className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                          active
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                            : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                {presetCatalog
                  ? `${filteredInstances.length.toLocaleString()} of ${presetCatalog.totalInstances.toLocaleString()}`
                  : "Loading..."}
              </div>
            </div>

            {/* Table */}
            <div className="max-h-[65vh] overflow-auto">
              {!presetCatalog ? (
                <div className="flex items-center justify-center gap-2 py-16 text-xs text-[var(--text-tertiary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                  <span>Loading benchmark suites...</span>
                </div>
              ) : pageSlice.length === 0 ? (
                <div className="py-16 text-center text-xs text-[var(--text-tertiary)]">
                  No benchmark instances match the current filters.
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                    <tr className="border-b border-[var(--border-subtle)] bg-transparent text-xs font-medium text-[var(--text-secondary)]">
                      <th className="py-2.5 pl-4 pr-3 font-medium">
                        <button
                          type="button"
                          onClick={() => toggleSort("name")}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          <span>Name</span>
                          {renderSortIcon("name")}
                        </button>
                      </th>
                      <th className="w-[140px] px-3 py-2.5 font-medium">
                        <button
                          type="button"
                          onClick={() => toggleSort("suite")}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          <span>Suite</span>
                          {renderSortIcon("suite")}
                        </button>
                      </th>
                      <th className="w-[96px] px-3 py-2.5 font-medium">Tightness</th>
                      <th className="w-[80px] px-3 py-2.5 text-right font-medium">
                        <button
                          type="button"
                          onClick={() => toggleSort("n")}
                          className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                        >
                          <span>N</span>
                          {renderSortIcon("n")}
                        </button>
                      </th>
                      <th
                        className="w-[140px] px-3 py-2.5 text-right font-medium"
                        title="BKS = Published Best Known Solution (literature); Baseline = Internal solver reference (generated)"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort("bks")}
                          className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                        >
                          <span>Reference</span>
                          <Info className="h-3 w-3 text-[var(--text-tertiary)]" />
                          {renderSortIcon("bks")}
                        </button>
                      </th>
                      <th className="w-[80px] px-3 py-2.5 font-medium">Mode</th>
                      <th className="w-[160px] py-2.5 pl-3 pr-4 text-right font-medium">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)] text-[13px]">
                    {pageSlice.map((item) => {
                      const rowKey = `${item.suite}/${item.name}`;
                      const loadKey = `table-load:${rowKey}`;
                      const solveKey = `table-solve:${rowKey}`;
                      const isActive =
                        instance?.presetRef?.suite === item.suite &&
                        instance?.presetRef?.name === item.name;
                      const refLabel = getReferenceLabel(item.suite);
                      const refTooltip = getReferenceTooltip(item.suite);

                      return (
                        <tr
                          key={rowKey}
                          className={`group h-11 transition-colors hover:bg-[var(--bg-hover)] ${
                            isActive ? "bg-[var(--accent-soft-bg)]/50" : ""
                          }`}
                        >
                          <td className="py-2 pl-4 pr-3 font-medium text-[var(--text-primary)]">
                            <div className="flex items-center gap-2">
                              {isActive && (
                                <span
                                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                                  aria-label="Currently loaded"
                                />
                              )}
                              <span className="font-mono-tabular truncate">{item.name}</span>
                            </div>
                          </td>
                          <td className="w-[140px] px-3 py-2 text-[var(--text-secondary)]">
                            <span className="block max-w-[140px] truncate" title={item.suite}>
                              {item.suite}
                            </span>
                          </td>
                          <td className="w-[96px] px-3 py-2">
                            {item.tightness ? (
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tightnessPillClass(
                                  item.tightness,
                                )}`}
                              >
                                {item.tightness}
                              </span>
                            ) : (
                              <span className="text-[var(--text-tertiary)]">&mdash;</span>
                            )}
                          </td>
                          <td className="font-mono-tabular w-[80px] px-3 py-2 text-right text-[var(--text-primary)]">
                            {item.n}
                          </td>
                          <td
                            className="font-mono-tabular w-[140px] px-3 py-2 text-right"
                            title={refTooltip}
                          >
                            {item.bks !== null ? (
                              <span className="inline-flex items-baseline justify-end gap-1.5">
                                <span className="font-medium text-[var(--text-primary)]">
                                  {item.bks.toLocaleString()}
                                </span>
                                <span className="text-xs text-[var(--text-tertiary)]">
                                  {refLabel}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[var(--text-tertiary)]">&mdash;</span>
                            )}
                          </td>
                          <td className="w-[80px] px-3 py-2 capitalize text-[var(--text-secondary)]">
                            {item.routeMode}
                          </td>
                          <td className="w-[160px] py-2 pl-3 pr-4">
                            <div
                              className={`flex items-center justify-end gap-1.5 transition-opacity ${
                                isActive
                                  ? "opacity-100"
                                  : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                              }`}
                            >
                              <button
                                type="button"
                                disabled={isSolverBusy || busyAction !== null}
                                onClick={() =>
                                  void runAction(loadKey, () =>
                                    onLoadPreset(item.suite, item.name),
                                  )
                                }
                                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {busyAction === loadKey ? (
                                  <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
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
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {busyAction === solveKey ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                                <span>Solve</span>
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
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                <span className="font-mono-tabular">
                  {rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()} of{" "}
                  {filteredInstances.length.toLocaleString()}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clampedPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>

                  <span className="font-mono-tabular px-1.5 text-[var(--text-secondary)]">
                    Page {clampedPage} / {totalPages}
                  </span>

                  <button
                    type="button"
                    disabled={clampedPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </PageShell>
  );
}
