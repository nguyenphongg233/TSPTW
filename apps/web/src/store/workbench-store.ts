import { create } from "zustand";
import {
  DEFAULT_CITY_CENTERS,
  NO_TIME_WINDOW_INF,
  SolverConfigSchema,
  type BestSolutionEvent,
  type Coordinate2D,
  type CoordinateSource,
  type CustomerWindow,
  type GeoPresetSummary,
  type GeoRouteResponse,
  type InitEvent,
  type JobStatus,
  type PresetCatalogResponse,
  type RoutingMeta,
  type ServerLimits,
  type SolverConfig,
  type SummaryEvent,
  type TelemetryEvent,
} from "@tsptw/shared";
import type { ApiError } from "../lib/api-client";
import { deriveGanttStops } from "../lib/gantt-schedule";

export type ConnectionState = "disconnected" | "connected" | "reconnecting";
export type WorkbenchStatus = "idle" | JobStatus;
export type CenterViewMode = "canvas" | "gantt" | "split";
export type LeftTabMode = "stops" | "import" | "config";
export type RightTabMode = "convergence" | "ops" | "runs";
export type WorkspaceTab = "map" | "schedule" | "analytics";
export type StopsFilterMode = "all" | "tight" | "violated";
export type AppNavView =
  | "studio"
  | "schedule"
  | "analytics"
  | "benchmarks"
  | "projects"
  | "history"
  | "api"
  | "pricing"
  | "account"
  | "settings"
  | "admin";

export interface GeoInstanceMeta {
  startTimeSec: number;
  distanceMetric: "osrm" | "haversine";
  speedKmh: number;
  circuity: number;
  routeMode: "open" | "closed";
  city?: string;
  center?: [number, number];
  zoom?: number;
  stopNames?: Record<number, string>;
}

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
  geoMeta?: GeoInstanceMeta;
}

