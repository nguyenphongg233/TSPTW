import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { JobStatusSchema } from "@tsptw/shared";
import type { JobRepository } from "../db/repository.js";
import { ValidationError } from "../services/inp-validator.js";
import type { JobManager, StreamEvent } from "../services/job-manager.js";

export interface JobsRouteDeps {
  repo: JobRepository;
  jobManager: JobManager;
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

  typed.get(
    "/api/v1/jobs",
    {
      schema: {
        querystring: ListJobsQuerySchema,
      },
    },
    async (req) => {
      const { items, total } = deps.repo.listJobs({
        limit: req.query.limit,
        offset: req.query.offset,
        status: req.query.status,
        suite: req.query.suite,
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
      schema: {
        params: JobIdParamsSchema,
      },
    },
    async (req) => {
      const job = deps.repo.getJobById(req.params.id);
      if (!job) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${req.params.id}' was not found`);
      }
      return job;
    },
  );

  typed.post(
    "/api/v1/jobs/:id/cancel",
    {
      schema: {
        params: JobIdParamsSchema,
      },
    },
    async (req) => {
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

  typed.get(
    "/api/v1/jobs/:id/stream",
    {
      schema: {
        params: JobIdParamsSchema,
      },
    },
    async (req, reply) => {
      const jobId = req.params.id;
      const job = deps.repo.getJobById(jobId);
      if (!job) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${jobId}' was not found`);
      }

      const rawLastId = req.headers["last-event-id"];
      const parsedLastSeq =
        typeof rawLastId === "string" && /^\d+$/.test(rawLastId.trim())
          ? Number.parseInt(rawLastId.trim(), 10)
          : 0;

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });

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
