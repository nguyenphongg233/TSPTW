import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SolverEventSchema,
  type JobStatus,
  type SolverConfig,
  type SolverEvent,
  type TelemetryEvent,
} from "@tsptw/shared";
import type { JobRepository } from "../db/repository.js";

const __jmDirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_JM_REPO_ROOT = path.resolve(__jmDirname, "../../../..");

const MAX_LINE_BYTES = 1024 * 1024;
const MAX_STDERR_BYTES = 16 * 1024;
const TELEMETRY_RING_CAPACITY = 500;
const TELEMETRY_FLUSH_BATCH = 20;

export type StreamEvent =
  | { event: "init" | "best_solution" | "telemetry" | "summary"; id?: string; data: SolverEvent }
  | { event: "cancelled" | "error"; data: { jobId: string; status: JobStatus; message?: string } };

export type StreamListener = (msg: StreamEvent) => void;

export class JobManagerError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "JobManagerError";
  }
}

export interface JobManagerOptions {
  solverBin: string;
  pythonBin?: string;
  ortoolsScript?: string;
  tempDir: string;
  maxConcurrentJobs: number;
  maxQueueDepth: number;
  watchdogGraceMs?: number;
  killGraceMs?: number;
  logger?: { warn: (obj: unknown, msg?: string) => void; info?: (obj: unknown, msg?: string) => void };
  onJobFinished?: (info: { jobId: string; status: JobStatus; cpuSeconds: number }) => void;
}

interface QueuedJobSpec {
  jobId: string;
  config: SolverConfig;
  inputFilePath: string;
  isTempFile: boolean;
  enqueuedAtMs: number;
}

interface ActiveJobRuntime {
  spec: QueuedJobSpec;
  child: ChildProcess;
  cancelRequested: boolean;
  timedOut: boolean;
  receivedSummary: boolean;
  startedAtMs: number;
  finishedNotified: boolean;
  stderrTail: string;
  latestIter: number | null;
  latestBestCost: number | null;
  latestFeasible: boolean | null;
  telemetryRing: TelemetryEvent[];
  pendingTelemetryDb: TelemetryEvent[];
  watchdogTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
}

export function buildSolverArgv(inputFilePath: string, config: SolverConfig): string[] {
  const argv: string[] = [
    inputFilePath,
    config.solver,
    "-t",
    String(config.timeLimitSec),
    "--seed",
    String(config.seed),
    "--stream-json",
    "--telemetry-ms",
    String(config.telemetryMs),
  ];

  if (config.solver === "alns") {
    argv.push(
      "--elite-pool-size",
      String(config.elitePoolSize),
      "--candidate-k",
      String(config.candidateListSize),
      "--initial-temp",
      String(config.initialTemp),
      "--cooling-rate",
      String(config.coolingRate),
      "--min-destroy",
      String(config.minDestroyRatio),
      "--max-destroy",
      String(config.maxDestroyRatio),
      "--elite-restart-prob",
      String(config.eliteRestartProb),
    );
  }

  if (!config.useLocalSearch) argv.push("--no-ls");
  if (!config.useAdaptiveWeights) argv.push("--no-adaptive");
  if (!config.useElitePool) argv.push("--no-elite");
  if (!config.enablePartitionCrossover) argv.push("--no-twpx");
  if (!config.enableRandomRemoval) argv.push("--no-random");
  if (!config.enableSegmentRemoval) argv.push("--no-segment");
  if (!config.enableRelatedRemoval) argv.push("--no-related");
  if (!config.enableEliteEdgeRemoval) argv.push("--no-elite-edge");
  if (!config.enableGreedyInsertion) argv.push("--no-greedy");
  if (!config.enableTwoRegret) argv.push("--no-regret2");
  if (!config.enableThreeRegret) argv.push("--no-regret3");

  return argv;
}

