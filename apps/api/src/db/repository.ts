import type { DatabaseSync } from "node:sqlite";
import {
  SolverConfigSchema,
  type BestSolutionPayload,
  type Coordinate2D,
  type CoordinateSource,
  type CustomerWindow,
  type InitEvent,
  type JobDetail,
  type JobListItem,
  type JobStatus,
  type SolverConfig,
  type SolverEngine,
  type SummaryEvent,
  type TelemetryEvent,
} from "@tsptw/shared";
import { runInTransaction } from "./client.js";

export interface CreateJobInput {
  id: string;
  solver: SolverEngine;
  inputKind: "preset" | "raw_inp" | "structured";
  suite: string | null;
  instanceLabel: string;
  instanceHash: string;
  n: number;
  config: SolverConfig;
  coordinateSource: CoordinateSource;
  customers: CustomerWindow[];
  coords: Coordinate2D[];
  userId?: string | null;
  guestIpHash?: string | null;
}

export interface JobOwner {
  userId: string | null;
  guestIpHash: string | null;
}

export interface ListJobsQuery {
  limit: number;
  offset: number;
  status?: JobStatus;
  suite?: string;
  userId?: string | null;
  guestIpHash?: string | null;
  includeAll?: boolean;
}

type DbRow = Record<string, unknown>;

function mapJobListItem(row: DbRow): JobListItem {
  let config: SolverConfig | undefined;
  if (typeof row.config_json === "string" && row.config_json.length > 0) {
    try {
      const parsed = SolverConfigSchema.safeParse(JSON.parse(row.config_json));
      if (parsed.success) {
        config = parsed.data;
      }
    } catch {}
  }

  return {
    id: String(row.id),
    status: row.status as JobStatus,
    solver: row.solver as SolverEngine,
    inputKind: row.input_kind as "preset" | "raw_inp" | "structured",
    suite: row.suite === null ? null : String(row.suite),
    instanceLabel: String(row.instance_label),
    instanceHash: String(row.instance_hash),
    n: Number(row.n),
    seed: Number(row.seed),
    timeLimitSec: Number(row.time_limit_sec),
    coordinateSource: row.coordinate_source as CoordinateSource,
    feasible: row.feasible === null ? null : Number(row.feasible) === 1,
    bestCost: row.best_cost === null ? null : Number(row.best_cost),
    completionTime: row.completion_time === null ? null : Number(row.completion_time),
    totalIters: row.total_iters === null ? null : Number(row.total_iters),
    totalMs: row.total_ms === null ? null : Number(row.total_ms),
    timeToBestMs: row.time_to_best_ms === null ? null : Number(row.time_to_best_ms),
    createdAt: String(row.created_at),
    startedAt: row.started_at === null ? null : String(row.started_at),
    finishedAt: row.finished_at === null ? null : String(row.finished_at),
    errorMessage: row.error_message === null ? null : String(row.error_message),
    config,
  };
}

