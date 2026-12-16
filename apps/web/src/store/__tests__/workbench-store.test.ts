import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SOLVER_CONFIG,
  useWorkbenchStore,
  type LoadedInstance,
} from "../workbench-store";

const SAMPLE_GEO_INSTANCE: LoadedInstance = {
  label: "hanoi_demo",
  n: 2,
  coordinateSource: "geo",
  customers: [
    { id: 1, e: 0, l: 1000, s: 10 },
    { id: 2, e: 100, l: 1200, s: 15 },
  ],
  coords: [
    { id: 0, x: 105.8342, y: 21.0278 },
    { id: 1, x: 105.84, y: 21.03 },
    { id: 2, x: 105.85, y: 21.025 },
  ],
  geoMeta: {
    startTimeSec: 28800,
    distanceMetric: "osrm",
    speedKmh: 30,
    circuity: 1.3,
    routeMode: "closed",
  },
};

describe("useWorkbenchStore 3-state configuration workflow & selection", () => {
  beforeEach(() => {
    useWorkbenchStore.setState({
      instance: null,
      savedCustomersBeforeRelax: null,
      hasValidationErrors: false,
      config: { ...DEFAULT_SOLVER_CONFIG },
      lastAppliedConfig: { ...DEFAULT_SOLVER_CONFIG },
      activeRunConfig: null,
      activeRunGeoMeta: null,
      activeJobId: null,
      status: "idle",
      snapshots: [],
      selectedCustomerId: null,
      centerRequestCounter: 0,
    });
  });

  it("isolates draft config, applied config, and immutable activeRunConfig", () => {
    const store = useWorkbenchStore.getState();
    store.setInstance(SAMPLE_GEO_INSTANCE);

    // Editing draft without Apply leaves lastAppliedConfig untouched
    store.updateConfig({ timeLimitSec: 12, seed: 99 });
    let state = useWorkbenchStore.getState();
    expect(state.config.timeLimitSec).toBe(12);
    expect(state.config.seed).toBe(99);
    expect(state.lastAppliedConfig.timeLimitSec).toBe(DEFAULT_SOLVER_CONFIG.timeLimitSec);
    expect(state.lastAppliedConfig.seed).toBe(DEFAULT_SOLVER_CONFIG.seed);

    // Committing immediately (e.g. TopBar engine or TabRow quick preset) updates both
    state.updateConfig({ solver: "alns", timeLimitSec: 5, seed: 42 }, { commitImmediately: true });
    state = useWorkbenchStore.getState();
    expect(state.lastAppliedConfig.timeLimitSec).toBe(5);
    expect(state.lastAppliedConfig.seed).toBe(42);

    // Starting job freezes activeRunConfig from lastAppliedConfig even if draft diverges
    state.updateConfig({ seed: 777 });
    useWorkbenchStore.getState().startJobSession({
      jobId: "job-1",
      status: "running",
    });

    state = useWorkbenchStore.getState();
    expect(state.activeRunConfig).toEqual({
      ...DEFAULT_SOLVER_CONFIG,
      solver: "alns",
      timeLimitSec: 5,
      seed: 42,
    });
    expect(state.activeRunGeoMeta?.routeMode).toBe("closed");

    // Draft edits remain isolated from both lastAppliedConfig and activeRunConfig
    state.updateConfig({ timeLimitSec: 15, solver: "ortools_cpsat" });
    state = useWorkbenchStore.getState();
    expect(state.config.timeLimitSec).toBe(15);
    expect(state.config.solver).toBe("ortools_cpsat");
    expect(state.lastAppliedConfig.timeLimitSec).toBe(5);
    expect(state.activeRunConfig?.timeLimitSec).toBe(5);
    expect(state.activeRunConfig?.solver).toBe("alns");

    // Apply changes commits draft into lastAppliedConfig without mutating activeRunConfig
    state.applyConfigChanges();
    state = useWorkbenchStore.getState();
    expect(state.lastAppliedConfig.timeLimitSec).toBe(15);
    expect(state.lastAppliedConfig.solver).toBe("ortools_cpsat");
    expect(state.activeRunConfig?.timeLimitSec).toBe(5);
    expect(state.activeRunConfig?.solver).toBe("alns");

    // Resetting defaults only stages defaults in draft, preserving lastAppliedConfig until Apply
    state.resetConfig();
    state = useWorkbenchStore.getState();
    expect(state.config).toEqual(DEFAULT_SOLVER_CONFIG);
    expect(state.lastAppliedConfig.timeLimitSec).toBe(15);
    expect(state.activeRunConfig?.timeLimitSec).toBe(5);

    // Discard reverts draft back to lastAppliedConfig while keeping activeRunConfig intact
    state.discardConfigChanges();
    state = useWorkbenchStore.getState();
    expect(state.config).toEqual(state.lastAppliedConfig);
    expect(state.activeRunConfig?.timeLimitSec).toBe(5);
  });

  it("clears activeRunConfig when switching instances or clearing the canvas", () => {
    useWorkbenchStore.getState().setInstance(SAMPLE_GEO_INSTANCE);
    useWorkbenchStore.getState().startJobSession({ jobId: "job-2", status: "running" });
    expect(useWorkbenchStore.getState().activeRunConfig).not.toBeNull();

    useWorkbenchStore.getState().setInstance({ ...SAMPLE_GEO_INSTANCE, label: "other_instance" });
    expect(useWorkbenchStore.getState().activeRunConfig).toBeNull();
    expect(useWorkbenchStore.getState().activeRunGeoMeta).toBeNull();

    useWorkbenchStore.getState().startJobSession({ jobId: "job-3", status: "running" });
    expect(useWorkbenchStore.getState().activeRunConfig).not.toBeNull();

    useWorkbenchStore.getState().clearToEmptyCanvas();
    expect(useWorkbenchStore.getState().activeRunConfig).toBeNull();
    expect(useWorkbenchStore.getState().activeRunGeoMeta).toBeNull();
  });

  it("synchronizes selectedCustomerId and increments centerRequestCounter when requested", () => {
    const initialCounter = useWorkbenchStore.getState().centerRequestCounter;
    useWorkbenchStore.getState().setSelectedCustomerId(2, false);
    expect(useWorkbenchStore.getState().selectedCustomerId).toBe(2);
    expect(useWorkbenchStore.getState().centerRequestCounter).toBe(initialCounter);

    useWorkbenchStore.getState().setSelectedCustomerId(1, true);
    expect(useWorkbenchStore.getState().selectedCustomerId).toBe(1);
    expect(useWorkbenchStore.getState().centerRequestCounter).toBe(initialCounter + 1);

    useWorkbenchStore.getState().setSelectedCustomerId(null);
    expect(useWorkbenchStore.getState().selectedCustomerId).toBeNull();
  });
});