export function buildSolverCommand(
  inputFilePath: string,
  config: SolverConfig,
  opts: Pick<JobManagerOptions, "solverBin" | "pythonBin" | "ortoolsScript">,
): { bin: string; argv: string[] } {
  if (config.solver === "ortools_gls" || config.solver === "ortools_cpsat") {
    const defaultVenvPy = path.join(DEFAULT_JM_REPO_ROOT, ".venv", "bin", "python");
    const pythonBin =
      opts.pythonBin ?? (fs.existsSync(defaultVenvPy) ? defaultVenvPy : "python3");
    const ortoolsScript =
      opts.ortoolsScript ??
      path.join(DEFAULT_JM_REPO_ROOT, "scripts", "ortools_stream_solver.py");
    return {
      bin: pythonBin,
      argv: [
        "-u",
        ortoolsScript,
        inputFilePath,
        config.solver,
        "-t",
        String(config.timeLimitSec),
        "--seed",
        String(config.seed),
        "--telemetry-ms",
        String(config.telemetryMs),
      ],
    };
  }

  return {
    bin: opts.solverBin,
    argv: buildSolverArgv(inputFilePath, config),
  };
}

export class JobManager {
  private readonly queue: QueuedJobSpec[] = [];
  private readonly active = new Map<string, ActiveJobRuntime>();
  private readonly listeners = new Map<string, Set<StreamListener>>();
  private readonly watchdogGraceMs: number;
  private readonly killGraceMs: number;
  private maxConcurrentJobs: number;
  private maxQueueDepth: number;
  private acceptingNewJobs = true;
  private shuttingDown = false;

  constructor(
    private readonly repo: JobRepository,
    private readonly opts: JobManagerOptions,
  ) {
    this.watchdogGraceMs = opts.watchdogGraceMs ?? 5000;
    this.killGraceMs = opts.killGraceMs ?? 2000;
    this.maxConcurrentJobs = opts.maxConcurrentJobs;
    this.maxQueueDepth = opts.maxQueueDepth;
  }

  enqueueJob(params: {
    jobId: string;
    config: SolverConfig;
    presetFilePath: string | null;
    rawInpToWrite: string | null;
  }): void {
    if (this.shuttingDown) {
      throw new JobManagerError(503, "SERVER_SHUTTING_DOWN", "Server is shutting down");
    }
    if (!this.acceptingNewJobs) {
      throw new JobManagerError(503, "MAINTENANCE_MODE", "Solver queue is paused for maintenance");
    }
    if (this.queue.length >= this.maxQueueDepth && this.active.size >= this.maxConcurrentJobs) {
      throw new JobManagerError(
        429,
        "QUEUE_FULL",
        `Solver queue is full (max ${this.maxQueueDepth} queued jobs)`,
      );
    }

    let inputFilePath: string;
    let isTempFile = false;

    if (params.presetFilePath) {
      inputFilePath = params.presetFilePath;
    } else if (params.rawInpToWrite !== null) {
      fs.mkdirSync(this.opts.tempDir, { recursive: true });
      inputFilePath = path.join(this.opts.tempDir, `tsptw-job-${params.jobId}.inp`);
      fs.writeFileSync(inputFilePath, params.rawInpToWrite, { encoding: "utf8", mode: 0o600 });
      isTempFile = true;
    } else {
      throw new JobManagerError(400, "MISSING_INPUT_FILE", "No solver input file or content provided");
    }

    this.queue.push({
      jobId: params.jobId,
      config: params.config,
      inputFilePath,
      isTempFile,
      enqueuedAtMs: Date.now(),
    });
    this.drainQueue();
  }

