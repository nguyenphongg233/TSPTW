import { afterEach, describe, expect, it, vi } from "vitest";
import type { BestSolutionEvent, SummaryEvent, TelemetryEvent } from "@tsptw/shared";
import { JobSseStream, RafEventBatcher } from "../sse-stream";
import type { StreamBatchPayload } from "../../store/workbench-store";

function makeTelemetry(iter: number, elapsedMs: number): TelemetryEvent {
  return {
    v: 1,
    type: "telemetry",
    iter,
    elapsedMs,
    currentCost: 1000 - iter,
    bestCost: 950 - Math.min(iter, 50),
    temp: 10.5,
    uninsertedCount: 0,
    elitePoolSize: 4,
    destroyWeights: [1, 1, 1, 1],
    repairWeights: [1, 1, 1],
    twpxStats: { attempts: 2, improvements: 1 },
  };
}

function makeBestSolution(seq: number): BestSolutionEvent {
  return {
    v: 1,
    type: "best_solution",
    seq,
    iter: seq * 10,
    elapsedMs: seq * 25,
    travelCost: 500 - seq * 10,
    completionTime: 600 - seq * 10,
    waitingTime: 15,
    feasible: true,
    source: "alns_destroy_repair",
    destroyOp: "random",
    repairOp: "greedy",
    route: [1, 2, 3],
    finishTime: [10, 25, 40],
  };
}

function makeSummary(): SummaryEvent {
  return {
    v: 1,
    type: "summary",
    status: "completed",
    totalIters: 250,
    totalMs: 1200,
    timeToBestMs: 800,
    bestIter: 180,
    feasible: true,
    restarts: 1,
    eliteRestarts: 0,
    elitePoolSize: 5,
    destroyStats: [],
    repairStats: [],
    bestSolution: null,
  };
}

describe("RafEventBatcher", () => {
  it("batches 50 telemetry + 5 best_solution events into a single frame callback and preserves snapshot seq order", () => {
    const batches: StreamBatchPayload[] = [];
    const scheduledCallbacks: Array<() => void> = [];
    let nextId = 1;

    const batcher = new RafEventBatcher(
      50,
      (batch) => batches.push(batch),
      (cb) => {
        scheduledCallbacks.push(cb);
        return nextId++;
      },
      vi.fn(),
      () => 1000,
    );

    for (let i = 1; i <= 50; i++) {
      batcher.pushTelemetry(makeTelemetry(i, i * 10));
    }
    for (let seq = 1; seq <= 5; seq++) {
      batcher.pushBestSolution(makeBestSolution(seq));
    }

    expect(scheduledCallbacks).toHaveLength(1);
    expect(batches).toHaveLength(0);

    scheduledCallbacks[0]!();

    expect(batches).toHaveLength(1);
    const emitted = batches[0]!;
    expect(emitted.telemetry).toHaveLength(50);
    expect(emitted.snapshots?.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("coalesces and throttles telemetry under Large-N (N = 500) while preserving snapshots", () => {
    const batches: StreamBatchPayload[] = [];
    const scheduledCallbacks: Array<() => void> = [];
    let currentTime = 1000;
    let nextId = 1;

    const batcher = new RafEventBatcher(
      500,
      (batch) => batches.push(batch),
      (cb) => {
        scheduledCallbacks.push(cb);
        return nextId++;
      },
      vi.fn(),
      () => currentTime,
    );

    for (let i = 1; i <= 50; i++) {
      batcher.pushTelemetry(makeTelemetry(i, i * 5));
    }
    for (let seq = 1; seq <= 5; seq++) {
      batcher.pushBestSolution(makeBestSolution(seq));
    }

    expect(scheduledCallbacks).toHaveLength(1);
    scheduledCallbacks.shift()!();

    expect(batches).toHaveLength(1);
    expect(batches[0]!.snapshots?.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(batches[0]!.telemetry).toHaveLength(1);
    expect(batches[0]!.telemetry![0]!.iter).toBe(50);

    // Within 500ms window: telemetry is throttled, snapshot still flushes
    currentTime = 1200;
    batcher.pushTelemetry(makeTelemetry(51, 300));
    batcher.pushTelemetry(makeTelemetry(52, 310));
    batcher.pushBestSolution(makeBestSolution(6));
    scheduledCallbacks.shift()!();

    expect(batches).toHaveLength(2);
    expect(batches[1]!.telemetry).toBeUndefined();
    expect(batches[1]!.snapshots?.map((s) => s.seq)).toEqual([6]);

    // After 500ms interval: coalesced latest telemetry flushes
    currentTime = 1550;
    batcher.pushTelemetry(makeTelemetry(53, 550));
    scheduledCallbacks.shift()!();

    expect(batches).toHaveLength(3);
    expect(batches[2]!.telemetry).toHaveLength(1);
    expect(batches[2]!.telemetry![0]!.iter).toBe(53);
  });

  it("flushes terminal summary along with any throttled pending telemetry", () => {
    const batches: StreamBatchPayload[] = [];
    const scheduledCallbacks: Array<() => void> = [];
    let currentTime = 1000;
    let nextId = 1;

    const batcher = new RafEventBatcher(
      500,
      (batch) => batches.push(batch),
      (cb) => {
        scheduledCallbacks.push(cb);
        return nextId++;
      },
      vi.fn(),
      () => currentTime,
    );

    batcher.pushTelemetry(makeTelemetry(1, 100));
    scheduledCallbacks.shift()!();
    expect(batches).toHaveLength(1);

    // Push telemetry inside throttle window + terminal summary
    currentTime = 1100;
    batcher.pushTelemetry(makeTelemetry(2, 200));
    batcher.pushSummary(makeSummary());
    scheduledCallbacks.shift()!();

    expect(batches).toHaveLength(2);
    expect(batches[1]!.summary?.status).toBe("completed");
    expect(batches[1]!.telemetry).toHaveLength(1);
    expect(batches[1]!.telemetry![0]!.iter).toBe(2);
  });
});

describe("JobSseStream", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens EventSource with withCredentials: true for cross-origin cookie SSE", () => {
    const instances: Array<{ url: string; init?: EventSourceInit; close: () => void }> = [];

    class MockEventSource {
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      close = vi.fn();
      addEventListener = vi.fn();

      constructor(url: string, init?: EventSourceInit) {
        instances.push({ url, init, close: this.close });
      }
    }

    vi.stubGlobal("EventSource", MockEventSource);
    const stream = new JobSseStream("job-123", 20, { onBatch: vi.fn() });
    stream.start();

    expect(instances).toHaveLength(1);
    expect(instances[0]!.url).toContain("/api/v1/jobs/job-123/stream");
    expect(instances[0]!.init).toEqual({ withCredentials: true });
    stream.close();
  });
});
