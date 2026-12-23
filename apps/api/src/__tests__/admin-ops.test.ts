import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer, type BuiltServer } from "../server.js";

function extractCookieValue(
  setCookieHeaders: string | string[] | undefined,
  cookieName: string,
): string | null {
  if (!setCookieHeaders) return null;
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  for (const header of list) {
    if (header.startsWith(`${cookieName}=`)) {
      const firstPart = header.split(";")[0]?.trim() ?? "";
      const eq = firstPart.indexOf("=");
      if (eq > 0) return decodeURIComponent(firstPart.slice(eq + 1));
    }
  }
  return null;
}

function cookieHeader(sid: string): string {
  return `tsptw_sid=${encodeURIComponent(sid)}`;
}

async function registerUser(
  server: BuiltServer,
  email: string,
  password: string,
  displayName: string,
): Promise<{ sid: string; userId: string }> {
  const res = await server.app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email, password, displayName },
  });
  expect(res.statusCode).toBe(201);
  const sid = extractCookieValue(res.headers["set-cookie"], "tsptw_sid");
  expect(sid).toBeTruthy();
  return { sid: sid!, userId: res.json().user.id as string };
}

describe("Admin Operations & RBAC Control Plane", () => {
  let tmpDir: string;
  let server: BuiltServer;
  let fakeSolverPath: string;
  let userSid: string;
  let userId: string;
  let operatorSid: string;
  let operatorId: string;
  let adminSid: string;
  let adminId: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-admin-ops-"));
    fakeSolverPath = path.join(tmpDir, "fake-solver.sh");
    fs.writeFileSync(
      fakeSolverPath,
      "#!/bin/sh\nsleep 30\n",
      { encoding: "utf8", mode: 0o755 },
    );

    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "ops.sqlite"),
        tempDir: tmpDir,
        solverBin: fakeSolverPath,
        cookieSecret: "admin-ops-test-secret-32-bytes-minimum",
        cookieSecure: false,
        maxConcurrentJobs: 1,
        maxQueueDepth: 5,
        rateLimitMax: 500,
        solveRateLimitMax: 100,
        devReturnAuthTokens: true,
        allowSelfServePlanSwitch: false,
      },
    });

    const user = await registerUser(server, "member@ops.local", "Password123!", "Member User");
    userSid = user.sid;
    userId = user.userId;

    const operator = await registerUser(server, "operator@ops.local", "Password123!", "Ops User");
    operatorSid = operator.sid;
    operatorId = operator.userId;
    server.authRepo.updateUserAdmin(operatorId, { role: "operator", planId: "pro" });

    const admin = await registerUser(server, "admin@ops.local", "Password123!", "Admin User");
    adminSid = admin.sid;
    adminId = admin.userId;
    server.authRepo.updateUserAdmin(adminId, { role: "admin", planId: "enterprise" });
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("enforces RBAC across user, operator, and admin roles", async () => {
    const operatorAllowedRoutes = [
      "/api/v1/admin/health",
      "/api/v1/admin/runtime",
      "/api/v1/admin/stats",
      "/api/v1/admin/audit-logs",
    ];
    const adminOnlyRoutes = [
      "/api/v1/admin/users",
      "/api/v1/admin/billing/orders",
      "/api/v1/admin/api-keys",
      "/api/v1/admin/shares",
    ];

    for (const url of [...operatorAllowedRoutes, ...adminOnlyRoutes]) {
      const unauth = await server.app.inject({ method: "GET", url });
      expect(unauth.statusCode).toBe(401);

      const asUser = await server.app.inject({
        method: "GET",
        url,
        headers: { cookie: cookieHeader(userSid) },
      });
      expect(asUser.statusCode).toBe(403);
      expect(asUser.json().error.code).toBe("FORBIDDEN");

      const asAdmin = await server.app.inject({
        method: "GET",
        url,
        headers: { cookie: cookieHeader(adminSid) },
      });
      expect(asAdmin.statusCode).toBe(200);
    }

    for (const url of operatorAllowedRoutes) {
      const asOperator = await server.app.inject({
        method: "GET",
        url,
        headers: { cookie: cookieHeader(operatorSid) },
      });
      expect(asOperator.statusCode).toBe(200);
    }

    for (const url of adminOnlyRoutes) {
      const asOperator = await server.app.inject({
        method: "GET",
        url,
        headers: { cookie: cookieHeader(operatorSid) },
      });
      expect(asOperator.statusCode).toBe(403);
      expect(asOperator.json().error.code).toBe("FORBIDDEN");
    }

    const meRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: cookieHeader(operatorSid) },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.role).toBe("operator");

    const listUsers = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/users?search=operator@ops.local",
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(listUsers.statusCode).toBe(200);
    const opItem = listUsers.json().items[0];
    expect(opItem.role).toBe("operator");
    expect(opItem.mfaEnabled).toBe(false);
    expect(opItem.lockedUntil).toBeNull();

    const healthRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/health",
      headers: { cookie: cookieHeader(operatorSid) },
    });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().solverBinaryAvailable).toBe(true);
    expect(healthRes.json().acceptingNewJobs).toBe(true);
    expect(healthRes.json().sqliteSizeBytes).toBeGreaterThan(0);
    expect(healthRes.json().allowGuestSolve).toBe(true);
    expect(healthRes.json().allowSelfServePlanSwitch).toBe(false);
  });

  it("updates runtime limits, blocks new solves in maintenance mode, promotes and clears queue", async () => {
    const firstSolve = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { cookie: cookieHeader(adminSid) },
      payload: {
        input: { kind: "preset", suite: "generated", name: "n50_01" },
        config: { solver: "alns", timeLimitSec: 15, seed: 1, telemetryMs: 100 },
      },
    });
    expect(firstSolve.statusCode).toBe(202);
    const activeJobId = firstSolve.json().jobId as string;

    const secondSolve = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { cookie: cookieHeader(adminSid) },
      payload: {
        input: { kind: "preset", suite: "generated", name: "n50_01" },
        config: { solver: "alns", timeLimitSec: 15, seed: 2, telemetryMs: 100 },
      },
    });
    expect(secondSolve.statusCode).toBe(202);
    const queuedJobA = secondSolve.json().jobId as string;

    const thirdSolve = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { cookie: cookieHeader(adminSid) },
      payload: {
        input: { kind: "preset", suite: "generated", name: "n50_01" },
        config: { solver: "alns", timeLimitSec: 15, seed: 3, telemetryMs: 100 },
      },
    });
    expect(thirdSolve.statusCode).toBe(202);
    const queuedJobB = thirdSolve.json().jobId as string;

    const promoteRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/jobs/${queuedJobB}/promote`,
      headers: { cookie: cookieHeader(operatorSid) },
    });
    expect(promoteRes.statusCode).toBe(200);

    const runtimeRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/runtime",
      headers: { cookie: cookieHeader(operatorSid) },
    });
    expect(runtimeRes.statusCode).toBe(200);
    const runtime = runtimeRes.json();
    expect(runtime.activeCount).toBe(1);
    expect(runtime.activeJobs[0].jobId).toBe(activeJobId);
    expect(runtime.activeJobs[0].userEmail).toBe("admin@ops.local");
    expect(runtime.queuedCount).toBe(2);
    expect(runtime.queuedJobs[0].jobId).toBe(queuedJobB);
    expect(runtime.queuedJobs[1].jobId).toBe(queuedJobA);

    const pauseRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/admin/runtime",
      headers: { cookie: cookieHeader(operatorSid) },
      payload: { acceptingNewJobs: false, maxQueueDepth: 10 },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.json().acceptingNewJobs).toBe(false);
    expect(pauseRes.json().maxQueueDepth).toBe(10);

    const publicHealth = await server.app.inject({ method: "GET", url: "/api/v1/health" });
    expect(publicHealth.statusCode).toBe(200);
    expect(publicHealth.json().limits.acceptingNewJobs).toBe(false);
    expect(publicHealth.json().limits.maxQueueDepth).toBe(10);

    const blockedSolve = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { cookie: cookieHeader(adminSid) },
      payload: {
        input: { kind: "preset", suite: "generated", name: "n50_01" },
        config: { solver: "alns", timeLimitSec: 5, seed: 4, telemetryMs: 100 },
      },
    });
    expect(blockedSolve.statusCode).toBe(503);
    expect(blockedSolve.json().error.code).toBe("MAINTENANCE_MODE");

    const clearRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/admin/queue/clear",
      headers: { cookie: cookieHeader(operatorSid) },
      payload: { reason: "Maintenance window" },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json().clearedCount).toBe(2);

    const shortKillRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/jobs/${activeJobId}/kill`,
      headers: { cookie: cookieHeader(operatorSid) },
      payload: { reason: "short" },
    });
    expect(shortKillRes.statusCode).toBe(400);

    const killRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/jobs/${activeJobId}/kill`,
      headers: { cookie: cookieHeader(operatorSid) },
      payload: { reason: "Operator terminated stuck process during maintenance" },
    });
    expect(killRes.statusCode).toBe(200);
    expect(killRes.json().status).toBe("cancelled");

    const killAuditRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/audit-logs?action=admin.job_kill",
      headers: { cookie: cookieHeader(operatorSid) },
    });
    expect(killAuditRes.statusCode).toBe(200);
    expect(killAuditRes.json().items[0].metadataJson).toContain(
      "Operator terminated stuck process during maintenance",
    );

    const resumeRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/admin/runtime",
      headers: { cookie: cookieHeader(operatorSid) },
      payload: { acceptingNewJobs: true },
    });
    expect(resumeRes.statusCode).toBe(200);
    expect(resumeRes.json().acceptingNewJobs).toBe(true);

    expect(server.repo.getJobStatus(queuedJobA)).toBe("cancelled");
    expect(server.repo.getJobStatus(queuedJobB)).toBe("cancelled");
  });

  it("approves and fails billing orders and activates user plan", async () => {
    const checkoutA = await server.app.inject({
      method: "POST",
      url: "/api/v1/subscriptions/checkout",
      headers: { cookie: cookieHeader(userSid) },
      payload: { planId: "starter", billingCycle: "monthly" },
    });
    expect(checkoutA.statusCode).toBe(201);
    const orderAId = checkoutA.json().order.id as string;

    const checkoutB = await server.app.inject({
      method: "POST",
      url: "/api/v1/subscriptions/checkout",
      headers: { cookie: cookieHeader(userSid) },
      payload: { planId: "pro", billingCycle: "monthly" },
    });
    expect(checkoutB.statusCode).toBe(201);
    const orderBId = checkoutB.json().order.id as string;

    const listRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/billing/orders?status=pending",
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().total).toBeGreaterThanOrEqual(2);

    const approveRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/billing/orders/${orderAId}/approve`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().order.status).toBe("paid");
    expect(approveRes.json().alreadyPaid).toBe(false);

    const updatedUser = server.authRepo.findUserById(userId);
    expect(updatedUser?.planId).toBe("starter");

    const failRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/billing/orders/${orderBId}/fail`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(failRes.statusCode).toBe(200);
    expect(server.authRepo.findBillingOrderById(orderBId)?.status).toBe("failed");
  });

  it("supports admin revoke-sessions, unlock, reset-mfa, reset-quota, api-keys, and shares management", async () => {
    server.authRepo.recordFailedLogin(userId, 1, 15);
    expect(server.authRepo.findUserById(userId)?.lockedUntil).toBeTruthy();

    const unlockRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/users/${userId}/unlock`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(unlockRes.statusCode).toBe(200);
    expect(server.authRepo.findUserById(userId)?.lockedUntil).toBeNull();

    const ym = new Date().toISOString().slice(0, 7);
    server.authRepo.incrementMonthlyUsage(userId, ym, { solves: 12, cpuSeconds: 45 });
    expect(server.authRepo.getUserMonthlyUsage(userId, ym).solvesCount).toBe(12);

    const resetQuotaRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/users/${userId}/reset-quota`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(resetQuotaRes.statusCode).toBe(200);
    expect(server.authRepo.getUserMonthlyUsage(userId, ym).solvesCount).toBe(0);

    const apiKeyRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: { cookie: cookieHeader(userSid) },
      payload: { name: "Admin Revoke Test", scopes: ["jobs:read"] },
    });
    expect(apiKeyRes.statusCode).toBe(201);
    const keyId = apiKeyRes.json().apiKey.id as string;

    const listKeysRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/api-keys",
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(listKeysRes.statusCode).toBe(200);
    expect(listKeysRes.json().items.some((k: { id: string }) => k.id === keyId)).toBe(true);

    const revokeKeyRes = await server.app.inject({
      method: "DELETE",
      url: `/api/v1/admin/api-keys/${keyId}`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(revokeKeyRes.statusCode).toBe(200);

    const shareJobId = "share-test-job";
    server.repo.createJob({
      id: shareJobId,
      solver: "alns",
      inputKind: "preset",
      suite: "generated",
      instanceLabel: "n50_01",
      instanceHash: "hash",
      n: 50,
      config: {
        solver: "alns",
        timeLimitSec: 1,
        seed: 1,
        telemetryMs: 100,
        elitePoolSize: 10,
        candidateListSize: 20,
        initialTemp: 100,
        coolingRate: 0.995,
        minDestroyRatio: 0.1,
        maxDestroyRatio: 0.3,
        eliteRestartProb: 0.2,
        useLocalSearch: true,
        useAdaptiveWeights: true,
        useElitePool: true,
        enablePartitionCrossover: true,
        enableRandomRemoval: true,
        enableSegmentRemoval: true,
        enableRelatedRemoval: true,
        enableEliteEdgeRemoval: true,
        enableGreedyInsertion: true,
        enableTwoRegret: true,
        enableThreeRegret: true,
        ignoreTimeWindows: false,
      },
      coordinateSource: "mds",
      customers: [],
      coords: [],
      userId,
    });
    const share = server.authRepo.createRouteShare({
      id: "share-id-1",
      tokenHash: "token-hash-1",
      jobId: shareJobId,
      userId,
      label: "Ops Share",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const listSharesRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/shares",
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(listSharesRes.statusCode).toBe(200);
    expect(listSharesRes.json().items.some((s: { id: string }) => s.id === share.id)).toBe(true);

    const revokeShareRes = await server.app.inject({
      method: "DELETE",
      url: `/api/v1/admin/shares/${share.id}`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(revokeShareRes.statusCode).toBe(200);

    const resetMfaRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/users/${userId}/reset-mfa`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(resetMfaRes.statusCode).toBe(200);

    const resetPwRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/users/${userId}/send-password-reset`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(resetPwRes.statusCode).toBe(200);
    expect(resetPwRes.json().ok).toBe(true);

    const [statsRes, usersRes] = await Promise.all([
      server.app.inject({
        method: "GET",
        url: "/api/v1/admin/stats",
        headers: { cookie: cookieHeader(adminSid) },
      }),
      server.app.inject({
        method: "GET",
        url: "/api/v1/admin/users?limit=100",
        headers: { cookie: cookieHeader(adminSid) },
      }),
    ]);
    expect(statsRes.statusCode).toBe(200);
    expect(usersRes.statusCode).toBe(200);
    const sumUserSolves = (
      usersRes.json().items as Array<{ solvesThisMonth: number }>
    ).reduce((acc, u) => acc + u.solvesThisMonth, 0);
    expect(statsRes.json().solvesThisMonth).toBe(sumUserSolves);

    const revokeSessionsRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/admin/users/${userId}/revoke-sessions`,
      headers: { cookie: cookieHeader(adminSid) },
    });
    expect(revokeSessionsRes.statusCode).toBe(200);
    expect(revokeSessionsRes.json().revokedCount).toBeGreaterThanOrEqual(1);

    const meAfterRevoke = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: cookieHeader(userSid) },
    });
    expect(meAfterRevoke.statusCode).toBe(200);
    expect(meAfterRevoke.json().authenticated).toBe(false);
  });
});