  subscribe(jobId: string, listener: StreamListener): () => void {
    let set = this.listeners.get(jobId);
    if (!set) {
      set = new Set();
      this.listeners.set(jobId, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(jobId);
      if (current) {
        current.delete(listener);
        if (current.size === 0) {
          this.listeners.delete(jobId);
        }
      }
    };
  }

  isJobActiveOrQueued(jobId: string): boolean {
    if (this.active.has(jobId)) return true;
    return this.queue.some((q) => q.jobId === jobId);
  }

  getActiveTelemetryRing(jobId: string): TelemetryEvent[] {
    return this.active.get(jobId)?.telemetryRing ?? [];
  }

  cancelJob(jobId: string): JobStatus | null {
    const queuedIdx = this.queue.findIndex((q) => q.jobId === jobId);
    if (queuedIdx !== -1) {
      const [removed] = this.queue.splice(queuedIdx, 1);
      if (removed) {
        this.cleanupTempFile(removed);
      }
      this.repo.markTerminal(jobId, "cancelled", null);
      this.broadcast(jobId, {
        event: "cancelled",
        data: { jobId, status: "cancelled" },
      });
      return "cancelled";
    }

    const runtime = this.active.get(jobId);
    if (runtime) {
      if (!runtime.cancelRequested) {
        runtime.cancelRequested = true;
        this.terminateChild(runtime);
      }
      return "cancelled";
    }

    return this.repo.getJobStatus(jobId);
  }

  getHealthStats(): {
    solverBinaryAvailable: boolean;
    activeJobs: number;
    queuedJobs: number;
  } {
    let solverBinaryAvailable = false;
    try {
      fs.accessSync(this.opts.solverBin, fs.constants.X_OK);
      solverBinaryAvailable = true;
    } catch {
      solverBinaryAvailable = false;
    }
    return {
      solverBinaryAvailable,
      activeJobs: this.active.size,
      queuedJobs: this.queue.length,
    };
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;

    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      this.cleanupTempFile(item);
      this.repo.markTerminal(item.jobId, "cancelled", "Server shutdown");
      this.broadcast(item.jobId, {
        event: "cancelled",
        data: { jobId: item.jobId, status: "cancelled", message: "Server shutdown" },
      });
    }

    const waitPromises: Promise<void>[] = [];
    for (const runtime of this.active.values()) {
      runtime.cancelRequested = true;
      waitPromises.push(
        new Promise<void>((resolve) => {
          runtime.child.once("close", () => resolve());
          this.terminateChild(runtime);
        }),
      );
    }

    await Promise.allSettled(waitPromises);
  }

  getLimits(): {
    maxConcurrentJobs: number;
    maxQueueDepth: number;
    acceptingNewJobs: boolean;
  } {
    return {
      maxConcurrentJobs: this.maxConcurrentJobs,
      maxQueueDepth: this.maxQueueDepth,
      acceptingNewJobs: this.acceptingNewJobs,
    };
  }

  updateRuntimeLimits(patch: {
    maxConcurrentJobs?: number;
    maxQueueDepth?: number;
    acceptingNewJobs?: boolean;
  }): {
    maxConcurrentJobs: number;
    maxQueueDepth: number;
    acceptingNewJobs: boolean;
  } {
    const prevConcurrency = this.maxConcurrentJobs;
    if (patch.maxConcurrentJobs !== undefined) {
      this.maxConcurrentJobs = patch.maxConcurrentJobs;
    }
    if (patch.maxQueueDepth !== undefined) {
      this.maxQueueDepth = patch.maxQueueDepth;
    }
    if (patch.acceptingNewJobs !== undefined) {
      this.acceptingNewJobs = patch.acceptingNewJobs;
    }
    if (this.maxConcurrentJobs > prevConcurrency) {
      this.drainQueue();
    }
    return this.getLimits();
  }

