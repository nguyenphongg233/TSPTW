import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { DeleteJobResponseSchema, JobStatusSchema } from "@tsptw/shared";
import type { JobRepository } from "../db/repository.js";
import { requireScope } from "../middleware/auth.js";
import { sha256Hex, type AuthService } from "../services/auth-service.js";
import type { JobMatrixCache } from "../services/geo-routing.js";
import { ValidationError } from "../services/inp-validator.js";
import type { JobManager, StreamEvent } from "../services/job-manager.js";
import type { PresetLoader } from "../services/preset-loader.js";

export interface JobsRouteDeps {
  repo: JobRepository;
  jobManager: JobManager;
  presetLoader?: PresetLoader;
  jobMatrixCache?: JobMatrixCache;
  authService?: AuthService;
}

const ListJobsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  status: JobStatusSchema.optional(),
  suite: z.string().min(1).max(64).optional(),
});

const JobIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

const JobScheduleQuerySchema = z.object({
  seq: z.coerce.number().int().positive().optional(),
});

function formatSseMessage(event: string, data: unknown, id?: string): string {
  let out = "";
  if (id !== undefined) {
    out += `id: ${id}\n`;
  }
  out += `event: ${event}\n`;
  out += `data: ${JSON.stringify(data)}\n\n`;
  return out;
}

