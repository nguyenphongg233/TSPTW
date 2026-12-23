"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  FileSpreadsheet,
  Info,
  Keyboard,
  Redo2,
  RefreshCw,
  Sliders,
  Table2,
  Trophy,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { formatSolverLabel, type Coordinate2D } from "@tsptw/shared";
import { MapCard } from "@/components/canvas/MapCard";
import type { EdgeOverlayData } from "@/components/canvas/RouteCanvas";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { AuthModal } from "@/components/auth/AuthModal";
import { TimeWindowGantt, type GanttFilterRequest } from "@/components/charts/TimeWindowGantt";
import { ImportPanel } from "@/components/controls/ImportPanel";
import { SolverConfigPanel } from "@/components/controls/SolverConfigPanel";
import { StopsTable } from "@/components/controls/StopsTable";
import { RunHistoryPanel } from "@/components/history/RunHistoryPanel";
import { PageContainer } from "@/components/layout/PageContainer";
import { SideNav, type NavItemDescriptor } from "@/components/layout/SideNav";
import { SolverStatusBar } from "@/components/layout/SolverStatusBar";
import { TabRow } from "@/components/layout/TabRow";
import { TopBar } from "@/components/layout/TopBar";
import { CommandPaletteModal } from "@/components/modals/CommandPaletteModal";
import { CsvImportModal } from "@/components/modals/CsvImportModal";
import { ExportDrawer } from "@/components/modals/ExportDrawer";
import { GuidedTourModal } from "@/components/modals/GuidedTourModal";
import { MultiSolverRaceModal } from "@/components/modals/MultiSolverRaceModal";
import { PrintDispatchSheet } from "@/components/modals/PrintDispatchSheet";
import { QuickGeneratorModal } from "@/components/modals/QuickGeneratorModal";
import { UnderlineTabs, type UnderlineTabItem } from "@/components/ui/UnderlineTabs";
import { AccountSettingsView } from "@/components/views/AccountSettingsView";
import { AdminDashboardView } from "@/components/views/AdminDashboardView";
import { BenchmarksView } from "@/components/views/BenchmarksView";
import { DeveloperApiView } from "@/components/views/DeveloperApiView";
import { PricingView } from "@/components/views/PricingView";
import { ProjectsView } from "@/components/views/ProjectsView";
import { SettingsView } from "@/components/views/SettingsView";
import { createJobShare, createProject } from "@/lib/api-client";
import { getObjectiveUnit } from "@/lib/chart-format";
import { computeEdgeDiff } from "@/lib/edge-diff";
import { deriveGanttStops } from "@/lib/gantt-schedule";
import { validateSolverConfig } from "@/lib/solver-params";
import { useAuthStore } from "@/store/auth-store";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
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

const DEFAULT_PANEL_WIDTHS: Record<LeftTabMode, number> = {
  stops: 368,
  config: 368,
  import: 368,
};

const PANEL_WIDTHS_STORAGE_KEY = "tsptw_panel_widths_v2";
const WORKSPACE_SIDEBAR_KEY = "tsptw_workspace_sidebar_expanded";

function clampPanelWidth(w: number): number {
  return Math.max(320, Math.min(560, Math.round(w)));
}

function haversineMeters(a: Coordinate2D, b: Coordinate2D): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.y - a.y);
  const dLng = toRad(b.x - a.x);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.y)) * Math.cos(toRad(b.y)) * sinLng * sinLng;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function computeStraightRouteMeters(
  coords: Coordinate2D[],
  route: number[],
  closed: boolean,
): number | null {
  if (coords.length < 2 || route.length === 0) return null;
  const map = new Map<number, Coordinate2D>();
  for (const pt of coords) {
    map.set(pt.id, pt);
  }
  const depot = map.get(0) ?? coords[0];
  if (!depot) return null;

  let total = 0;
  let prev = depot;
  for (const id of route) {
    if (id === 0) continue;
    const pt = map.get(id);
    if (!pt) continue;
    total += haversineMeters(prev, pt);
    prev = pt;
  }
  if (closed) {
    total += haversineMeters(prev, depot);
  }
  return total;
}