  getLiveRuntimeSnapshot(): {
    acceptingNewJobs: boolean;
    maxConcurrentJobs: number;
    maxQueueDepth: number;
    activeJobs: Array<{
      jobId: string;
      solver: SolverConfig["solver"];
      timeLimitSec: number;
      pid: number | null;
      startedAtMs: number;
      elapsedMs: number;
      cancelRequested: boolean;
      latestIter: number | null;
      latestBestCost: number | null;
      feasible: boolean | null;
    }>;
    queuedJobs: Array<{
      position: number;
      jobId: string;
      solver: SolverConfig["solver"];
      timeLimitSec: number;
      enqueuedAtMs: number;
    }>;
  } {
    const now = Date.now();
    const activeJobs = Array.from(this.active.values()).map((runtime) => ({
      jobId: runtime.spec.jobId,
      solver: runtime.spec.config.solver,
      timeLimitSec: runtime.spec.config.timeLimitSec,
      pid: runtime.child.pid ?? null,
      startedAtMs: runtime.startedAtMs,
      elapsedMs: Math.max(0, now - runtime.startedAtMs),
      cancelRequested: runtime.cancelRequested,
      latestIter: runtime.latestIter,
      latestBestCost: runtime.latestBestCost,
      feasible: runtime.latestFeasible,
    }));
    const queuedJobs = this.queue.map((spec, idx) => ({
      position: idx + 1,
      jobId: spec.jobId,
      solver: spec.config.solver,
      timeLimitSec: spec.config.timeLimitSec,
      enqueuedAtMs: spec.enqueuedAtMs,
    }));
    return {
      acceptingNewJobs: this.acceptingNewJobs,
      maxConcurrentJobs: this.maxConcurrentJobs,
      maxQueueDepth: this.maxQueueDepth,
      activeJobs,
      queuedJobs,
    };
  }

  forceKillJob(jobId: string): JobStatus | null {
    const queuedIdx = this.queue.findIndex((q) => q.jobId === jobId);
    if (queuedIdx !== -1) {
      const [removed] = this.queue.splice(queuedIdx, 1);
      if (removed) {
        this.cleanupTempFile(removed);
      }
      this.repo.markTerminal(jobId, "cancelled", "Force killed by administrator");
      this.broadcast(jobId, {
        event: "cancelled",
        data: { jobId, status: "cancelled", message: "Force killed by administrator" },
      });
      return "cancelled";
    }

    const runtime = this.active.get(jobId);
    if (runtime) {
      runtime.cancelRequested = true;
      if (runtime.watchdogTimer) {
        clearTimeout(runtime.watchdogTimer);
        runtime.watchdogTimer = null;
      }
      if (runtime.killTimer) {
        clearTimeout(runtime.killTimer);
        runtime.killTimer = null;
      }
      if (!runtime.child.killed && runtime.child.exitCode === null) {
        try {
          runtime.child.kill("SIGKILL");
        } catch {
          // Process may have already exited.
        }
      }
      this.repo.markTerminal(jobId, "cancelled", "Force killed by administrator");
      return "cancelled";
    }

    return this.repo.getJobStatus(jobId);
  }

  promoteQueuedJob(jobId: string): boolean {
    const idx = this.queue.findIndex((q) => q.jobId === jobId);
    if (idx === -1) return false;
    if (idx > 0) {
      const [item] = this.queue.splice(idx, 1);
      if (item) {
        this.queue.unshift(item);
      }
    }
    return true;
  }