export interface ToastMessagePayload {
  kind: "info" | "amber" | "error";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface PinnedBaseline {
  label: string;
  solver: string;
  travelCost: number;
  makespan: number;
  totalWaiting: number;
  tightCount: number;
  violatedCount: number;
  feasible: boolean;
  route: number[];
  finishTime: number[];
  pinnedAt: number;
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
  activeNav: AppNavView;
  workspaceTab: WorkspaceTab;
  stopsFilter: StopsFilterMode;
  leftTab: LeftTabMode;
  onboardingDismissed: boolean;
  centerView: CenterViewMode;
  rightTab: RightTabMode;
  presetCatalog: PresetCatalogResponse | null;
  geoPresets: GeoPresetSummary[];
  onboardingBanner: string | null;
  toastMessage: ToastMessagePayload | null;

  instance: LoadedInstance | null;
  instanceHistoryPast: LoadedInstance[];
  instanceHistoryFuture: LoadedInstance[];
  pinnedBaseline: PinnedBaseline | null;
  savedCustomersBeforeRelax: CustomerWindow[] | null;
  hasValidationErrors: boolean;
  config: SolverConfig;
  lastAppliedConfig: SolverConfig;
  activeRunConfig: SolverConfig | null;
  activeRunGeoMeta: GeoInstanceMeta | null;
  serverLimits: ServerLimits;
  configFieldErrors: Record<string, string>;
  focusedConfigParam: string | null;
  focusRequestNonce: number;

  activeJobId: string | null;
  status: WorkbenchStatus;
  initEvent: InitEvent | null;
  snapshots: BestSolutionEvent[];
  telemetry: TelemetryEvent[];
  summary: SummaryEvent | null;
  replayIndex: number;
  showEdgeDiff: boolean;
  geoRouteGeometry: (GeoRouteResponse & { seq: number }) | null;
  routingMeta: RoutingMeta | null;

  hoveredCustomerId: number | null;
  selectedCustomerId: number | null;
  centerRequestCounter: number;

  connectionState: ConnectionState;
  lastError: { code: string; message: string; status?: number } | null;

  setTheme: (theme: "dark" | "light") => void;
  setActiveNav: (nav: AppNavView) => void;
  setWorkspaceTab: (tab: WorkspaceTab) => void;
  setStopsFilter: (filter: StopsFilterMode) => void;
  setLeftTab: (tab: LeftTabMode) => void;
  dismissOnboarding: () => void;
  setCenterView: (view: CenterViewMode) => void;
  setRightTab: (tab: RightTabMode) => void;
  setPresetCatalog: (catalog: PresetCatalogResponse) => void;
  setGeoPresets: (presets: GeoPresetSummary[]) => void;
  dismissOnboardingBanner: () => void;
  setToast: (toast: WorkbenchState["toastMessage"]) => void;

  setInstance: (instance: LoadedInstance | null, onboardingBanner?: string | null) => void;
  updateGeoMeta: (patch: Partial<GeoInstanceMeta>) => void;
  updateCustomerWindow: (id: number, patch: Partial<Pick<CustomerWindow, "e" | "l" | "s">>) => void;
  updateNodeCoord: (id: number, x: number, y: number) => void;
  addExplicitNode: (x: number, y: number) => void;
  addGeoNode: (lng: number, lat: number, name?: string) => void;
  createBlankGeoCanvas: (city?: "hanoi" | "hcmc") => void;
  deleteCustomer: (id: number) => void;
  bulkShiftWindows: (ids: number[] | null, delta: number) => void;
  bulkWidenWindows: (ids: number[] | null, expandAmount: number) => void;
  bulkSetServiceTime: (ids: number[] | null, serviceTime: number) => void;
  bulkDeleteCustomers: (ids: number[]) => void;
  markInstanceSaved: () => void;
  pinCurrentSolution: () => void;
  clearPinnedBaseline: () => void;
  undoInstance: () => void;
  redoInstance: () => void;
  clearToEmptyCanvas: () => void;
  setHasValidationErrors: (hasErrors: boolean) => void;

  updateConfig: (
    patch: Partial<SolverConfig>,
    options?: { commitImmediately?: boolean },
  ) => void;
  setServerLimits: (limits: ServerLimits) => void;
  applyConfigChanges: () => void;
  resetConfig: () => void;
  discardConfigChanges: () => void;
  setConfigFieldError: (key: string, error: string | null) => void;
  clearConfigFieldErrors: () => void;
  requestFocusConfigParam: (paramKey: string) => void;
  clearFocusedConfigParam: () => void;

  startJobSession: (params: {
    jobId: string;
    status: WorkbenchStatus;
    coords?: Coordinate2D[];
    coordinateSource?: CoordinateSource;
    routingMeta?: RoutingMeta | null;
  }) => void;
  setGeoRouteGeometry: (geom: (GeoRouteResponse & { seq: number }) | null) => void;
  applyStreamBatch: (batch: StreamBatchPayload) => void;
  setConnectionState: (state: ConnectionState) => void;
  setLastError: (err: ApiError | { code: string; message: string; status?: number } | null) => void;
  setStatus: (status: WorkbenchStatus) => void;

  setReplayIndex: (idx: number) => void;
  setShowEdgeDiff: (show: boolean) => void;
  setHoveredCustomerId: (id: number | null) => void;
  setSelectedCustomerId: (id: number | null, requestCenter?: boolean) => void;
}

export const DEFAULT_SERVER_LIMITS: ServerLimits = {
  maxConcurrentJobs: 1,
  maxQueueDepth: 8,
  maxN: 1000,
  maxTimeLimitSec: 60,
  solveRateLimitMax: 6,
  solveRateLimitWindowMs: 60_000,
};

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

function relaxCustomerWindows(customers: CustomerWindow[]): CustomerWindow[] {
  return customers.map((c) => ({ ...c, e: 0, s: 0, l: NO_TIME_WINDOW_INF }));
}

const MAX_INSTANCE_HISTORY = 30;

function pushHistory(
  past: LoadedInstance[],
  current: LoadedInstance | null,
): LoadedInstance[] {
  if (!current) return past;
  const next = [...past, current];
  return next.length > MAX_INSTANCE_HISTORY ? next.slice(next.length - MAX_INSTANCE_HISTORY) : next;
}

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  theme: "light",
  activeNav: "studio",
  workspaceTab: "map",
  stopsFilter: "all",
  leftTab: "stops",
  onboardingDismissed: false,
  centerView: "split",
  rightTab: "convergence",
  presetCatalog: null,
  geoPresets: [],
  onboardingBanner: null,
  toastMessage: null,

