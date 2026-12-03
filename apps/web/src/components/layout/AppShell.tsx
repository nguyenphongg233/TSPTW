"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Code2,
  Compass,
  Database,
  Download,
  FilePlus2,
  GanttChartSquare,
  History,
  Info,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Sliders,
  Square,
  Sun,
  Table2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { ReplayScrubber } from "@/components/canvas/ReplayScrubber";
import { RouteCanvas, type EdgeOverlayData } from "@/components/canvas/RouteCanvas";
import { ConvergenceChart } from "@/components/charts/ConvergenceChart";
import { OperatorWeightsChart } from "@/components/charts/OperatorWeightsChart";
import { TimeWindowGantt, type GanttFilterRequest } from "@/components/charts/TimeWindowGantt";
import { ImportPanel } from "@/components/controls/ImportPanel";
import { PresetPicker } from "@/components/controls/PresetPicker";
import { SolverConfigPanel } from "@/components/controls/SolverConfigPanel";
import { StopsTable } from "@/components/controls/StopsTable";
import { RunHistoryPanel } from "@/components/history/RunHistoryPanel";
import { ExportModal } from "@/components/modals/ExportModal";
import { BenchmarksView } from "@/components/views/BenchmarksView";
import { DeveloperApiView } from "@/components/views/DeveloperApiView";
import { computeEdgeDiff } from "@/lib/edge-diff";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
  type AppNavView,
  type LeftTabMode,
  type WorkbenchStatus,
} from "@/store/workbench-store";

export interface AppShellProps {
  onSelectPreset: (suite: string, name: string) => Promise<void>;
  onLoadAndSolve: (suite: string, name: string) => Promise<void>;
  onSolve: () => Promise<void>;
  onCancel: () => Promise<void>;
}

function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatInt(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return Math.round(val).toLocaleString();
}

function statusBadgeMeta(status: WorkbenchStatus): { label: string; className: string } {
  switch (status) {
    case "queued":
      return {
        label: "Queued",
        className:
          "border-[var(--accent-brand)]/35 bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]",
      };
    case "running":
      return {
        label: "Solving",
        className:
          "border-[var(--accent-brand)]/45 bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]",
      };
    case "completed":
      return {
        label: "Completed",
        className:
          "border-[var(--status-feasible)]/35 bg-[var(--status-feasible-bg)] text-[var(--status-feasible)]",
      };
    case "infeasible":
      return {
        label: "Infeasible",
        className:
          "border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] text-[var(--status-violated)]",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        className:
          "border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] text-[var(--status-tight)]",
      };
    case "failed":
    case "timed_out":
      return {
        label: status === "timed_out" ? "Timed Out" : "Failed",
        className:
          "border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] text-[var(--status-violated)]",
      };
    default:
      return {
        label: "Ready",
        className:
          "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
      };
  }
}

