"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Cpu,
  Database,
  Download,
  FilePlus2,
  GanttChartSquare,
  History,
  Info,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Sliders,
  SlidersHorizontal,
  Square,
  Sun,
  Table2,
  Upload,
  X,
} from "lucide-react";
import { ReplayScrubber } from "@/components/canvas/ReplayScrubber";
import { GeoRouteMap } from "@/components/canvas/GeoRouteMap";
import { RouteCanvas, type EdgeOverlayData } from "@/components/canvas/RouteCanvas";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { TimeWindowGantt, type GanttFilterRequest } from "@/components/charts/TimeWindowGantt";
import { ImportPanel } from "@/components/controls/ImportPanel";
import { PresetPicker } from "@/components/controls/PresetPicker";
import { SolverConfigPanel } from "@/components/controls/SolverConfigPanel";
import { StopsTable } from "@/components/controls/StopsTable";
import { RunHistoryPanel } from "@/components/history/RunHistoryPanel";
import type { SolverConfig } from "@tsptw/shared";
import { Tooltip } from "@/components/ui/Tooltip";
import { ExportDrawer } from "@/components/modals/ExportDrawer";
import { AuthModal } from "@/components/auth/AuthModal";
import { BenchmarksView } from "@/components/views/BenchmarksView";
import { DeveloperApiView } from "@/components/views/DeveloperApiView";
import { useAuthStore } from "@/store/auth-store";
import { computeEdgeDiff } from "@/lib/edge-diff";
import {
  formatObjective,
  getObjectiveCaption,
  getObjectiveUnit,
} from "@/lib/chart-format";
import { deriveGanttStops } from "@/lib/gantt-schedule";
import { getModifiedParams, validateSolverConfig } from "@/lib/solver-params";
import {
  formatReferenceGap,
  getReferenceTooltip,
  getTerminology,
} from "@/lib/ui-labels";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
  type AppNavView,
  type LeftTabMode,
  type WorkbenchStatus,
} from "@/store/workbench-store";

export interface AppShellProps {
  onSelectPreset: (suite: string, name: string) => Promise<void>;
  onSelectGeoPreset?: (name: string) => Promise<void>;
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

function statusIndicatorMeta(status: WorkbenchStatus): {
  label: string;
  dotClass: string;
  pulse?: boolean;
} {
  switch (status) {
    case "queued":
      return {
        label: "Queued",
        dotClass: "bg-[var(--accent)]",
        pulse: true,
      };
    case "running":
      return {
        label: "Running",
        dotClass: "bg-[var(--accent)]",
        pulse: true,
      };
    case "completed":
      return {
        label: "Completed",
        dotClass: "bg-[var(--success)]",
      };
    case "infeasible":
      return {
        label: "Infeasible",
        dotClass: "bg-[var(--danger)]",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        dotClass: "bg-[var(--warning)]",
      };
    case "failed":
    case "timed_out":
      return {
        label: status === "timed_out" ? "Timed Out" : "Failed",
        dotClass: "bg-[var(--danger)]",
      };
    default:
      return {
        label: "Idle",
        dotClass: "bg-[var(--text-tertiary)]",
      };
  }
}

export function AppShell({
  onSelectPreset,
  onSelectGeoPreset,
  onLoadAndSolve,
  onSolve,
  onCancel,
}: AppShellProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const activeNav = useWorkbenchStore((s) => s.activeNav);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const leftTab = useWorkbenchStore((s) => s.leftTab);
  const onboardingBanner = useWorkbenchStore((s) => s.onboardingBanner);
  const toastMessage = useWorkbenchStore((s) => s.toastMessage);
  const instance = useWorkbenchStore((s) => s.instance);
  const hasValidationErrors = useWorkbenchStore((s) => s.hasValidationErrors);
  const config = useWorkbenchStore((s) => s.config);
  const serverLimits = useWorkbenchStore((s) => s.serverLimits);
  const configFieldErrors = useWorkbenchStore((s) => s.configFieldErrors);
  const focusRequestNonce = useWorkbenchStore((s) => s.focusRequestNonce);
  const status = useWorkbenchStore((s) => s.status);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const connectionState = useWorkbenchStore((s) => s.connectionState);
  const lastError = useWorkbenchStore((s) => s.lastError);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const setUiMode = useWorkbenchStore((s) => s.setUiMode);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const setStopsFilter = useWorkbenchStore((s) => s.setStopsFilter);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const dismissOnboarding = useWorkbenchStore((s) => s.dismissOnboarding);
  const setReplayIndex = useWorkbenchStore((s) => s.setReplayIndex);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const dismissOnboardingBanner = useWorkbenchStore((s) => s.dismissOnboardingBanner);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const setLastError = useWorkbenchStore((s) => s.setLastError);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const clearToEmptyCanvas = useWorkbenchStore((s) => s.clearToEmptyCanvas);
  const createBlankGeoCanvas = useWorkbenchStore((s) => s.createBlankGeoCanvas);

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [kpiDetailsOpen, setKpiDetailsOpen] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [ganttFilterRequest, setGanttFilterRequest] = useState<GanttFilterRequest | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const kpiDetailsRef = useRef<HTMLDivElement | null>(null);

  const authLoaded = useAuthStore((s) => s.loaded);
  const authLoading = useAuthStore((s) => s.loading);
  const authModalOpen = useAuthStore((s) => s.authModalOpen);
  const authError = useAuthStore((s) => s.error);
  const authenticated = useAuthStore((s) => s.authenticated);
  const authUser = useAuthStore((s) => s.user);
  const authPlan = useAuthStore((s) => s.plan);
  const authUsage = useAuthStore((s) => s.usage);
  const hydrateAuth = useAuthStore((s) => s.hydrateAuth);
  const logout = useAuthStore((s) => s.logout);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);
  const clearAuthError = useAuthStore((s) => s.clearError);
  const prevSolveStatusRef = useRef<WorkbenchStatus>(status);

