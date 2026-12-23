import { beforeEach, describe, expect, it } from "vitest";
import { useWorkbenchStore, type LoadedInstance } from "../workbench-store";

const SAMPLE_INSTANCE: LoadedInstance = {
  label: "bulk_test",
  n: 3,
  coordinateSource: "explicit",
  customers: [
    { id: 1, e: 10, l: 50, s: 5 },
    { id: 2, e: 20, l: 60, s: 5 },
    { id: 3, e: 30, l: 70, s: 5 },
  ],
  coords: [
    { id: 0, x: 0, y: 0 },
    { id: 1, x: 10, y: 0 },
    { id: 2, x: 20, y: 0 },
    { id: 3, x: 30, y: 0 },
  ],
};

describe("workbench bulk actions and pinned baseline", () => {
  beforeEach(() => {
    useWorkbenchStore.setState({
      instance: null,
      instanceHistoryPast: [],
      instanceHistoryFuture: [],
      pinnedBaseline: null,
      snapshots: [],
      replayIndex: -1,
    });
    useWorkbenchStore.getState().setInstance(SAMPLE_INSTANCE);
  });

  it("shifts, widens, sets service time, and supports undo/redo", () => {
    const store = useWorkbenchStore.getState();
    store.bulkShiftWindows([1, 2], -5);
    expect(useWorkbenchStore.getState().instance?.customers[0]?.e).toBe(5);
    expect(useWorkbenchStore.getState().instance?.customers[2]?.e).toBe(30);

    store.bulkWidenWindows([1], 20);
    expect(useWorkbenchStore.getState().instance?.customers[0]?.l).toBe(65);

    store.bulkSetServiceTime(null, 10);
    expect(useWorkbenchStore.getState().instance?.customers.every((c) => c.s === 10)).toBe(true);

    store.undoInstance();
    expect(useWorkbenchStore.getState().instance?.customers[0]?.s).toBe(5);
    store.redoInstance();
    expect(useWorkbenchStore.getState().instance?.customers[0]?.s).toBe(10);
  });

  it("bulk deletes selected stops and renumbers remaining stops", () => {
    useWorkbenchStore.getState().bulkDeleteCustomers([2]);
    const inst = useWorkbenchStore.getState().instance!;
    expect(inst.n).toBe(2);
    expect(inst.customers.map((c) => c.id)).toEqual([1, 2]);
    expect(inst.coords.map((pt) => pt.id)).toEqual([0, 1, 2]);
  });

  it("pins and clears the current active solution baseline", () => {
    useWorkbenchStore.setState({
      snapshots: [
        {
          v: 1,
          type: "best_solution",
          seq: 1,
          iter: 10,
          elapsedMs: 100,
          travelCost: 42,
          completionTime: 65,
          waitingTime: 8,
          feasible: true,
          source: "initial",
          destroyOp: null,
          repairOp: null,
          route: [0, 1, 2, 3],
          finishTime: [0, 15, 35, 55],
        },
      ],
    });
    useWorkbenchStore.getState().pinCurrentSolution();
    const pinned = useWorkbenchStore.getState().pinnedBaseline;
    expect(pinned?.travelCost).toBe(42);
    expect(pinned?.route).toEqual([0, 1, 2, 3]);

    useWorkbenchStore.getState().clearPinnedBaseline();
    expect(useWorkbenchStore.getState().pinnedBaseline).toBeNull();
  });

  it("clears pinnedBaseline when loading a new instance, blank geo map, or empty canvas", () => {
    const snap = {
      v: 1 as const,
      type: "best_solution" as const,
      seq: 1,
      iter: 5,
      elapsedMs: 50,
      travelCost: 30,
      completionTime: 50,
      waitingTime: 0,
      feasible: true,
      source: "initial",
      destroyOp: null,
      repairOp: null,
      route: [0, 1, 2, 3],
      finishTime: [0, 10, 20, 30],
    };

    useWorkbenchStore.setState({ snapshots: [snap] });
    useWorkbenchStore.getState().pinCurrentSolution();
    expect(useWorkbenchStore.getState().pinnedBaseline).not.toBeNull();
    useWorkbenchStore.getState().setInstance({ ...SAMPLE_INSTANCE, label: "other_instance" });
    expect(useWorkbenchStore.getState().pinnedBaseline).toBeNull();

    useWorkbenchStore.setState({ snapshots: [snap] });
    useWorkbenchStore.getState().pinCurrentSolution();
    useWorkbenchStore.getState().createBlankGeoCanvas("hanoi");
    expect(useWorkbenchStore.getState().pinnedBaseline).toBeNull();

    useWorkbenchStore.setState({ instance: SAMPLE_INSTANCE, snapshots: [snap] });
    useWorkbenchStore.getState().pinCurrentSolution();
    useWorkbenchStore.getState().clearToEmptyCanvas();
    expect(useWorkbenchStore.getState().pinnedBaseline).toBeNull();
  });

  it("supports undo and redo after addExplicitNode", () => {
    useWorkbenchStore.getState().addExplicitNode(40, 10);
    expect(useWorkbenchStore.getState().instance?.n).toBe(4);
    useWorkbenchStore.getState().undoInstance();
    expect(useWorkbenchStore.getState().instance?.n).toBe(3);
    useWorkbenchStore.getState().redoInstance();
    expect(useWorkbenchStore.getState().instance?.n).toBe(4);
  });

  it("places Depot (id 0) first on a blank geo canvas and supports undo", () => {
    useWorkbenchStore.getState().createBlankGeoCanvas("hanoi");
    expect(useWorkbenchStore.getState().instance?.coords).toEqual([]);

    useWorkbenchStore.getState().addGeoNode(105.85, 21.02, "Main Depot");
    let inst = useWorkbenchStore.getState().instance;
    expect(inst?.n).toBe(0);
    expect(inst?.customers).toEqual([]);
    expect(inst?.coords).toEqual([{ id: 0, x: 105.85, y: 21.02 }]);
    expect(inst?.geoMeta?.stopNames?.[0]).toBe("Main Depot");
    expect(useWorkbenchStore.getState().selectedCustomerId).toBe(0);

    useWorkbenchStore.getState().addGeoNode(105.86, 21.03, "Customer A");
    inst = useWorkbenchStore.getState().instance;
    expect(inst?.n).toBe(1);
    expect(inst?.customers.map((c) => c.id)).toEqual([1]);
    expect(inst?.coords.map((pt) => pt.id)).toEqual([0, 1]);
    expect(inst?.geoMeta?.stopNames?.[1]).toBe("Customer A");

    useWorkbenchStore.getState().undoInstance();
    inst = useWorkbenchStore.getState().instance;
    expect(inst?.n).toBe(0);
    expect(inst?.coords.map((pt) => pt.id)).toEqual([0]);

    useWorkbenchStore.getState().undoInstance();
    inst = useWorkbenchStore.getState().instance;
    expect(inst?.coords).toEqual([]);
  });
});
