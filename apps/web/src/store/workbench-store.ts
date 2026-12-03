import { create } from "zustand";
import {
  SolverConfigSchema,
  type BestSolutionEvent,
  type Coordinate2D,
  type CoordinateSource,
  type CustomerWindow,
  type InitEvent,
  type JobStatus,
  type PresetCatalogResponse,
  type SolverConfig,
  type SummaryEvent,
  type TelemetryEvent,
} from "@tsptw/shared";
import type { ApiError } from "../lib/api-client";

export type ConnectionState = "disconnected" | "connected" | "reconnecting";
export type WorkbenchStatus = "idle" | JobStatus;
export type CenterViewMode = "canvas" | "gantt" | "split";
export type LeftTabMode = "stops" | "import" | "config";
export type RightTabMode = "convergence" | "ops" | "runs";
export type WorkspaceTab = "map" | "schedule" | "analytics";
export type StopsFilterMode = "all" | "tight" | "violated";
export type UiMode = "simple" | "advanced";
export type AppNavView = "studio" | "schedule" | "analytics" | "benchmarks" | "history" | "api";

export interface LoadedInstance {
  label: string;
  n: number;
  customers: CustomerWindow[];
  coords: Coordinate2D[];
  coordinateSource: CoordinateSource;
  presetRef?: { suite: string; name: string };
  bks?: number | null;
  isAsymmetric?: boolean;
  rawInp?: string;
  dirty?: boolean;
}

export interface StreamBatchPayload {
  init?: InitEvent | null;
  snapshots?: BestSolutionEvent[];
  telemetry?: TelemetryEvent[];
  summary?: SummaryEvent | null;
  terminalStatus?: WorkbenchStatus;
  errorMessage?: string;
}

export interface WorkbenchState {
  theme: "dark" | "light";
  uiMode: UiMode;
  activeNav: AppNavView;
  workspaceTab: WorkspaceTab;
  stopsFilter: StopsFilterMode;
  leftTab: LeftTabMode;
  onboardingDismissed: boolean;
  centerView: CenterViewMode;
  rightTab: RightTabMode;
  presetCatalog: PresetCatalogResponse | null;
  onboardingBanner: string | null;
  toastMessage: { kind: "info" | "amber" | "error"; text: string } | null;

  instance: LoadedInstance | null;
  hasValidationErrors: boolean;
  config: SolverConfig;

  activeJobId: string | null;
  status: WorkbenchStatus;
  initEvent: InitEvent | null;
  snapshots: BestSolutionEvent[];
  telemetry: TelemetryEvent[];
  summary: SummaryEvent | null;
  replayIndex: number;
  showEdgeDiff: boolean;

  hoveredCustomerId: number | null;
  selectedCustomerId: number | null;
  centerRequestCounter: number;

  connectionState: ConnectionState;
  lastError: { code: string; message: string; status?: number } | null;

  setTheme: (theme: "dark" | "light") => void;
  setUiMode: (mode: UiMode) => void;
  setActiveNav: (nav: AppNavView) => void;
  setWorkspaceTab: (tab: WorkspaceTab) => void;
  setStopsFilter: (filter: StopsFilterMode) => void;
  setLeftTab: (tab: LeftTabMode) => void;
  dismissOnboarding: () => void;
  setCenterView: (view: CenterViewMode) => void;
  setRightTab: (tab: RightTabMode) => void;
  setPresetCatalog: (catalog: PresetCatalogResponse) => void;
  dismissOnboardingBanner: () => void;
  setToast: (toast: WorkbenchState["toastMessage"]) => void;

  setInstance: (instance: LoadedInstance | null, onboardingBanner?: string | null) => void;
  updateCustomerWindow: (id: number, patch: Partial<Pick<CustomerWindow, "e" | "l" | "s">>) => void;
  updateNodeCoord: (id: number, x: number, y: number) => void;
  addExplicitNode: (x: number, y: number) => void;
  deleteCustomer: (id: number) => void;
  clearToEmptyCanvas: () => void;
  setHasValidationErrors: (hasErrors: boolean) => void;

  updateConfig: (patch: Partial<SolverConfig>) => void;
  resetConfig: () => void;

  startJobSession: (params: {
    jobId: string;
    status: WorkbenchStatus;
    coords?: Coordinate2D[];
    coordinateSource?: CoordinateSource;
  }) => void;
  applyStreamBatch: (batch: StreamBatchPayload) => void;
  setConnectionState: (state: ConnectionState) => void;
  setLastError: (err: ApiError | { code: string; message: string; status?: number } | null) => void;
  setStatus: (status: WorkbenchStatus) => void;

  setReplayIndex: (idx: number) => void;
  setShowEdgeDiff: (show: boolean) => void;
  setHoveredCustomerId: (id: number | null) => void;
  setSelectedCustomerId: (id: number | null, requestCenter?: boolean) => void;
}

export const DEFAULT_SOLVER_CONFIG: SolverConfig = SolverConfigSchema.parse({});