export function AppShell({
  onSelectPreset,
  onSelectGeoPreset,
  onLoadAndSolve,
  onSolve,
  onCancel,
}: AppShellProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const activeNav = useWorkbenchStore((s) => s.activeNav);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const leftTab = useWorkbenchStore((s) => s.leftTab);
  const onboardingBanner = useWorkbenchStore((s) => s.onboardingBanner);
  const toastMessage = useWorkbenchStore((s) => s.toastMessage);
  const instance = useWorkbenchStore((s) => s.instance);
  const hasValidationErrors = useWorkbenchStore((s) => s.hasValidationErrors);
  const config = useWorkbenchStore((s) => s.config);
  const lastAppliedConfig = useWorkbenchStore((s) => s.lastAppliedConfig);
  const activeRunConfig = useWorkbenchStore((s) => s.activeRunConfig);
  const serverLimits = useWorkbenchStore((s) => s.serverLimits);
  const configFieldErrors = useWorkbenchStore((s) => s.configFieldErrors);
  const focusRequestNonce = useWorkbenchStore((s) => s.focusRequestNonce);
  const status = useWorkbenchStore((s) => s.status);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const showEdgeDiff = useWorkbenchStore((s) => s.showEdgeDiff);
  const geoRouteGeometry = useWorkbenchStore((s) => s.geoRouteGeometry);
  const connectionState = useWorkbenchStore((s) => s.connectionState);
  const lastError = useWorkbenchStore((s) => s.lastError);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const setTheme = useWorkbenchStore((s) => s.setTheme);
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
  const requestFocusConfigParam = useWorkbenchStore((s) => s.requestFocusConfigParam);
  const clearToEmptyCanvas = useWorkbenchStore((s) => s.clearToEmptyCanvas);
  const createBlankGeoCanvas = useWorkbenchStore((s) => s.createBlankGeoCanvas);
  const canUndo = useWorkbenchStore((s) => s.instanceHistoryPast.length > 0);
  const canRedo = useWorkbenchStore((s) => s.instanceHistoryFuture.length > 0);
  const undoInstance = useWorkbenchStore((s) => s.undoInstance);
  const redoInstance = useWorkbenchStore((s) => s.redoInstance);
  const pinnedBaseline = useWorkbenchStore((s) => s.pinnedBaseline);
  const pinCurrentSolution = useWorkbenchStore((s) => s.pinCurrentSolution);
  const clearPinnedBaseline = useWorkbenchStore((s) => s.clearPinnedBaseline);
  const markInstanceSaved = useWorkbenchStore((s) => s.markInstanceSaved);
  const activeJobId = useWorkbenchStore((s) => s.activeJobId);

  const [workspaceSidebarExpanded, setWorkspaceSidebarExpanded] = useState(false);
  const [otherSidebarCollapsed, setOtherSidebarCollapsed] = useState(false);
  const [infeasibleDismissed, setInfeasibleDismissed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [panelWidths, setPanelWidths] = useState<Record<LeftTabMode, number>>(DEFAULT_PANEL_WIDTHS);
  const [isResizingPanel, setIsResizingPanel] = useState(false);
  const resizeStartRef = useRef<{ startX: number; startWidth: number; tab: LeftTabMode } | null>(
    null,
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [ganttFilterRequest, setGanttFilterRequest] = useState<GanttFilterRequest | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [raceModalOpen, setRaceModalOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [printSheetOpen, setPrintSheetOpen] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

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
  const prefs = usePreferencesStore((s) => s.prefs);
  const loadLocalPrefs = usePreferencesStore((s) => s.loadLocal);
  const hydratePrefsFromServer = usePreferencesStore((s) => s.hydrateFromServer);
  const updatePrefs = usePreferencesStore((s) => s.updatePrefs);
  const prevSolveStatusRef = useRef<WorkbenchStatus>(status);

  useEffect(() => {
    loadLocalPrefs();
  }, [loadLocalPrefs]);

  useEffect(() => {
    if (authenticated) {
      void hydratePrefsFromServer();
    }
  }, [authenticated, hydratePrefsFromServer]);

  useEffect(() => {
    document.documentElement.dataset.density = prefs.density;
    document.documentElement.dataset.reducedMotion = String(prefs.reducedMotion);
  }, [prefs.density, prefs.reducedMotion]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (prefs.themeMode !== "system") {
      setTheme(prefs.themeMode);
      document.documentElement.dataset.theme = prefs.themeMode;
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const applySystem = () => {
      const resolved: "light" | "dark" = mq.matches ? "dark" : "light";
      setTheme(resolved);
      document.documentElement.dataset.theme = resolved;
    };
    applySystem();
    mq.addEventListener("change", applySystem);
    return () => mq.removeEventListener("change", applySystem);
  }, [prefs.themeMode, setTheme]);

  useEffect(() => {
    if (!authLoaded) {
      void hydrateAuth();
    }
  }, [authLoaded, hydrateAuth]);

  useEffect(() => {
    const prev = prevSolveStatusRef.current;
    prevSolveStatusRef.current = status;
    if (status === "queued" || status === "running") {
      setInfeasibleDismissed(false);
    }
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

  const userInitials = authUser
    ? authUser.displayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
        .join("") || "U"
    : "U";

  const sidebarKey = authUser?.id
    ? `${WORKSPACE_SIDEBAR_KEY}:${authUser.id}`
    : WORKSPACE_SIDEBAR_KEY;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(sidebarKey);
      if (saved === "1") setWorkspaceSidebarExpanded(true);
      else if (saved === "0") setWorkspaceSidebarExpanded(false);
    } catch {
      // ignore
    }
  }, [sidebarKey]);

  const appliedConfigErrors = useMemo(
    () => validateSolverConfig(lastAppliedConfig),
    [lastAppliedConfig],
  );
  const firstConfigError = Object.values(appliedConfigErrors)[0] ?? null;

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
    if (!showEdgeDiff || !instance) return null;
    if (pinnedBaseline && activeSnapshot) {
      const diff = computeEdgeDiff(pinnedBaseline.route, activeSnapshot.route, instance.n);
      if (diff.addedSet.size > 0 || diff.removedPairs.length > 0) {
        return {
          added: diff.addedSet,
          removed: diff.removedPairs,
        };
      }
      return null;
    }
    if (snapshots.length < 2) return null;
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
  }, [showEdgeDiff, instance, snapshots, replayIndex, pinnedBaseline, activeSnapshot]);

  useEffect(() => {
    try {
      window.localStorage.removeItem("tsptw_ui_mode");

      const savedWidths = window.localStorage.getItem(PANEL_WIDTHS_STORAGE_KEY);
      if (savedWidths) {
        const parsed = JSON.parse(savedWidths) as Partial<Record<LeftTabMode, number>>;
        setPanelWidths({
          stops: clampPanelWidth(parsed.stops ?? DEFAULT_PANEL_WIDTHS.stops),
          config: clampPanelWidth(parsed.config ?? DEFAULT_PANEL_WIDTHS.config),
          import: clampPanelWidth(parsed.import ?? DEFAULT_PANEL_WIDTHS.import),
        });
      }

      const savedOnboarding = window.localStorage.getItem("tsptw_onboarding_dismissed");
      if (savedOnboarding === "1") {
        dismissOnboarding();
      }
    } catch {
      // ignore storage errors
    }
  }, [dismissOnboarding]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      if (window.innerWidth < 1280) {
        setOtherSidebarCollapsed(true);
      }
      if (window.innerWidth < 1024) {
        setInspectorOpen(false);
      }
    }
  }, []);

  // Panel drag resize handlers
  useEffect(() => {
    if (!isResizingPanel) return;

    const onPointerMove = (e: PointerEvent) => {
      const st = resizeStartRef.current;
      if (!st) return;
      const delta = st.startX - e.clientX;
      const nextWidth = clampPanelWidth(st.startWidth + delta);
      setPanelWidths((prev) => ({ ...prev, [st.tab]: nextWidth }));
    };

    const onPointerUp = () => {
      setIsResizingPanel(false);
      resizeStartRef.current = null;
      setPanelWidths((current) => {
        try {
          window.localStorage.setItem(PANEL_WIDTHS_STORAGE_KEY, JSON.stringify(current));
        } catch {
          // ignore
        }
        return current;
      });
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [isResizingPanel]);

  const toggleTheme = useCallback(() => {
    const next: "light" | "dark" = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    void updatePrefs({ themeMode: next }, authenticated);
    try {
      window.localStorage.setItem("tsptw-theme", next);
    } catch {
      // ignore storage quota errors
    }
  }, [theme, setTheme, updatePrefs, authenticated]);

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

      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) {
        if (isEditableTarget(e.target as HTMLElement | null)) return;
        e.preventDefault();
        if (e.shiftKey) {
          redoInstance();
        } else {
          undoInstance();
        }
        return;
      }

      if (e.key === "Escape") {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (generatorOpen) {
          setGeneratorOpen(false);
          return;
        }
        if (printSheetOpen) {
          setPrintSheetOpen(false);
          return;
        }
        if (tourOpen) {
          setTourOpen(false);
          return;
        }
        if (csvImportOpen) {
          setCsvImportOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (exportOpen) return;
        if (isSolving) {
          e.preventDefault();
          void onCancel();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target as HTMLElement | null)) return;

      if (e.key === "\\") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
        return;
      }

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
  }, [
    authModalOpen,
    canSolve,
    isSolving,
    exportOpen,
    shortcutsOpen,
    commandPaletteOpen,
    generatorOpen,
    printSheetOpen,
    tourOpen,
    csvImportOpen,
    undoInstance,
    redoInstance,
    onSolve,
    onCancel,
  ]);

  const latestTelemetry = telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;

  const travelCost = activeSnapshot?.travelCost ?? summary?.bestSolution?.travelCost ?? null;
  const completionTime =
    activeSnapshot?.completionTime ?? summary?.bestSolution?.completionTime ?? null;
  const waitingTime = activeSnapshot?.waitingTime ?? summary?.bestSolution?.waitingTime ?? null;
  const serviceTime = useMemo(
    () =>
      instance
        ? instance.customers.reduce((acc, c) => acc + (Number.isFinite(c.s) ? c.s : 0), 0)
        : null,
    [instance],
  );
  const feasibleFlag =
    activeSnapshot !== null
      ? activeSnapshot.feasible
      : summary !== null
        ? summary.feasible
        : null;
  const iterations = summary?.totalIters ?? latestTelemetry?.iter ?? activeSnapshot?.iter ?? null;
  const runtimeMs =
    summary?.totalMs ?? latestTelemetry?.elapsedMs ?? activeSnapshot?.elapsedMs ?? null;

  const objectiveUnit = getObjectiveUnit(instance?.coordinateSource);

  const ganttStops = useMemo(() => {
    if (!activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [activeSnapshot, instance]);

  const violatedStops = useMemo(
    () => ganttStops.filter((stop) => stop.severity === "violated"),
    [ganttStops],
  );
  const tightStops = useMemo(
    () => ganttStops.filter((stop) => stop.severity === "tight"),
    [ganttStops],
  );

  const violatedCount = violatedStops.length;
  const tightCount = tightStops.length;
  const hasViolation = status === "infeasible" || feasibleFlag === false || violatedCount > 0;

  const isGeoMode = instance?.coordinateSource === "geo";
  const hasProblem = Boolean(instance && instance.n > 0);
  const hasSolvedResult = Boolean(activeSnapshot || summary || snapshots.length > 0);

  const straightMeters = useMemo(() => {
    if (!isGeoMode || !instance || !activeSnapshot) return null;
    return computeStraightRouteMeters(
      instance.coords,
      activeSnapshot.route,
      instance.geoMeta?.routeMode === "closed",
    );
  }, [isGeoMode, instance, activeSnapshot]);

  const distanceMeters = useMemo(() => {
    if (!hasSolvedResult || !activeSnapshot || !isGeoMode) return null;
    if (
      geoRouteGeometry &&
      geoRouteGeometry.seq === activeSnapshot.seq &&
      geoRouteGeometry.distanceMeters > 0
    ) {
      return geoRouteGeometry.distanceMeters;
    }
    return straightMeters;
  }, [hasSolvedResult, activeSnapshot, isGeoMode, geoRouteGeometry, straightMeters]);

  const distanceSourceLabel = useMemo(() => {
    if (!hasSolvedResult || !activeSnapshot) {
      return isGeoMode ? "OSRM / straight-line" : "2D Euclidean";
    }
    if (isGeoMode) {
      if (
        geoRouteGeometry &&
        geoRouteGeometry.seq === activeSnapshot.seq &&
        geoRouteGeometry.provider === "osrm"
      ) {
        return "Real road (OSRM)";
      }
      return "Straight-line est.";
    }
    return "2D Euclidean";
  }, [hasSolvedResult, activeSnapshot, isGeoMode, geoRouteGeometry]);

  const handleIncreaseTimeLimit = useCallback(() => {
    const nextLimit = Math.min(
      serverLimits.maxTimeLimitSec,
      Number((lastAppliedConfig.timeLimitSec + 5).toFixed(1)),
    );
    updateConfig({ timeLimitSec: nextLimit }, { commitImmediately: true });
    void onSolve();
  }, [lastAppliedConfig.timeLimitSec, serverLimits.maxTimeLimitSec, updateConfig, onSolve]);

  const handleTryNewSeed = useCallback(() => {
    const nextSeed = (lastAppliedConfig.seed + 137) % 1000000;
    updateConfig({ seed: nextSeed }, { commitImmediately: true });
    void onSolve();
  }, [lastAppliedConfig.seed, updateConfig, onSolve]);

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

  const handleQuickSaveProject = useCallback(async () => {
    if (!instance) return;
    if (!authenticated) {
      openAuthModal("login");
      setToast({ kind: "info", text: "Sign in to save projects to your workspace." });
      return;
    }
    setIsSavingProject(true);
    try {
      await createProject({
        name: instance.label.slice(0, 100),
        description: null,
        coordinateSource: instance.coordinateSource,
        n: instance.n,
        tags: [],
        instanceJson: JSON.stringify(instance),
        configJson: JSON.stringify(config),
      });
      markInstanceSaved();
      setToast({
        kind: "info",
        text: `Saved "${instance.label}" to Projects.`,
        actionLabel: "View",
        onAction: () => setActiveNav("projects"),
      });
    } catch (err) {
      setToast({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to save project.",
      });
    } finally {
      setIsSavingProject(false);
    }
  }, [instance, authenticated, openAuthModal, config, markInstanceSaved, setToast, setActiveNav]);

  const handleQuickShare = useCallback(async () => {
    if (!activeJobId) {
      setExportOpen(true);
      return;
    }
    if (!authenticated) {
      openAuthModal("login");
      setToast({ kind: "info", text: "Sign in to create a shareable driver link." });
      return;
    }
    setIsSharing(true);
    try {
      const res = await createJobShare(activeJobId, {
        label: instance?.label ?? "Shared Route",
        ttlHours: 168,
      });
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${res.sharePath}`
          : res.sharePath;
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl).catch(() => undefined);
      }
      setToast({
        kind: "info",
        text: "Driver share link copied (valid 7 days).",
        actionLabel: "Open",
        onAction: () => {
          if (typeof window !== "undefined") {
            window.open(fullUrl, "_blank", "noopener,noreferrer");
          }
        },
      });
    } catch (err) {
      setToast({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not create share link.",
      });
    } finally {
      setIsSharing(false);
    }
  }, [activeJobId, authenticated, openAuthModal, instance?.label, setToast]);

  const handleTogglePinBaseline = useCallback(() => {
    if (!activeSnapshot) return;
    if (pinnedBaseline) {
      clearPinnedBaseline();
      setToast({ kind: "info", text: "Cleared pinned baseline." });
    } else {
      pinCurrentSolution();
      setToast({
        kind: "info",
        text: "Pinned current route as baseline for Before/After comparison.",
      });
    }
  }, [activeSnapshot, pinnedBaseline, clearPinnedBaseline, pinCurrentSolution, setToast]);

  const pinnedDeltaCost = useMemo(() => {
    if (!pinnedBaseline || !activeSnapshot) return null;
    return activeSnapshot.travelCost - pinnedBaseline.travelCost;
  }, [pinnedBaseline, activeSnapshot]);

  const effectiveSidebarCollapsed =
    activeNav === "studio" ? !workspaceSidebarExpanded : otherSidebarCollapsed;

  const toggleDesktopSidebar = useCallback(() => {
    if (activeNav === "studio") {
      setWorkspaceSidebarExpanded((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(sidebarKey, next ? "1" : "0");
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setOtherSidebarCollapsed((prev) => !prev);
    }
  }, [activeNav, sidebarKey]);

  const handleSidebarToggle = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setMobileNavOpen((v) => !v);
    } else {
      toggleDesktopSidebar();
    }
  }, [toggleDesktopSidebar]);

  const navItems = useMemo<readonly NavItemDescriptor[]>(
    () => [
      { id: "studio", label: getUiLabel(prefs.language, "studio") },
      { id: "projects", label: getUiLabel(prefs.language, "projects") },
      { id: "benchmarks", label: getUiLabel(prefs.language, "benchmarks") },
      { id: "history", label: getUiLabel(prefs.language, "history") },
      { id: "api", label: getUiLabel(prefs.language, "api") },
      { id: "pricing", label: getUiLabel(prefs.language, "pricing") },
      ...(authUser?.role === "admin"
        ? [{ id: "admin" as const, label: getUiLabel(prefs.language, "admin") }]
        : []),
    ],
    [prefs.language, authUser?.role],
  );

  const currentPageTitle = useMemo(() => {
    if (activeNav === "studio") return "Route Optimizer";
    if (activeNav === "projects") return getUiLabel(prefs.language, "projects");
    if (activeNav === "benchmarks") return getUiLabel(prefs.language, "benchmarks");
    if (activeNav === "history") return getUiLabel(prefs.language, "history");
    if (activeNav === "pricing") return getUiLabel(prefs.language, "pricing");
    if (activeNav === "account") return getUiLabel(prefs.language, "account");
    if (activeNav === "settings") return getUiLabel(prefs.language, "settingsTitle");
    if (activeNav === "admin") return getUiLabel(prefs.language, "admin");
    return getUiLabel(prefs.language, "api");
  }, [activeNav, prefs.language]);

  const activeBanner: "error" | "infeasible" | "toast" | "onboarding" | null = lastError
    ? "error"
    : status === "infeasible" && !infeasibleDismissed
      ? "infeasible"
      : toastMessage
        ? "toast"
        : onboardingBanner
          ? "onboarding"
          : null;

  const activePanelWidth = panelWidths[leftTab] ?? DEFAULT_PANEL_WIDTHS[leftTab];

  const renderFloatingBanner = () => {
    if (!activeBanner) return null;

    if (activeBanner === "error" && lastError) {
      return (
        <div
          role="alert"
          className="pointer-events-auto flex max-w-md items-center justify-between gap-2 rounded-xl border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)] shadow-[var(--shadow-float)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />
            <span className="font-mono-tabular shrink-0 font-semibold">{lastError.code}:</span>
            <span className="truncate">{lastError.message}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setLastError(null);
                void onSolve();
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
            >
              <RefreshCw strokeWidth={1.5} className="h-3 w-3" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => setLastError(null)}
              aria-label="Dismiss error"
              className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-subtle)]"
            >
              <X strokeWidth={1.5} className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      );
    }

    if (activeBanner === "infeasible") {
      return (
        <div
          role="alert"
          className="pointer-events-auto flex max-w-lg flex-wrap items-center gap-2 rounded-xl border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)] shadow-[var(--shadow-float)]"
        >
          <span className="font-semibold">Infeasible ({config.timeLimitSec}s):</span>
          <button
            type="button"
            onClick={handleIncreaseTimeLimit}
            className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
          >
            +5s
          </button>
          <button
            type="button"
            onClick={handleTryNewSeed}
            className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
          >
            New Seed
          </button>
          <button
            type="button"
            onClick={handleInspectViolatedStops}
            className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--danger-soft-text)] hover:bg-[var(--bg-subtle)]"
          >
            Schedule
          </button>
          <button
            type="button"
            onClick={() => setInfeasibleDismissed(true)}
            aria-label="Dismiss infeasible alert"
            className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-subtle)]"
          >
            <X strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    }

    if (activeBanner === "toast" && toastMessage) {
      return (
        <div
          role="status"
          data-testid="floating-toast"
          className={`pointer-events-auto flex max-w-md items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-[12px] leading-[1.4] shadow-[var(--shadow-float)] ${
            toastMessage.kind === "amber"
              ? "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
              : toastMessage.kind === "error"
                ? "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                : "bg-[var(--bg-surface)] text-[var(--text-primary)]"
          }`}
        >
          <span className="truncate font-medium">{toastMessage.text}</span>
          {toastMessage.actionLabel && toastMessage.onAction && (
            <button
              type="button"
              data-button-level="link"
              onClick={toastMessage.onAction}
              className="shrink-0 cursor-pointer font-semibold text-[var(--accent-soft-text)] hover:underline"
            >
              {toastMessage.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="cursor-pointer rounded p-0.5 text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)]"
          >
            <X strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    }

    if (activeBanner === "onboarding" && onboardingBanner) {
      return (
        <div className="pointer-events-auto flex max-w-md items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-float)]">
          <div className="flex min-w-0 items-center gap-1.5">
            <Info strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate">{onboardingBanner}</span>
          </div>
          <button
            type="button"
            onClick={dismissOnboardingBanner}
            aria-label="Dismiss banner"
            className="cursor-pointer rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    }

    return null;
  };

  const inspectorTabItems = useMemo<ReadonlyArray<UnderlineTabItem<LeftTabMode>>>(
    () => [
      {
        id: "stops",
        label: getUiLabel(prefs.language, "stops"),
        icon: Table2,
        domId: "inspector-tab-stops",
        panelId: "inspector-panel-stops",
      },
      {
        id: "config",
        label: getUiLabel(prefs.language, "config"),
        icon: Sliders,
        domId: "inspector-tab-config",
        panelId: "inspector-panel-config",
      },
      {
        id: "import",
        label: getUiLabel(prefs.language, "import"),
        icon: Upload,
        domId: "inspector-tab-import",
        panelId: "inspector-panel-import",
      },
    ],
    [prefs.language],
  );

  const renderInspectorCard = () => (
    <div
      data-testid="instance-card"
      className="relative flex h-full w-full flex-col overflow-hidden max-lg:rounded-[12px] max-lg:border max-lg:border-[var(--border-subtle)] max-lg:bg-[var(--bg-surface)] max-lg:shadow-[var(--shadow-float)] lg:rounded-none lg:border-0 lg:border-l lg:border-[var(--border-subtle)] lg:bg-transparent"
    >
      {/* Left-edge Resize Handle (desktop >= 1024px) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize inspector panel"
        onPointerDown={(e) => {
          e.preventDefault();
          resizeStartRef.current = {
            startX: e.clientX,
            startWidth: activePanelWidth,
            tab: leftTab,
          };
          setIsResizingPanel(true);
        }}
        className="absolute inset-y-0 left-0 z-20 hidden w-1.5 cursor-col-resize transition-colors hover:bg-[var(--accent)]/25 lg:block"
      />

      {/* Shared Left-Aligned 40px Underline Tabs (#25) */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3">
        <UnderlineTabs
          items={inspectorTabItems}
          activeId={leftTab}
          onSelect={(tab) => setLeftTab(tab)}
          ariaLabel="Inspector tabs"
          heightClassName="h-full"
        />

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => undoInstance()}
            title={`${getUiLabel(prefs.language, "undo")} (Cmd/Ctrl+Z)`}
            aria-label="Undo edit"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 strokeWidth={1.75} className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!canRedo}
            onClick={() => redoInstance()}
            title={`${getUiLabel(prefs.language, "redo")} (Cmd/Ctrl+Shift+Z)`}
            aria-label="Redo edit"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 strokeWidth={1.75} className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setCsvImportOpen(true)}
            title={getUiLabel(prefs.language, "importCsv")}
            aria-label="Import CSV orders"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <FileSpreadsheet strokeWidth={1.75} className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            data-testid="open-race-modal-btn"
            disabled={!hasProblem || isSolving}
            onClick={() => setRaceModalOpen(true)}
            title={
              !hasProblem
                ? "Load a preset or add stops first"
                : isSolving
                  ? "Wait for current solve to finish"
                  : "Compare multiple solvers side by side"
            }
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trophy strokeWidth={1.75} className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" />
            <span>{getUiLabel(prefs.language, "race")}</span>
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            aria-label="Close inspector drawer"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] lg:hidden"
          >
            <X strokeWidth={1.5} className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        role="tabpanel"
        id={`inspector-panel-${leftTab}`}
        aria-labelledby={`inspector-tab-${leftTab}`}
        className="min-h-0 flex-1 overflow-hidden"
      >
        {leftTab === "stops" && <StopsTable externalSearchQuery={searchQuery} />}
        {leftTab === "config" && <SolverConfigPanel />}
        {leftTab === "import" && <ImportPanel />}
      </div>
    </div>
  );

  return (
    <div className="adflux-stage flex h-screen w-screen overflow-hidden p-[var(--shell-inset)] gap-[var(--shell-inset)] text-[var(--text-primary)]">
      {/* Single Primary Sidebar (>= 768px) — defaults to 56px collapsed on Workspace */}
      <div className="hidden h-full md:flex">
        <SideNav
          activeNav={activeNav}
          onSelectNav={setActiveNav}
          navItems={navItems}
          isSolving={isSolving}
          collapsed={effectiveSidebarCollapsed}
          onToggleCollapse={toggleDesktopSidebar}
          theme={theme}
          onToggleTheme={toggleTheme}
          onShowShortcuts={() => setShortcutsOpen(true)}
          authenticated={authenticated}
          authLoading={authLoading}
          authUser={authUser}
          authPlan={authPlan}
          authUsage={authUsage}
          userInitials={userInitials}
          onOpenAuthModal={(mode) => openAuthModal(mode)}
          onLogout={() => void logout()}
        />
      </div>

      {/* Mobile Drawer (< 768px) */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <div className="adflux-stage relative z-10 h-full shadow-[var(--shadow-float)]">
            <SideNav
              activeNav={activeNav}
              onSelectNav={(nav) => {
                setActiveNav(nav);
                setMobileNavOpen(false);
              }}
              navItems={navItems}
              isSolving={isSolving}
              collapsed={false}
              onToggleCollapse={() => setMobileNavOpen(false)}
              theme={theme}
              onToggleTheme={toggleTheme}
              onShowShortcuts={() => {
                setMobileNavOpen(false);
                setShortcutsOpen(true);
              }}
              authenticated={authenticated}
              authLoading={authLoading}
              authUser={authUser}
              authPlan={authPlan}
              authUsage={authUsage}
              userInitials={userInitials}
              onOpenAuthModal={(mode) => {
                setMobileNavOpen(false);
                openAuthModal(mode);
              }}
              onLogout={() => {
                setMobileNavOpen(false);
                void logout();
              }}
            />
          </div>
        </div>
      )}

      {/* Opaque White Content Panel */}
      <div
        data-testid="content-panel"
        className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)] md:rounded-[12px] md:ring-1 md:ring-[var(--border-subtle)]"
      >
        <TopBar
          activeNav={activeNav}
          pageTitle={currentPageTitle}
          isSolving={isSolving}
          canSolve={canSolve}
          hasActiveSnapshot={Boolean(activeSnapshot)}
          connectionState={connectionState}
          solver={config.solver}
          onSolverChange={(solver) => updateConfig({ solver }, { commitImmediately: true })}
          firstConfigError={firstConfigError}
          hasValidationErrors={hasValidationErrors}
          stopCount={instance?.n ?? 0}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          showSearchInput={leftTab === "stops" && inspectorOpen}
          onActivateSearch={() => {
            setInspectorOpen(true);
            setLeftTab("stops");
            window.setTimeout(() => {
              const inputs = Array.from(
                document.querySelectorAll<HTMLInputElement>("[data-shortcut-search='true']"),
              );
              const firstVisible = inputs.find((el) => el.offsetParent !== null);
              firstVisible?.focus();
            }, 40);
          }}
          onToggleSidebar={handleSidebarToggle}
          onSelectPreset={handleSelectScenario}
          onSelectGeoPreset={onSelectGeoPreset}
          onCreateCustom2D={handleCreateCustom}
          onCreateCustomGeo={handleCreateCustomGeo}
          onOpenGenerator={() => setGeneratorOpen(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onQuickSaveProject={() => void handleQuickSaveProject()}
          isSavingProject={isSavingProject}
          hasInstance={Boolean(instance)}
          isDirty={Boolean(instance?.dirty)}
          onOpenExport={() => setExportOpen(true)}
          onSolve={onSolve}
          onCancel={onCancel}
        />

        {/* Non-studio pages keep top banner row when active; Workspace overlays toasts over the map */}
        {activeNav !== "studio" && activeBanner && (
          <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <PageContainer className="py-1.5">{renderFloatingBanner()}</PageContainer>
          </div>
        )}

        {/* Main Content Body (100% opaque white) */}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
          {activeNav === "studio" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
              <TabRow
                workspaceTab={workspaceTab}
                onSelectTab={setWorkspaceTab}
                hasSolvedResult={hasSolvedResult}
                isSolving={isSolving}
                hasTelemetry={telemetry.length > 0}
                hasViolation={hasViolation}
                hasProblem={hasProblem}
                ignoreTimeWindows={config.ignoreTimeWindows}
                timeLimitSec={lastAppliedConfig.timeLimitSec}
                maxTimeLimitSec={serverLimits.maxTimeLimitSec}
                onTimeLimitChange={(sec) =>
                  updateConfig({ timeLimitSec: sec }, { commitImmediately: true })
                }
                onOpenConfigParam={(paramKey) => {
                  setInspectorOpen(true);
                  requestFocusConfigParam(paramKey);
                }}
                inspectorOpen={inspectorOpen}
                onToggleInspector={() => setInspectorOpen((v) => !v)}
                isHistoricalSnapshot={isHistoricalSnapshot}
                snapshotSeq={activeSnapshot?.seq}
                snapshotCount={snapshots.length}
                onReturnToLiveOrBest={() =>
                  setReplayIndex(isSolving ? -1 : snapshots.length - 1)
                }
                isPinned={Boolean(pinnedBaseline)}
                pinnedDeltaCost={pinnedDeltaCost}
                onTogglePinBaseline={handleTogglePinBaseline}
                canShare={Boolean(activeJobId)}
                isSharing={isSharing}
                onQuickShare={() => void handleQuickShare()}
                statPillProps={{
                  isSolving,
                  hasSolvedResult,
                  status,
                  errorMessage: lastError?.message ?? null,
                  solverName: formatSolverLabel((activeRunConfig ?? lastAppliedConfig).solver),
                  travelCost,
                  waitingTime,
                  serviceTime,
                  completionTime,
                  objectiveUnit,
                  distanceMeters,
                  isGeoMode,
                  distanceSourceLabel,
                  feasibleFlag,
                  violatedCount,
                  tightCount,
                  stopCount: instance?.n ?? 0,
                  runtimeMs,
                  iterations,
                  onRetry: () => {
                    setLastError(null);
                    void onSolve();
                  },
                  onJumpToViolated: handleJumpToFirstViolated,
                }}
              />

              <PageContainer
                style={{ "--panel-w": `${activePanelWidth}px` } as React.CSSProperties}
                className={
                  workspaceTab === "map"
                    ? `relative grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden py-2 ${
                        inspectorOpen
                          ? "lg:grid-cols-[minmax(0,1fr)_var(--panel-w)] lg:items-stretch"
                          : ""
                      }`
                    : "hidden"
                }
              >
                <MapCard
                  isGeoMode={isGeoMode}
                  isSolving={isSolving}
                  edgeOverlay={edgeOverlay}
                  fitTrigger={fitTrigger}
                  bannerOverlay={renderFloatingBanner()}
                />

                {inspectorOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[1px] lg:hidden"
                      onClick={() => setInspectorOpen(false)}
                      aria-hidden="true"
                    />
                    <aside
                      aria-label="Instance and solver inspector"
                      data-testid="instance-panel"
                      className={`fixed inset-x-2.5 bottom-2.5 z-40 flex h-[62vh] flex-col min-h-0 lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-full ${
                        isResizingPanel ? "" : "transition-all duration-150"
                      }`}
                    >
                      {renderInspectorCard()}
                    </aside>
                  </>
                )}
              </PageContainer>

              {workspaceTab === "schedule" && (
                <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)] py-3">
                  <PageContainer className="h-full">
                    <div className="h-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]">
                      <TimeWindowGantt filterRequest={ganttFilterRequest} />
                    </div>
                  </PageContainer>
                </div>
              )}

              {workspaceTab === "analytics" && (
                <div
                  data-analytics-scroller
                  className="h-full min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] py-3 pb-8"
                >
                  <PageContainer>
                    <AnalyticsView />
                  </PageContainer>
                </div>
              )}

              <SolverStatusBar
                status={status}
                hasSolvedResult={hasSolvedResult}
                feasibleFlag={feasibleFlag}
                violatedCount={violatedCount}
                tightCount={tightCount}
                travelCost={travelCost}
                completionTime={completionTime}
                distanceMeters={distanceMeters}
                isGeoMode={isGeoMode}
                objectiveUnit={objectiveUnit}
                runtimeMs={runtimeMs}
                iterations={iterations}
                appliedConfig={lastAppliedConfig}
                activeRunConfig={activeRunConfig}
              />
            </div>
          )}

          {activeNav === "projects" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <ProjectsView />
            </div>
          )}

          {activeNav === "benchmarks" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <BenchmarksView
                onLoadPreset={handleSelectScenario}
                onLoadAndSolve={onLoadAndSolve}
                onCreateCustom={handleCreateCustom}
              />
            </div>
          )}

          {activeNav === "history" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <RunHistoryPanel
                fullPage
                onOpenedInStudio={() => setActiveNav("studio")}
              />
            </div>
          )}

          {activeNav === "api" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <DeveloperApiView />
            </div>
          )}

          {activeNav === "pricing" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <PricingView />
            </div>
          )}

          {activeNav === "account" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <AccountSettingsView />
            </div>
          )}

          {activeNav === "settings" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <SettingsView />
            </div>
          )}

          {activeNav === "admin" && (
            <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
              <AdminDashboardView />
            </div>
          )}
        </main>
      </div>

      {/* Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-float)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
                  <Keyboard strokeWidth={1.5} className="h-4 w-4" />
                </span>
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Keyboard Shortcuts
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts"
                className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X strokeWidth={1.5} className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-3 space-y-2.5 text-xs">
              {[
                { key: "⌘ / Ctrl + Enter", desc: "Run solver on current stops" },
                { key: "Esc", desc: "Cancel running solve / close dialog" },
                { key: "\\", desc: "Show or hide right panel" },
                { key: "F", desc: "Fit route to viewport" },
                { key: "E", desc: "Open export & PDF report drawer" },
                { key: "/", desc: "Focus stop search" },
                { key: "Space / ← / →", desc: "Play, pause & step replay" },
                { key: "⌘ / Ctrl + K", desc: "Open Command Palette" },
                { key: "⌘ / Ctrl + Z", desc: "Undo last stop edit" },
                { key: "⌘ / Ctrl + ⇧ + Z", desc: "Redo stop edit" },
                { key: "D", desc: "Toggle Edge Diff overlay" },
              ].map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-secondary)]">{item.desc}</dt>
                  <dd className="font-mono-tabular shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                    {item.key}
                  </dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={() => {
                setShortcutsOpen(false);
                setTourOpen(true);
              }}
              className="mt-4 inline-flex h-8 w-full cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              Launch Quick Guide Tour
            </button>
          </div>
        </div>
      )}

      <ExportDrawer
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onOpenPrintSheet={() => {
          setExportOpen(false);
          setPrintSheetOpen(true);
        }}
      />
      <MultiSolverRaceModal open={raceModalOpen} onClose={() => setRaceModalOpen(false)} />
      <CsvImportModal open={csvImportOpen} onClose={() => setCsvImportOpen(false)} />
      <QuickGeneratorModal open={generatorOpen} onClose={() => setGeneratorOpen(false)} />
      <PrintDispatchSheet open={printSheetOpen} onClose={() => setPrintSheetOpen(false)} />
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onRunSolver={() => void onSolve()}
        onOpenExport={() => setExportOpen(true)}
        onOpenRace={() => setRaceModalOpen(true)}
        onOpenCsvImport={() => setCsvImportOpen(true)}
        onOpenGenerator={() => setGeneratorOpen(true)}
        onOpenPrintSheet={() => setPrintSheetOpen(true)}
        onQuickSaveProject={() => void handleQuickSaveProject()}
        onTogglePinBaseline={handleTogglePinBaseline}
        onOpenTour={() => setTourOpen(true)}
        onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
      />
      <GuidedTourModal open={tourOpen} onClose={() => setTourOpen(false)} />
      <AuthModal />
    </div>
  );
}
