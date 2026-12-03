"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Code2,
  Compass,
  Download,
  History,
  Info,
  Layers,
  Maximize2,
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
import Link from "next/link";
import { ReplayScrubber } from "@/components/canvas/ReplayScrubber";
import { RouteCanvas, type EdgeOverlayData } from "@/components/canvas/RouteCanvas";
import { ConvergenceChart } from "@/components/charts/ConvergenceChart";
import { OperatorWeightsChart } from "@/components/charts/OperatorWeightsChart";
import { TimeWindowGantt, type GanttFilterRequest } from "@/components/charts/TimeWindowGantt";
import { computeEdgeDiff } from "@/lib/edge-diff";
import { ImportPanel } from "@/components/controls/ImportPanel";
import { PresetPicker } from "@/components/controls/PresetPicker";
import { SolverConfigPanel } from "@/components/controls/SolverConfigPanel";
import { StopsTable } from "@/components/controls/StopsTable";
import { RunHistoryPanel } from "@/components/history/RunHistoryPanel";
import { ApiCurlDrawer } from "@/components/modals/ApiCurlDrawer";
import { ExportModal } from "@/components/modals/ExportModal";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
  type CenterViewMode,
  type LeftTabMode,
  type RightTabMode,
  type WorkbenchStatus,
} from "@/store/workbench-store";

export interface WorkbenchShellProps {
  onSelectPreset: (suite: string, name: string) => Promise<void>;
  onSolve: () => Promise<void>;
  onCancel: () => Promise<void>;
}

const LEFT_MIN_PX = 260;
const LEFT_MAX_PX = 440;
const RIGHT_MIN_PX = 260;
const RIGHT_MAX_PX = 460;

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
        className: "border-[var(--accent-brand)]/40 bg-[var(--accent-brand)]/15 text-[var(--accent-brand)]",
      };
    case "running":
      return {
        label: "Solving",
        className: "border-[var(--accent-brand)]/50 bg-[var(--accent-brand)]/20 text-[var(--accent-brand)]",
      };
    case "completed":
      return {
        label: "Completed",
        className:
          "border-[var(--status-feasible)]/40 bg-[var(--status-feasible)]/15 text-[var(--status-feasible)]",
      };
    case "infeasible":
      return {
        label: "Infeasible",
        className:
          "border-[var(--status-violated)]/40 bg-[var(--status-violated)]/15 text-[var(--status-violated)]",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        className:
          "border-[var(--status-tight)]/40 bg-[var(--status-tight)]/15 text-[var(--status-tight)]",
      };
    case "failed":
    case "timed_out":
      return {
        label: status === "timed_out" ? "Timed Out" : "Failed",
        className:
          "border-[var(--status-violated)]/40 bg-[var(--status-violated)]/15 text-[var(--status-violated)]",
      };
    default:
      return {
        label: "Ready",
        className: "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
      };
  }
}