function computeValidationErrorFlag(customers: CustomerWindow[]): boolean {
  for (const c of customers) {
    if (
      !Number.isFinite(c.e) ||
      !Number.isFinite(c.l) ||
      !Number.isFinite(c.s) ||
      c.e < 0 ||
      c.s < 0 ||
      c.e + c.s > c.l
    ) {
      return true;
    }
  }
  return false;
}

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  theme: "light",
  uiMode: "simple",
  activeNav: "studio",
  workspaceTab: "map",
  stopsFilter: "all",
  leftTab: "stops",
  onboardingDismissed: false,
  centerView: "split",
  rightTab: "convergence",
  presetCatalog: null,
  onboardingBanner: null,
  toastMessage: null,

  instance: null,
  hasValidationErrors: false,
  config: DEFAULT_SOLVER_CONFIG,

  activeJobId: null,
  status: "idle",
  initEvent: null,
  snapshots: [],
  telemetry: [],
  summary: null,
  replayIndex: -1,
  showEdgeDiff: true,

  hoveredCustomerId: null,
  selectedCustomerId: null,
  centerRequestCounter: 0,

  connectionState: "disconnected",
  lastError: null,

  setTheme: (theme) => set({ theme }),
  setUiMode: (uiMode) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("tsptw_ui_mode", uiMode);
      } catch {}
    }
    set({ uiMode });
  },
  setActiveNav: (activeNav) =>
    set(() => {
      if (activeNav === "schedule") {
        return { activeNav: "studio", workspaceTab: "schedule" };
      }
      if (activeNav === "analytics") {
        return { activeNav: "studio", workspaceTab: "analytics" };
      }
      return { activeNav };
    }),
  setWorkspaceTab: (workspaceTab) => set({ activeNav: "studio", workspaceTab }),
  setStopsFilter: (stopsFilter) => set({ stopsFilter }),
  setLeftTab: (leftTab) => set({ leftTab }),
  dismissOnboarding: () => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("tsptw_onboarding_dismissed", "1");
      } catch {}
    }
    set({ onboardingDismissed: true });
  },
  setCenterView: (centerView) => set({ centerView }),
  setRightTab: (rightTab) => set({ rightTab }),
  setPresetCatalog: (presetCatalog) => set({ presetCatalog }),
  dismissOnboardingBanner: () => set({ onboardingBanner: null }),
  setToast: (toastMessage) => set({ toastMessage }),

  setInstance: (instance, onboardingBanner) =>
    set((state) => ({
      instance,
      workspaceTab: "map",
      hasValidationErrors: instance ? computeValidationErrorFlag(instance.customers) : false,
      activeJobId: null,
      status: "idle",
      initEvent: null,
      snapshots: [],
      telemetry: [],
      summary: null,
      replayIndex: -1,
      hoveredCustomerId: null,
      selectedCustomerId: null,
      lastError: null,
      onboardingBanner: onboardingBanner !== undefined ? onboardingBanner : state.onboardingBanner,
    })),

  updateCustomerWindow: (id, patch) =>
    set((state) => {
      if (!state.instance) return state;
      const customers = state.instance.customers.map((c) =>
        c.id === id ? { ...c, ...patch } : c,
      );
      return {
        instance: {
          ...state.instance,
          customers,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
        },
        hasValidationErrors: computeValidationErrorFlag(customers),
      };
    }),

  updateNodeCoord: (id, x, y) =>
    set((state) => {
      if (!state.instance || state.instance.coordinateSource !== "explicit") return state;
      const coords = state.instance.coords.map((pt) =>
        pt.id === id ? { ...pt, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 } : pt,
      );
      return {
        instance: {
          ...state.instance,
          coords,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
        },
      };
    }),

  addExplicitNode: (x, y) =>
    set((state) => {
      const rx = Math.round(x);
      const ry = Math.round(y);
      if (!state.instance) {
        return {
          instance: {
            label: "custom_canvas",
            n: 0,
            customers: [],
            coords: [{ id: 0, x: rx, y: ry }],
            coordinateSource: "explicit",
            dirty: true,
          },
          hasValidationErrors: false,
          onboardingBanner: null,
        };
      }
      if (state.instance.coordinateSource !== "explicit" || state.instance.n >= 1000) {
        return state;
      }
      const nextId = state.instance.n + 1;
      const depot = state.instance.coords[0] ?? { id: 0, x: 500, y: 500 };
      const dist = Math.round(Math.hypot(rx - depot.x, ry - depot.y));
      const newCustomer: CustomerWindow = {
        id: nextId,
        e: Math.max(0, dist),
        l: Math.max(dist + 300, 1000),
        s: 10,
      };
      const customers = [...state.instance.customers, newCustomer];
      const coords = [...state.instance.coords, { id: nextId, x: rx, y: ry }];
      return {
        instance: {
          ...state.instance,
          n: nextId,
          customers,
          coords,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
        },
        hasValidationErrors: computeValidationErrorFlag(customers),
      };
    }),

  deleteCustomer: (id) =>
    set((state) => {
      if (!state.instance || id <= 0) return state;
      const remainingCustomers = state.instance.customers
        .filter((c) => c.id !== id)
        .map((c, idx) => ({ ...c, id: idx + 1 }));
      const depotCoord = state.instance.coords.find((pt) => pt.id === 0) ?? { id: 0, x: 500, y: 500 };
      const remainingCoords: Coordinate2D[] = [
        depotCoord,
        ...state.instance.coords
          .filter((pt) => pt.id > 0 && pt.id !== id)
          .map((pt, idx) => ({ ...pt, id: idx + 1 })),
      ];
      return {
        instance: {
          ...state.instance,
          n: remainingCustomers.length,
          customers: remainingCustomers,
          coords: remainingCoords,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
        },
        hasValidationErrors: computeValidationErrorFlag(remainingCustomers),
        selectedCustomerId: state.selectedCustomerId === id ? null : state.selectedCustomerId,
      };
    }),

  clearToEmptyCanvas: () =>
    set({
      instance: null,
      hasValidationErrors: false,
      activeJobId: null,
      status: "idle",
      initEvent: null,
      snapshots: [],
      telemetry: [],
      summary: null,
      replayIndex: -1,
      hoveredCustomerId: null,
      selectedCustomerId: null,
      lastError: null,
      onboardingBanner: null,
    }),

  setHasValidationErrors: (hasValidationErrors) => set({ hasValidationErrors }),

  updateConfig: (patch) =>
    set((state) => ({
      config: { ...state.config, ...patch },
    })),

  resetConfig: () => set({ config: DEFAULT_SOLVER_CONFIG }),

  startJobSession: ({ jobId, status, coords, coordinateSource }) =>
    set((state) => ({
      activeJobId: jobId,
      status,
      initEvent: null,
      snapshots: [],
      telemetry: [],
      summary: null,
      replayIndex: -1,
      lastError: null,
      instance:
        state.instance && coords
          ? {
              ...state.instance,
              coords,
              coordinateSource: coordinateSource ?? state.instance.coordinateSource,
            }
          : state.instance,
    })),

  applyStreamBatch: (batch) =>
    set((state) => {
      let snapshots = state.snapshots;
      if (batch.snapshots && batch.snapshots.length > 0) {
        const existingSeqs = new Set(snapshots.map((s) => s.seq));
        const added = batch.snapshots.filter((s) => !existingSeqs.has(s.seq));
        if (added.length > 0) {
          snapshots = [...snapshots, ...added].sort((a, b) => a.seq - b.seq);
        }
      }

      let telemetry = state.telemetry;
      if (batch.telemetry && batch.telemetry.length > 0) {
        const combined = [...telemetry, ...batch.telemetry];
        telemetry = combined.length > 1000 ? combined.slice(-1000) : combined;
      }

      let nextStatus = state.status;
      if (batch.init && nextStatus === "queued") {
        nextStatus = "running";
      }
      if (batch.summary) {
        nextStatus =
          batch.summary.status === "cancelled"
            ? "cancelled"
            : batch.summary.feasible
              ? "completed"
              : "infeasible";
      }
      if (batch.terminalStatus) {
        nextStatus = batch.terminalStatus;
      }

      return {
        initEvent: batch.init ?? state.initEvent,
        snapshots,
        telemetry,
        summary: batch.summary ?? state.summary,
        status: nextStatus,
        lastError: batch.errorMessage
          ? { code: "SOLVER_ERROR", message: batch.errorMessage }
          : state.lastError,
      };
    }),

  setConnectionState: (connectionState) => set({ connectionState }),
  setLastError: (err) =>
    set({
      lastError: err
        ? {
            code: err.code,
            message: err.message,
            status: "status" in err ? err.status : undefined,
          }
        : null,
    }),
  setStatus: (status) => set({ status }),

  setReplayIndex: (replayIndex) => set({ replayIndex }),
  setShowEdgeDiff: (showEdgeDiff) => set({ showEdgeDiff }),
  setHoveredCustomerId: (hoveredCustomerId) => set({ hoveredCustomerId }),
  setSelectedCustomerId: (selectedCustomerId, requestCenter = false) =>
    set((state) => ({
      selectedCustomerId,
      centerRequestCounter: requestCenter
        ? state.centerRequestCounter + 1
        : state.centerRequestCounter,
    })),
}));

export function selectActiveSnapshot(state: WorkbenchState): BestSolutionEvent | null {
  if (state.snapshots.length === 0) return null;
  if (state.replayIndex < 0 || state.replayIndex >= state.snapshots.length) {
    return state.snapshots[state.snapshots.length - 1] ?? null;
  }
  return state.snapshots[state.replayIndex] ?? null;
}

if (typeof window !== "undefined") {
  (window as unknown as { __TSPTW_STORE__?: typeof useWorkbenchStore }).__TSPTW_STORE__ =
    useWorkbenchStore;
}
