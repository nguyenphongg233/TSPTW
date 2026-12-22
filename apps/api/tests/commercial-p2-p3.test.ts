import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer, type BuiltServer } from "../src/server.js";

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
  userAgent = "vitest-agent/1.0",
) {
  const res = await server.app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    headers: { "user-agent": userAgent },
    payload: { email, password, displayName },
  });
  expect(res.statusCode).toBe(201);
  const sid = extractCookieValue(res.headers["set-cookie"], "tsptw_sid");
  expect(sid).toBeTruthy();
  return { sid: sid!, body: res.json() };
}

async function loginUser(
  server: BuiltServer,
  email: string,
  password: string,
  userAgent = "vitest-agent/1.0",
) {
  const res = await server.app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    headers: { "user-agent": userAgent },
    payload: { email, password },
  });
  return { res, sid: extractCookieValue(res.headers["set-cookie"], "tsptw_sid") };
}

describe("Commercial P2 & P3 API (API Keys, Sessions, Plans, Admin, Recovery & Verification)", () => {
  let tmpDir: string;
  let server: BuiltServer;
  let adminSid: string;
  let adminId: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p2-p3-test-"));
    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "p2p3.sqlite"),
        tempDir: tmpDir,
        cookieSecret: "test-cookie-secret-p2p3-32-bytes-min",
        cookieSecure: false,
        webBaseUrl: "http://localhost:3000",
        adminSeedEmail: "admin@tsptw.local",
        adminSeedPassword: "AdminPassword123!",
        devReturnAuthTokens: true,
        authRateLimitMax: 200,
        rateLimitMax: 1000,
      },
    });

    const adminLogin = await loginUser(server, "admin@tsptw.local", "AdminPassword123!");
    expect(adminLogin.res.statusCode).toBe(200);
    adminSid = adminLogin.sid!;
    adminId = adminLogin.res.json().user.id;
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("Plans & Subscriptions", () => {
    it("lists public plans excluding guest in display order", async () => {
      const res = await server.app.inject({ method: "GET", url: "/api/v1/plans" });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.plans.map((p: { id: string }) => p.id)).toEqual([
        "free",
        "starter",
        "pro",
        "enterprise",
      ]);
    });

    it("requires auth for subscriptions/me and supports self-serve plan changes", async () => {
      const unauth = await server.app.inject({ method: "GET", url: "/api/v1/subscriptions/me" });
      expect(unauth.statusCode).toBe(401);

      const { sid } = await registerUser(server, "sub@example.com", "Password123!", "Sub User");
      const meRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/subscriptions/me",
        headers: { cookie: cookieHeader(sid) },
      });
      expect(meRes.statusCode).toBe(200);
      expect(meRes.json().plan.id).toBe("free");
      expect(meRes.json().subscription).toBeNull();

      const upgradeRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/subscriptions/change",
        headers: { cookie: cookieHeader(sid) },
        payload: { planId: "starter" },
      });
      expect(upgradeRes.statusCode).toBe(200);
      expect(upgradeRes.json().plan.id).toBe("starter");
      expect(upgradeRes.json().subscription.planId).toBe("starter");
      expect(upgradeRes.json().subscription.status).toBe("active");
      expect(upgradeRes.json().subscription.provider).toBe("self_serve");
    });
  });

  describe("API Keys CRUD, Quotas, Bearer Auth & Rotation", () => {
    it("enforces maxApiKeys limit, authenticates with Bearer sk_live_, rotates at capacity, and revokes", async () => {
      const unauth = await server.app.inject({ method: "GET", url: "/api/v1/api-keys" });
      expect(unauth.statusCode).toBe(401);

      const userA = await registerUser(server, "keys-a@example.com", "Password123!", "Keys A");
      const userB = await registerUser(server, "keys-b@example.com", "Password123!", "Keys B");

      const freeAttempt = await server.app.inject({
        method: "POST",
        url: "/api/v1/api-keys",
        headers: { cookie: cookieHeader(userA.sid) },
        payload: { name: "Blocked Key" },
      });
      expect(freeAttempt.statusCode).toBe(403);
      expect(freeAttempt.json().error.code).toBe("API_KEY_LIMIT_EXCEEDED");

      const upgradeA = await server.app.inject({
        method: "POST",
        url: "/api/v1/subscriptions/change",
        headers: { cookie: cookieHeader(userA.sid) },
        payload: { planId: "starter" },
      });
      expect(upgradeA.statusCode).toBe(200);

      const create1 = await server.app.inject({
        method: "POST",
        url: "/api/v1/api-keys",
        headers: { cookie: cookieHeader(userA.sid) },
        payload: { name: "Primary Key", scopes: ["solve:write", "jobs:read"], expiresInDays: 30 },
      });
      expect(create1.statusCode).toBe(201);
      const body1 = create1.json();
      expect(body1.rawKey).toMatch(/^sk_live_/);
      expect(body1.apiKey.keyPrefix).toBe(body1.rawKey.slice(0, 14));
      expect(body1.apiKey.expiresAt).toBeTruthy();

      const create2 = await server.app.inject({
        method: "POST",
        url: "/api/v1/api-keys",
        headers: { cookie: cookieHeader(userA.sid) },
        payload: { name: "Secondary Key" },
      });
      expect(create2.statusCode).toBe(201);
      const body2 = create2.json();

      const create3 = await server.app.inject({
        method: "POST",
        url: "/api/v1/api-keys",
        headers: { cookie: cookieHeader(userA.sid) },
        payload: { name: "Over Limit Key" },
      });
      expect(create3.statusCode).toBe(403);
      expect(create3.json().error.code).toBe("API_KEY_LIMIT_EXCEEDED");

      const listRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/api-keys",
        headers: { cookie: cookieHeader(userA.sid) },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().maxApiKeys).toBe(2);
      expect(listRes.json().items).toHaveLength(2);
      expect(listRes.json().items[0]).not.toHaveProperty("rawKey");
      expect(listRes.json().items[0]).not.toHaveProperty("keyHash");

      const bearerMe = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: `Bearer ${body1.rawKey}` },
      });
      expect(bearerMe.statusCode).toBe(200);
      expect(bearerMe.json().authenticated).toBe(true);
      expect(bearerMe.json().user.email).toBe("keys-a@example.com");

      const crossDelete = await server.app.inject({
        method: "DELETE",
        url: `/api/v1/api-keys/${body1.apiKey.id}`,
        headers: { cookie: cookieHeader(userB.sid) },
      });
      expect(crossDelete.statusCode).toBe(404);

      const rotateRes = await server.app.inject({
        method: "POST",
        url: `/api/v1/api-keys/${body1.apiKey.id}/rotate`,
        headers: { cookie: cookieHeader(userA.sid) },
      });
      expect(rotateRes.statusCode).toBe(200);
      const rotated = rotateRes.json();
      expect(rotated.rawKey).toMatch(/^sk_live_/);
      expect(rotated.rawKey).not.toBe(body1.rawKey);
      expect(rotated.apiKey.name).toBe("Primary Key");
      expect(rotated.apiKey.scopes).toEqual(["solve:write", "jobs:read"]);

      const oldKeyUse = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: `Bearer ${body1.rawKey}` },
      });
      expect(oldKeyUse.statusCode).toBe(401);

      const newKeyUse = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: `Bearer ${rotated.rawKey}` },
      });
      expect(newKeyUse.statusCode).toBe(200);

      const revokeRes = await server.app.inject({
        method: "DELETE",
        url: `/api/v1/api-keys/${body2.apiKey.id}`,
        headers: { cookie: cookieHeader(userA.sid) },
      });
      expect(revokeRes.statusCode).toBe(200);
      expect(revokeRes.json()).toEqual({ ok: true });

      const revokeAgain = await server.app.inject({
        method: "DELETE",
        url: `/api/v1/api-keys/${body2.apiKey.id}`,
        headers: { cookie: cookieHeader(userA.sid) },
      });
      expect(revokeAgain.statusCode).toBe(404);
      expect(revokeAgain.json().error.code).toBe("API_KEY_NOT_FOUND");
    });
  });

  describe("Sessions List & Revoke", () => {
    it("lists active sessions with isCurrent and revokes another session", async () => {
      await registerUser(server, "sess@example.com", "Password123!", "Sess User", "browser-1");
      const login2 = await loginUser(server, "sess@example.com", "Password123!", "browser-2");
      const login3 = await loginUser(server, "sess@example.com", "Password123!", "browser-3");
      expect(login2.res.statusCode).toBe(200);
      expect(login3.res.statusCode).toBe(200);

      const listRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/sessions",
        headers: { cookie: cookieHeader(login3.sid!) },
      });
      expect(listRes.statusCode).toBe(200);
      const items = listRes.json().items as Array<{
        id: string;
        userAgent: string | null;
        isCurrent: boolean;
      }>;
      expect(items.length).toBeGreaterThanOrEqual(2);
      const currentSessions = items.filter((s) => s.isCurrent);
      expect(currentSessions).toHaveLength(1);
      expect(currentSessions[0]!.userAgent).toBe("browser-3");

      const otherSession = items.find((s) => s.userAgent === "browser-2");
      expect(otherSession).toBeTruthy();

      const delRes = await server.app.inject({
        method: "DELETE",
        url: `/api/v1/auth/sessions/${otherSession!.id}`,
        headers: { cookie: cookieHeader(login3.sid!) },
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json()).toEqual({ ok: true });

      const meWithRevoked = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { cookie: cookieHeader(login2.sid!) },
      });
      expect(meWithRevoked.statusCode).toBe(200);
      expect(meWithRevoked.json().authenticated).toBe(false);

      const delMissing = await server.app.inject({
        method: "DELETE",
        url: "/api/v1/auth/sessions/deadbeefdeadbeef",
        headers: { cookie: cookieHeader(login3.sid!) },
      });
      expect(delMissing.statusCode).toBe(404);
      expect(delMissing.json().error.code).toBe("SESSION_NOT_FOUND");
    });
  });

  describe("Admin RBAC & Management Endpoints", () => {
    it("enforces admin role and allows managing users, viewing audit logs, and stats", async () => {
      const normalUser = await registerUser(
        server,
        "regular@example.com",
        "Password123!",
        "Regular User",
      );

      for (const route of [
        { method: "GET" as const, url: "/api/v1/admin/users" },
        { method: "GET" as const, url: "/api/v1/admin/audit-logs" },
        { method: "GET" as const, url: "/api/v1/admin/stats" },
        {
          method: "PATCH" as const,
          url: `/api/v1/admin/users/${normalUser.body.user.id}`,
          payload: { planId: "pro" },
        },
      ]) {
        const unauthRes = await server.app.inject(route);
        expect(unauthRes.statusCode).toBe(401);

        const forbiddenRes = await server.app.inject({
          ...route,
          headers: { cookie: cookieHeader(normalUser.sid) },
        });
        expect(forbiddenRes.statusCode).toBe(403);
        expect(forbiddenRes.json().error.code).toBe("ADMIN_REQUIRED");
      }

      const selfSuspend = await server.app.inject({
        method: "PATCH",
        url: `/api/v1/admin/users/${adminId}`,
        headers: { cookie: cookieHeader(adminSid) },
        payload: { status: "suspended" },
      });
      expect(selfSuspend.statusCode).toBe(400);
      expect(selfSuspend.json().error.code).toBe("CANNOT_MODIFY_SELF");

      const selfDemote = await server.app.inject({
        method: "PATCH",
        url: `/api/v1/admin/users/${adminId}`,
        headers: { cookie: cookieHeader(adminSid) },
        payload: { role: "user" },
      });
      expect(selfDemote.statusCode).toBe(400);
      expect(selfDemote.json().error.code).toBe("CANNOT_MODIFY_SELF");

      const patchRes = await server.app.inject({
        method: "PATCH",
        url: `/api/v1/admin/users/${normalUser.body.user.id}`,
        headers: { cookie: cookieHeader(adminSid) },
        payload: { planId: "pro", status: "suspended" },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().planId).toBe("pro");
      expect(patchRes.json().status).toBe("suspended");
      expect(patchRes.json()).not.toHaveProperty("passwordHash");

      const suspendedMe = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { cookie: cookieHeader(normalUser.sid) },
      });
      expect(suspendedMe.json().authenticated).toBe(false);

      const missingUser = await server.app.inject({
        method: "PATCH",
        url: "/api/v1/admin/users/non-existent-id",
        headers: { cookie: cookieHeader(adminSid) },
        payload: { planId: "pro" },
      });
      expect(missingUser.statusCode).toBe(404);

      const usersRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/admin/users?search=regular&planId=pro&status=suspended",
        headers: { cookie: cookieHeader(adminSid) },
      });
      expect(usersRes.statusCode).toBe(200);
      expect(usersRes.json().total).toBe(1);
      expect(usersRes.json().items[0].email).toBe("regular@example.com");

      const logsRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/admin/audit-logs?action=admin.user_update&limit=10",
        headers: { cookie: cookieHeader(adminSid) },
      });
      expect(logsRes.statusCode).toBe(200);
      expect(logsRes.json().total).toBeGreaterThanOrEqual(1);
      expect(logsRes.json().items[0].action).toBe("admin.user_update");

      const statsRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/admin/stats",
        headers: { cookie: cookieHeader(adminSid) },
      });
      expect(statsRes.statusCode).toBe(200);
      expect(statsRes.json().totalUsers).toBeGreaterThanOrEqual(2);
      expect(statsRes.json().usersByPlan).toBeTruthy();
    });
  });

  describe("Password Reset & Email Verification", () => {
    it("resets password, revokes all old sessions, and rejects reused or invalid tokens", async () => {
      const user = await registerUser(server, "reset@example.com", "OldPass123!", "Reset User");

      const unknownReq = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/forgot-password",
        payload: { email: "nobody@example.com" },
      });
      expect(unknownReq.statusCode).toBe(200);
      expect(unknownReq.json().ok).toBe(true);
      expect(unknownReq.json().devToken).toBeUndefined();

      const reqRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/forgot-password",
        payload: { email: "reset@example.com" },
      });
      expect(reqRes.statusCode).toBe(200);
      const token = reqRes.json().devToken as string;
      expect(token).toBeTruthy();

      const badReset = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/reset-password",
        payload: { token: "0".repeat(64), newPassword: "NewPassword123!" },
      });
      expect(badReset.statusCode).toBe(400);
      expect(badReset.json().error.code).toBe("INVALID_OR_EXPIRED_TOKEN");

      const resetRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/reset-password",
        payload: { token, newPassword: "NewPassword123!" },
      });
      expect(resetRes.statusCode).toBe(200);
      expect(resetRes.json().ok).toBe(true);

      const reuseRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/reset-password",
        payload: { token, newPassword: "AnotherPassword123!" },
      });
      expect(reuseRes.statusCode).toBe(400);

      const oldSessionCheck = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { cookie: cookieHeader(user.sid) },
      });
      expect(oldSessionCheck.json().authenticated).toBe(false);

      const oldLogin = await loginUser(server, "reset@example.com", "OldPass123!");
      expect(oldLogin.res.statusCode).toBe(401);

      const newLogin = await loginUser(server, "reset@example.com", "NewPassword123!");
      expect(newLogin.res.statusCode).toBe(200);
    });

    it("verifies email with one-time token and sets emailVerifiedAt", async () => {
      const user = await registerUser(server, "verify@example.com", "Password123!", "Verify User");
      expect(user.body.user.emailVerifiedAt).toBeNull();

      const unauthReq = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email/request",
      });
      expect(unauthReq.statusCode).toBe(401);

      const reqRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email/request",
        headers: { cookie: cookieHeader(user.sid) },
      });
      expect(reqRes.statusCode).toBe(200);
      const token = reqRes.json().devToken as string;
      expect(token).toBeTruthy();

      const badConfirm = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email/confirm",
        payload: { token: "f".repeat(64) },
      });
      expect(badConfirm.statusCode).toBe(400);

      const confirmRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email/confirm",
        payload: { token },
      });
      expect(confirmRes.statusCode).toBe(200);
      expect(confirmRes.json().ok).toBe(true);

      const meRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { cookie: cookieHeader(user.sid) },
      });
      expect(meRes.json().user.emailVerifiedAt).toBeTruthy();

      const reuseRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email/confirm",
        payload: { token },
      });
      expect(reuseRes.statusCode).toBe(400);

      const alreadyVerifiedReq = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email/request",
        headers: { cookie: cookieHeader(user.sid) },
      });
      expect(alreadyVerifiedReq.statusCode).toBe(200);
      expect(alreadyVerifiedReq.json().devToken).toBeUndefined();
    });

    it("omits devToken when devReturnAuthTokens is false", async () => {
      const prodTmp = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-prod-tok-"));
      const prodServer = await buildServer({
        logger: false,
        config: {
          sqlitePath: path.join(prodTmp, "prod.sqlite"),
          tempDir: prodTmp,
          cookieSecret: "prod-cookie-secret-32-bytes-minimum",
          cookieSecure: false,
          devReturnAuthTokens: false,
        },
      });
      try {
        const user = await registerUser(
          prodServer,
          "prod@example.com",
          "Password123!",
          "Prod User",
        );
        const resetReq = await prodServer.app.inject({
          method: "POST",
          url: "/api/v1/auth/forgot-password",
          payload: { email: "prod@example.com" },
        });
        expect(resetReq.statusCode).toBe(200);
        expect(resetReq.json().devToken).toBeUndefined();

        const verifyReq = await prodServer.app.inject({
          method: "POST",
          url: "/api/v1/auth/verify-email/request",
          headers: { cookie: cookieHeader(user.sid) },
        });
        expect(verifyReq.statusCode).toBe(200);
        expect(verifyReq.json().devToken).toBeUndefined();
      } finally {
        await prodServer.app.close();
        fs.rmSync(prodTmp, { recursive: true, force: true });
      }
    });
  });
});