export class JobRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly maxStoredJobs: number,
  ) {}

  createJob(input: CreateJobInput): void {
    const now = new Date().toISOString();
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO jobs (
            id, status, solver, input_kind, suite, instance_label, instance_hash,
            n, seed, time_limit_sec, coordinate_source,
            config_json, customers_json, coords_json, created_at,
            user_id, guest_ip_hash
          ) VALUES (?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.solver,
          input.inputKind,
          input.suite,
          input.instanceLabel,
          input.instanceHash,
          input.n,
          input.config.seed,
          input.config.timeLimitSec,
          input.coordinateSource,
          JSON.stringify(input.config),
          JSON.stringify(input.customers),
          JSON.stringify(input.coords),
          now,
          input.userId ?? null,
          input.guestIpHash ?? null,
        );
      this.pruneOldJobsInternal();
    });
  }

  markRunning(jobId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?")
      .run(now, jobId);
  }

  saveInitEvent(jobId: string, event: InitEvent): void {
    this.db
      .prepare("UPDATE jobs SET init_event_json = ? WHERE id = ?")
      .run(JSON.stringify(event), jobId);
  }

  appendBestSolution(jobId: string, payload: BestSolutionPayload): void {
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO best_solutions (
            job_id, seq, iter, elapsed_ms, travel_cost, completion_time,
            waiting_time, feasible, source, destroy_op, repair_op,
            route_json, finish_time_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          jobId,
          payload.seq,
          payload.iter,
          payload.elapsedMs,
          payload.travelCost,
          payload.completionTime,
          payload.waitingTime,
          payload.feasible ? 1 : 0,
          payload.source,
          payload.destroyOp,
          payload.repairOp,
          JSON.stringify(payload.route),
          JSON.stringify(payload.finishTime),
        );
      this.db
        .prepare(
          `UPDATE jobs
           SET feasible = ?, best_cost = ?, completion_time = ?, time_to_best_ms = ?
           WHERE id = ?`,
        )
        .run(
          payload.feasible ? 1 : 0,
          payload.travelCost,
          payload.completionTime,
          payload.elapsedMs,
          jobId,
        );
    });
  }

  appendTelemetryBatch(jobId: string, events: TelemetryEvent[]): void {
    if (events.length === 0) return;
    runInTransaction(this.db, () => {
      const stmt = this.db.prepare(
        `INSERT INTO telemetry_samples (job_id, iter, elapsed_ms, payload_json)
         VALUES (?, ?, ?, ?)`,
      );
      for (const ev of events) {
        stmt.run(jobId, ev.iter, ev.elapsedMs, JSON.stringify(ev));
      }
    });
  }

  completeWithSummary(jobId: string, status: JobStatus, summary: SummaryEvent): void {
    const now = new Date().toISOString();
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE jobs
           SET status = ?,
               summary_json = ?,
               feasible = ?,
               best_cost = ?,
               completion_time = ?,
               total_iters = ?,
               total_ms = ?,
               time_to_best_ms = ?,
               finished_at = ?
           WHERE id = ?`,
        )
        .run(
          status,
          JSON.stringify(summary),
          summary.feasible ? 1 : 0,
          summary.bestSolution ? summary.bestSolution.travelCost : null,
          summary.bestSolution ? summary.bestSolution.completionTime : null,
          summary.totalIters,
          summary.totalMs,
          summary.timeToBestMs,
          now,
          jobId,
        );
      this.pruneOldJobsInternal();
    });
  }

  markTerminal(jobId: string, status: JobStatus, errorMessage: string | null = null): void {
    const now = new Date().toISOString();
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE jobs
           SET status = ?, error_message = COALESCE(?, error_message), finished_at = COALESCE(finished_at, ?)
           WHERE id = ?`,
        )
        .run(status, errorMessage, now, jobId);
      this.pruneOldJobsInternal();
    });
  }

  markOrphanedJobsFailed(): number {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE jobs
         SET status = 'failed',
             error_message = COALESCE(error_message, 'Interrupted by API server restart'),
             finished_at = COALESCE(finished_at, ?)
         WHERE status IN ('queued', 'running')`,
      )
      .run(now);
    return Number(res.changes ?? 0);
  }

  getJobById(jobId: string): JobDetail | null {
    const row = this.db.prepare("SELECT * FROM jobs WHERE id = ?").get(jobId) as DbRow | undefined;
    if (!row) return null;

    const bestRows = this.db
      .prepare("SELECT * FROM best_solutions WHERE job_id = ? ORDER BY seq ASC")
      .all(jobId) as DbRow[];
    const bestSolutions: BestSolutionPayload[] = bestRows.map((b) => ({
      seq: Number(b.seq),
      iter: Number(b.iter),
      elapsedMs: Number(b.elapsed_ms),
      travelCost: Number(b.travel_cost),
      completionTime: Number(b.completion_time),
      waitingTime: Number(b.waiting_time),
      feasible: Number(b.feasible) === 1,
      source: String(b.source),
      destroyOp: b.destroy_op === null ? null : String(b.destroy_op),
      repairOp: b.repair_op === null ? null : String(b.repair_op),
      route: JSON.parse(String(b.route_json)) as number[],
      finishTime: JSON.parse(String(b.finish_time_json)) as number[],
    }));

    const teleRows = this.db
      .prepare("SELECT payload_json FROM telemetry_samples WHERE job_id = ? ORDER BY id ASC")
      .all(jobId) as DbRow[];
    const telemetry: TelemetryEvent[] = teleRows.map(
      (t) => JSON.parse(String(t.payload_json)) as TelemetryEvent,
    );

    const base = mapJobListItem(row);
    return {
      ...base,
      config: JSON.parse(String(row.config_json)) as SolverConfig,
      customers: JSON.parse(String(row.customers_json)) as CustomerWindow[],
      coords: JSON.parse(String(row.coords_json)) as Coordinate2D[],
      initEvent: row.init_event_json
        ? (JSON.parse(String(row.init_event_json)) as InitEvent)
        : null,
      bestSolutions,
      telemetry,
      summary: row.summary_json
        ? (JSON.parse(String(row.summary_json)) as SummaryEvent)
        : null,
    };
  }

  getJobStatus(jobId: string): JobStatus | null {
    const row = this.db
      .prepare("SELECT status FROM jobs WHERE id = ?")
      .get(jobId) as DbRow | undefined;
    return row ? (row.status as JobStatus) : null;
  }

  getJobOwner(jobId: string): JobOwner | null {
    const row = this.db
      .prepare("SELECT user_id, guest_ip_hash FROM jobs WHERE id = ?")
      .get(jobId) as DbRow | undefined;
    if (!row) return null;
    return {
      userId: row.user_id === null || row.user_id === undefined ? null : String(row.user_id),
      guestIpHash:
        row.guest_ip_hash === null || row.guest_ip_hash === undefined
          ? null
          : String(row.guest_ip_hash),
    };
  }

  deleteJob(jobId: string): boolean {
    const res = this.db.prepare("DELETE FROM jobs WHERE id = ?").run(jobId);
    return Number(res.changes ?? 0) > 0;
  }

  pruneExpiredJobsByRetention(): number {
    const res = this.db
      .prepare(
        `DELETE FROM jobs
         WHERE status NOT IN ('queued', 'running')
           AND id IN (
             SELECT j.id
             FROM jobs j
             LEFT JOIN users u ON u.id = j.user_id
             LEFT JOIN plans p ON p.id = COALESCE(u.plan_id, 'guest')
             WHERE j.status NOT IN ('queued', 'running')
               AND p.history_retention_days IS NOT NULL
               AND datetime(j.created_at) < datetime('now', '-' || p.history_retention_days || ' days')
           )`,
      )
      .run();
    return Number(res.changes ?? 0);
  }

  listJobs(query: ListJobsQuery): { items: JobListItem[]; total: number } {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (!query.includeAll) {
      if (query.userId) {
        conditions.push("user_id = ?");
        params.push(query.userId);
      } else if (query.guestIpHash) {
        conditions.push("user_id IS NULL AND (guest_ip_hash = ? OR guest_ip_hash IS NULL)");
        params.push(query.guestIpHash);
      }
    }
    if (query.status) {
      conditions.push("status = ?");
      params.push(query.status);
    }
    if (query.suite) {
      conditions.push("suite = ?");
      params.push(query.suite);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM jobs ${whereClause}`)
      .get(...params) as DbRow;
    const total = Number(countRow.cnt ?? 0);

    const rows = this.db
      .prepare(
        `SELECT
           id, status, solver, input_kind, suite, instance_label, instance_hash,
           n, seed, time_limit_sec, coordinate_source, config_json,
           feasible, best_cost, completion_time, total_iters, total_ms, time_to_best_ms,
           created_at, started_at, finished_at, error_message
         FROM jobs
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, query.limit, query.offset) as DbRow[];

    return {
      items: rows.map(mapJobListItem),
      total,
    };
  }

  private pruneOldJobsInternal(): void {
    if (this.maxStoredJobs <= 0) return;
    this.db
      .prepare(
        `DELETE FROM jobs
         WHERE id IN (
           SELECT id FROM jobs
           WHERE status NOT IN ('queued', 'running')
           ORDER BY created_at DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .run(this.maxStoredJobs);
  }
}
