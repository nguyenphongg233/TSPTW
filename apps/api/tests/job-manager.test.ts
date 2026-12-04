import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { SolverConfigSchema } from "@tsptw/shared";
import { openSqliteDatabase } from "../src/db/client.js";
import { JobRepository } from "../src/db/repository.js";
import { JobManager, JobManagerError } from "../src/services/job-manager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SOLVER_BIN = path.join(REPO_ROOT, "build", "tsptw");
const SMALL_INP = path.join(REPO_ROOT, "data", "input", "n20_01.inp");
const SAMPLE_INP = path.join(REPO_ROOT, "data", "input", "n50_01.inp");
const MED_INP = path.join(REPO_ROOT, "data", "input", "n200_med_01.inp");

async function waitForTerminal(repo: JobRepository, jobId: string, timeoutMs = 8000): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const status = repo.getJobStatus(jobId);
    if (status && status !== "queued" && status !== "running") {
      return status;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for job ${jobId}`);
}

describe("JobManager lifecycle, cancellation, queueing, and temp cleanup", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createHarness(maxConcurrentJobs = 1, maxQueueDepth = 2) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-jm-test-"));
    tempDirs.push(dir);
    const db = openSqliteDatabase(path.join(dir, "test.sqlite"));
    const repo = new JobRepository(db, 50);
    const jm = new JobManager(repo, {
      solverBin: SOLVER_BIN,
      tempDir: dir,
      maxConcurrentJobs,
      maxQueueDepth,
    });
    return { dir, db, repo, jm };
  }

  function seedJobRow(repo: JobRepository, jobId: string, cfg = SolverConfigSchema.parse({ timeLimitSec: 0.3 })) {
    repo.createJob({
      id: jobId,
      solver: cfg.solver,
      inputKind: "raw_inp",
      suite: null,
      instanceLabel: "n50_01",
      instanceHash: "hash1",
      n: 50,
      config: cfg,
      coordinateSource: "mds",
      customers: [{ id: 1, e: 0, l: 100, s: 5 }],
      coords: [{ id: 0, x: 0.5, y: 0.5 }],
    });
    return cfg;
  }

  it("completes a real ALNS run, persists snapshots in SQLite, and cleans up temp .inp files", async () => {
    const { dir, db, repo, jm } = createHarness();
    const jobId = crypto.randomUUID();
    const cfg = seedJobRow(repo, jobId, SolverConfigSchema.parse({ timeLimitSec: 0.3, telemetryMs: 50 }));
    const rawInp = fs.readFileSync(SAMPLE_INP, "utf8");

    jm.enqueueJob({ jobId, config: cfg, presetFilePath: null, rawInpToWrite: rawInp });
    const status = await waitForTerminal(repo, jobId);
    expect(status).toBe("completed");

    const detail = repo.getJobById(jobId);
    expect(detail).not.toBeNull();
    expect(detail!.initEvent).not.toBeNull();
    expect(detail!.bestSolutions.length).toBeGreaterThanOrEqual(1);
    expect(detail!.summary?.feasible).toBe(true);

    const remainingTmp = fs.readdirSync(dir).filter((f) => f.endsWith(".inp"));
    expect(remainingTmp).toEqual([]);

    await jm.shutdown();
    db.close();
  });

  it("cancels a running job via SIGTERM and rejects overflow when queue is full", async () => {
    const { db, repo, jm } = createHarness(1, 1);

    const j1 = crypto.randomUUID();
    const c1 = seedJobRow(repo, j1, SolverConfigSchema.parse({ timeLimitSec: 8 }));
    jm.enqueueJob({ jobId: j1, config: c1, presetFilePath: MED_INP, rawInpToWrite: null });

    const j2 = crypto.randomUUID();
    const c2 = seedJobRow(repo, j2, SolverConfigSchema.parse({ timeLimitSec: 2 }));
    jm.enqueueJob({ jobId: j2, config: c2, presetFilePath: SAMPLE_INP, rawInpToWrite: null });

    const j3 = crypto.randomUUID();
    const c3 = seedJobRow(repo, j3, SolverConfigSchema.parse({ timeLimitSec: 2 }));
    expect(() =>
      jm.enqueueJob({ jobId: j3, config: c3, presetFilePath: SAMPLE_INP, rawInpToWrite: null }),
    ).toThrow(JobManagerError);

    expect(jm.cancelJob(j2)).toBe("cancelled");
    await new Promise((r) => setTimeout(r, 150));
    expect(jm.cancelJob(j1)).toBe("cancelled");

    const finalJ1 = await waitForTerminal(repo, j1);
    expect(finalJ1).toBe("cancelled");

    await jm.shutdown();
    db.close();
  });

  it("completes an OR-Tools GLS run via Python streaming runner and persists results", async () => {
    const { dir, db, repo, jm } = createHarness();
    const jobId = crypto.randomUUID();
    const cfg = seedJobRow(
      repo,
      jobId,
      SolverConfigSchema.parse({ solver: "ortools_gls", timeLimitSec: 1.5, telemetryMs: 50 }),
    );
    const rawInp = fs.readFileSync(SMALL_INP, "utf8");

    jm.enqueueJob({ jobId, config: cfg, presetFilePath: null, rawInpToWrite: rawInp });
    const status = await waitForTerminal(repo, jobId);
    expect(status).toBe("completed");

    const detail = repo.getJobById(jobId);
    expect(detail).not.toBeNull();
    expect(detail!.solver).toBe("ortools_gls");
    expect(detail!.initEvent?.solver).toBe("ortools_gls");
    expect(detail!.bestSolutions.length).toBeGreaterThanOrEqual(1);
    expect(detail!.summary?.feasible).toBe(true);

    await jm.shutdown();
    const remainingTmp = fs.readdirSync(dir).filter((f) => f.endsWith(".inp"));
    expect(remainingTmp).toEqual([]);
    db.close();
  });

  it("completes an OR-Tools CP-SAT run via Python streaming runner and persists results", async () => {
    const { dir, db, repo, jm } = createHarness();
    const jobId = crypto.randomUUID();
    const cfg = seedJobRow(
      repo,
      jobId,
      SolverConfigSchema.parse({ solver: "ortools_cpsat", timeLimitSec: 1.5, telemetryMs: 50 }),
    );
    const rawInp = fs.readFileSync(SMALL_INP, "utf8");

    jm.enqueueJob({ jobId, config: cfg, presetFilePath: null, rawInpToWrite: rawInp });
    const status = await waitForTerminal(repo, jobId);
    expect(status).toBe("completed");

    const detail = repo.getJobById(jobId);
    expect(detail).not.toBeNull();
    expect(detail!.solver).toBe("ortools_cpsat");
    expect(detail!.initEvent?.solver).toBe("ortools_cpsat");
    expect(detail!.bestSolutions.length).toBeGreaterThanOrEqual(1);
    expect(detail!.summary?.feasible).toBe(true);

    await jm.shutdown();
    const remainingTmp = fs.readdirSync(dir).filter((f) => f.endsWith(".inp"));
    expect(remainingTmp).toEqual([]);
    db.close();
  });
});