export function registerJobsRoutes(app: FastifyInstance, deps: JobsRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  const assertCanAccessJob = (
    req: FastifyRequest,
    reply: FastifyReply,
    jobId: string,
  ): boolean => {
    const owner = deps.repo.getJobOwner(jobId);
    if (!owner) {
      void reply.code(404).send({
        error: {
          code: "JOB_NOT_FOUND",
          message: `Job '${jobId}' was not found`,
        },
      });
      return false;
    }

    if (req.auth?.isLegacyAdminKey || req.auth?.user?.role === "admin") {
      return true;
    }

    if (req.auth?.user) {
      if (owner.userId === req.auth.user.id) {
        return true;
      }
      void reply.code(403).send({
        error: {
          code: "FORBIDDEN",
          message: "You do not have permission to access this job",
        },
      });
      return false;
    }

    const guestIpHash = sha256Hex(req.ip || "127.0.0.1");
    if (
      owner.userId === null &&
      owner.guestIpHash !== null &&
      owner.guestIpHash === guestIpHash
    ) {
      return true;
    }

    void reply.code(403).send({
      error: {
        code: "FORBIDDEN",
        message: "You do not have permission to access this job",
      },
    });
    return false;
  };

  typed.get(
    "/api/v1/jobs",
    {
      preHandler: requireScope("jobs:read"),
      schema: {
        querystring: ListJobsQuerySchema,
      },
    },
    async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      const isPrivilegedAdmin = Boolean(
        req.auth?.isLegacyAdminKey || req.auth?.user?.role === "admin",
      );
      const listFilter = isPrivilegedAdmin
        ? { includeAll: true }
        : req.auth?.user
          ? { userId: req.auth.user.id }
          : { guestIpHash: sha256Hex(req.ip || "127.0.0.1") };

      const { items, total } = deps.repo.listJobs({
        limit: req.query.limit,
        offset: req.query.offset,
        status: req.query.status,
        suite: req.query.suite,
        ...listFilter,
      });
      return {
        items,
        total,
        limit: req.query.limit,
        offset: req.query.offset,
      };
    },
  );

  typed.get(
    "/api/v1/jobs/:id",
    {
      preHandler: requireScope("jobs:read"),
      schema: {
        params: JobIdParamsSchema,
      },
    },
    async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!assertCanAccessJob(req, reply, req.params.id)) return reply;
      const job = deps.repo.getJobById(req.params.id);
      if (!job) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${req.params.id}' was not found`);
      }
      return job;
    },
  );

  typed.get(
    "/api/v1/jobs/:id/schedule",
    {
      preHandler: requireScope("jobs:read"),
      schema: {
        params: JobIdParamsSchema,
        querystring: JobScheduleQuerySchema,
      },
    },
    async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!assertCanAccessJob(req, reply, req.params.id)) return reply;
      const job = deps.repo.getJobById(req.params.id);
      if (!job) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${req.params.id}' was not found`);
      }

      if (job.bestSolutions.length === 0) {
        throw new ValidationError(
          404,
          "SNAPSHOT_NOT_FOUND",
          `Job '${req.params.id}' has no solution snapshots`,
        );
      }

      const snapshot =
        req.query.seq !== undefined
          ? job.bestSolutions.find((s) => s.seq === req.query.seq)
          : job.bestSolutions[job.bestSolutions.length - 1];

      if (!snapshot) {
        throw new ValidationError(
          404,
          "SNAPSHOT_NOT_FOUND",
          `Snapshot seq=${req.query.seq} was not found for job '${req.params.id}'`,
        );
      }

      const customerMap = new Map(job.customers.map((c) => [c.id, c]));

      let travelMatrix: number[] | null = null;
      let totalNodes = job.n + 1;
      if (job.inputKind === "preset" && job.suite && deps.presetLoader) {
        const prefix = `${job.suite}/`;
        const presetName = job.instanceLabel.startsWith(prefix)
          ? job.instanceLabel.slice(prefix.length)
          : job.instanceLabel;
        const loaded = deps.presetLoader.loadPresetProblem(
          job.suite,
          presetName,
          Math.max(job.n, 1000),
        );
        if (loaded && loaded.problem.n === job.n) {
          travelMatrix = loaded.problem.travelMatrix;
          totalNodes = loaded.problem.n + 1;
        }
      }
      if (!travelMatrix && deps.jobMatrixCache) {
        const cachedMatrix = deps.jobMatrixCache.get(job.id);
        if (cachedMatrix && cachedMatrix.n === job.n) {
          travelMatrix = cachedMatrix.travelMatrix;
          totalNodes = cachedMatrix.n + 1;
        }
      }

      const stops = snapshot.route.map((customerId, idx) => {
        const customer = customerMap.get(customerId);
        const e = customer?.e ?? 0;
        const l = customer?.l ?? 0;
        const s = customer?.s ?? 0;
        const finish = snapshot.finishTime[idx] ?? 0;
        const prevFinish = idx === 0 ? 0 : (snapshot.finishTime[idx - 1] ?? 0);
        const start = finish - s;

        let arrival: number;
        if (travelMatrix) {
          const prevNode = idx === 0 ? 0 : snapshot.route[idx - 1]!;
          const arcTravel = travelMatrix[prevNode * totalNodes + customerId] ?? 0;
          arrival = prevFinish + arcTravel;
        } else {
          arrival = start > e ? start : Math.min(start, prevFinish);
        }

        const wait = Math.max(0, start - arrival);
        const slack = l - finish;

        return {
          order: idx + 1,
          customerId,
          e,
          l,
          s,
          arrival,
          wait,
          start,
          finish,
          slack,
        };
      });

      return {
        jobId: job.id,
        seq: snapshot.seq,
        feasible: snapshot.feasible,
        travelCost: snapshot.travelCost,
        completionTime: snapshot.completionTime,
        waitingTime: snapshot.waitingTime,
        stops,
      };
    },
  );

  typed.post(
    "/api/v1/jobs/:id/cancel",
    {
      preHandler: requireScope("jobs:write"),
      schema: {
        params: JobIdParamsSchema,
      },
    },
    async (req, reply) => {
      if (!assertCanAccessJob(req, reply, req.params.id)) return reply;
      const status = deps.jobManager.cancelJob(req.params.id);
      if (!status) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${req.params.id}' was not found`);
      }
      return {
        jobId: req.params.id,
        status,
      };
    },
  );

  typed.delete(
    "/api/v1/jobs/:id",
    {
      preHandler: requireScope("jobs:write"),
      schema: {
        params: JobIdParamsSchema,
        response: {
          200: DeleteJobResponseSchema,
        },
      },
    },
    async (req, reply) => {
      const jobId = req.params.id;
      if (!assertCanAccessJob(req, reply, jobId)) return reply;
      if (deps.jobManager.isJobActiveOrQueued(jobId)) {
        deps.jobManager.cancelJob(jobId);
      }
      deps.repo.deleteJob(jobId);
      return { ok: true, jobId };
    },
  );

  typed.get(
    "/api/v1/jobs/:id/stream",
    {
      preHandler: requireScope("jobs:read"),
      schema: {
        params: JobIdParamsSchema,
      },
    },
    async (req, reply) => {
      const jobId = req.params.id;
      if (!assertCanAccessJob(req, reply, jobId)) return reply;
      const job = deps.repo.getJobById(jobId);
      if (!job) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${jobId}' was not found`);
      }

      const rawLastId = req.headers["last-event-id"];
      const parsedLastSeq =
        typeof rawLastId === "string" && /^\d+$/.test(rawLastId.trim())
          ? Number.parseInt(rawLastId.trim(), 10)
          : 0;

      const existingHeaders = reply.getHeaders();
      const sseHeaders: Record<string, string | number | string[]> = {};
      for (const [k, v] of Object.entries(existingHeaders)) {
        if (v !== undefined) {
          sseHeaders[k.toLowerCase()] = v;
        }
      }
      if (!sseHeaders["access-control-allow-origin"]) {
        delete sseHeaders["access-control-allow-credentials"];
        if (!req.headers.origin) {
          sseHeaders["access-control-allow-origin"] = "*";
        }
      } else if (sseHeaders["access-control-allow-origin"] !== "*") {
        sseHeaders["access-control-allow-credentials"] = "true";
        if (!sseHeaders["vary"]) {
          sseHeaders["vary"] = "Origin";
        }
      }
      sseHeaders["content-type"] = "text/event-stream; charset=utf-8";
      sseHeaders["cache-control"] = "no-cache, no-transform";
      sseHeaders["connection"] = "keep-alive";
      sseHeaders["x-accel-buffering"] = "no";

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, sseHeaders);

      let closed = false;
      let highestSentSeq = parsedLastSeq;
      let initSent = false;

      const safeWrite = (chunk: string): void => {
        if (closed || raw.writableEnded) return;
        raw.write(chunk);
      };

      const closeStream = (): void => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        if (!raw.writableEnded) {
          raw.end();
        }
      };

      const bufferedLive: StreamEvent[] = [];
      let replaying = true;

      const forwardEvent = (msg: StreamEvent): void => {
        if (closed) return;
        if (msg.event === "init") {
          if (initSent) return;
          initSent = true;
          safeWrite(formatSseMessage("init", msg.data));
          return;
        }
        if (msg.event === "best_solution" && msg.data.type === "best_solution") {
          if (msg.data.seq <= highestSentSeq) return;
          highestSentSeq = msg.data.seq;
          safeWrite(formatSseMessage("best_solution", msg.data, String(msg.data.seq)));
          return;
        }
        if (msg.event === "telemetry") {
          safeWrite(formatSseMessage("telemetry", msg.data));
          return;
        }
        if (msg.event === "summary") {
          safeWrite(formatSseMessage("summary", msg.data));
          closeStream();
          return;
        }
        if (msg.event === "cancelled" || msg.event === "error") {
          safeWrite(formatSseMessage(msg.event, msg.data));
          closeStream();
        }
      };

      const unsubscribe = deps.jobManager.subscribe(jobId, (msg) => {
        if (replaying) {
          bufferedLive.push(msg);
        } else {
          forwardEvent(msg);
        }
      });

      const heartbeat = setInterval(() => {
        safeWrite(": heartbeat\n\n");
      }, 15_000);
      heartbeat.unref();

      req.raw.on("close", () => {
        closeStream();
      });

      const freshJob = deps.repo.getJobById(jobId);
      if (freshJob) {
        if (freshJob.initEvent && !initSent) {
          initSent = true;
          safeWrite(formatSseMessage("init", freshJob.initEvent));
        }
        for (const snap of freshJob.bestSolutions) {
          if (snap.seq > highestSentSeq) {
            highestSentSeq = snap.seq;
            safeWrite(
              formatSseMessage(
                "best_solution",
                { v: 1, type: "best_solution", ...snap },
                String(snap.seq),
              ),
            );
          }
        }

        const isTerminal =
          freshJob.status === "completed" ||
          freshJob.status === "infeasible" ||
          freshJob.status === "cancelled" ||
          freshJob.status === "failed" ||
          freshJob.status === "timed_out";

        if (!isTerminal && !deps.jobManager.isJobActiveOrQueued(jobId)) {
          const msg = "Job process is no longer active (server restarted)";
          deps.repo.markTerminal(jobId, "failed", msg);
          safeWrite(formatSseMessage("error", { jobId, status: "failed", message: msg }));
          closeStream();
          return;
        }

        if (isTerminal) {
          if (freshJob.summary) {
            safeWrite(formatSseMessage("summary", freshJob.summary));
          } else if (freshJob.status === "cancelled") {
            safeWrite(formatSseMessage("cancelled", { jobId, status: "cancelled" }));
          } else {
            safeWrite(
              formatSseMessage("error", {
                jobId,
                status: freshJob.status,
                message: freshJob.errorMessage ?? "Job ended without summary",
              }),
            );
          }
          closeStream();
          return;
        }
      }

      replaying = false;
      for (const msg of bufferedLive) {
        forwardEvent(msg);
      }
      bufferedLive.length = 0;
    },
  );
}
