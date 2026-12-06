import {
  BestSolutionEventSchema,
  InitEventSchema,
  SummaryEventSchema,
  TelemetryEventSchema,
  type BestSolutionEvent,
  type InitEvent,
  type SummaryEvent,
  type TelemetryEvent,
} from "@tsptw/shared";
import { getApiBaseUrl, getJob } from "./api-client";
import type { ConnectionState, StreamBatchPayload, WorkbenchStatus } from "../store/workbench-store";

export interface SseBufferCallbacks {
  onBatch: (batch: StreamBatchPayload) => void;
  onConnectionState?: (state: ConnectionState) => void;
  onFatalError?: (message: string) => void;
}

export class RafEventBatcher {
  private pendingInit: InitEvent | null = null;
  private pendingSnapshots: BestSolutionEvent[] = [];
  private pendingTelemetry: TelemetryEvent[] = [];
  private pendingSummary: SummaryEvent | null = null;
  private pendingTerminal: { status: WorkbenchStatus; errorMessage?: string } | null = null;
  private rafScheduled = false;
  private rafHandle: number | null = null;
  private lastTelemetryFlushMs = 0;

  constructor(
    private readonly n: number,
    private readonly onBatch: (batch: StreamBatchPayload) => void,
    private readonly scheduleFrame: (cb: () => void) => number = (cb) => {
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        return window.requestAnimationFrame(cb);
      }
      return setTimeout(cb, 16) as unknown as number;
    },
    private readonly cancelFrame: (id: number) => void = (id) => {
      if (typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(id);
      } else {
        clearTimeout(id);
      }
    },
    private readonly nowMs: () => number = () => Date.now(),
  ) {}

  private telemetryMinIntervalMs(): number {
    if (this.n > 300) return 500;
    if (this.n > 100) return 250;
    return 0;
  }

  pushInit(ev: InitEvent): void {
    this.pendingInit = ev;
    this.ensureScheduled();
  }

  pushBestSolution(ev: BestSolutionEvent): void {
    this.pendingSnapshots.push(ev);
    this.ensureScheduled();
  }

  pushTelemetry(ev: TelemetryEvent): void {
    this.pendingTelemetry.push(ev);
    this.ensureScheduled();
  }

  pushSummary(ev: SummaryEvent): void {
    this.pendingSummary = ev;
    this.ensureScheduled();
  }

  pushTerminal(status: WorkbenchStatus, errorMessage?: string): void {
    this.pendingTerminal = { status, errorMessage };
    this.ensureScheduled();
  }

  flushNow(forceAll = false): void {
    this.rafScheduled = false;
    this.rafHandle = null;

    const now = this.nowMs();
    const minInterval = this.telemetryMinIntervalMs();
    const canFlushTelemetry =
      forceAll ||
      this.pendingSummary !== null ||
      this.pendingTerminal !== null ||
      minInterval === 0 ||
      now - this.lastTelemetryFlushMs >= minInterval;

    let telemetryToEmit: TelemetryEvent[] | undefined;
    if (this.pendingTelemetry.length > 0 && canFlushTelemetry) {
      if (minInterval > 0 && this.pendingTelemetry.length > 1) {
        telemetryToEmit = [this.pendingTelemetry[this.pendingTelemetry.length - 1]!];
      } else {
        telemetryToEmit = this.pendingTelemetry;
      }
      this.pendingTelemetry = [];
      this.lastTelemetryFlushMs = now;
    }

    const batch: StreamBatchPayload = {};
    let hasData = false;

    if (this.pendingInit) {
      batch.init = this.pendingInit;
      this.pendingInit = null;
      hasData = true;
    }
    if (this.pendingSnapshots.length > 0) {
      batch.snapshots = this.pendingSnapshots;
      this.pendingSnapshots = [];
      hasData = true;
    }
    if (telemetryToEmit && telemetryToEmit.length > 0) {
      batch.telemetry = telemetryToEmit;
      hasData = true;
    }
    if (this.pendingSummary) {
      batch.summary = this.pendingSummary;
      this.pendingSummary = null;
      hasData = true;
    }
    if (this.pendingTerminal) {
      batch.terminalStatus = this.pendingTerminal.status;
      batch.errorMessage = this.pendingTerminal.errorMessage;
      this.pendingTerminal = null;
      hasData = true;
    }

    if (hasData) {
      this.onBatch(batch);
    }
  }

  dispose(): void {
    if (this.rafHandle !== null) {
      this.cancelFrame(this.rafHandle);
      this.rafHandle = null;
    }
    this.rafScheduled = false;
  }

  private ensureScheduled(): void {
    if (this.rafScheduled) return;
    this.rafScheduled = true;
    this.rafHandle = this.scheduleFrame(() => {
      this.flushNow(false);
    });
  }
}

