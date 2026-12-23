import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer, type BuiltServer } from "../src/server.js";
import {
  buildOtpauthUrl,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateRecoveryCodes,
  generateTotpCode,
  verifyTotpCode,
} from "../src/services/totp.js";

function findSetCookieHeader(
  setCookieHeaders: string | string[] | undefined,
  cookieName: string,
): string | null {
  if (!setCookieHeaders) return null;
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  for (const header of list) {
    if (header.startsWith(`${cookieName}=`)) {
      return header;
    }
  }
  return null;
}

function extractCookieValue(
  setCookieHeaders: string | string[] | undefined,
  cookieName: string,
): string | null {
  const header = findSetCookieHeader(setCookieHeaders, cookieName);
  if (!header) return null;
  const firstPart = header.split(";")[0]?.trim() ?? "";
  const eq = firstPart.indexOf("=");
  if (eq <= 0) return null;
  return decodeURIComponent(firstPart.slice(eq + 1));
}

describe("Security Wave 1: TOTP, lockout, security logs, and API key scopes", () => {
  let tmpDir: string;
  let server: BuiltServer;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-security-wave-"));
    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "security.sqlite"),
        tempDir: tmpDir,
        cookieSecret: "security-wave-cookie-secret-32-bytes",
        cookieSecure: false,
        authRateLimitMax: 200,
      },
    });
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function registerUser(email: string, password: string, displayName: string) {
    const res = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password, displayName },
    });
    expect(res.statusCode).toBe(201);
    const sid = extractCookieValue(res.headers["set-cookie"], "tsptw_sid");
    expect(sid).toBeTruthy();
    return { sid: sid!, user: res.json().user as { id: string; email: string } };
  }

  it("implements RFC 6238 TOTP, AES-256-GCM encryption, and recovery codes", () => {
    const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(generateTotpCode(rfcSecret, 59_000, 30, 8)).toBe("94287082");
    expect(generateTotpCode(rfcSecret, 1_111_111_109_000, 30, 8)).toBe("07081804");

    const secret = generateBase32Secret(20);
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, 1, now)).toBe(true);
    expect(verifyTotpCode(secret, code, 1, now + 29_000)).toBe(true);
    expect(verifyTotpCode(secret, "000000", 0, now)).toBe(code === "000000");

    const url = buildOtpauthUrl("alice@example.com", secret);
    expect(url).toContain("otpauth://totp/");
    expect(url).toContain(`secret=${secret}`);
    expect(url).toContain("TSPTW");

    const encrypted = encryptSecret(secret, "my-key-material");
    expect(encrypted.split(":")).toHaveLength(3);
    expect(decryptSecret(encrypted, "my-key-material")).toBe(secret);
    expect(() => decryptSecret(encrypted, "wrong-key-material")).toThrow();

    const recovery = generateRecoveryCodes(8);
    expect(recovery).toHaveLength(8);
    for (const rc of recovery) {
      expect(rc).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    }
  });

  it("locks account after 5 failed login attempts and resets failures on success", async () => {
    const email = "lockout@example.com";
    const password = "CorrectPassword123!";
    const { user } = await registerUser(email, password, "Lockout User");

    for (let i = 1; i <= 4; i += 1) {
      const failRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: "WrongPassword!" },
      });
      expect(failRes.statusCode).toBe(401);
      expect(failRes.json().error.code).toBe("INVALID_CREDENTIALS");
    }

    const lockRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password: "WrongPassword!" },
    });
    expect(lockRes.statusCode).toBe(423);
    expect(lockRes.json().error.code).toBe("ACCOUNT_LOCKED");
    expect(lockRes.json().error.details.retryAfterSec).toBeGreaterThan(0);

    const blockedEvenValidRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(blockedEvenValidRes.statusCode).toBe(423);
    expect(blockedEvenValidRes.json().error.code).toBe("ACCOUNT_LOCKED");

    server.authRepo.resetLoginFailures(user.id);

    const successRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(successRes.statusCode).toBe(200);
    expect(extractCookieValue(successRes.headers["set-cookie"], "tsptw_sid")).toBeTruthy();

    const recordAfter = server.authRepo.findUserById(user.id);
    expect(recordAfter?.failedLoginCount).toBe(0);
    expect(recordAfter?.lockedUntil).toBeNull();
  });

  it("isolates GET /api/v1/auth/security-log to the authenticated user", async () => {
    const unauthRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/security-log",
    });
    expect(unauthRes.statusCode).toBe(401);

    const alice = await registerUser("sec-alice@example.com", "AlicePass123!", "Alice");
    const bob = await registerUser("sec-bob@example.com", "BobPass123!", "Bob");

    await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: alice.user.email, password: "WrongPassword!" },
    });

    const aliceLogRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/security-log",
      headers: { cookie: `tsptw_sid=${alice.sid}` },
    });
    expect(aliceLogRes.statusCode).toBe(200);
    expect(aliceLogRes.headers["cache-control"]).toBe("no-store");
    const aliceActions = (aliceLogRes.json().items as Array<{ action: string }>).map(
      (item) => item.action,
    );
    expect(aliceActions).toContain("auth.register");
    expect(aliceActions).toContain("auth.login_failed");

    const bobLogRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/security-log",
      headers: { cookie: `tsptw_sid=${bob.sid}` },
    });
    expect(bobLogRes.statusCode).toBe(200);
    const bobActions = (bobLogRes.json().items as Array<{ action: string }>).map(
      (item) => item.action,
    );
    expect(bobActions).toContain("auth.register");
    expect(bobActions).not.toContain("auth.login_failed");
  });

  it("completes full 2FA TOTP lifecycle including single-use recovery codes", async () => {
    const email = "mfa-user@example.com";
    const password = "MfaPassword123!";
    const { sid } = await registerUser(email, password, "MFA User");

    const setupRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(setupRes.statusCode).toBe(200);
    const { secret, otpauthUrl } = setupRes.json() as { secret: string; otpauthUrl: string };
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(otpauthUrl).toContain("otpauth://totp/");

    const badEnableRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/enable",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { code: "000000" === generateTotpCode(secret) ? "111111" : "000000" },
    });
    expect(badEnableRes.statusCode).toBe(400);

    const enableRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/enable",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { code: generateTotpCode(secret) },
    });
    expect(enableRes.statusCode).toBe(200);
    const { ok, recoveryCodes } = enableRes.json() as { ok: boolean; recoveryCodes: string[] };
    expect(ok).toBe(true);
    expect(recoveryCodes).toHaveLength(8);

    const meRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(meRes.statusCode).toBe(200);
    const meUser = meRes.json().user as Record<string, unknown>;
    expect(meUser.mfaEnabled).toBe(true);
    expect("passwordHash" in meUser).toBe(false);
    expect("failedLoginCount" in meUser).toBe(false);
    expect("lockedUntil" in meUser).toBe(false);

    const challengeRes1 = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(challengeRes1.statusCode).toBe(200);
    expect(findSetCookieHeader(challengeRes1.headers["set-cookie"], "tsptw_sid")).toBeNull();
    expect(challengeRes1.json().mfaRequired).toBe(true);
    const challengeToken1 = challengeRes1.json().challengeToken as string;
    expect(challengeToken1).toBeTruthy();

    const verifyTotpRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken: challengeToken1, code: generateTotpCode(secret) },
    });
    expect(verifyTotpRes.statusCode).toBe(200);
    expect(extractCookieValue(verifyTotpRes.headers["set-cookie"], "tsptw_sid")).toBeTruthy();
    expect(verifyTotpRes.json().authenticated).toBe(true);

    const replayChallengeRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken: challengeToken1, code: generateTotpCode(secret) },
    });
    expect(replayChallengeRes.statusCode).toBe(401);
    expect(replayChallengeRes.json().error.code).toBe("INVALID_MFA_CHALLENGE");

    const challengeRes2 = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    const challengeToken2 = challengeRes2.json().challengeToken as string;
    const singleUseCode = recoveryCodes[0]!;

    const verifyRecoveryRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken: challengeToken2, code: singleUseCode.toLowerCase() },
    });
    expect(verifyRecoveryRes.statusCode).toBe(200);
    expect(extractCookieValue(verifyRecoveryRes.headers["set-cookie"], "tsptw_sid")).toBeTruthy();

    const challengeRes3 = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    const challengeToken3 = challengeRes3.json().challengeToken as string;

    const reusedRecoveryRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken: challengeToken3, code: singleUseCode },
    });
    expect(reusedRecoveryRes.statusCode).toBe(401);
    expect(reusedRecoveryRes.json().error.code).toBe("INVALID_MFA_CODE");

    const badDisablePasswordRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/disable",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { password: "WrongPassword!", code: generateTotpCode(secret) },
    });
    expect(badDisablePasswordRes.statusCode).toBe(401);

    const disableRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/disable",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { password, code: generateTotpCode(secret) },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().ok).toBe(true);

    const normalLoginRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(normalLoginRes.statusCode).toBe(200);
    expect(normalLoginRes.json().authenticated).toBe(true);
    expect(normalLoginRes.json().user.mfaEnabled).toBe(false);
    expect(extractCookieValue(normalLoginRes.headers["set-cookie"], "tsptw_sid")).toBeTruthy();
  });

  it("enforces API key scopes with 403 INSUFFICIENT_SCOPE", async () => {
    const { sid, user } = await registerUser(
      "scopes@example.com",
      "ScopesPass123!",
      "Scoped User",
    );
    server.authRepo.upsertSubscriptionAndPlan(user.id, "pro", "test");

    const keyRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { name: "Read-only jobs key", scopes: ["jobs:read"] },
    });
    expect(keyRes.statusCode).toBe(201);
    const readOnlyKey = keyRes.json().rawKey as string;
    const authHeader = { authorization: `Bearer ${readOnlyKey}` };

    const listJobsRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/jobs",
      headers: authHeader,
    });
    expect(listJobsRes.statusCode).toBe(200);

    const solveRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: authHeader,
      payload: {
        input: { kind: "preset", suite: "dumas", name: "n20w20.001.txt" },
        config: { solver: "heuristic", timeLimitSec: 1 },
      },
    });
    expect(solveRes.statusCode).toBe(403);
    expect(solveRes.json().error.code).toBe("INSUFFICIENT_SCOPE");

    const deleteJobRes = await server.app.inject({
      method: "DELETE",
      url: "/api/v1/jobs/non-existent-id",
      headers: authHeader,
    });
    expect(deleteJobRes.statusCode).toBe(403);
    expect(deleteJobRes.json().error.code).toBe("INSUFFICIENT_SCOPE");

    const cancelJobRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/jobs/non-existent-id/cancel",
      headers: authHeader,
    });
    expect(cancelJobRes.statusCode).toBe(403);
    expect(cancelJobRes.json().error.code).toBe("INSUFFICIENT_SCOPE");

    const geoRouteRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/geo/route",
      headers: authHeader,
      payload: {
        coords: [
          { x: 105.8542, y: 21.0285 },
          { x: 105.85, y: 21.0333 },
        ],
      },
    });
    expect(geoRouteRes.statusCode).toBe(403);
    expect(geoRouteRes.json().error.code).toBe("INSUFFICIENT_SCOPE");

    const geoSearchRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/geo/search?q=hanoi",
      headers: authHeader,
    });
    expect(geoSearchRes.statusCode).toBe(403);
    expect(geoSearchRes.json().error.code).toBe("INSUFFICIENT_SCOPE");

    const mfaSetupWithKey = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: authHeader,
    });
    expect(mfaSetupWithKey.statusCode).toBe(403);
    expect(mfaSetupWithKey.json().error.code).toBe("SESSION_REQUIRED");

    const createKeyWithKey = await server.app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: authHeader,
      payload: { name: "Nested key", scopes: ["jobs:read"] },
    });
    expect(createKeyWithKey.statusCode).toBe(403);
    expect(createKeyWithKey.json().error.code).toBe("SESSION_REQUIRED");

    const createProjWithReadKey = await server.app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: authHeader,
      payload: {
        name: "Unauthorized Project",
        coordinateSource: "explicit",
        n: 0,
        instanceJson: "{}",
      },
    });
    expect(createProjWithReadKey.statusCode).toBe(403);
    expect(createProjWithReadKey.json().error.code).toBe("INSUFFICIENT_SCOPE");
  });

  it("allows retrying MFA verify-login after a single wrong TOTP code without consuming the challenge", async () => {
    const email = "mfa-retry@example.com";
    const password = "RetryPassword123!";
    const { sid } = await registerUser(email, password, "MFA Retry");

    const setupRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(setupRes.statusCode).toBe(200);
    const { secret } = setupRes.json() as { secret: string };

    const enableRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/enable",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { code: generateTotpCode(secret) },
    });
    expect(enableRes.statusCode).toBe(200);

    const loginRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(loginRes.statusCode).toBe(200);
    const { challengeToken } = loginRes.json() as { challengeToken: string };

    const wrongRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken, code: "000000" === generateTotpCode(secret) ? "111111" : "000000" },
    });
    expect(wrongRes.statusCode).toBe(401);
    expect(wrongRes.json().error.code).toBe("INVALID_MFA_CODE");

    const okRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken, code: generateTotpCode(secret) },
    });
    expect(okRes.statusCode).toBe(200);
    expect(extractCookieValue(okRes.headers["set-cookie"], "tsptw_sid")).toBeTruthy();

    const replayRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify-login",
      payload: { challengeToken, code: generateTotpCode(secret) },
    });
    expect(replayRes.statusCode).toBe(401);
    expect(replayRes.json().error.code).toBe("INVALID_MFA_CHALLENGE");
  });

  it("clamps duplicated project names to <= 100 characters", async () => {
    const { sid } = await registerUser("dup-clamp@example.com", "DupPass123!", "Dup User");
    const longName = "A".repeat(100);
    const createRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        name: longName,
        coordinateSource: "explicit",
        n: 0,
        instanceJson: "{}",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const id = createRes.json().id as string;

    const dupRes = await server.app.inject({
      method: "POST",
      url: `/api/v1/projects/${id}/duplicate`,
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(dupRes.statusCode).toBe(201);
    const dupName = dupRes.json().name as string;
    expect(dupName.length).toBeLessThanOrEqual(100);
    expect(dupName.endsWith(" (Copy)")).toBe(true);
  });

  it("requires browser session for admin/subscriptions and sets no-store on GET /api/v1/jobs", async () => {
    const { user, sid } = await registerUser(
      "admin-key-guard@example.com",
      "AdminGuard123!",
      "Admin Guard",
    );
    server.authRepo.updateUserAdmin(user.id, { role: "admin", planId: "pro" });

    const keyRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { name: "Admin read key", scopes: ["jobs:read"] },
    });
    expect(keyRes.statusCode).toBe(201);
    const apiKeyHeader = { authorization: `Bearer ${keyRes.json().rawKey as string}` };

    const adminWithKey = await server.app.inject({
      method: "GET",
      url: "/api/v1/admin/stats",
      headers: apiKeyHeader,
    });
    expect(adminWithKey.statusCode).toBe(403);
    expect(adminWithKey.json().error.code).toBe("SESSION_REQUIRED");

    const subMeWithKey = await server.app.inject({
      method: "GET",
      url: "/api/v1/subscriptions/me",
      headers: apiKeyHeader,
    });
    expect(subMeWithKey.statusCode).toBe(403);
    expect(subMeWithKey.json().error.code).toBe("SESSION_REQUIRED");

    const subChangeWithKey = await server.app.inject({
      method: "POST",
      url: "/api/v1/subscriptions/change",
      headers: apiKeyHeader,
      payload: { planId: "free" },
    });
    expect(subChangeWithKey.statusCode).toBe(403);
    expect(subChangeWithKey.json().error.code).toBe("SESSION_REQUIRED");

    const jobsRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/jobs",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(jobsRes.statusCode).toBe(200);
    expect(jobsRes.headers["cache-control"]).toBe("no-store");
  });
});
