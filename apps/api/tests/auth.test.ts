import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSqliteDatabase } from "../src/db/client.js";
import { buildServer, type BuiltServer } from "../src/server.js";
import { sha256Hex } from "../src/services/auth-service.js";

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

function b64UrlSha256(input: string): string {
  return crypto
    .createHash("sha256")
    .update(input, "utf8")
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

describe("Phase 1 Authentication, Sessions, Admin Seed, Security & Google OAuth", () => {
  let tmpDir: string;
  let server: BuiltServer;
  let mockProfile = {
    sub: "google-sub-12345",
    email: "oauth-user@example.com",
    email_verified: true as boolean | undefined,
    name: "Google OAuth User",
    picture: "https://example.com/avatar.png",
  };
  let lastCodeVerifier: string | null = null;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-auth-test-"));
    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "auth.sqlite"),
        tempDir: tmpDir,
        cookieSecret: "test-cookie-secret-32-bytes-minimum",
        cookieSecure: false,
        webBaseUrl: "http://localhost:3000",
        googleClientId: "test-google-client-id",
        googleClientSecret: "test-google-client-secret",
        adminSeedEmail: "admin@tsptw.local",
        adminSeedPassword: "AdminPassword123!",
      },
      googleFetcher: {
        async exchangeCode({ code, codeVerifier }) {
          lastCodeVerifier = codeVerifier;
          if (code === "valid-google-code") {
            return { access_token: "mock-google-access-token" };
          }
          return { error: "invalid_grant" };
        },
        async fetchUserInfo() {
          return { ...mockProfile };
        },
      },
    });
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns guest plan and usage when unauthenticated", async () => {
    const res = await server.app.inject({ method: "GET", url: "/api/v1/auth/me" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json();
    expect(body.authenticated).toBe(false);
    expect(body.user).toBeNull();
    expect(body.plan.id).toBe("guest");
    expect(body.usage.periodType).toBe("day");
    expect(body.usage.solvesLimit).toBe(5);
    expect(body.googleOAuthEnabled).toBe(true);
  });

  it("migrates a pure pre-Phase-1 jobs table cleanly without losing existing rows", () => {
    const legacyDbPath = path.join(tmpDir, "legacy.sqlite");
    const rawLegacy = new DatabaseSync(legacyDbPath);
    rawLegacy.exec(`
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        solver TEXT NOT NULL,
        input_kind TEXT NOT NULL,
        suite TEXT,
        instance_label TEXT NOT NULL,
        instance_hash TEXT NOT NULL,
        n INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        time_limit_sec REAL NOT NULL,
        coordinate_source TEXT NOT NULL,
        config_json TEXT NOT NULL,
        customers_json TEXT NOT NULL,
        coords_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO jobs VALUES (
        'legacy-job-1', 'completed', 'alns', 'preset', 'dumas', 'n20w20.001',
        'hash', 20, 42, 1.0, 'mds', '{}', '[]', '[]', '2026-01-01T00:00:00Z'
      );
    `);
    rawLegacy.close();

    const migrated = openSqliteDatabase(legacyDbPath);
    const tables = migrated
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableNames = tables.map((t) => t.name);
    expect(tableNames).toContain("plans");
    expect(tableNames).toContain("users");
    expect(tableNames).toContain("sessions");
    expect(tableNames).toContain("api_keys");

    const cols = migrated.prepare("PRAGMA table_info(jobs)").all() as Array<{ name?: string }>;
    expect(cols.some((c) => c.name === "user_id")).toBe(true);

    const existing = migrated
      .prepare("SELECT id, user_id FROM jobs WHERE id = 'legacy-job-1'")
      .get() as { id: string; user_id: string | null };
    expect(existing.id).toBe("legacy-job-1");
    expect(existing.user_id).toBeNull();
    migrated.close();
  });

  it("registers, validates password changes, preserves active session, and logs out cleanly", async () => {
    const registerRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "Alice@Example.com",
        password: "Password123!",
        displayName: "Alice Nguyen",
      },
    });
    expect(registerRes.statusCode).toBe(201);
    const regBody = registerRes.json();
    expect(regBody.authenticated).toBe(true);
    expect(regBody.user.email).toBe("alice@example.com");
    expect(regBody.user.planId).toBe("free");
    expect(regBody.user.role).toBe("user");
    const sid = extractCookieValue(registerRes.headers["set-cookie"], "tsptw_sid");
    expect(sid).toBeTruthy();

    const stored = server.authRepo.findUserByEmail("alice@example.com");
    expect(stored?.passwordHash?.startsWith("scrypt$")).toBe(true);

    // Duplicate email rejected
    const dupRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "alice@example.com",
        password: "AnotherPassword123!",
        displayName: "Alice 2",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().error.code).toBe("EMAIL_ALREADY_REGISTERED");

    // Unauthenticated PATCH /password returns 401 AUTH_REQUIRED
    const unauthPw = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/password",
      payload: { currentPassword: "Password123!", newPassword: "NewPassword456!" },
    });
    expect(unauthPw.statusCode).toBe(401);
    expect(unauthPw.json().error.code).toBe("AUTH_REQUIRED");

    // Missing or wrong currentPassword rejected
    const missingCurrPw = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/password",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { newPassword: "NewPassword456!" },
    });
    expect(missingCurrPw.statusCode).toBe(400);
    expect(missingCurrPw.json().error.code).toBe("CURRENT_PASSWORD_REQUIRED");

    const wrongCurrPw = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/password",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { currentPassword: "WrongPassword!", newPassword: "NewPassword456!" },
    });
    expect(wrongCurrPw.statusCode).toBe(401);
    expect(wrongCurrPw.json().error.code).toBe("INVALID_CREDENTIALS");

    // Second login creates another active session
    const secondLogin = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "alice@example.com", password: "Password123!" },
    });
    expect(secondLogin.statusCode).toBe(200);
    const secondSid = extractCookieValue(secondLogin.headers["set-cookie"], "tsptw_sid");
    expect(secondSid).toBeTruthy();

    // Change password revokes the first session while preserving the current session (secondSid)
    const pwRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/password",
      headers: { cookie: `tsptw_sid=${secondSid}` },
      payload: { currentPassword: "Password123!", newPassword: "NewPassword456!" },
    });
    expect(pwRes.statusCode).toBe(200);

    const revokedMe = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(revokedMe.json().authenticated).toBe(false);

    const preservedMe = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${secondSid}` },
    });
    expect(preservedMe.statusCode).toBe(200);
    expect(preservedMe.json().authenticated).toBe(true);
    expect(preservedMe.json().user.email).toBe("alice@example.com");

    // Old password rejected, new password succeeds
    const badLogin = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "alice@example.com", password: "Password123!" },
    });
    expect(badLogin.statusCode).toBe(401);

    const goodLogin = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "alice@example.com", password: "NewPassword456!" },
    });
    expect(goodLogin.statusCode).toBe(200);
    const finalSid = extractCookieValue(goodLogin.headers["set-cookie"], "tsptw_sid");

    // Logout revokes current session
    const logoutRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { cookie: `tsptw_sid=${finalSid}` },
    });
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.json().authenticated).toBe(false);

    const afterLogoutMe = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${finalSid}` },
    });
    expect(afterLogoutMe.json().authenticated).toBe(false);
  });

  it("authenticates Bearer sk_live_ API keys, rejects invalid/revoked/expired keys, and blocks API-key password changes", async () => {
    const { user: apiUser, sessionToken } = await server.authService.register(
      {
        email: "apikey-owner@example.com",
        password: "Password123!",
        displayName: "API Key Owner",
      },
      { ip: "127.0.0.1", userAgent: "vitest" },
    );

    const rawActiveKey = "sk_live_active_test_token_1234567890";
    const rawRevokedKey = "sk_live_revoked_test_token_1234567890";
    const rawExpiredKey = "sk_live_expired_test_token_1234567890";

    const db = server.authRepo["db"];
    const now = new Date().toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();

    db.prepare(
      `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("key-1", apiUser.id, "Active", "sk_live_acti", sha256Hex(rawActiveKey), '["solve:write"]', future, null, now);

    db.prepare(
      `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("key-2", apiUser.id, "Revoked", "sk_live_revo", sha256Hex(rawRevokedKey), '["solve:write"]', future, now, now);

    db.prepare(
      `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("key-3", apiUser.id, "Expired", "sk_live_expi", sha256Hex(rawExpiredKey), '["solve:write"]', past, null, now);

    // Valid Bearer (including lowercase scheme) authenticates user and touches last_used_at
    const okMe = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `bearer  ${rawActiveKey}` },
    });
    expect(okMe.statusCode).toBe(200);
    expect(okMe.json().authenticated).toBe(true);
    expect(okMe.json().user.id).toBe(apiUser.id);
    const keyRow = db.prepare("SELECT last_used_at FROM api_keys WHERE id = 'key-1'").get() as {
      last_used_at: string | null;
    };
    expect(keyRow.last_used_at).toBeTruthy();

    // Sending valid Bearer on /login or /register does not leak API key owner instead of logged-in user
    const otherRegister = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      headers: { authorization: `Bearer ${rawActiveKey}` },
      payload: {
        email: "new-user-with-auth-hdr@example.com",
        password: "Password123!",
        displayName: "New Register User",
      },
    });
    expect(otherRegister.statusCode).toBe(201);
    expect(otherRegister.json().user.email).toBe("new-user-with-auth-hdr@example.com");
    expect(otherRegister.json().plan.id).toBe("free");

    // API key cannot mutate account password
    const keyPwRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/password",
      headers: {
        authorization: `Bearer ${rawActiveKey}`,
        origin: "https://external.example.com",
      },
      payload: { currentPassword: "Password123!", newPassword: "NewPassword999!" },
    });
    expect(keyPwRes.statusCode).toBe(403);
    expect(keyPwRes.json().error.code).toBe("SESSION_REQUIRED");

    // Revoked, expired, and unknown keys return 401 INVALID_API_KEY (never silently downgrade to guest)
    for (const badKey of [rawRevokedKey, rawExpiredKey, "sk_live_unknown_key"]) {
      const badRes = await server.app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: `Bearer ${badKey}` },
      });
      expect(badRes.statusCode).toBe(401);
      expect(badRes.json().error.code).toBe("INVALID_API_KEY");
    }

    // Active browser session works too
    const cookieMe = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sessionToken}` },
    });
    expect(cookieMe.json().authenticated).toBe(true);

    // Suspending owner rejects both active Bearer API key and active session cookie
    server.authRepo.setUserStatus(apiUser.id, "suspended");
    const suspendedKeyRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${rawActiveKey}` },
    });
    expect(suspendedKeyRes.statusCode).toBe(401);
    expect(suspendedKeyRes.json().error.code).toBe("INVALID_API_KEY");

    const suspendedSessionRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sessionToken}` },
    });
    expect(suspendedSessionRes.statusCode).toBe(200);
    expect(suspendedSessionRes.json().authenticated).toBe(false);
  });

  it("enforces admin seed idempotency, CSRF origins/Referers, auth rate limiting, and secure cookie flags", async () => {
    const strictDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-strict-test-"));
    const strictDbPath = path.join(strictDir, "strict.sqlite");
    const strictServer = await buildServer({
      logger: false,
      config: {
        sqlitePath: strictDbPath,
        tempDir: strictDir,
        corsOrigin: "https://app.tsptw.studio,https://*.vercel.app",
        webBaseUrl: "https://app.tsptw.studio",
        trustProxy: false,
        cookieSecure: true,
        authRateLimitMax: 2,
        adminSeedEmail: "admin@tsptw.local",
        adminSeedPassword: "AdminPassword123!",
      },
    });

    try {
      // Admin seed idempotent on repeated calls
      await expect(strictServer.authService.seedAdminIfConfigured()).resolves.toBeUndefined();

      // Default wildcard CSRF check blocks cross-origin even on wildcard server
      const wildcardRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: {
          email: "csrf-check@example.com",
          password: "Password123!",
          displayName: "CSRF Check",
        },
      });
      const wildcardSid = extractCookieValue(wildcardRes.headers["set-cookie"], "tsptw_sid");
      const wildcardCrossOrigin = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/logout",
        headers: {
          cookie: `tsptw_sid=${wildcardSid}`,
          origin: "https://evil.example.com",
        },
      });
      expect(wildcardCrossOrigin.statusCode).toBe(403);
      expect(wildcardCrossOrigin.json().error.code).toBe("CSRF_ORIGIN_MISMATCH");

      // Strict server admin login + verify Set-Cookie flags (HttpOnly, SameSite=Lax, Secure, Path=/)
      const loginRes = await strictServer.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "admin@tsptw.local", password: "AdminPassword123!" },
      });
      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.json().user.role).toBe("admin");
      expect(loginRes.json().plan.id).toBe("enterprise");
      const setCookieStr = findSetCookieHeader(loginRes.headers["set-cookie"], "tsptw_sid") ?? "";
      expect(setCookieStr).toContain("HttpOnly");
      expect(setCookieStr).toContain("SameSite=Lax");
      expect(setCookieStr).toContain("Secure");
      expect(setCookieStr).toContain("Path=/");
      const adminSid = extractCookieValue(loginRes.headers["set-cookie"], "tsptw_sid")!;

      // Spoofed x-forwarded-host with trustProxy=false must not bypass CSRF
      const spoofedProxyOrigin = await strictServer.app.inject({
        method: "POST",
        url: "/api/v1/auth/logout",
        headers: {
          cookie: `tsptw_sid=${adminSid}`,
          origin: "https://evil.example.com",
          "x-forwarded-host": "evil.example.com",
          "x-forwarded-proto": "https",
        },
      });
      expect(spoofedProxyOrigin.statusCode).toBe(403);
      expect(spoofedProxyOrigin.json().error.code).toBe("CSRF_ORIGIN_MISMATCH");

      // Origin-less request with cross-origin Referer is blocked
      const crossReferer = await strictServer.app.inject({
        method: "POST",
        url: "/api/v1/auth/logout",
        headers: {
          cookie: `tsptw_sid=${adminSid}`,
          referer: "https://evil.example.com/attack.html",
        },
      });
      expect(crossReferer.statusCode).toBe(403);

      // Allowed origin (matching webBaseUrl or wildcard corsOrigin) succeeds
      const okOriginMutation = await strictServer.app.inject({
        method: "PATCH",
        url: "/api/v1/auth/password",
        headers: {
          cookie: `tsptw_sid=${adminSid}`,
          origin: "https://preview-123.vercel.app",
        },
        payload: { currentPassword: "AdminPassword123!", newPassword: "AdminPassword456!" },
      });
      expect(okOriginMutation.statusCode).toBe(200);

      // Logout clears cookie with Max-Age=0
      const logoutRes = await strictServer.app.inject({
        method: "POST",
        url: "/api/v1/auth/logout",
        headers: {
          cookie: `tsptw_sid=${adminSid}`,
          origin: "https://app.tsptw.studio",
        },
      });
      expect(logoutRes.statusCode).toBe(200);
      const clearedCookie = findSetCookieHeader(logoutRes.headers["set-cookie"], "tsptw_sid") ?? "";
      expect(clearedCookie).toContain("Max-Age=0");
      expect(clearedCookie).toContain("Secure");

      // Auth login rate limit (authRateLimitMax = 2 -> 1st was admin login from 127.0.0.1, 2nd ok/fail, 3rd hits 429)
      const secondLogin = await strictServer.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "admin@tsptw.local", password: "wrong" },
      });
      expect(secondLogin.statusCode).toBe(401);

      const throttledLogin = await strictServer.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "admin@tsptw.local", password: "wrong" },
      });
      expect(throttledLogin.statusCode).toBe(429);
      expect(throttledLogin.json().error.code).toBe("RATE_LIMIT_EXCEEDED");

      // Login checks wrong password before suspended status (does not leak suspended status on bad password)
      const { user: suspUser } = await server.authService.register(
        { email: "susp-check@example.com", password: "Password123!", displayName: "Susp" },
        { ip: "127.0.0.1", userAgent: "vitest" },
      );
      server.authRepo.setUserStatus(suspUser.id, "suspended");

      const wrongPwOnSusp = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        headers: { "x-forwarded-for": "198.51.100.99" },
        payload: { email: "susp-check@example.com", password: "WrongPassword!" },
      });
      expect(wrongPwOnSusp.statusCode).toBe(401);

      const goodPwOnSusp = await server.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        headers: { "x-forwarded-for": "198.51.100.99" },
        payload: { email: "susp-check@example.com", password: "Password123!" },
      });
      expect(goodPwOnSusp.statusCode).toBe(403);
      expect(goodPwOnSusp.json().error.code).toBe("ACCOUNT_SUSPENDED");
    } finally {
      await strictServer.app.close();
      fs.rmSync(strictDir, { recursive: true, force: true });
    }
  });

  it("enforces PKCE challenge matching, signed OAuth state, unverified email rejection, account linking, open-redirect safety, and password setup", async () => {
    // 1. Start OAuth with hostile next= -> sanitized to /
    const hostileStart = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/google/start?next=%2F%09%2Fevil.com",
    });
    expect(hostileStart.statusCode).toBe(302);
    const hostileLocation = String(hostileStart.headers.location ?? "");
    const hostileAuthUrl = new URL(hostileLocation);
    expect(hostileAuthUrl.searchParams.get("code_challenge_method")).toBe("S256");
    const hostileChallenge = hostileAuthUrl.searchParams.get("code_challenge");
    const hostileState = hostileAuthUrl.searchParams.get("state")!;
    const stateCookieHeader = findSetCookieHeader(hostileStart.headers["set-cookie"], "tsptw_oauth_state")!;
    expect(stateCookieHeader).toContain("Path=/api/v1/auth/google/callback");
    const stateCookie = extractCookieValue(hostileStart.headers["set-cookie"], "tsptw_oauth_state")!;

    // Forged unsigned cookie with matching state rejected
    const forgedB64 = Buffer.from(
      JSON.stringify({ state: "forged", verifier: "v", next: "/", exp: Date.now() + 60_000 }),
    ).toString("base64url");
    const forgedCallback = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/google/callback?code=valid-google-code&state=forged",
      headers: { cookie: `tsptw_oauth_state=${encodeURIComponent(`${forgedB64}.bad_sig`)}` },
    });
    expect(forgedCallback.statusCode).toBe(302);
    expect(forgedCallback.headers.location).toContain("/login?error=INVALID_OAUTH_STATE");

    // Unverified (undefined) email_verified rejected without creating user or session
    mockProfile = {
      sub: "google-unverified-1",
      email: "unverified@example.com",
      email_verified: undefined,
      name: "Unverified",
      picture: "",
    };
    const unverifiedCb = await server.app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=valid-google-code&state=${encodeURIComponent(hostileState)}`,
      headers: { cookie: `tsptw_oauth_state=${encodeURIComponent(stateCookie)}` },
    });
    expect(unverifiedCb.statusCode).toBe(302);
    expect(unverifiedCb.headers.location).toContain("/login?error=EMAIL_NOT_VERIFIED");
    expect(lastCodeVerifier).toBeTruthy();
    expect(b64UrlSha256(lastCodeVerifier!)).toBe(hostileChallenge);
    expect(server.authRepo.findUserByEmail("unverified@example.com")).toBeNull();

    // Valid new OAuth user with sanitized redirect to /
    const start2 = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/google/start?next=%2F%09%2Fevil.com",
    });
    const url2 = new URL(String(start2.headers.location));
    const state2 = url2.searchParams.get("state")!;
    const cookie2 = extractCookieValue(start2.headers["set-cookie"], "tsptw_oauth_state")!;
    mockProfile = {
      sub: "google-sub-fresh-2",
      email: "fresh-oauth@example.com",
      email_verified: true,
      name: "Fresh OAuth",
      picture: "https://example.com/fresh.png",
    };
    const okCb = await server.app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=valid-google-code&state=${encodeURIComponent(state2)}`,
      headers: { cookie: `tsptw_oauth_state=${encodeURIComponent(cookie2)}` },
    });
    expect(okCb.statusCode).toBe(302);
    expect(okCb.headers.location).toBe("http://localhost:3000/");
    const oauthSid = extractCookieValue(okCb.headers["set-cookie"], "tsptw_sid")!;

    // Passwordless OAuth user can set an initial password without currentPassword and log in
    const setInitialPw = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/password",
      headers: { cookie: `tsptw_sid=${oauthSid}` },
      payload: { newPassword: "OAuthSetPassword123!" },
    });
    expect(setInitialPw.statusCode).toBe(200);

    const oauthPwLogin = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "fresh-oauth@example.com", password: "OAuthSetPassword123!" },
    });
    expect(oauthPwLogin.statusCode).toBe(200);
    expect(oauthPwLogin.json().user.hasPassword).toBe(true);
    expect(oauthPwLogin.json().user.providers).toEqual(["google"]);

    // Existing local password user signing in via Google OAuth links account while keeping hasPassword: true
    const { user: localUser } = await server.authService.register(
      {
        email: "existing-local@example.com",
        password: "LocalPassword123!",
        displayName: "Local User",
      },
      { ip: "127.0.0.1", userAgent: "vitest" },
    );
    const start3 = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/google/start?next=%2Fhistory",
    });
    const state3 = new URL(String(start3.headers.location)).searchParams.get("state")!;
    const cookie3 = extractCookieValue(start3.headers["set-cookie"], "tsptw_oauth_state")!;
    mockProfile = {
      sub: "google-sub-linked-3",
      email: "existing-local@example.com",
      email_verified: true,
      name: "Local User",
      picture: "https://example.com/linked.png",
    };
    const linkedCb = await server.app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=valid-google-code&state=${encodeURIComponent(state3)}`,
      headers: { cookie: `tsptw_oauth_state=${encodeURIComponent(cookie3)}` },
    });
    expect(linkedCb.statusCode).toBe(302);
    expect(linkedCb.headers.location).toBe("http://localhost:3000/history");
    const linkedUser = server.authRepo.findUserById(localUser.id)!;
    expect(linkedUser.hasPassword).toBe(true);
    expect(linkedUser.providers).toEqual(["google"]);

    // Suspended user attempting Google OAuth gets ACCOUNT_SUSPENDED and does NOT get OAuth link mutated
    const { user: suspTarget } = await server.authService.register(
      {
        email: "susp-oauth@example.com",
        password: "Password123!",
        displayName: "Susp OAuth",
      },
      { ip: "127.0.0.1", userAgent: "vitest" },
    );
    server.authRepo.setUserStatus(suspTarget.id, "suspended");

    const start4 = await server.app.inject({ method: "GET", url: "/api/v1/auth/google/start" });
    const state4 = new URL(String(start4.headers.location)).searchParams.get("state")!;
    const cookie4 = extractCookieValue(start4.headers["set-cookie"], "tsptw_oauth_state")!;
    mockProfile = {
      sub: "google-sub-susp-4",
      email: "susp-oauth@example.com",
      email_verified: true,
      name: "Susp OAuth",
      picture: "https://example.com/susp.png",
    };
    const suspCb = await server.app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=valid-google-code&state=${encodeURIComponent(state4)}`,
      headers: { cookie: `tsptw_oauth_state=${encodeURIComponent(cookie4)}` },
    });
    expect(suspCb.statusCode).toBe(302);
    expect(suspCb.headers.location).toContain("/login?error=ACCOUNT_SUSPENDED");
    expect(extractCookieValue(suspCb.headers["set-cookie"], "tsptw_sid")).toBeNull();
    expect(server.authRepo.findOAuthAccount("google", "google-sub-susp-4")).toBeNull();
  });
});