  clearQueue(reason = "Queue cleared by administrator"): number {
    const count = this.queue.length;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      this.cleanupTempFile(item);
      this.repo.markTerminal(item.jobId, "cancelled", reason);
      this.broadcast(item.jobId, {
        event: "cancelled",
        data: { jobId: item.jobId, status: "cancelled", message: reason },
      });
    }
    return count;
  }

  private drainQueue(): void {
    while (!this.shuttingDown && this.active.size < this.maxConcurrentJobs && this.queue.length > 0) {
      const spec = this.queue.shift()!;
      this.startJob(spec);
    }
  }

  private startJob(spec: QueuedJobSpec): void {
    const cmd = buildSolverCommand(spec.inputFilePath, spec.config, this.opts);
    this.repo.markRunning(spec.jobId);

    const child = spawn(cmd.bin, cmd.argv, {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const runtime: ActiveJobRuntime = {
      spec,
      child,
      cancelRequested: false,
      timedOut: false,
      receivedSummary: false,
      startedAtMs: Date.now(),
      finishedNotified: false,
      stderrTail: "",
      latestIter: null,
      latestBestCost: null,
      latestFeasible: null,
      telemetryRing: [],
      pendingTelemetryDb: [],
      watchdogTimer: null,
      killTimer: null,
    };

    this.active.set(spec.jobId, runtime);

    const watchdogMs = Math.ceil(spec.config.timeLimitSec * 1000) + this.watchdogGraceMs;
    runtime.watchdogTimer = setTimeout(() => {
      runtime.timedOut = true;
      this.terminateChild(runtime);
    }, watchdogMs);
    runtime.watchdogTimer.unref();

    let stdoutBuffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdoutBuffer += chunk;
      let newlineIdx = stdoutBuffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const rawLine = stdoutBuffer.slice(0, newlineIdx).trim();
        stdoutBuffer = stdoutBuffer.slice(newlineIdx + 1);
        if (rawLine.length > 0) {
          this.handleStdoutLine(runtime, rawLine);
        }
        newlineIdx = stdoutBuffer.indexOf("\n");
      }
      if (stdoutBuffer.length > MAX_LINE_BYTES) {
        this.opts.logger?.warn({ jobId: spec.jobId }, "Dropped oversized stdout line (>1MB)");
        stdoutBuffer = "";
      }
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      runtime.stderrTail += chunk;
      if (runtime.stderrTail.length > MAX_STDERR_BYTES) {
        runtime.stderrTail = runtime.stderrTail.slice(-MAX_STDERR_BYTES);
      }
    });

    child.on("error", (err) => {
      this.finalizeJob(runtime, null, null, err.message);
    });

    child.on("close", (code, signal) => {
      const remaining = stdoutBuffer.trim();
      if (remaining.length > 0 && remaining.length <= MAX_LINE_BYTES) {
        this.handleStdoutLine(runtime, remaining);
      }
      stdoutBuffer = "";
      this.finalizeJob(runtime, code, signal, null);
    });
  }

  private handleStdoutLine(runtime: ActiveJobRuntime, rawLine: string): void {
    if (rawLine.length > MAX_LINE_BYTES) {
      this.opts.logger?.warn({ jobId: runtime.spec.jobId }, "Skipping >1MB JSONL line");
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawLine);
    } catch {
      this.opts.logger?.warn({ jobId: runtime.spec.jobId }, "Skipping malformed JSON line from solver");
      return;
    }

    const result = SolverEventSchema.safeParse(parsedJson);
    if (!result.success) {
      this.opts.logger?.warn(
        { jobId: runtime.spec.jobId, issues: result.error.issues },
        "Skipping schema-invalid solver event",
      );
      return;
    }

    const ev = result.data;
    const jobId = runtime.spec.jobId;

    if (ev.type === "init") {
      this.repo.saveInitEvent(jobId, ev);
      this.broadcast(jobId, { event: "init", data: ev });
      return;
    }

    if (ev.type === "best_solution") {
      runtime.latestIter = ev.iter;
      runtime.latestBestCost = ev.travelCost;
      runtime.latestFeasible = ev.feasible;
      this.repo.appendBestSolution(jobId, ev);
      this.broadcast(jobId, { event: "best_solution", id: String(ev.seq), data: ev });
      return;
    }

    if (ev.type === "telemetry") {
      runtime.latestIter = ev.iter;
      runtime.latestBestCost = ev.bestCost;
      runtime.telemetryRing.push(ev);
      if (runtime.telemetryRing.length > TELEMETRY_RING_CAPACITY) {
        runtime.telemetryRing.shift();
      }
      runtime.pendingTelemetryDb.push(ev);
      if (runtime.pendingTelemetryDb.length >= TELEMETRY_FLUSH_BATCH) {
        this.repo.appendTelemetryBatch(jobId, runtime.pendingTelemetryDb);
        runtime.pendingTelemetryDb = [];
      }
      this.broadcast(jobId, { event: "telemetry", data: ev });
      return;
    }

    if (ev.type === "summary") {
      if (runtime.pendingTelemetryDb.length > 0) {
        this.repo.appendTelemetryBatch(jobId, runtime.pendingTelemetryDb);
        runtime.pendingTelemetryDb = [];
      }
      runtime.receivedSummary = true;
      const finalStatus: JobStatus = runtime.timedOut
        ? "timed_out"
        : runtime.cancelRequested || ev.status === "cancelled"
          ? "cancelled"
          : ev.feasible
            ? "completed"
            : "infeasible";
      this.repo.completeWithSummary(jobId, finalStatus, ev);
      this.notifyFinished(runtime, finalStatus, ev.totalMs / 1000);
      this.broadcast(jobId, { event: "summary", data: ev });
    }
  }

  private finalizeJob(
    runtime: ActiveJobRuntime,
    exitCode: number | null,
    signal: NodeJS.Signals | null,
    spawnErr: string | null,
  ): void {
    const jobId = runtime.spec.jobId;
    if (!this.active.has(jobId)) return;

    this.active.delete(jobId);
    if (runtime.watchdogTimer) clearTimeout(runtime.watchdogTimer);
    if (runtime.killTimer) clearTimeout(runtime.killTimer);

    try {
      if (runtime.pendingTelemetryDb.length > 0) {
        this.repo.appendTelemetryBatch(jobId, runtime.pendingTelemetryDb);
        runtime.pendingTelemetryDb = [];
      }

      if (!runtime.receivedSummary) {
        const elapsedSec = (Date.now() - runtime.startedAtMs) / 1000;
        if (runtime.timedOut) {
          this.repo.markTerminal(jobId, "timed_out", "Solver exceeded server watchdog timeout");
          this.notifyFinished(runtime, "timed_out", elapsedSec);
          this.broadcast(jobId, {
            event: "error",
            data: { jobId, status: "timed_out", message: "Solver exceeded server watchdog timeout" },
          });
        } else if (runtime.cancelRequested) {
          this.repo.markTerminal(jobId, "cancelled", null);
          this.notifyFinished(runtime, "cancelled", elapsedSec);
          this.broadcast(jobId, {
            event: "cancelled",
            data: { jobId, status: "cancelled" },
          });
        } else {
          const errMsg =
            spawnErr ??
            `Solver exited unexpectedly (code=${String(exitCode)}, signal=${String(signal)}): ${runtime.stderrTail.trim()}`;
          this.repo.markTerminal(jobId, "failed", errMsg);
          this.notifyFinished(runtime, "failed", elapsedSec);
          this.broadcast(jobId, {
            event: "error",
            data: { jobId, status: "failed", message: errMsg },
          });
        }
      }
    } finally {
      this.cleanupTempFile(runtime.spec);
      this.drainQueue();
    }
  }

  private notifyFinished(runtime: ActiveJobRuntime, status: JobStatus, cpuSeconds: number): void {
    if (runtime.finishedNotified || !this.opts.onJobFinished) return;
    runtime.finishedNotified = true;
    try {
      this.opts.onJobFinished({
        jobId: runtime.spec.jobId,
        status,
        cpuSeconds: Math.max(0, Number.isFinite(cpuSeconds) ? cpuSeconds : 0),
      });
    } catch (err) {
      this.opts.logger?.warn({ jobId: runtime.spec.jobId, err }, "onJobFinished callback threw");
    }
  }

  private terminateChild(runtime: ActiveJobRuntime): void {
    if (runtime.child.killed || runtime.child.exitCode !== null) return;
    try {
      runtime.child.kill("SIGTERM");
    } catch {
      return;
    }
    if (!runtime.killTimer) {
      runtime.killTimer = setTimeout(() => {
        if (runtime.child.exitCode === null) {
          try {
            runtime.child.kill("SIGKILL");
          } catch {
            return;
          }
        }
      }, this.killGraceMs);
      runtime.killTimer.unref();
    }
  }

  private cleanupTempFile(spec: QueuedJobSpec): void {
    if (!spec.isTempFile) return;
    try {
      fs.unlinkSync(spec.inputFilePath);
    } catch {
      return;
    }
  }

  private broadcast(jobId: string, message: StreamEvent): void {
    const set = this.listeners.get(jobId);
    if (!set) return;
    for (const listener of set) {
      try {
        listener(message);
      } catch {
        continue;
      }
    }
  }
}