export function WorkbenchShell({
  onSelectPreset,
  onSolve,
  onCancel,
}: WorkbenchShellProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const leftTab = useWorkbenchStore((s) => s.leftTab);
  const centerView = useWorkbenchStore((s) => s.centerView);
  const rightTab = useWorkbenchStore((s) => s.rightTab);
  const onboardingBanner = useWorkbenchStore((s) => s.onboardingBanner);
  const toastMessage = useWorkbenchStore((s) => s.toastMessage);
  const instance = useWorkbenchStore((s) => s.instance);
  const hasValidationErrors = useWorkbenchStore((s) => s.hasValidationErrors);
  const config = useWorkbenchStore((s) => s.config);
  const status = useWorkbenchStore((s) => s.status);
  const initEvent = useWorkbenchStore((s) => s.initEvent);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const connectionState = useWorkbenchStore((s) => s.connectionState);
  const lastError = useWorkbenchStore((s) => s.lastError);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const setCenterView = useWorkbenchStore((s) => s.setCenterView);
  const setRightTab = useWorkbenchStore((s) => s.setRightTab);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const dismissOnboardingBanner = useWorkbenchStore((s) => s.dismissOnboardingBanner);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const setLastError = useWorkbenchStore((s) => s.setLastError);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const clearToEmptyCanvas = useWorkbenchStore((s) => s.clearToEmptyCanvas);

  const [leftWidth, setLeftWidth] = useState(320);
  const [rightWidth, setRightWidth] = useState(340);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [splitTopPct, setSplitTopPct] = useState(55);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [ganttFilterRequest, setGanttFilterRequest] = useState<GanttFilterRequest | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [apiDrawerOpen, setApiDrawerOpen] = useState(false);

  const centerContainerRef = useRef<HTMLDivElement | null>(null);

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

  // Sync theme with localStorage and document dataset
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("tsptw-theme");
      if (saved === "light" || saved === "dark") {
        setTheme(saved);
        document.documentElement.dataset.theme = saved;
      } else {
        document.documentElement.dataset.theme = theme;
      }
    } catch {
      document.documentElement.dataset.theme = theme;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-collapse right pane below 1440px on initial mount
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1440) {
      setRightCollapsed(true);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("tsptw-theme", next);
    } catch {
      // ignore storage errors
    }
  }, [theme, setTheme]);

  // Auto-clear info/amber toast after 5s
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toastMessage, setToast]);

  // Global keyboard shortcuts: Cmd/Ctrl+Enter (Solve), Esc (Cancel), F (Fit Canvas)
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
  }, [canSolve, isSolving, onSolve, onCancel]);

  // Draggable gutter handlers
  const startLeftResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = leftWidth;
      const onMove = (ev: MouseEvent) => {
        const next = Math.max(LEFT_MIN_PX, Math.min(LEFT_MAX_PX, startWidth + (ev.clientX - startX)));
        setLeftWidth(next);
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [leftWidth],
  );

  const startRightResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = rightWidth;
      const onMove = (ev: MouseEvent) => {
        const next = Math.max(
          RIGHT_MIN_PX,
          Math.min(RIGHT_MAX_PX, startWidth - (ev.clientX - startX)),
        );
        setRightWidth(next);
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [rightWidth],
  );

  const startSplitResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const container = centerContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      setSplitTopPct(Math.max(25, Math.min(75, pct)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  // Derive KPI metrics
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

  let improvementText = "—";
  if (firstSnapshot && activeSnapshot && firstSnapshot.travelCost > 0) {
    const pct =
      ((firstSnapshot.travelCost - activeSnapshot.travelCost) / firstSnapshot.travelCost) * 100;
    improvementText = `${pct >= 0 ? "-" : "+"}${Math.abs(pct).toFixed(1)}%`;
  }

  const badge = statusBadgeMeta(status);
  const operatorCount =
    (initEvent?.destroyOperators.length ?? 0) + (initEvent?.repairOperators.length ?? 0);

  const handleIncreaseTimeLimit = () => {
    const nextLimit = Math.min(60, Number((config.timeLimitSec + 5).toFixed(1)));
    updateConfig({ timeLimitSec: nextLimit });
    void onSolve();
  };

  const handleTryNewSeed = () => {
    const nextSeed = (config.seed + 137) % 1000000;
    updateConfig({ seed: nextSeed });
    void onSolve();
  };

  const handleInspectViolatedStops = () => {
    if (centerView === "canvas") {
      setCenterView("split");
    }
    setGanttFilterRequest({ filter: "violated", sort: "slack", nonce: Date.now() });
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* 1. Top Command Bar (44px) */}
      <header className="flex h-[44px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-[var(--accent-brand)] text-white shadow-sm">
              <Compass className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              TSPTW Studio
            </span>
          </div>

          <div className="h-4 w-px bg-[var(--border-subtle)]" />

          <PresetPicker onSelectPreset={onSelectPreset} />

          <button
            type="button"
            onClick={() => {
              setLeftCollapsed(false);
              setLeftTab("import");
            }}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <Link
            href="/history"
            title="Open full-page Run History & Compare"
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
          </Link>

          <button
            type="button"
            disabled={!activeSnapshot}
            onClick={() => setExportOpen(true)}
            title={activeSnapshot ? "Export JSON / CSV / .out / PNG" : "Run a solve first to export"}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setApiDrawerOpen(true)}
            title="Copy API cURL, TypeScript, or Python snippet & open Swagger UI"
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">API cURL</span>
          </button>

          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* 2. KPI Telemetry Strip (56px) */}
      <section
        aria-label="Solver telemetry summary"
        className="relative flex h-[56px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3"
      >
        <div className="grid flex-1 grid-cols-4 gap-2 overflow-x-auto lg:grid-cols-8">
          <KpiCell label="Travel Cost" value={formatInt(travelCost)} highlight />
          <KpiCell label="Completion" value={formatInt(completionTime)} />
          <KpiCell label="Waiting" value={formatInt(waitingTime)} />
          <KpiCell
            label="Feasible"
            value={feasibleFlag === null ? "—" : feasibleFlag ? "Yes" : "No"}
            tone={
              feasibleFlag === null ? "neutral" : feasibleFlag ? "feasible" : "violated"
            }
          />
          <KpiCell label="Iterations" value={formatInt(iterations)} />
          <KpiCell label="Runtime" value={formatDurationMs(runtimeMs)} />
          <KpiCell label="Time-to-Best" value={formatDurationMs(timeToBestMs)} />
          <KpiCell label="Improvement" value={improvementText} />
        </div>

        <div className="flex shrink-0 items-center gap-2 border-l border-[var(--border-subtle)] pl-3">
          <div className="flex flex-col items-end gap-0.5">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
            >
              {status === "completed" && <CheckCircle2 className="h-3 w-3" />}
              {status === "infeasible" && <XCircle className="h-3 w-3" />}
              {isSolving && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
              )}
              {badge.label}
            </span>
            {connectionState === "reconnecting" && (
              <span className="text-[10px] text-[var(--status-tight)]">Reconnecting SSE…</span>
            )}
          </div>

          {isSolving ? (
            <button
              type="button"
              onClick={() => void onCancel()}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--status-violated)] px-3 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
              <kbd className="rounded bg-black/20 px-1 py-0.5 text-[10px] font-normal">Esc</kbd>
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
              className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--accent-brand)] px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[var(--accent-brand-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Solve</span>
              <kbd className="rounded bg-black/20 px-1 py-0.5 text-[10px] font-normal">⌘↵</kbd>
            </button>
          )}
        </div>

        {/* Animated progress hairline while solving */}
        {isSolving && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[var(--accent-brand)]/20">
            <div className="h-full w-1/3 animate-pulse bg-[var(--accent-brand)]" />
          </div>
        )}
      </section>

      {/* 3. Contextual Banners: Historical Snapshot / Onboarding / Toast / Error / Infeasibility */}
      {isHistoricalSnapshot && activeSnapshot && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--status-tight)]/40 bg-[var(--status-tight)]/15 px-3 py-1 text-xs text-[var(--status-tight)]">
          <div className="flex items-center gap-2">
            <span className="rounded bg-[var(--status-tight)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">
              Historical Snapshot
            </span>
            <span className="font-mono-tabular">
              Inspecting #{activeSnapshot.seq} / {snapshots.length} (iter{" "}
              {activeSnapshot.iter.toLocaleString()}, cost{" "}
              {activeSnapshot.travelCost.toLocaleString()})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setReplayIndex(isSolving ? -1 : snapshots.length - 1)}
            className="rounded bg-[var(--status-tight)] px-2 py-0.5 text-[11px] font-semibold text-black hover:opacity-90"
          >
            {isSolving ? "Return to Live" : "Return to Best"}
          </button>
        </div>
      )}

      {onboardingBanner && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--accent-brand)]/30 bg-[var(--accent-brand)]/10 px-3 py-1.5 text-xs text-[var(--text-primary)]">
          <div className="flex items-center gap-2">
            <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
            <span>{onboardingBanner}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => clearToEmptyCanvas()}
              className="rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              New Canvas
            </button>
            <button
              type="button"
              onClick={dismissOnboardingBanner}
              aria-label="Dismiss onboarding banner"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          className={`flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-xs ${
            toastMessage.kind === "amber"
              ? "border-[var(--status-tight)]/40 bg-[var(--status-tight)]/15 text-[var(--status-tight)]"
              : toastMessage.kind === "error"
                ? "border-[var(--status-violated)]/40 bg-[var(--status-violated)]/15 text-[var(--status-violated)]"
                : "border-[var(--accent-brand)]/30 bg-[var(--accent-brand)]/10 text-[var(--text-primary)]"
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
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--status-violated)]/40 bg-[var(--status-violated)]/15 px-3 py-1.5 text-xs text-[var(--status-violated)]"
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
              className="inline-flex items-center gap-1 rounded bg-[var(--status-violated)] px-2 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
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
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--status-violated)]/40 bg-[var(--status-violated)]/15 px-3 py-1.5 text-xs text-[var(--status-violated)]"
        >
          <div className="flex items-center gap-2">
            <span className="rounded bg-[var(--status-violated)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              Infeasible
            </span>
            <span>
              No feasible route satisfied all time windows within {config.timeLimitSec}s.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleIncreaseTimeLimit}
              className="rounded bg-[var(--status-violated)] px-2 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
            >
              Increase Time Limit (+5s)
            </button>
            <button
              type="button"
              onClick={handleTryNewSeed}
              className="rounded border border-[var(--status-violated)]/50 bg-[var(--bg-workbench)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--status-violated)] hover:bg-[var(--bg-hover)]"
            >
              Try New Seed
            </button>
            <button
              type="button"
              onClick={handleInspectViolatedStops}
              className="rounded border border-[var(--status-violated)]/50 bg-[var(--bg-workbench)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--status-violated)] hover:bg-[var(--bg-hover)]"
            >
              Inspect Violated Stops
            </button>
          </div>
        </div>
      )}

      {/* 4. Main 3-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane */}
        {!leftCollapsed && (
          <>
            <aside
              style={{ width: `${leftWidth}px` }}
              className="flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-workbench)]"
            >
              <div
                role="tablist"
                aria-label="Problem & solver controls"
                className="flex shrink-0 items-center border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 pt-1"
              >
                {(
                  [
                    { id: "stops", label: "Stops", icon: Table2 },
                    { id: "import", label: "Import", icon: Upload },
                    { id: "config", label: "Config", icon: Sliders },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = leftTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      id={`left-tab-${tab.id}`}
                      aria-selected={active}
                      aria-controls={`left-panel-${tab.id}`}
                      type="button"
                      onClick={() => setLeftTab(tab.id as LeftTabMode)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-[var(--accent-brand)] text-[var(--text-primary)]"
                          : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div
                role="tabpanel"
                id={`left-panel-${leftTab}`}
                aria-labelledby={`left-tab-${leftTab}`}
                className="min-h-0 flex-1 overflow-hidden"
              >
                {leftTab === "stops" && <StopsTable />}
                {leftTab === "import" && <ImportPanel />}
                {leftTab === "config" && <SolverConfigPanel />}
              </div>
            </aside>

            {/* 4px Draggable Left Gutter */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize left panel"
              onMouseDown={startLeftResize}
              className="w-[4px] shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent-brand)]/50"
            />
          </>
        )}

        {/* Center Stage */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
          {/* Center View Mode Toolbar */}
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLeftCollapsed((v) => !v)}
                aria-label={leftCollapsed ? "Expand left panel" : "Collapse left panel"}
                title={leftCollapsed ? "Expand left panel" : "Collapse left panel"}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {leftCollapsed ? (
                  <PanelLeftOpen className="h-3.5 w-3.5" />
                ) : (
                  <PanelLeftClose className="h-3.5 w-3.5" />
                )}
              </button>

              <div
                role="tablist"
                aria-label="Center stage view"
                className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5"
              >
                {(
                  [
                    { id: "canvas", label: "Route Canvas" },
                    { id: "gantt", label: "TW Gantt" },
                    { id: "split", label: "Split View" },
                  ] as const
                ).map((mode) => {
                  const active = centerView === mode.id;
                  return (
                    <button
                      key={mode.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => setCenterView(mode.id as CenterViewMode)}
                      className={`rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? "bg-[var(--accent-brand)] text-white"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {instance && (
                <span className="font-mono-tabular hidden text-[11px] text-[var(--text-muted)] md:inline">
                  {instance.label} · N={instance.n}
                </span>
              )}

              <button
                type="button"
                onClick={() => setFitTrigger((n) => n + 1)}
                title="Fit Route Canvas (F)"
                className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Maximize2 className="h-3 w-3" />
                <span>Fit</span>
              </button>

              <button
                type="button"
                onClick={() => setRightCollapsed((v) => !v)}
                aria-label={rightCollapsed ? "Expand telemetry panel" : "Collapse telemetry panel"}
                title={rightCollapsed ? "Expand telemetry panel" : "Collapse telemetry panel"}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {rightCollapsed ? (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightClose className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Center Viewport: Canvas / Gantt / Split */}
          <div ref={centerContainerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {centerView === "canvas" && (
              <div className="min-h-0 flex-1 overflow-hidden">
                <RouteCanvas edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
              </div>
            )}

            {centerView === "gantt" && (
              <div className="min-h-0 flex-1 overflow-hidden">
                <TimeWindowGantt filterRequest={ganttFilterRequest} />
              </div>
            )}

            {centerView === "split" && (
              <>
                <div style={{ height: `${splitTopPct}%` }} className="min-h-0 w-full overflow-hidden">
                  <RouteCanvas edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
                </div>
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize Route Canvas and Time-Window Gantt"
                  onMouseDown={startSplitResize}
                  className="h-[4px] w-full shrink-0 cursor-row-resize border-y border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition-colors hover:bg-[var(--accent-brand)]/50"
                />
                <div
                  style={{ height: `calc(${100 - splitTopPct}% - 4px)` }}
                  className="min-h-0 w-full overflow-hidden"
                >
                  <TimeWindowGantt filterRequest={ganttFilterRequest} />
                </div>
              </>
            )}
          </div>

          <ReplayScrubber />
        </main>

        {/* Right Pane */}
        {!rightCollapsed && (
          <>
            {/* 4px Draggable Right Gutter */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize right panel"
              onMouseDown={startRightResize}
              className="w-[4px] shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent-brand)]/50"
            />

            <aside
              style={{ width: `${rightWidth}px` }}
              className="flex h-full shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-workbench)]"
            >
              <div
                role="tablist"
                aria-label="Analytics & run history"
                className="flex shrink-0 items-center border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 pt-1"
              >
                {(
                  [
                    { id: "convergence", label: "Convergence", icon: Activity },
                    { id: "ops", label: "Ops", icon: BarChart3 },
                    { id: "runs", label: "Runs", icon: History },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = rightTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      id={`right-tab-${tab.id}`}
                      aria-selected={active}
                      aria-controls={`right-panel-${tab.id}`}
                      type="button"
                      onClick={() => setRightTab(tab.id as RightTabMode)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-[var(--accent-brand)] text-[var(--text-primary)]"
                          : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div
                role="tabpanel"
                id={`right-panel-${rightTab}`}
                aria-labelledby={`right-tab-${rightTab}`}
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                {rightTab === "convergence" && <ConvergenceChart />}

                {rightTab === "ops" && <OperatorWeightsChart />}

                {rightTab === "runs" && <RunHistoryPanel />}
              </div>
            </aside>
          </>
        )}
      </div>

      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
      <ApiCurlDrawer open={apiDrawerOpen} onClose={() => setApiDrawerOpen(false)} />
    </div>
  );
}

function KpiCell({
  label,
  value,
  highlight = false,
  tone = "neutral",
}: {
  label: string;
  value: string;
  highlight?: boolean;
  tone?: "neutral" | "feasible" | "violated";
}) {
  const valueColor =
    tone === "feasible"
      ? "text-[var(--status-feasible)]"
      : tone === "violated"
        ? "text-[var(--status-violated)]"
        : highlight
          ? "text-[var(--text-primary)] font-semibold"
          : "text-[var(--text-primary)]";

  return (
    <div className="flex min-w-[78px] flex-col justify-center rounded border border-[var(--border-subtle)]/70 bg-[var(--bg-workbench)] px-2 py-1">
      <span className="truncate text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
        {label}
      </span>
      <span className={`font-mono-tabular truncate text-xs ${valueColor}`}>{value}</span>
    </div>
  );
}

function PlaceholderAnalyticsCard({
  epic,
  title,
  description,
  metrics,
}: {
  epic: string;
  title: string;
  description: string;
  metrics: Array<{ label: string; value: string }>;
}) {
  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">{title}</h3>
        <span className="rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {epic}
        </span>
      </div>
      <p className="mb-3 text-xs leading-relaxed text-[var(--text-secondary)]">{description}</p>
      <div className="grid grid-cols-1 gap-1.5">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="flex items-center justify-between rounded border border-[var(--border-subtle)]/60 bg-[var(--bg-workbench)] px-2.5 py-1.5 text-xs"
          >
            <span className="text-[var(--text-muted)]">{m.label}</span>
            <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
              {m.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