  instance: null,
  instanceHistoryPast: [],
  instanceHistoryFuture: [],
  pinnedBaseline: null,
  savedCustomersBeforeRelax: null,
  hasValidationErrors: false,
  config: DEFAULT_SOLVER_CONFIG,
  lastAppliedConfig: DEFAULT_SOLVER_CONFIG,
  activeRunConfig: null,
  activeRunGeoMeta: null,
  serverLimits: DEFAULT_SERVER_LIMITS,
  configFieldErrors: {},
  focusedConfigParam: null,
  focusRequestNonce: 0,

  activeJobId: null,
  status: "idle",
  initEvent: null,
  snapshots: [],
  telemetry: [],
  summary: null,
  replayIndex: -1,
  showEdgeDiff: true,
  geoRouteGeometry: null,
  routingMeta: null,

  hoveredCustomerId: null,
  selectedCustomerId: null,
  centerRequestCounter: 0,

  connectionState: "disconnected",
  lastError: null,

  setTheme: (theme) => set({ theme }),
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
  setGeoPresets: (geoPresets) => set({ geoPresets }),
  dismissOnboardingBanner: () => set({ onboardingBanner: null }),
  setToast: (toastMessage) => set({ toastMessage }),

  setInstance: (instance, onboardingBanner) =>
    set((state) => {
      const relaxTW = state.config.ignoreTimeWindows;
      const savedCustomersBeforeRelax =
        instance && relaxTW ? instance.customers : null;
      const nextInstance =
        instance && relaxTW
          ? { ...instance, customers: relaxCustomerWindows(instance.customers) }
          : instance;
      return {
        instance: nextInstance,
        instanceHistoryPast: [],
        instanceHistoryFuture: [],
        pinnedBaseline: null,
        savedCustomersBeforeRelax,
        workspaceTab: "map",
        hasValidationErrors: nextInstance
          ? computeValidationErrorFlag(nextInstance.customers)
          : false,
        activeJobId: null,
        status: "idle",
        activeRunConfig: null,
        activeRunGeoMeta: null,
        initEvent: null,
        snapshots: [],
        telemetry: [],
        summary: null,
        replayIndex: -1,
        hoveredCustomerId: null,
        selectedCustomerId: null,
        lastError: null,
        geoRouteGeometry: null,
        routingMeta: null,
        onboardingBanner: onboardingBanner !== undefined ? onboardingBanner : state.onboardingBanner,
      };
    }),

