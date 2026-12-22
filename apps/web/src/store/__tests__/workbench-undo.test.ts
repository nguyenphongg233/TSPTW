import { beforeEach, describe, expect, it } from "vitest";
import { useWorkbenchStore } from "../workbench-store";

describe("Workbench Undo / Redo history", () => {
  beforeEach(() => {
    useWorkbenchStore.getState().setInstance({
      label: "undo-test",
      n: 2,
      customers: [
        { id: 1, e: 0, l: 1000, s: 60 },
        { id: 2, e: 100, l: 1200, s: 60 },
      ],
      coords: [
        { id: 0, x: 105.84, y: 21.0 },
        { id: 1, x: 105.85, y: 21.02 },
        { id: 2, x: 105.86, y: 21.03 },
      ],
      coordinateSource: "geo",
      dirty: false,
    });
  });

  it("supports undo and redo for customer window edits", () => {
    const store = useWorkbenchStore.getState();
    store.updateCustomerWindow(1, { l: 500 });
    expect(useWorkbenchStore.getState().instance?.customers[0]?.l).toBe(500);
    expect(useWorkbenchStore.getState().instanceHistoryPast.length).toBe(1);

    useWorkbenchStore.getState().undoInstance();
    expect(useWorkbenchStore.getState().instance?.customers[0]?.l).toBe(1000);
    expect(useWorkbenchStore.getState().instanceHistoryFuture.length).toBe(1);

    useWorkbenchStore.getState().redoInstance();
    expect(useWorkbenchStore.getState().instance?.customers[0]?.l).toBe(500);
  });

  it("supports undo and redo for deleting and adding geo nodes", () => {
    useWorkbenchStore.getState().addGeoNode(105.87, 21.04, "Stop 3");
    expect(useWorkbenchStore.getState().instance?.n).toBe(3);

    useWorkbenchStore.getState().deleteCustomer(2);
    expect(useWorkbenchStore.getState().instance?.n).toBe(2);

    useWorkbenchStore.getState().undoInstance();
    expect(useWorkbenchStore.getState().instance?.n).toBe(3);

    useWorkbenchStore.getState().undoInstance();
    expect(useWorkbenchStore.getState().instance?.n).toBe(2);

    useWorkbenchStore.getState().redoInstance();
    expect(useWorkbenchStore.getState().instance?.n).toBe(3);
  });
});