export class JobSseStream {
  private source: EventSource | null = null;
  private batcher: RafEventBatcher;
  private closed = false;
  private terminalReceived = false;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly jobId: string,
    n: number,
    private readonly callbacks: SseBufferCallbacks,
  ) {
    this.batcher = new RafEventBatcher(n, callbacks.onBatch);
  }

  start(): void {
    this.connect();
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.batcher.flushNow(true);
    this.batcher.dispose();
    this.callbacks.onConnectionState?.("disconnected");
  }

  private connect(): void {
    if (this.closed || this.terminalReceived) return;

    const url = `${getApiBaseUrl()}/api/v1/jobs/${encodeURIComponent(this.jobId)}/stream`;
    const es = new EventSource(url, { withCredentials: true });
    this.source = es;

    es.onopen = () => {
      this.retryCount = 0;
      this.callbacks.onConnectionState?.("connected");
    };

    es.addEventListener("init", (e) => {
      const parsed = InitEventSchema.safeParse(safeJsonParse((e as MessageEvent).data));
      if (parsed.success) this.batcher.pushInit(parsed.data);
    });

    es.addEventListener("best_solution", (e) => {
      const parsed = BestSolutionEventSchema.safeParse(safeJsonParse((e as MessageEvent).data));
      if (parsed.success) this.batcher.pushBestSolution(parsed.data);
    });

    es.addEventListener("telemetry", (e) => {
      const parsed = TelemetryEventSchema.safeParse(safeJsonParse((e as MessageEvent).data));
      if (parsed.success) this.batcher.pushTelemetry(parsed.data);
    });

    es.addEventListener("summary", (e) => {
      const parsed = SummaryEventSchema.safeParse(safeJsonParse((e as MessageEvent).data));
      if (parsed.success) {
        this.terminalReceived = true;
        this.batcher.pushSummary(parsed.data);
        this.close();
      }
    });

    es.addEventListener("cancelled", () => {
      this.terminalReceived = true;
      this.batcher.pushTerminal("cancelled");
      this.close();
    });

    es.addEventListener("error", (e) => {
      const data = safeJsonParse((e as MessageEvent).data) as
        | { status?: WorkbenchStatus; message?: string }
        | null;
      if (data && data.status) {
        this.terminalReceived = true;
        this.batcher.pushTerminal(data.status, data.message);
        this.close();
      }
    });

    es.onerror = () => {
      if (this.closed || this.terminalReceived) return;
      es.close();
      this.source = null;

      if (this.retryCount >= 3) {
        this.callbacks.onConnectionState?.("disconnected");
        this.callbacks.onFatalError?.(
          "Lost live stream connection after 3 retries. Fetching final job state...",
        );
        void this.catchUpFromRest().then((isTerminal) => {
          if (!isTerminal && !this.closed) {
            this.terminalReceived = true;
            this.callbacks.onBatch({
              terminalStatus: "failed",
              errorMessage: "Live stream disconnected and solver job could not be resumed.",
            });
            this.close();
          }
        });
        return;
      }

      this.retryCount += 1;
      this.callbacks.onConnectionState?.("reconnecting");
      const delayMs = 400 * Math.pow(2, this.retryCount - 1);
      this.retryTimer = setTimeout(() => {
        void this.catchUpFromRest().then((isTerminal) => {
          if (!isTerminal && !this.closed) {
            this.connect();
          }
        });
      }, delayMs);
    };
  }

  private async catchUpFromRest(): Promise<boolean> {
    try {
      const detail = await getJob(this.jobId);
      const snapshots: BestSolutionEvent[] = detail.bestSolutions.map((s) => ({
        v: 1,
        type: "best_solution",
        ...s,
      }));
      this.callbacks.onBatch({
        init: detail.initEvent,
        snapshots,
        telemetry: detail.telemetry,
        summary: detail.summary,
        terminalStatus:
          detail.status === "queued" || detail.status === "running"
            ? undefined
            : detail.status,
        errorMessage: detail.errorMessage ?? undefined,
      });
      if (detail.status !== "queued" && detail.status !== "running") {
        this.terminalReceived = true;
        this.close();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}

function safeJsonParse(raw: unknown): unknown {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