  updateGeoMeta: (patch) =>
    set((state) => {
      if (!state.instance || state.instance.coordinateSource !== "geo") return state;
      const base: GeoInstanceMeta = state.instance.geoMeta ?? {
        startTimeSec: 28800,
        distanceMetric: "osrm",
        speedKmh: 30,
        circuity: 1.3,
        routeMode: "closed",
      };
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
        instance: {
          ...state.instance,
          geoMeta: { ...base, ...patch },
          dirty: true,
        },
        geoRouteGeometry: null,
      };
    }),

  updateCustomerWindow: (id, patch) =>
    set((state) => {
      if (!state.instance) return state;
      const customers = state.instance.customers.map((c) =>
        c.id === id ? { ...c, ...patch } : c,
      );
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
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
      if (
        !state.instance ||
        (state.instance.coordinateSource !== "explicit" &&
          state.instance.coordinateSource !== "geo")
      ) {
        return state;
      }
      const precision = state.instance.coordinateSource === "geo" ? 100_000 : 100;
      const coords = state.instance.coords.map((pt) =>
        pt.id === id
          ? {
              ...pt,
              x: Math.round(x * precision) / precision,
              y: Math.round(y * precision) / precision,
            }
          : pt,
      );
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
        instance: {
          ...state.instance,
          coords,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
        },
        geoRouteGeometry: null,
      };
    }),

  addGeoNode: (lng, lat, name) =>
    set((state) => {
      const rx = Math.round(lng * 100_000) / 100_000;
      const ry = Math.round(lat * 100_000) / 100_000;
      if (!state.instance || state.instance.coordinateSource !== "geo") {
        return {
          instance: {
            label: "custom_geo_map",
            n: 0,
            customers: [],
            coords: [{ id: 0, x: rx, y: ry }],
            coordinateSource: "geo",
            dirty: true,
            geoMeta: {
              startTimeSec: 28800,
              distanceMetric: "osrm",
              speedKmh: 30,
              circuity: 1.3,
              routeMode: "closed",
              center: [rx, ry],
              zoom: 12.2,
              stopNames: { 0: name ?? "Depot #0" },
            },
          },
          hasValidationErrors: false,
          geoRouteGeometry: null,
          routingMeta: null,
        };
      }

      const prevMeta = state.instance.geoMeta ?? {
        startTimeSec: 28800,
        distanceMetric: "osrm" as const,
        speedKmh: 30,
        circuity: 1.3,
        routeMode: "closed" as const,
      };
      const hasDepot = state.instance.coords.some((pt) => pt.id === 0);
      if (!hasDepot) {
        const coords = [{ id: 0, x: rx, y: ry }, ...state.instance.coords];
        const stopNames = {
          ...(prevMeta.stopNames ?? {}),
          0: name ?? prevMeta.stopNames?.[0] ?? "Depot #0",
        };
        return {
          instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
          instanceHistoryFuture: [],
          instance: {
            ...state.instance,
            coords,
            presetRef: undefined,
            rawInp: undefined,
            dirty: true,
            geoMeta: {
              ...prevMeta,
              center: [rx, ry],
              stopNames,
            },
          },
          selectedCustomerId: 0,
          geoRouteGeometry: null,
        };
      }

      const hasTrailingSink =
        prevMeta.routeMode === "closed" &&
        state.instance.customers.length > 0 &&
        state.instance.customers[state.instance.customers.length - 1]?.s === 0 &&
        !prevMeta.stopNames?.[state.instance.customers[state.instance.customers.length - 1]!.id];

      const realCustomers = hasTrailingSink
        ? state.instance.customers.slice(0, -1)
        : state.instance.customers;
      const realIds = new Set([0, ...realCustomers.map((c) => c.id)]);
      const realCoords = state.instance.coords.filter((pt) => realIds.has(pt.id));

      if (realCustomers.length >= 999) return state;
      const nextId = realCustomers.length + 1;
      const newCustomer: CustomerWindow = state.config.ignoreTimeWindows
        ? { id: nextId, e: 0, l: NO_TIME_WINDOW_INF, s: 0 }
        : { id: nextId, e: 0, l: 32400, s: 300 };
      const customers = [...realCustomers, newCustomer];
      const coords = [...realCoords, { id: nextId, x: rx, y: ry }];
      const stopNames = {
        ...(prevMeta.stopNames ?? {}),
        [nextId]: name ?? `Stop #${nextId}`,
      };
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
        instance: {
          ...state.instance,
          n: nextId,
          customers,
          coords,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
          geoMeta: {
            ...prevMeta,
            stopNames,
          },
        },
        hasValidationErrors: computeValidationErrorFlag(customers),
        geoRouteGeometry: null,
      };
    }),

  createBlankGeoCanvas: (city = "hanoi") =>
    set({
      instance: {
        label: city === "hcmc" ? "custom_hcmc_map" : "custom_hanoi_map",
        n: 0,
        customers: [],
        coords: [],
        coordinateSource: "geo",
        dirty: true,
        geoMeta: {
          startTimeSec: 28800,
          distanceMetric: "osrm",
          speedKmh: 30,
          circuity: 1.3,
          routeMode: "closed",
          city: city === "hcmc" ? "TP. Hồ Chí Minh" : "Hà Nội",
          center: city === "hcmc" ? DEFAULT_CITY_CENTERS.hcmc : DEFAULT_CITY_CENTERS.hanoi,
          zoom: 12.2,
          stopNames: {},
        },
      },
      workspaceTab: "map",
      instanceHistoryPast: [],
      instanceHistoryFuture: [],
      pinnedBaseline: null,
      hasValidationErrors: false,
      activeJobId: null,
      status: "idle",
      activeRunConfig: null,
      activeRunGeoMeta: null,
      initEvent: null,
      snapshots: [],
      telemetry: [],
      summary: null,
      replayIndex: -1,
      hoveredCustomerId: null,
      selectedCustomerId: null,
      lastError: null,
      geoRouteGeometry: null,
      routingMeta: null,
      onboardingBanner: null,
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
      const newCustomer: CustomerWindow = state.config.ignoreTimeWindows
        ? { id: nextId, e: 0, l: NO_TIME_WINDOW_INF, s: 0 }
        : {
            id: nextId,
            e: Math.max(0, dist),
            l: Math.max(dist + 300, 1000),
            s: 10,
          };
      const customers = [...state.instance.customers, newCustomer];
      const coords = [...state.instance.coords, { id: nextId, x: rx, y: ry }];
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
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
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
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

  bulkShiftWindows: (ids, delta) =>
    set((state) => {
      if (!state.instance || !Number.isFinite(delta) || delta === 0) return state;
      const targetSet = ids && ids.length > 0 ? new Set(ids) : null;
      const customers = state.instance.customers.map((c) => {
        if (targetSet && !targetSet.has(c.id)) return c;
        const nextE = Math.max(0, Math.round(c.e + delta));
        const nextL = Math.max(nextE + c.s, Math.round(c.l + delta));
        return { ...c, e: nextE, l: nextL };
      });
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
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

  bulkWidenWindows: (ids, expandAmount) =>
    set((state) => {
      if (!state.instance || !Number.isFinite(expandAmount) || expandAmount <= 0) return state;
      const targetSet = ids && ids.length > 0 ? new Set(ids) : null;
      const customers = state.instance.customers.map((c) => {
        if (targetSet && !targetSet.has(c.id)) return c;
        const nextL = Math.max(c.e + c.s, Math.round(c.l + expandAmount));
        return { ...c, l: nextL };
      });
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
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

  bulkSetServiceTime: (ids, serviceTime) =>
    set((state) => {
      if (!state.instance || !Number.isFinite(serviceTime)) return state;
      const sVal = Math.max(0, Math.round(serviceTime));
      const targetSet = ids && ids.length > 0 ? new Set(ids) : null;
      const customers = state.instance.customers.map((c) => {
        if (targetSet && !targetSet.has(c.id)) return c;
        const nextL = Math.max(c.e + sVal, c.l);
        return { ...c, s: sVal, l: nextL };
      });
      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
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

  bulkDeleteCustomers: (ids) =>
    set((state) => {
      if (!state.instance || ids.length === 0) return state;
      const removeSet = new Set(ids.filter((id) => id > 0));
      if (removeSet.size === 0) return state;

      const keptCustomers = state.instance.customers.filter((c) => !removeSet.has(c.id));
      const idMap = new Map<number, number>();
      const remainingCustomers = keptCustomers.map((c, idx) => {
        const nextId = idx + 1;
        idMap.set(c.id, nextId);
        return { ...c, id: nextId };
      });

      const depotCoord = state.instance.coords.find((pt) => pt.id === 0) ?? { id: 0, x: 500, y: 500 };
      const remainingCoords: Coordinate2D[] = [
        depotCoord,
        ...state.instance.coords
          .filter((pt) => pt.id > 0 && !removeSet.has(pt.id))
          .map((pt) => ({ ...pt, id: idMap.get(pt.id) ?? pt.id })),
      ];

      let nextGeoMeta = state.instance.geoMeta;
      if (nextGeoMeta?.stopNames) {
        const nextNames: Record<number, string> = {};
        if (nextGeoMeta.stopNames[0] !== undefined) {
          nextNames[0] = nextGeoMeta.stopNames[0];
        }
        for (const [oldId, newId] of idMap.entries()) {
          if (nextGeoMeta.stopNames[oldId] !== undefined) {
            nextNames[newId] = nextGeoMeta.stopNames[oldId]!;
          }
        }
        nextGeoMeta = { ...nextGeoMeta, stopNames: nextNames };
      }

      const nextSelected =
        state.selectedCustomerId && removeSet.has(state.selectedCustomerId)
          ? null
          : state.selectedCustomerId && idMap.has(state.selectedCustomerId)
            ? idMap.get(state.selectedCustomerId)!
            : state.selectedCustomerId;

      return {
        instanceHistoryPast: pushHistory(state.instanceHistoryPast, state.instance),
        instanceHistoryFuture: [],
        instance: {
          ...state.instance,
          n: remainingCustomers.length,
          customers: remainingCustomers,
          coords: remainingCoords,
          geoMeta: nextGeoMeta,
          presetRef: undefined,
          rawInp: undefined,
          dirty: true,
        },
        hasValidationErrors: computeValidationErrorFlag(remainingCustomers),
        selectedCustomerId: nextSelected,
        geoRouteGeometry: null,
      };
    }),

  markInstanceSaved: () =>
    set((state) => {
      if (!state.instance) return state;
      return { instance: { ...state.instance, dirty: false } };
    }),

  pinCurrentSolution: () =>
    set((state) => {
      const snap = selectActiveSnapshot(state);
      if (!snap || !state.instance) return state;
      const gantt = deriveGanttStops(snap, state.instance.customers);
      let totalWaiting = 0;
      let tightCount = 0;
      let violatedCount = 0;
      for (const stop of gantt) {
        totalWaiting += stop.waitingTime;
        if (stop.severity === "tight") tightCount += 1;
        if (stop.severity === "violated") violatedCount += 1;
      }
      const solver = (state.activeRunConfig ?? state.lastAppliedConfig).solver;
      return {
        pinnedBaseline: {
          label: state.instance.label,
          solver,
          travelCost: snap.travelCost,
          makespan: snap.completionTime,
          totalWaiting: snap.waitingTime ?? totalWaiting,
          tightCount,
          violatedCount,
          feasible: snap.feasible && violatedCount === 0,
          route: [...snap.route],
          finishTime: [...snap.finishTime],
          pinnedAt: Date.now(),
        },
      };
    }),

  clearPinnedBaseline: () => set({ pinnedBaseline: null }),

  undoInstance: () =>
    set((state) => {
      if (state.instanceHistoryPast.length === 0) return state;
      const previous = state.instanceHistoryPast[state.instanceHistoryPast.length - 1]!;
      const nextPast = state.instanceHistoryPast.slice(0, -1);
      const nextFuture = state.instance
        ? [state.instance, ...state.instanceHistoryFuture].slice(0, MAX_INSTANCE_HISTORY)
        : state.instanceHistoryFuture;
      return {
        instance: previous,
        instanceHistoryPast: nextPast,
        instanceHistoryFuture: nextFuture,
        hasValidationErrors: computeValidationErrorFlag(previous.customers),
        geoRouteGeometry: null,
      };
    }),

  redoInstance: () =>
    set((state) => {
      if (state.instanceHistoryFuture.length === 0) return state;
      const next = state.instanceHistoryFuture[0]!;
      const remainingFuture = state.instanceHistoryFuture.slice(1);
      const nextPast = pushHistory(state.instanceHistoryPast, state.instance);
      return {
        instance: next,
        instanceHistoryPast: nextPast,
        instanceHistoryFuture: remainingFuture,
        hasValidationErrors: computeValidationErrorFlag(next.customers),
        geoRouteGeometry: null,
      };
    }),

  clearToEmptyCanvas: () =>
    set({
      instance: null,
      instanceHistoryPast: [],
      instanceHistoryFuture: [],
      pinnedBaseline: null,
      savedCustomersBeforeRelax: null,
      hasValidationErrors: false,
      activeJobId: null,
      status: "idle",
      activeRunConfig: null,
      activeRunGeoMeta: null,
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

  updateConfig: (patch, options) =>
    set((state) => {
      const nextErrors = { ...state.configFieldErrors };
      for (const k of Object.keys(patch)) {
        delete nextErrors[k];
      }
      const nextConfig = { ...state.config, ...patch };
      const prevRelax = state.config.ignoreTimeWindows;
      const nextRelax = nextConfig.ignoreTimeWindows;

      let nextInstance = state.instance;
      let nextSaved = state.savedCustomersBeforeRelax;
      let nextHasValErr = state.hasValidationErrors;

      if (!prevRelax && nextRelax && state.instance) {
        nextSaved = state.instance.customers;
        const relaxed = relaxCustomerWindows(state.instance.customers);
        nextInstance = { ...state.instance, customers: relaxed };
        nextHasValErr = false;
      } else if (prevRelax && !nextRelax && state.instance) {
        if (nextSaved && nextSaved.length === state.instance.customers.length) {
          nextInstance = { ...state.instance, customers: nextSaved };
          nextHasValErr = computeValidationErrorFlag(nextSaved);
        }
        nextSaved = null;
      }

      const nextApplied = options?.commitImmediately
        ? { ...state.lastAppliedConfig, ...patch }
        : state.lastAppliedConfig;

      return {
        config: nextConfig,
        lastAppliedConfig: nextApplied,
        configFieldErrors: nextErrors,
        instance: nextInstance,
        savedCustomersBeforeRelax: nextSaved,
        hasValidationErrors: nextHasValErr,
      };
    }),

  setServerLimits: (serverLimits) =>
    set((state) => ({
      serverLimits,
      config:
        state.config.timeLimitSec > serverLimits.maxTimeLimitSec
          ? { ...state.config, timeLimitSec: serverLimits.maxTimeLimitSec }
          : state.config,
      lastAppliedConfig:
        state.lastAppliedConfig.timeLimitSec > serverLimits.maxTimeLimitSec
          ? { ...state.lastAppliedConfig, timeLimitSec: serverLimits.maxTimeLimitSec }
          : state.lastAppliedConfig,
    })),

  applyConfigChanges: () =>
    set((state) => ({
      lastAppliedConfig: { ...state.config },
      configFieldErrors: {},
    })),

  resetConfig: () =>
    set((state) => {
      let nextInstance = state.instance;
      let nextHasValErr = state.hasValidationErrors;
      if (
        state.config.ignoreTimeWindows &&
        state.instance &&
        state.savedCustomersBeforeRelax &&
        state.savedCustomersBeforeRelax.length === state.instance.customers.length
      ) {
        nextInstance = { ...state.instance, customers: state.savedCustomersBeforeRelax };
        nextHasValErr = computeValidationErrorFlag(state.savedCustomersBeforeRelax);
      }
      return {
        config: { ...DEFAULT_SOLVER_CONFIG },
        configFieldErrors: {},
        instance: nextInstance,
        savedCustomersBeforeRelax: null,
        hasValidationErrors: nextHasValErr,
      };
    }),

  discardConfigChanges: () =>
    set((state) => {
      const targetConfig = state.lastAppliedConfig;
      const prevRelax = state.config.ignoreTimeWindows;
      const nextRelax = targetConfig.ignoreTimeWindows;
      let nextInstance = state.instance;
      let nextSaved = state.savedCustomersBeforeRelax;
      let nextHasValErr = state.hasValidationErrors;

      if (!prevRelax && nextRelax && state.instance) {
        nextSaved = state.instance.customers;
        nextInstance = { ...state.instance, customers: relaxCustomerWindows(state.instance.customers) };
        nextHasValErr = false;
      } else if (prevRelax && !nextRelax && state.instance) {
        if (nextSaved && nextSaved.length === state.instance.customers.length) {
          nextInstance = { ...state.instance, customers: nextSaved };
          nextHasValErr = computeValidationErrorFlag(nextSaved);
        }
        nextSaved = null;
      }

      return {
        config: { ...targetConfig },
        configFieldErrors: {},
        instance: nextInstance,
        savedCustomersBeforeRelax: nextSaved,
        hasValidationErrors: nextHasValErr,
      };
    }),

  setConfigFieldError: (key, error) =>
    set((state) => {
      const next = { ...state.configFieldErrors };
      if (error) {
        next[key] = error;
      } else {
        delete next[key];
      }
      return { configFieldErrors: next };
    }),

  clearConfigFieldErrors: () => set({ configFieldErrors: {} }),

  requestFocusConfigParam: (paramKey) =>
    set((state) => ({
      activeNav: "studio",
      workspaceTab: "map",
      leftTab: "config",
      focusedConfigParam: paramKey,
      focusRequestNonce: state.focusRequestNonce + 1,
    })),

  clearFocusedConfigParam: () => set({ focusedConfigParam: null }),

  startJobSession: ({ jobId, status, coords, coordinateSource, routingMeta }) =>
    set((state) => ({
      activeJobId: jobId,
      status,
      activeRunConfig: { ...state.lastAppliedConfig },
      activeRunGeoMeta: state.instance?.geoMeta ? { ...state.instance.geoMeta } : null,
      initEvent: null,
      snapshots: [],
      telemetry: [],
      summary: null,
      replayIndex: -1,
      lastError: null,
      geoRouteGeometry: null,
      routingMeta: routingMeta !== undefined ? routingMeta : state.routingMeta,
      instance:
        state.instance && coords
          ? {
              ...state.instance,
              coords,
              coordinateSource: coordinateSource ?? state.instance.coordinateSource,
            }
          : state.instance,
    })),
  setGeoRouteGeometry: (geoRouteGeometry) => set({ geoRouteGeometry }),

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