  useEffect(() => {
    if (!authLoaded) {
      void hydrateAuth();
    }
  }, [authLoaded, hydrateAuth]);

  useEffect(() => {
    const prev = prevSolveStatusRef.current;
    prevSolveStatusRef.current = status;
    if (
      authLoaded &&
      (prev === "queued" || prev === "running") &&
      (status === "completed" || status === "infeasible")
    ) {
      void hydrateAuth(true);
    }
  }, [authLoaded, status, hydrateAuth]);

  useEffect(() => {
    if (!authModalOpen && authError) {
      setToast({ kind: "error", text: authError });
      clearAuthError();
    }
  }, [authModalOpen, authError, setToast, clearAuthError]);

  const usageLabel = authUsage.periodType === "day" ? "Solves today" : "Solves this month";
  const usageLimitText = authUsage.solvesLimit === null ? "∞" : String(authUsage.solvesLimit);
  const usagePct =
    authUsage.solvesLimit && authUsage.solvesLimit > 0
      ? Math.min(100, Math.round((authUsage.solvesUsed / authUsage.solvesLimit) * 100))
      : 0;
  const userInitials = authUser
    ? authUser.displayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
        .join("") || "U"
    : "U";

  useEffect(() => {
    if (!kpiDetailsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (kpiDetailsRef.current && !kpiDetailsRef.current.contains(event.target as Node)) {
        setKpiDetailsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setKpiDetailsOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [kpiDetailsOpen]);

  const term = useMemo(() => getTerminology(uiMode), [uiMode]);

  const allConfigErrors = useMemo(
    () => ({ ...validateSolverConfig(config), ...configFieldErrors }),
    [config, configFieldErrors],
  );
  const firstConfigError = Object.values(allConfigErrors)[0] ?? null;
  const modifiedParamCount = useMemo(() => getModifiedParams(config).length, [config]);

  const isSolving = status === "queued" || status === "running";
  const canSolve = Boolean(
    instance &&
      instance.n >= 1 &&
      !hasValidationErrors &&
      firstConfigError === null &&
      !isSolving,
  );

  useEffect(() => {
    if (focusRequestNonce > 0) {
      setInspectorOpen(true);
    }
  }, [focusRequestNonce]);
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
      const savedTheme = window.localStorage.getItem("tsptw-theme");
      const resolvedTheme: "light" | "dark" = savedTheme === "dark" ? "dark" : "light";
      setTheme(resolvedTheme);
      document.documentElement.dataset.theme = resolvedTheme;

      const savedMode = window.localStorage.getItem("tsptw_ui_mode");
      if (savedMode === "simple" || savedMode === "advanced") {
        setUiMode(savedMode);
      }

      const savedOnboarding = window.localStorage.getItem("tsptw_onboarding_dismissed");
      if (savedOnboarding === "1") {
        dismissOnboarding();
      }
    } catch {
      setTheme("light");
      document.documentElement.dataset.theme = "light";
    }
  }, [setTheme, setUiMode, dismissOnboarding]);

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
    const isEditableTarget = (target: HTMLElement | null): boolean =>
      Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable),
      );

    const onKeyDown = (e: KeyboardEvent) => {
      if (authModalOpen) return;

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

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target as HTMLElement | null)) return;

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        setFitTrigger((n) => n + 1);
        return;
      }

      if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        setExportOpen((v) => !v);
        return;
      }

      if (e.key === "/") {
        const candidates = Array.from(
          document.querySelectorAll<HTMLInputElement>("[data-shortcut-search]"),
        );
        const visibleInput = candidates.find((el) => el.offsetParent !== null);
        if (visibleInput) {
          e.preventDefault();
          visibleInput.focus();
          visibleInput.select();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authModalOpen, canSolve, isSolving, exportOpen, onSolve, onCancel]);

  const latestTelemetry = telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;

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

  const objectiveUnit = getObjectiveUnit(instance?.coordinateSource);
  const objectiveCaption = getObjectiveCaption(objectiveUnit);
  const referenceGap = useMemo(
    () =>
      instance?.bks !== null && instance?.bks !== undefined
        ? formatReferenceGap(travelCost, instance.bks, instance)
        : null,
    [travelCost, instance],
  );

  const violatedStops = useMemo(() => {
    if (!activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers).filter(
      (stop) => stop.severity === "violated",
    );
  }, [activeSnapshot, instance]);

  const violatedCount = violatedStops.length;
  const hasViolation = status === "infeasible" || feasibleFlag === false || violatedCount > 0;
  const statusMeta = statusIndicatorMeta(status);

  const handleIncreaseTimeLimit = useCallback(() => {
    const nextLimit = Math.min(
      serverLimits.maxTimeLimitSec,
      Number((config.timeLimitSec + 5).toFixed(1)),
    );
    updateConfig({ timeLimitSec: nextLimit });
    void onSolve();
  }, [config.timeLimitSec, serverLimits.maxTimeLimitSec, updateConfig, onSolve]);

  const handleTryNewSeed = useCallback(() => {
    const nextSeed = (config.seed + 137) % 1000000;
    updateConfig({ seed: nextSeed });
    void onSolve();
  }, [config.seed, updateConfig, onSolve]);

  const handleInspectViolatedStops = useCallback(() => {
    setWorkspaceTab("schedule");
    setGanttFilterRequest({ filter: "violated", sort: "slack", nonce: Date.now() });
  }, [setWorkspaceTab]);

  const handleJumpToFirstViolated = useCallback(() => {
    setStopsFilter("violated");
    setInspectorOpen(true);
    setLeftTab("stops");
    const first = violatedStops[0];
    if (first) {
      setSelectedCustomerId(first.customerId, true);
    }
  }, [setStopsFilter, setLeftTab, violatedStops, setSelectedCustomerId]);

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

  const handleCreateCustomGeo = useCallback(() => {
    createBlankGeoCanvas("hanoi");
    setWorkspaceTab("map");
    setToast({
      kind: "info",
      text: "Real-world map ready — click Place Stop to drop Depot and delivery pins.",
    });
  }, [createBlankGeoCanvas, setWorkspaceTab, setToast]);

  const isGeoMode = instance?.coordinateSource === "geo";
  const isCustomCanvas =
    !instance || (!instance.presetRef && instance.coordinateSource === "explicit");
  const hasProblem = Boolean(instance && instance.n > 0);
  const hasSolvedResult = Boolean(activeSnapshot || summary || snapshots.length > 0);
  const routeModeLabel = isGeoMode
    ? instance?.geoMeta?.routeMode === "closed"
      ? "Geo · Closed"
      : "Geo · Open"
    : isCustomCanvas
      ? "Custom 2D"
      : instance?.presetRef?.suite.toLowerCase().includes("closed")
        ? "Closed-TSPTW"
        : "Open-TSPTW";

  const navItems: ReadonlyArray<{
    id: AppNavView;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { id: "studio", label: "Workspace", icon: Compass },
    { id: "benchmarks", label: term.benchmarksNav, icon: Database },
    { id: "history", label: term.historyNav, icon: History },
    { id: "api", label: "Developer API", icon: Code2 },
  ];

  const activeBanner: "error" | "infeasible" | "toast" | "onboarding" | null = lastError
    ? "error"
    : status === "infeasible"
      ? "infeasible"
      : toastMessage
        ? "toast"
        : onboardingBanner
          ? "onboarding"
          : null;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Persistent Left Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className={`flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-app)] transition-[width] duration-150 ${
          railCollapsed ? "w-[64px]" : "w-[232px]"
        }`}
      >
        {/* Brand Header */}
        <div
          className={`flex h-[56px] shrink-0 items-center border-b border-[var(--border-subtle)] ${
            railCollapsed ? "justify-center px-2" : "gap-2.5 px-4"
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="3.5" height="3.5" rx="0.5" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="12.25" cy="4.25" r="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="4.25" cy="12.25" r="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="12.25" cy="12.25" r="1.75" stroke="currentColor" strokeWidth="1.5" />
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
              <div className="truncate text-xs text-[var(--text-secondary)]">Route Optimizer</div>
            </div>
          )}
        </div>

        {/* Primary Nav Items */}
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            const showSolvingDot = item.id === "studio" && isSolving;
            return (
              <Tooltip
                key={item.id}
                content={railCollapsed ? item.label : null}
                placement="right"
                disabled={!railCollapsed}
              >
                <button
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`group relative flex h-9 items-center rounded-md transition-colors ${
                    railCollapsed ? "justify-center px-0" : "justify-between px-2.5"
                  } ${
                    active
                      ? "bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-[var(--accent)]"
                  />
                )}
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    strokeWidth={1.5}
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                    }`}
                  />
                  {!railCollapsed && <span className="truncate text-[13px]">{item.label}</span>}
                </span>
                {!railCollapsed && showSolvingDot && (
                  <span
                    aria-label="Solver running"
                    className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]"
                  />
                )}
                {railCollapsed && showSolvingDot && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 top-2 h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]"
                  />
                )}
              </button>
              </Tooltip>
            );
          })}
        </nav>

        {/* Bottom Sidebar: Account + Quota Card + Simple/Advanced Toggle + Theme/Collapse */}
        <div className="shrink-0 space-y-2 px-2 pb-2">
          {!railCollapsed && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">{usageLabel}</span>
                <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                  {authUsage.solvesUsed} / {usageLimitText}
                </span>
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--accent-soft-bg)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${usagePct}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">{authPlan.name}</span>
                {authUser?.role === "admin" && (
                  <span className="rounded-full bg-[var(--accent-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]">
                    Admin
                  </span>
                )}
              </div>
            </div>
          )}

          {!railCollapsed ? (
            authenticated ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft-bg)] text-xs font-semibold text-[var(--accent-soft-text)]">
                    {userInitials}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {authUser?.displayName ?? "Signed in"}
                    </div>
                    {authUser?.email && (
                      <div className="truncate text-xs text-[var(--text-secondary)]">
                        {authUser.email}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void logout()}
                  aria-label="Sign out"
                  title="Sign out"
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <LogOut strokeWidth={1.5} className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => openAuthModal("login")}
                  className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-[var(--accent-solid)] px-2 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95"
                >
                  <LogIn strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
                  <span>Sign in</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAuthModal("register")}
                  className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  Sign up
                </button>
              </div>
            )
          ) : (
            <div className="flex justify-center">
              {authenticated ? (
                <Tooltip content={`${authUser?.displayName ?? "Account"} — Sign out`} placement="right">
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => void logout()}
                    aria-label="Sign out"
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--accent-soft-bg)] text-xs font-semibold text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {userInitials}
                  </button>
                </Tooltip>
              ) : (
                <Tooltip content="Sign in" placement="right">
                  <button
                    type="button"
                    onClick={() => openAuthModal("login")}
                    aria-label="Sign in"
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <LogIn strokeWidth={1.5} className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              )}
            </div>
          )}

          {/* Simple | Advanced Segmented Toggle */}
          {!railCollapsed ? (
            <div
              role="group"
              aria-label="Interface complexity mode"
              className="grid grid-cols-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
            >
              {(["simple", "advanced"] as const).map((mode) => {
                const selected = uiMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setUiMode(mode)}
                    className={`rounded px-2 py-1 text-xs font-medium capitalize transition-colors ${
                      selected
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                        : "bg-transparent text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setUiMode(uiMode === "simple" ? "advanced" : "simple")}
                aria-label={`Switch to ${uiMode === "simple" ? "Advanced" : "Simple"} mode`}
                title={`Mode: ${uiMode === "simple" ? "Simple" : "Advanced"} — click to switch`}
                className="group inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal strokeWidth={1.5} className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Bottom Rail Controls: Theme Toggle + Collapse */}
        <div
          className={`flex shrink-0 border-t border-[var(--border-subtle)] px-2 ${
            railCollapsed
              ? "min-h-14 flex-col items-center justify-center gap-1 py-2"
              : "h-14 items-center justify-between gap-1"
          }`}
        >
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className={`group inline-flex h-8 items-center rounded-md text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ${
              railCollapsed ? "w-8 justify-center" : "flex-1 gap-2 px-2.5"
            }`}
          >
            {theme === "dark" ? (
              <Sun strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Moon strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
            )}
            {!railCollapsed && <span>{theme === "dark" ? "Dark" : "Light"}</span>}
          </button>

          <button
            type="button"
            onClick={() => setRailCollapsed((v) => !v)}
            aria-label={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            title={railCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            {railCollapsed ? (
              <PanelLeftOpen strokeWidth={1.5} className="h-4 w-4" />
            ) : (
              <PanelLeftClose strokeWidth={1.5} className="h-4 w-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-app)]">
        {/* Page-Aware Top Header (56px) */}
        <header
          className={`flex h-[56px] shrink-0 items-center justify-between gap-3 bg-[var(--bg-surface)] px-4 ${
            activeNav === "studio" ? "" : "border-b border-[var(--border-subtle)]"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {(activeNav === "studio" || activeNav === "api") && (
              <PresetPicker
                onSelectPreset={handleSelectScenario}
                onSelectGeoPreset={onSelectGeoPreset}
              />
            )}

            {activeNav === "studio" && (
              <>
                <Tooltip content="Create blank 2D canvas" placement="bottom" wrapTrigger={isSolving}>
                  <button
                    type="button"
                    disabled={isSolving}
                    onClick={handleCreateCustom}
                    className="group inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)]"
                  >
                    <FilePlus2 strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]" />
                    <span className="hidden sm:inline">New 2D</span>
                  </button>
                </Tooltip>
                <Tooltip content="Create blank real-world street map" placement="bottom" wrapTrigger={isSolving}>
                  <button
                    type="button"
                    disabled={isSolving}
                    onClick={handleCreateCustomGeo}
                    className="group inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)]"
                  >
                    <MapPin strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]" />
                    <span className="hidden sm:inline">New Map</span>
                  </button>
                </Tooltip>
              </>
            )}

            {activeNav === "benchmarks" && (
              <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                {term.benchmarksNav}
              </span>
            )}

            {activeNav === "history" && (
              <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                {term.historyNav}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {connectionState === "reconnecting" && (
              <span className="rounded-full bg-[var(--warning-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--warning-soft-text)]">
                Reconnecting…
              </span>
            )}

            {activeNav === "studio" && (
              <Tooltip content="Select optimization solver engine" placement="bottom" wrapTrigger={isSolving}>
                <div className="relative inline-flex items-center">
                  <Cpu
                    strokeWidth={1.5}
                    className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]"
                  />
                  <ChevronDown
                    strokeWidth={1.5}
                    className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[var(--text-secondary)]"
                  />
                  <select
                    aria-label="Solver engine"
                    data-testid="header-solver-select"
                    disabled={isSolving}
                    value={config.solver}
                    onChange={(e) =>
                      updateConfig({ solver: e.target.value as SolverConfig["solver"] })
                    }
                    className="h-8 cursor-pointer appearance-none rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] pr-7 pl-7 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] focus:border-[var(--accent)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="alns">ALNS v2</option>
                    <option value="heuristic">Heuristic</option>
                    <option value="ortools_gls">OR-Tools GLS</option>
                    <option value="ortools_cpsat">OR-Tools CP-SAT</option>
                  </select>
                </div>
              </Tooltip>
            )}

            {(activeNav === "studio" || Boolean(activeSnapshot)) && (
              <Tooltip content="Export solution (E)" placement="bottom">
                <button
                  type="button"
                  onClick={() => setExportOpen(true)}
                  className="group inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <Download strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]" />
                  <span className="hidden sm:inline">Export</span>
                </button>
              </Tooltip>
            )}

            {activeNav === "studio" &&
              (isSolving ? (
                <button
                  type="button"
                  onClick={() => void onCancel()}
                  className="inline-flex h-8 items-center gap-2 rounded-md bg-[var(--danger)] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                >
                  <Square strokeWidth={1.5} className="h-3 w-3" />
                  <span>Stop</span>
                  <kbd className="font-code rounded bg-black/20 px-1 py-0.5 text-xs font-normal">
                    Esc
                  </kbd>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canSolve}
                  onClick={() => void onSolve()}
                  title={
                    firstConfigError
                      ? firstConfigError
                      : hasValidationErrors
                        ? "Fix invalid customer time windows before solving"
                        : !instance || instance.n < 1
                          ? "Load a preset or add at least 1 customer stop"
                          : "Run TSPTW solver (Cmd/Ctrl+Enter)"
                  }
                  className="inline-flex h-8 items-center gap-2 rounded-md bg-[var(--accent-solid)] px-3.5 text-xs font-semibold text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play strokeWidth={1.5} className="h-3 w-3" />
                  <span>Run Solver</span>
                  <kbd className="font-code rounded bg-white/15 px-1 py-0.5 text-xs font-normal text-current">
                    ⌘↵
                  </kbd>
                </button>
              ))}
          </div>
        </header>

        {/* Single Prioritized Contextual Banner (at most 1 above canvas) */}
        {activeBanner === "error" && lastError && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-4 py-1.5 text-xs text-[var(--danger-soft-text)]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono-tabular shrink-0 font-semibold">{lastError.code}:</span>
              <span className="truncate">{lastError.message}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setLastError(null);
                  void onSolve();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
              >
                <RefreshCw strokeWidth={1.5} className="h-3 w-3" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => setLastError(null)}
                aria-label="Dismiss error"
                className="rounded p-0.5 hover:bg-[var(--bg-subtle)]"
              >
                <X strokeWidth={1.5} className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {activeBanner === "infeasible" && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-4 py-1.5 text-xs text-[var(--danger-soft-text)]"
          >
            <div className="flex items-center gap-2">
              <span className="font-semibold">Infeasible:</span>
              <span className="text-[var(--text-primary)]">
                No feasible route satisfied all time windows within {config.timeLimitSec}s.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleIncreaseTimeLimit}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
              >
                Increase Time Limit (+5s)
              </button>
              <button
                type="button"
                onClick={handleTryNewSeed}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
              >
                Try New Seed
              </button>
              <button
                type="button"
                onClick={handleInspectViolatedStops}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
              >
                Inspect Violated Stops
              </button>
            </div>
          </div>
        )}

        {activeBanner === "toast" && toastMessage && (
          <div
            role="status"
            className={`flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-1.5 text-xs ${
              toastMessage.kind === "amber"
                ? "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
                : toastMessage.kind === "error"
                  ? "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                  : "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
            }`}
          >
            <span className="truncate">{toastMessage.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 hover:bg-[var(--bg-subtle)]"
            >
              <X strokeWidth={1.5} className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeBanner === "onboarding" && onboardingBanner && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-1.5 text-xs text-[var(--text-secondary)]">
            <div className="flex min-w-0 items-center gap-2">
              <Info strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{onboardingBanner}</span>
            </div>
            <button
              type="button"
              onClick={dismissOnboardingBanner}
              aria-label="Dismiss banner"
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <X strokeWidth={1.5} className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-app)]">
          {activeNav === "studio" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Merged 44px SubBar: Workspace Tabs (left) + Result Summary & Inspector Toggle (right) */}
              <div
                aria-label="Workspace navigation and solution summary"
                className="relative flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6"
              >
                <div
                  role="tablist"
                  aria-label="Workspace views"
                  className="inline-flex h-full shrink-0 items-center gap-5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={workspaceTab === "map"}
                    onClick={() => setWorkspaceTab("map")}
                    className={`group relative inline-flex h-full items-center gap-1.5 px-0 text-xs font-medium transition-colors ${
                      workspaceTab === "map"
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Compass
                      strokeWidth={1.5}
                      className={`h-3.5 w-3.5 transition-colors ${
                        workspaceTab === "map"
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                      }`}
                    />
                    <span>Route Map</span>
                    {workspaceTab === "map" && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent)]"
                      />
                    )}
                  </button>

                  <Tooltip
                    content={
                      hasSolvedResult || isSolving
                        ? "Inspect arrival, waiting, and slack per stop"
                        : "Run the solver to unlock"
                    }
                    placement="bottom"
                    wrapTrigger={!hasSolvedResult && !isSolving}
                    wrapperClassName="inline-flex h-full items-center"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={workspaceTab === "schedule"}
                      disabled={!hasSolvedResult && !isSolving}
                      onClick={() => setWorkspaceTab("schedule")}
                      className={`group relative inline-flex h-full items-center gap-1.5 px-0 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] ${
                        workspaceTab === "schedule"
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <GanttChartSquare
                        strokeWidth={1.5}
                        className={`h-3.5 w-3.5 transition-colors ${
                          !hasSolvedResult && !isSolving
                            ? "text-[var(--text-tertiary)]"
                            : workspaceTab === "schedule"
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                        }`}
                      />
                      <span>Schedule</span>
                      {hasViolation && (
                        <span
                          aria-label="Schedule violation"
                          className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]"
                        />
                      )}
                      {workspaceTab === "schedule" && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent)]"
                        />
                      )}
                    </button>
                  </Tooltip>

                  <Tooltip
                    content={
                      hasSolvedResult || isSolving || telemetry.length > 0
                        ? "Inspect convergence curve and ALNS operator weights"
                        : "Run the solver to unlock"
                    }
                    placement="bottom"
                    wrapTrigger={!hasSolvedResult && !isSolving && telemetry.length === 0}
                    wrapperClassName="inline-flex h-full items-center"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={workspaceTab === "analytics"}
                      disabled={!hasSolvedResult && !isSolving && telemetry.length === 0}
                      onClick={() => setWorkspaceTab("analytics")}
                      className={`group relative inline-flex h-full items-center gap-1.5 px-0 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] ${
                        workspaceTab === "analytics"
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <BarChart3
                        strokeWidth={1.5}
                        className={`h-3.5 w-3.5 transition-colors ${
                          !hasSolvedResult && !isSolving && telemetry.length === 0
                            ? "text-[var(--text-tertiary)]"
                            : workspaceTab === "analytics"
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                        }`}
                      />
                      <span>Analytics</span>
                      {workspaceTab === "analytics" && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent)]"
                        />
                      )}
                    </button>
                  </Tooltip>
                </div>

                {/* Right-Aligned Inline Result Summary + Inspector Toggle */}
                <div className="flex min-w-0 items-center justify-end gap-2.5">
                  {isHistoricalSnapshot && activeSnapshot && (
                    <div className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[var(--warning-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--warning-soft-text)]">
                      <span className="tabular-nums">
                        Snapshot #{activeSnapshot.seq}/{snapshots.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplayIndex(isSolving ? -1 : snapshots.length - 1)}
                        className="underline decoration-current underline-offset-2 transition-opacity hover:opacity-80"
                      >
                        {isSolving ? "Return to Live" : "Return to Best"}
                      </button>
                    </div>
                  )}

                  {!hasSolvedResult && !isSolving ? (
                    <div className="flex min-w-0 items-center gap-2.5 text-xs">
                      <span className="truncate font-medium text-[var(--text-secondary)]">
                        {hasProblem && instance
                          ? `Ready · ${instance.n} stops`
                          : "Click map to add stops or pick a dataset"}
                      </span>
                      {hasProblem && (
                        <div className="hidden items-center rounded-md bg-[var(--bg-subtle)] p-0.5 sm:inline-flex">
                          {(serverLimits.maxTimeLimitSec >= 15 ? [2, 5, 15] : [2, 5, Math.min(10, Math.floor(serverLimits.maxTimeLimitSec))]).map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => updateConfig({ timeLimitSec: sec })}
                              className={`tabular-nums rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                                config.timeLimitSec === sec
                                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                                  : "bg-transparent text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {sec}s
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusMeta.dotClass} ${
                            statusMeta.pulse ? "animate-pulse" : ""
                          }`}
                        />
                        <span className="hidden xl:inline">{statusMeta.label}</span>
                      </span>

                      <div
                        title={objectiveCaption}
                        className="inline-flex shrink-0 items-baseline gap-1.5 leading-none"
                      >
                        <span className="hidden text-xs leading-none text-[var(--text-secondary)] lg:inline">
                          {objectiveCaption
                            .replace(/^Total\s+/i, "")
                            .replace(/^[a-z]/, (c) => c.toUpperCase())}
                        </span>
                        <span
                          data-header-objective
                          className="shrink-0 text-[16px] font-semibold leading-none tracking-[-0.015em] tabular-nums text-[var(--text-primary)]"
                        >
                          {formatObjective(travelCost, objectiveUnit, "kpi")}
                        </span>
                      </div>

                      {feasibleFlag === true && (
                        <span className="hidden shrink-0 items-center gap-1 rounded-md border border-[var(--success-soft-text)]/20 bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)] xl:inline-flex">
                          <span aria-hidden="true">✓</span>
                          <span>Feasible</span>
                        </span>
                      )}

                      {referenceGap && (
                        <Tooltip content={getReferenceTooltip(instance)} placement="bottom">
                          <span
                            className={`hidden shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums min-[1360px]:inline-flex ${
                              referenceGap.tone === "better" || referenceGap.tone === "match"
                                ? "border-[var(--success-soft-text)]/20 bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                                : referenceGap.gapPct <= 2
                                  ? "border-[var(--warning-soft-text)]/20 bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
                                  : "border-[var(--danger-soft-text)]/20 bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                            }`}
                          >
                            {referenceGap.shortText}
                          </span>
                        </Tooltip>
                      )}

                      {violatedCount > 0 && (
                        <Tooltip content="Inspect violated stops in right inspector and center map" placement="bottom">
                          <button
                            type="button"
                            onClick={handleJumpToFirstViolated}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--danger-soft-text)]/20 bg-[var(--danger-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] transition-opacity hover:opacity-85"
                          >
                            <span aria-hidden="true">✕</span>
                            <span className="tabular-nums">
                              {violatedCount} violation{violatedCount === 1 ? "" : "s"}
                            </span>
                          </button>
                        </Tooltip>
                      )}

                      {/* Quiet Metrics Popover Trigger */}
                      <div ref={kpiDetailsRef} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setKpiDetailsOpen((prev) => !prev)}
                          aria-expanded={kpiDetailsOpen}
                          aria-label="Toggle run metrics"
                          title="View Completion, Wait time, Iterations, and Runtime"
                          className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
                            kpiDetailsOpen
                              ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <span className="hidden xl:inline">Metrics</span>
                          {kpiDetailsOpen ? (
                            <ChevronUp strokeWidth={1.5} className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown strokeWidth={1.5} className="h-3.5 w-3.5" />
                          )}
                        </button>

                        {kpiDetailsOpen && (
                          <div
                            role="dialog"
                            aria-label="Run KPI details"
                            className="absolute right-0 top-full z-40 mt-1.5 w-[320px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-float)]"
                          >
                            <div className="mb-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-secondary)]">
                              <span className="flex items-center gap-2">
                                <span>Run Metrics</span>
                                {uiMode === "advanced" && instance && (
                                  <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                                    {routeModeLabel}
                                  </span>
                                )}
                              </span>
                              <span className="tabular-nums text-[var(--text-primary)]">
                                {formatObjective(travelCost, objectiveUnit, "kpi")}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-[var(--border-subtle)] pt-2.5">
                              <div>
                                <div className="text-xs text-[var(--text-secondary)]">Completion</div>
                                <div className="text-sm font-medium tabular-nums text-[var(--text-primary)]">
                                  {formatObjective(completionTime, objectiveUnit, "kpi")}
                                </div>
                              </div>
                              <div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  {term.waiting}
                                </div>
                                <div className="text-sm font-medium tabular-nums text-[var(--text-primary)]">
                                  {formatObjective(waitingTime, objectiveUnit, "kpi")}
                                </div>
                              </div>
                              <div>
                                <div className="text-xs text-[var(--text-secondary)]">Iterations</div>
                                <div className="text-sm font-medium tabular-nums text-[var(--text-primary)]">
                                  {formatInt(iterations)}
                                </div>
                              </div>
                              <div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  Runtime / Time to best
                                </div>
                                <div className="text-sm font-medium tabular-nums text-[var(--text-primary)]">
                                  {formatDurationMs(runtimeMs)} / {formatDurationMs(timeToBestMs)}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {workspaceTab === "map" && (
                    <button
                      type="button"
                      onClick={() => setInspectorOpen((v) => !v)}
                      aria-label="Toggle inspector"
                      title="Toggle inspector"
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        inspectorOpen
                          ? "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {inspectorOpen ? (
                        <PanelRightClose strokeWidth={1.5} className="h-4 w-4" />
                      ) : (
                        <PanelRightOpen strokeWidth={1.5} className="h-4 w-4" />
                      )}
                    </button>
                  )}
                </div>

                {isSolving && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[var(--accent-soft-bg)]">
                    <div className="h-full w-1/3 animate-pulse bg-[var(--accent)]" />
                  </div>
                )}
              </div>

              {/* Workspace Body: Route Map | Schedule | Analytics */}
              {workspaceTab === "map" && (
                <div className="flex min-h-0 flex-1 overflow-hidden">
                  <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-app)]">
                    <div className="relative min-h-0 flex-1 overflow-hidden">
                      {isGeoMode ? (
                        <GeoRouteMap edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
                      ) : (
                        <RouteCanvas edgeOverlay={edgeOverlay} fitTrigger={fitTrigger} />
                      )}
                    </div>
                    {snapshots.length > 0 && <ReplayScrubber />}
                  </div>

                  {inspectorOpen && (
                    <aside
                      aria-label="Instance and solver inspector"
                      className="flex h-full w-[340px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]"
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
                              className={`group relative inline-flex h-full shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-xs font-medium transition-colors ${
                                tab.id === "config" ? "flex-[1.35]" : "flex-1"
                              } ${
                                active
                                  ? "text-[var(--text-primary)]"
                                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <Icon
                                strokeWidth={1.5}
                                className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                                  active
                                    ? "text-[var(--text-primary)]"
                                    : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                                }`}
                              />
                              <span>{tab.label}</span>
                              {tab.id === "stops" && hasProblem && !hasValidationErrors && (
                                <span
                                  title="Setup valid"
                                  aria-label="Setup valid"
                                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                                >
                                  <Check strokeWidth={2.25} className="h-2.5 w-2.5" />
                                </span>
                              )}
                              {tab.id === "config" && modifiedParamCount > 0 && (
                                <span
                                  title={`${modifiedParamCount} parameter${modifiedParamCount === 1 ? "" : "s"} modified from defaults`}
                                  className="font-mono-tabular inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--accent-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]"
                                >
                                  {modifiedParamCount} modified
                                </span>
                              )}
                              {active && (
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[var(--accent)]"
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
                <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-app)]">
                  <TimeWindowGantt filterRequest={ganttFilterRequest} />
                </div>
              )}

              {workspaceTab === "analytics" && (
                <div
                  data-analytics-scroller
                  className="h-full min-h-0 flex-1 overflow-y-auto bg-[var(--bg-app)] pb-8"
                >
                  <AnalyticsView />
                </div>
              )}
            </div>
          )}

          {activeNav === "benchmarks" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-app)]">
              <BenchmarksView
                onLoadPreset={handleSelectScenario}
                onLoadAndSolve={onLoadAndSolve}
                onCreateCustom={handleCreateCustom}
              />
            </div>
          )}

          {activeNav === "history" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-app)]">
              <RunHistoryPanel
                fullPage
                onOpenedInStudio={() => setActiveNav("studio")}
              />
            </div>
          )}

          {activeNav === "api" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-app)]">
              <DeveloperApiView />
            </div>
          )}
        </main>
      </div>

      <ExportDrawer open={exportOpen} onClose={() => setExportOpen(false)} />
      <AuthModal />
    </div>
  );
}