export function AppShell({
  onSelectPreset,
  onLoadAndSolve,
  onSolve,
  onCancel,
}: AppShellProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const activeNav = useWorkbenchStore((s) => s.activeNav);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const leftTab = useWorkbenchStore((s) => s.leftTab);
  const presetCatalog = useWorkbenchStore((s) => s.presetCatalog);
  const onboardingBanner = useWorkbenchStore((s) => s.onboardingBanner);
  const toastMessage = useWorkbenchStore((s) => s.toastMessage);
  const instance = useWorkbenchStore((s) => s.instance);
  const hasValidationErrors = useWorkbenchStore((s) => s.hasValidationErrors);
  const config = useWorkbenchStore((s) => s.config);
  const status = useWorkbenchStore((s) => s.status);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);
  const connectionState = useWorkbenchStore((s) => s.connectionState);
  const lastError = useWorkbenchStore((s) => s.lastError);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const dismissOnboardingBanner = useWorkbenchStore((s) => s.dismissOnboardingBanner);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const setLastError = useWorkbenchStore((s) => s.setLastError);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const clearToEmptyCanvas = useWorkbenchStore((s) => s.clearToEmptyCanvas);

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [ganttFilterRequest, setGanttFilterRequest] = useState<GanttFilterRequest | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const isSolving = status === "queued" || status === "running";
  const canSolve = Boolean(instance && instance.n >= 1 && !hasValidationErrors && !isSolving);
  const isHistoricalSnapshot =
    snapshots.length > 1 && replayIndex >= 0 && replayIndex < snapshots.length - 1;

  const edgeOverlay = useMemo<EdgeOverlayData | null>(() => {
    if (!showEdgeDiff || !instance || snapshots.length < 2) return null;
    const resolvedIdx =
      replayIndex < 0 || replayIndex >= snapshots.length
        ? snapshots.length - 1
        : replayIndex;
    if (resolvedIdx <= 0) return null;
    const prev = snapshots[resolvedIdx - 1];
    const curr = snapshots[resolvedIdx];
    if (!prev || !curr) return null;
    const diff = computeEdgeDiff(prev.route, curr.route, instance.n);
    return {
      added: diff.addedSet,
      removed: diff.removedPairs,
    };
  }, [showEdgeDiff, instance, snapshots, replayIndex]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("tsptw-theme");
      const resolved: "light" | "dark" = saved === "dark" ? "dark" : "light";
      setTheme(resolved);
      document.documentElement.dataset.theme = resolved;
    } catch {
      setTheme("light");
      document.documentElement.dataset.theme = "light";
    }
  }, [setTheme]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1280) {
      setInspectorOpen(false);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const next: "light" | "dark" = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("tsptw-theme", next);
    } catch {
      // ignore storage quota or privacy mode errors
    }
  }, [theme, setTheme]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toastMessage, setToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        if (canSolve) {
          e.preventDefault();
          void onSolve();
        }
        return;
      }

      if (e.key === "Escape") {
        if (exportOpen) return;
        if (isSolving) {
          e.preventDefault();
          void onCancel();
        }
        return;
      }

      if (e.key === "f" || e.key === "F") {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setFitTrigger((n) => n + 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canSolve, isSolving, exportOpen, onSolve, onCancel]);

  const latestTelemetry = telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;
  const firstSnapshot = snapshots.length > 0 ? snapshots[0] : null;

  const travelCost = activeSnapshot?.travelCost ?? summary?.bestSolution?.travelCost ?? null;
  const completionTime =
    activeSnapshot?.completionTime ?? summary?.bestSolution?.completionTime ?? null;
  const waitingTime = activeSnapshot?.waitingTime ?? summary?.bestSolution?.waitingTime ?? null;
  const feasibleFlag =
    activeSnapshot !== null
      ? activeSnapshot.feasible
      : summary !== null
        ? summary.feasible
        : null;
  const iterations = summary?.totalIters ?? latestTelemetry?.iter ?? activeSnapshot?.iter ?? null;
  const runtimeMs =
    summary?.totalMs ?? latestTelemetry?.elapsedMs ?? activeSnapshot?.elapsedMs ?? null;
  const timeToBestMs = summary?.timeToBestMs ?? activeSnapshot?.elapsedMs ?? null;

  const improvementPct = useMemo(() => {
    if (!firstSnapshot || !activeSnapshot || firstSnapshot.travelCost <= 0) return null;
    return ((firstSnapshot.travelCost - activeSnapshot.travelCost) / firstSnapshot.travelCost) * 100;
  }, [firstSnapshot, activeSnapshot]);

  const bksGapPct = useMemo(() => {
    if (
      travelCost === null ||
      instance?.bks === null ||
      instance?.bks === undefined ||
      instance.bks <= 0
    ) {
      return null;
    }
    return ((travelCost - instance.bks) / instance.bks) * 100;
  }, [travelCost, instance?.bks]);

  const hasViolation = status === "infeasible" || feasibleFlag === false;
  const badge = statusBadgeMeta(status);

  const handleIncreaseTimeLimit = useCallback(() => {
    const nextLimit = Math.min(60, Number((config.timeLimitSec + 5).toFixed(1)));
    updateConfig({ timeLimitSec: nextLimit });
    void onSolve();
  }, [config.timeLimitSec, updateConfig, onSolve]);

  const handleTryNewSeed = useCallback(() => {
    const nextSeed = (config.seed + 137) % 1000000;
    updateConfig({ seed: nextSeed });
    void onSolve();
  }, [config.seed, updateConfig, onSolve]);

  const handleInspectViolatedStops = useCallback(() => {
    setWorkspaceTab("schedule");
    setGanttFilterRequest({ filter: "violated", sort: "slack", nonce: Date.now() });
  }, [setWorkspaceTab]);

  const handleSelectScenario = useCallback(
    async (suite: string, name: string) => {
      await onSelectPreset(suite, name);
      setWorkspaceTab("map");
    },
    [onSelectPreset, setWorkspaceTab],
  );

  const handleCreateCustom = useCallback(() => {
    clearToEmptyCanvas();
    setWorkspaceTab("map");
    setToast({
      kind: "info",
      text: "Empty 2D canvas ready — click anywhere on the canvas to place depot and stops.",
    });
  }, [clearToEmptyCanvas, setWorkspaceTab, setToast]);

  const handleJumpToCanvas = useCallback(() => {
    if (selectedCustomerId !== null) {
      setSelectedCustomerId(selectedCustomerId, true);
    }
    setWorkspaceTab("map");
  }, [selectedCustomerId, setSelectedCustomerId, setWorkspaceTab]);

  const isCustomCanvas = !instance || (!instance.presetRef && instance.coordinateSource === "explicit");
  const hasProblem = Boolean(instance && instance.n > 0);
  const hasSolvedResult = Boolean(activeSnapshot || summary || snapshots.length > 0);
  const routeModeLabel = isCustomCanvas
    ? "Custom 2D"
    : instance?.presetRef?.suite.toLowerCase().includes("closed")
      ? "Closed-TSPTW"
      : "Open-TSPTW";

  const navItems: ReadonlyArray<{
    id: AppNavView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: React.ReactNode;
  }> = [
    {
      id: "studio",
      label: "Workspace",
      icon: Compass,
      badge:
        snapshots.length > 0 ? (
          <span className="font-mono-tabular rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
            {snapshots.length}
          </span>
        ) : null,
    },
    {
      id: "benchmarks",
      label: "Benchmarks",
      icon: Database,
      badge:
        presetCatalog && presetCatalog.totalInstances > 0 ? (
          <span className="font-mono-tabular rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
            {presetCatalog.totalInstances}
          </span>
        ) : null,
    },
    {
      id: "history",
      label: "History",
      icon: History,
    },
    {
      id: "api",
      label: "Developer API",
      icon: Code2,
    },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Persistent Left Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className={`flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 transition-[width] duration-150 ${
          railCollapsed ? "w-[56px]" : "w-[220px]"
        }`}
      >
        {/* Brand Header */}
        <div
          className={`flex h-[52px] shrink-0 items-center border-b border-[var(--border-subtle)] ${
            railCollapsed ? "justify-center px-2" : "gap-2.5 px-4"
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[var(--cta-primary)] text-[var(--cta-primary-text)]">
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <rect x="2" y="2" width="3.5" height="3.5" fill="currentColor" />
              <circle cx="12.25" cy="4.25" r="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="4.25" cy="12.25" r="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="12.25" cy="12.25" r="1.75" fill="#14B8A6" />
              <path
                d="M5.5 3.75H10.25M3.75 5.5V10.25M6.25 12.25H10.5M12.25 6.25V10.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="square"
              />
            </svg>
          </div>
          {!railCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                TSPTW Studio
              </div>
              <div className="truncate text-xs text-[var(--text-muted)]">
                Route Optimizer
              </div>
            </div>
          )}
        </div>

        {/* 6 Primary Nav Items */}
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                aria-current={active ? "page" : undefined}
                title={railCollapsed ? item.label : undefined}
                className={`relative flex h-9 items-center rounded transition-colors ${
                  railCollapsed ? "justify-center px-0" : "justify-between px-2.5"
                } ${
                  active
                    ? "bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-[var(--accent-brand)]"
                  />
                )}
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-[var(--accent-soft-text)]" : "text-[var(--text-muted)]"
                    }`}
                  />
                  {!railCollapsed && (
                    <span className="truncate text-[13px]">{item.label}</span>
                  )}
                </span>
                {!railCollapsed && item.badge}
                {railCollapsed && item.id === "schedule" && hasViolation && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[var(--status-violated)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Rail Controls: Theme Toggle + Collapse */}
        <div
          className={`flex shrink-0 border-t border-[var(--border-subtle)] p-2 ${
            railCollapsed ? "flex-col items-center gap-1" : "items-center justify-between gap-1"
          }`}
        >
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className={`inline-flex h-8 items-center rounded text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${
              railCollapsed ? "w-8 justify-center" : "flex-1 gap-2 px-2.5"
            }`}
          >
            {theme === "dark" ? (
              <Sun className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Moon className="h-3.5 w-3.5 shrink-0" />
            )}
            {!railCollapsed && <span>{theme === "dark" ? "Dark" : "Light"}</span>}
          </button>

          <button
            type="button"
            onClick={() => setRailCollapsed((v) => !v)}
            aria-label={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            title={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {railCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Workspace Header (52px) */}
        <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <PresetPicker onSelectPreset={handleSelectScenario} />

            {instance && (
              <span className="hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] md:inline-flex">
                {routeModeLabel}
              </span>
            )}

            <button
              type="button"
              disabled={isSolving}
              onClick={handleCreateCustom}
              title="Start a blank 2D canvas and place stops manually"
              className={`hidden items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 lg:inline-flex ${
                isCustomCanvas
                  ? "border-[var(--accent-brand)]/40 bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                  : "border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>New 2D</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {activeSnapshot && (
              <button
                type="button"
                onClick={() => setExportOpen(true)}
                title="Export solution (JSON / CSV / .out / PNG)"
                className="inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Export</span>
              </button>
            )}

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-7 items-center gap-1.5 rounded border px-2.5 text-xs font-medium ${badge.className}`}
              >
                {status === "completed" && <CheckCircle2 className="h-3.5 w-3.5" />}
                {status === "infeasible" && <XCircle className="h-3.5 w-3.5" />}
                {isSolving && (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                )}
                <span>{badge.label}</span>
              </span>
              {connectionState === "reconnecting" && (
                <span className="text-xs font-medium text-[var(--status-tight)]">
                  Reconnecting…
                </span>
              )}
            </div>

            {isSolving ? (
              <button
                type="button"
                onClick={() => void onCancel()}
                className="inline-flex h-8 items-center gap-2 rounded bg-[var(--status-violated)] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
                <kbd className="font-mono-tabular rounded bg-black/20 px-1 py-0.5 text-xs font-normal">
                  Esc
                </kbd>
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSolve}
                onClick={() => void onSolve()}
                title={
                  hasValidationErrors
                    ? "Fix invalid customer time windows before solving"
                    : !instance || instance.n < 1
                      ? "Load a preset or add at least 1 customer stop"
                      : "Run TSPTW solver (Cmd/Ctrl+Enter)"
                }
                className="inline-flex h-8 items-center gap-2 rounded bg-[var(--cta-primary)] px-3.5 text-xs font-semibold text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Run Solver</span>
                <kbd className="font-mono-tabular rounded bg-white/15 px-1 py-0.5 text-xs font-normal text-current">
                  ⌘↵
                </kbd>
              </button>
            )}
          </div>
        </header>

        {/* Contextual Banners */}
        {isHistoricalSnapshot && activeSnapshot && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] px-4 py-1.5 text-xs text-[var(--status-tight)]">
            <div className="flex items-center gap-2">
              <span className="rounded border border-[var(--status-tight)]/40 bg-[var(--bg-workbench)] px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-[var(--status-tight)]">
                Historical Snapshot
              </span>
              <span className="font-mono-tabular text-[var(--text-primary)]">
                #{activeSnapshot.seq} / {snapshots.length} · iter{" "}
                {activeSnapshot.iter.toLocaleString()} · cost{" "}
                {activeSnapshot.travelCost.toLocaleString()}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReplayIndex(isSolving ? -1 : snapshots.length - 1)}
              className="rounded border border-[var(--status-tight)]/40 bg-[var(--bg-workbench)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-tight)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              {isSolving ? "Return to Live" : "Return to Best"}
            </button>
          </div>
        )}

        {onboardingBanner && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-1.5 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
              <span>{onboardingBanner}</span>
            </div>
            <button
              type="button"
              onClick={dismissOnboardingBanner}
              aria-label="Dismiss banner"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {toastMessage && (
          <div
            role="status"
            className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${
              toastMessage.kind === "amber"
                ? "border-[var(--status-tight)]/35 bg-[var(--status-tight-bg)] text-[var(--status-tight)]"
                : toastMessage.kind === "error"
                  ? "border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] text-[var(--status-violated)]"
                  : "border-[var(--accent-brand)]/30 bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
            }`}
          >
            <span>{toastMessage.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 hover:bg-black/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {lastError && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] px-4 py-1.5 text-xs text-[var(--status-violated)]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono-tabular font-semibold">{lastError.code}:</span>
              <span>{lastError.message}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setLastError(null);
                  void onSolve();
                }}
                className="inline-flex items-center gap-1 rounded border border-[var(--status-violated)]/40 bg-[var(--bg-workbench)] px-2.5 py-0.5 text-xs font-medium text-[var(--status-violated)] hover:bg-[var(--bg-elevated)]"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => setLastError(null)}
                aria-label="Dismiss error"
                className="rounded p-0.5 hover:bg-black/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {status === "infeasible" && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--status-violated)]/35 bg-[var(--status-violated-bg)] px-4 py-1.5 text-xs text-[var(--status-violated)]"
          >
            <div className="flex items-center gap-2">
              <span className="rounded border border-[var(--status-violated)]/40 bg-[var(--bg-workbench)] px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-[var(--status-violated)]">
                Infeasible
              </span>
              <span className="text-[var(--text-primary)]">
                No feasible route satisfied all time windows within {config.timeLimitSec}s.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleIncreaseTimeLimit}
                className="rounded border border-[var(--status-violated)]/40 bg-[var(--bg-workbench)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-violated)] hover:bg-[var(--bg-elevated)]"
              >
                Increase Time Limit (+5s)
              </button>
              <button
                type="button"
                onClick={handleTryNewSeed}
                className="rounded border border-[var(--status-violated)]/40 bg-[var(--bg-workbench)] px-2.5 py-0.5 text-xs font-medium text-[var(--status-violated)] hover:bg-[var(--bg-elevated)]"
              >
                Try New Seed
              </button>
              <button
                type="button"
                onClick={handleInspectViolatedStops}
                className="rounded border border-[var(--status-violated)]/40 bg-[var(--bg-workbench)] px-2.5 py-0.5 text-xs font-medium text-[var(--status-violated)] hover:bg-[var(--bg-elevated)]"
              >
                Inspect Violated Stops
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          {activeNav === "studio" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* 3-Stage Progressive Workflow Bar: 1. Setup -> 2. Solve -> 3. Inspect */}
              <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-4">
                <div className="flex min-w-0 items-center gap-2 overflow-x-auto">
                  {/* Stage 1: Setup */}
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceTab("map");
                      setInspectorOpen(true);
                      setLeftTab("stops");
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold ${
                        hasProblem
                          ? "bg-[var(--status-feasible-bg)] text-[var(--status-feasible)]"
                          : "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                      }`}
                    >
                      {hasProblem ? <Check className="h-3 w-3" /> : "1"}
                    </span>
                    <span>Setup</span>
                  </button>

                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />

                  {/* Stage 2: Solve */}
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceTab("map");
                      setInspectorOpen(true);
                      setLeftTab("config");
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold ${
                        hasSolvedResult && !isSolving
                          ? "bg-[var(--status-feasible-bg)] text-[var(--status-feasible)]"
                          : isSolving
                            ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                            : hasProblem
                              ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                              : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                      }`}
                    >
                      {hasSolvedResult && !isSolving ? (
                        <Check className="h-3 w-3" />
                      ) : isSolving ? (
                        <span className="h-2 w-2 animate-pulse rounded-full bg-current" />
                      ) : (
                        "2"
                      )}
                    </span>
                    <span>{isSolving ? "Solving..." : "Solve"}</span>
                  </button>

                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />

                  {/* Stage 3: Inspect (Segmented View Switcher) */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold ${
                        hasSolvedResult || isSolving
                          ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                          : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                      }`}
                    >
                      3
                    </span>
                    <div
                      role="tablist"
                      aria-label="Inspect solution views"
                      className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={workspaceTab === "map"}
                        onClick={() => setWorkspaceTab("map")}
                        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                          workspaceTab === "map"
                            ? "bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-xs"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Compass className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                        <span>Route Map</span>
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={workspaceTab === "schedule"}
                        disabled={!hasSolvedResult && !isSolving}
                        title={
                          hasSolvedResult || isSolving
                            ? "Inspect arrival, waiting, and slack per stop"
                            : "Run the solver first to inspect the time-window schedule"
                        }
                        onClick={() => setWorkspaceTab("schedule")}
                        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          workspaceTab === "schedule"
                            ? "bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-xs"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <GanttChartSquare className="h-3.5 w-3.5" />
                        <span>Schedule</span>
                        {hasViolation && (
                          <span
                            aria-label="Schedule violation"
                            className="h-2 w-2 rounded-full bg-[var(--status-violated)]"
                          />
                        )}
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={workspaceTab === "analytics"}
                        disabled={!hasSolvedResult && !isSolving && telemetry.length === 0}
                        title={
                          hasSolvedResult || isSolving || telemetry.length > 0
                            ? "Inspect convergence curve and ALNS operator weights"
                            : "Run the solver first to inspect solver analytics"
                        }
                        onClick={() => setWorkspaceTab("analytics")}
                        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          workspaceTab === "analytics"
                            ? "bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-xs"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        <span>Analytics</span>
                        {telemetry.length > 0 && (
                          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                            ({telemetry.length})
                          </span>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {workspaceTab === "map" ? (
                  <button
                    type="button"
                    onClick={() => setInspectorOpen((v) => !v)}
                    aria-label={inspectorOpen ? "Hide right inspector" : "Show right inspector"}
                    title={inspectorOpen ? "Hide right inspector" : "Show right inspector"}
                    className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors ${
                      inspectorOpen
                        ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {inspectorOpen ? (
                      <PanelRightClose className="h-3.5 w-3.5" />
                    ) : (
                      <PanelRightOpen className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">Inspector</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleJumpToCanvas}
                    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    <Compass className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                    <span>Back to Map</span>
                  </button>
                )}
              </div>

              {/* Progressive Summary Strip: Pre-Solve Setup Prompt vs Live/Post-Solve KPIs */}
              {!hasSolvedResult && !isSolving ? (
                <section
                  aria-label="Ready to solve"
                  className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 px-4 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
                    <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
                    {hasProblem && instance ? (
                      <span className="truncate">
                        <strong className="font-semibold text-[var(--text-primary)]">
                          {instance.label}
                        </strong>{" "}
                        · <span className="font-mono-tabular">{instance.n}</span> stops ·{" "}
                        {routeModeLabel}
                        {instance.bks ? (
                          <>
                            {" "}
                            · BKS{" "}
                            <span className="font-mono-tabular font-medium text-[var(--status-feasible)]">
                              {formatInt(instance.bks)}
                            </span>
                          </>
                        ) : null}
                      </span>
                    ) : (
                      <span>
                        Click on the 2D canvas to place Depot (0) and stops, or pick a benchmark
                        above.
                      </span>
                    )}
                  </div>

                  {hasProblem && (
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[var(--text-muted)]">Budget:</span>
                      <div className="inline-flex items-center gap-1">
                        {[2, 5, 15].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => updateConfig({ timeLimitSec: sec })}
                            className={`font-mono-tabular rounded border px-2 py-0.5 text-xs font-medium transition-colors ${
                              config.timeLimitSec === sec
                                ? "border-[var(--accent-brand)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-workbench)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={!canSolve}
                        onClick={() => void onSolve()}
                        className="inline-flex h-7 items-center gap-1.5 rounded bg-[var(--cta-primary)] px-3 text-xs font-semibold text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>Run Solver</span>
                      </button>
                    </div>
                  )}
                </section>
              ) : (
                <section
                  aria-label="Solution summary"
                  className="relative grid shrink-0 grid-cols-1 divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] md:grid-cols-3 md:divide-x md:divide-y-0"
                >
                  {/* Tier 1: Hero Travel Cost + BKS Gap / Improvement */}
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-muted)]">
                        Travel Cost
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                        <span className="font-mono-tabular text-[22px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                          {formatInt(travelCost)}
                        </span>
                        {bksGapPct !== null && (
                          <span
                            className={`font-mono-tabular text-xs font-medium ${
                              bksGapPct <= 0.001
                                ? "text-[var(--status-feasible)]"
                                : bksGapPct <= 1.0
                                  ? "text-[var(--accent-brand)]"
                                  : "text-[var(--text-secondary)]"
                            }`}
                          >
                            {bksGapPct <= 0.001
                              ? "= BKS"
                              : `+${bksGapPct.toFixed(2)}% vs BKS ${formatInt(instance?.bks)}`}
                          </span>
                        )}
                        {improvementPct !== null && Math.abs(improvementPct) >= 0.05 && (
                          <span className="font-mono-tabular text-xs font-medium text-[var(--status-feasible)]">
                            {improvementPct > 0 ? "-" : "+"}
                            {Math.abs(improvementPct).toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Tier 2: Schedule Health */}
                  <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                      <div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Schedule
                        </div>
                        <div
                          className={`font-mono-tabular mt-0.5 text-sm font-semibold ${
                            feasibleFlag === null
                              ? "text-[var(--text-secondary)]"
                              : feasibleFlag
                                ? "text-[var(--status-feasible)]"
                                : "text-[var(--status-violated)]"
                          }`}
                        >
                          {feasibleFlag === null
                            ? "—"
                            : feasibleFlag
                              ? "Feasible"
                              : "Violated"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Completion
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-medium text-[var(--text-primary)]">
                          {formatInt(completionTime)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Waiting
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-medium text-[var(--text-primary)]">
                          {formatInt(waitingTime)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tier 3: Search Telemetry */}
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                      <div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Iterations
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-medium text-[var(--text-primary)]">
                          {formatInt(iterations)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Runtime
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-medium text-[var(--text-primary)]">
                          {formatDurationMs(runtimeMs)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Time to Best
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-medium text-[var(--text-primary)]">
                          {formatDurationMs(timeToBestMs)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {isSolving && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[var(--accent-brand)]/20">
                      <div className="h-full w-1/3 animate-pulse bg-[var(--accent-brand)]" />
                    </div>
                  )}
                </section>
              )}

              {/* Plain-Language Result Callout */}
              {!isHistoricalSnapshot &&
                status === "completed" &&
                summary &&
                instance &&
                travelCost !== null && (
                <div
                  role="status"
                  className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--status-feasible-bg)] px-4 py-1.5 text-xs text-[var(--status-feasible)]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      Solved {instance.n} stops in {formatDurationMs(runtimeMs)} — Travel cost{" "}
                      <span className="font-mono-tabular font-semibold">
                        {formatInt(travelCost)}
                      </span>
                      {bksGapPct !== null
                        ? ` (${
                            bksGapPct <= 0
                              ? Math.abs(bksGapPct) < 0.005
                                ? "matches BKS"
                                : `${Math.abs(bksGapPct).toFixed(1)}% better than BKS`
                              : `+${bksGapPct < 0.05 ? bksGapPct.toFixed(2) : bksGapPct.toFixed(1)}% vs BKS`
                          })`
                        : ""}{" "}
                      · {snapshots.length} best solution{snapshots.length === 1 ? "" : "s"} captured.
                    </span>
                  </div>
                  {snapshots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplayIndex(snapshots.length > 1 ? 1 : 0);
                        useWorkbenchStore.getState().setShowEdgeDiff(true);
                      }}
                      className="shrink-0 rounded border border-[var(--status-feasible)]/35 bg-[var(--bg-workbench)] px-2.5 py-0.5 text-xs font-medium text-[var(--status-feasible)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      Inspect Replay
                    </button>
                  )}
                </div>
              )}

              {/* Workspace Body: Route Map | Schedule | Analytics */}
              {workspaceTab === "map" && (
                <div className="flex min-h-0 flex-1 overflow-hidden">
                  <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
                    <div className="relative min-h-0 flex-1 overflow-hidden">
                      <RouteCanvas edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
                    </div>
                    {snapshots.length > 0 && <ReplayScrubber />}
                  </div>

                  {inspectorOpen && (
                    <aside
                      aria-label="Instance and solver inspector"
                      className="flex h-full w-[340px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-workbench)]"
                    >
                      <div
                        role="tablist"
                        aria-label="Inspector tabs"
                        className="flex h-10 shrink-0 items-center border-b border-[var(--border-subtle)] px-2"
                      >
                        {(
                          [
                            { id: "stops", label: "Stops", icon: Table2 },
                            { id: "config", label: "Config", icon: Sliders },
                            { id: "import", label: "Import", icon: Upload },
                          ] as const
                        ).map((tab) => {
                          const Icon = tab.icon;
                          const active = leftTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              role="tab"
                              id={`inspector-tab-${tab.id}`}
                              aria-selected={active}
                              aria-controls={`inspector-panel-${tab.id}`}
                              type="button"
                              onClick={() => setLeftTab(tab.id as LeftTabMode)}
                              className={`relative inline-flex h-full flex-1 items-center justify-center gap-1.5 px-2 text-xs font-medium transition-colors ${
                                active
                                  ? "text-[var(--text-primary)]"
                                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <Icon
                                className={`h-3.5 w-3.5 ${
                                  active ? "text-[var(--accent-brand)]" : "text-[var(--text-muted)]"
                                }`}
                              />
                              <span>{tab.label}</span>
                              {active && (
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-x-2 bottom-0 h-[2px] bg-[var(--accent-brand)]"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div
                        role="tabpanel"
                        id={`inspector-panel-${leftTab}`}
                        aria-labelledby={`inspector-tab-${leftTab}`}
                        className="min-h-0 flex-1 overflow-hidden"
                      >
                        {leftTab === "stops" && <StopsTable />}
                        {leftTab === "config" && <SolverConfigPanel />}
                        {leftTab === "import" && <ImportPanel />}
                      </div>
                    </aside>
                  )}
                </div>
              )}

              {workspaceTab === "schedule" && (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <TimeWindowGantt filterRequest={ganttFilterRequest} />
                </div>
              )}

              {workspaceTab === "analytics" && (
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
                  <section
                    aria-label="Convergence chart"
                    className="flex min-h-[360px] flex-1 flex-col border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] lg:h-full lg:w-[55%] lg:flex-none lg:border-b-0 lg:border-r"
                  >
                    <ConvergenceChart />
                  </section>
                  <section
                    aria-label="ALNS operator weights"
                    className="flex min-h-[360px] flex-1 flex-col bg-[var(--bg-workbench)] lg:h-full lg:w-[45%] lg:flex-none"
                  >
                    <OperatorWeightsChart />
                  </section>
                </div>
              )}
            </div>
          )}

          {activeNav === "benchmarks" && (
            <div className="min-h-0 flex-1 overflow-hidden">
              <BenchmarksView
                onLoadPreset={handleSelectScenario}
                onLoadAndSolve={onLoadAndSolve}
                onCreateCustom={handleCreateCustom}
              />
            </div>
          )}

          {activeNav === "history" && (
            <div className="min-h-0 flex-1 overflow-hidden">
              <RunHistoryPanel
                fullPage
                onOpenedInStudio={() => setActiveNav("studio")}
              />
            </div>
          )}

          {activeNav === "api" && (
            <div className="min-h-0 flex-1 overflow-hidden">
              <DeveloperApiView />
            </div>
          )}
        </main>
      </div>

      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
    </div>
  );
}
