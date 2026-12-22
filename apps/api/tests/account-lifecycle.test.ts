import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

describe("Account lifecycle, profile, sessions, preferences, export & deletion", () => {
  let tmpDir: string;
  let server: BuiltServer;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-account-lifecycle-"));
    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "lifecycle.sqlite"),
        tempDir: tmpDir,
        cookieSecret: "test-cookie-secret-32-bytes-minimum",
        cookieSecure: false,
        authRateLimitMax: 100,
        adminSeedEmail: "sole-admin@tsptw.local",
        adminSeedPassword: "AdminPassword123!",
      },
    });
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function registerAndGetSid(email: string, password: string, displayName: string) {
    const res = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password, displayName },
    });
    expect(res.statusCode).toBe(201);
    const sid = extractCookieValue(res.headers["set-cookie"], "tsptw_sid");
    expect(sid).toBeTruthy();
    return { sid: sid!, user: res.json().user };
  }

  async function loginAndGetSid(email: string, password: string) {
    const res = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    const sid = extractCookieValue(res.headers["set-cookie"], "tsptw_sid");
    expect(sid).toBeTruthy();
    return sid!;
  }

  it("updates profile display name and validates avatarUrl formats strictly", async () => {
    const { sid } = await registerAndGetSid(
      "profile@example.com",
      "Password123!",
      "Initial Name",
    );

    const presetRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/profile",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { displayName: "Updated Name", avatarUrl: "preset:crimson" },
    });
    expect(presetRes.statusCode).toBe(200);
    expect(presetRes.headers["cache-control"]).toBe("no-store");
    expect(presetRes.json().displayName).toBe("Updated Name");
    expect(presetRes.json().avatarUrl).toBe("preset:crimson");

    const pngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const pngRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/profile",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { displayName: "PNG User", avatarUrl: pngDataUrl },
    });
    expect(pngRes.statusCode).toBe(200);
    expect(pngRes.json().avatarUrl).toBe(pngDataUrl);

    const httpsRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/profile",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { displayName: "HTTPS User", avatarUrl: "https://example.com/avatar.png" },
    });
    expect(httpsRes.statusCode).toBe(200);
    expect(httpsRes.json().avatarUrl).toBe("https://example.com/avatar.png");

    const nullRes = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/profile",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: { displayName: "No Avatar", avatarUrl: null },
    });
    expect(nullRes.statusCode).toBe(200);
    expect(nullRes.json().avatarUrl).toBeNull();

    const oversizedDataUrl = `data:image/png;base64,${"A".repeat(350_000)}`;
    const unsafeAvatars = [
      "javascript:alert(1)",
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=",
      "preset:../bad",
      oversizedDataUrl,
    ];
    for (const badAvatar of unsafeAvatars) {
      const badRes = await server.app.inject({
        method: "PATCH",
        url: "/api/v1/auth/profile",
        headers: { cookie: `tsptw_sid=${sid}` },
        payload: { displayName: "Still Bad", avatarUrl: badAvatar },
      });
      expect(badRes.statusCode).toBe(400);
      expect(badRes.json().error.code).toBe("INVALID_AVATAR_URL");
    }

    const meRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(meRes.json().user.displayName).toBe("No Avatar");
  });

  it("revokes other sessions while preserving the current session and returning accurate revokedCount", async () => {
    const sid1 = (
      await registerAndGetSid("sessions@example.com", "Password123!", "Sessions User")
    ).sid;
    const sid2 = await loginAndGetSid("sessions@example.com", "Password123!");
    const sid3 = await loginAndGetSid("sessions@example.com", "Password123!");

    const revokeRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/sessions/revoke-others",
      headers: { cookie: `tsptw_sid=${sid2}` },
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.headers["cache-control"]).toBe("no-store");
    expect(revokeRes.json()).toEqual({ ok: true, revokedCount: 2 });

    const secondRevokeRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/sessions/revoke-others",
      headers: { cookie: `tsptw_sid=${sid2}` },
    });
    expect(secondRevokeRes.statusCode).toBe(200);
    expect(secondRevokeRes.json()).toEqual({ ok: true, revokedCount: 0 });

    const me1 = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid1}` },
    });
    expect(me1.json().authenticated).toBe(false);

    const me2 = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid2}` },
    });
    expect(me2.json().authenticated).toBe(true);

    const me3 = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid3}` },
    });
    expect(me3.json().authenticated).toBe(false);
  });

  it("persists user preferences across requests via GET and PATCH", async () => {
    const { sid } = await registerAndGetSid("prefs@example.com", "Password123!", "Prefs User");

    const initialRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/preferences",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(initialRes.statusCode).toBe(200);
    expect(initialRes.headers["cache-control"]).toBe("no-store");
    expect(initialRes.json()).toMatchObject({
      language: "en",
      themeMode: "light",
      density: "comfortable",
      reducedMotion: false,
      defaultSolver: "alns",
    });

    const patch1 = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/preferences",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        language: "vi",
        themeMode: "dark",
        defaultSpeedKmh: 45,
      },
    });
    expect(patch1.statusCode).toBe(200);
    expect(patch1.json()).toMatchObject({
      language: "vi",
      themeMode: "dark",
      density: "comfortable",
      defaultSpeedKmh: 45,
    });

    const patch2 = await server.app.inject({
      method: "PATCH",
      url: "/api/v1/auth/preferences",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        density: "compact",
        reducedMotion: true,
      },
    });
    expect(patch2.statusCode).toBe(200);
    expect(patch2.json()).toMatchObject({
      language: "vi",
      themeMode: "dark",
      density: "compact",
      reducedMotion: true,
      defaultSpeedKmh: 45,
    });

    const persistedRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/preferences",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(persistedRes.statusCode).toBe(200);
    expect(persistedRes.json()).toMatchObject({
      language: "vi",
      themeMode: "dark",
      density: "compact",
      reducedMotion: true,
      defaultSpeedKmh: 45,
    });
  });

  it("exports user data cleanly without leaking password or API key hashes", async () => {
    const { sid, user } = await registerAndGetSid(
      "export@example.com",
      "SecretPassword123!",
      "Export User",
    );

    const rawApiKey = "sk_live_export_secret_key_material_987654";
    const keyHash = sha256Hex(rawApiKey);
    const db = server.authRepo["db"];
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("export-key-1", user.id, "Export Key", "sk_live_export", keyHash, '["jobs:read"]', null, null, now);

    db.prepare(
      `INSERT INTO jobs (
         id, status, solver, input_kind, suite, instance_label, instance_hash,
         n, seed, time_limit_sec, coordinate_source, config_json, customers_json, coords_json,
         created_at, user_id
       ) VALUES (?, 'completed', 'alns', 'preset', 'dumas', 'n20w20.001', 'hash', 20, 1, 1.0, 'mds', '{}', '[]', '[]', ?, ?)`,
    ).run("export-job-1", now, user.id);

    const exportRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/export-data",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.headers["cache-control"]).toBe("no-store");

    const rawBody = exportRes.body;
    const body = exportRes.json();
    expect(body.exportedAt).toBeTruthy();
    expect(body.user.email).toBe("export@example.com");
    expect(body.plan.id).toBe("free");
    expect(body.preferences).toBeTruthy();
    expect(body.usage.periodType).toBe("month");
    expect(body.apiKeys).toHaveLength(1);
    expect(body.apiKeys[0].name).toBe("Export Key");
    expect(body.apiKeys[0].keyPrefix).toBe("sk_live_export");
    expect(body.recentJobsCount).toBe(1);

    const storedUser = server.authRepo.findUserById(user.id)!;
    expect(rawBody).not.toContain("passwordHash");
    expect(rawBody).not.toContain("password_hash");
    expect(rawBody).not.toContain("keyHash");
    expect(rawBody).not.toContain("key_hash");
    expect(rawBody).not.toContain(storedUser.passwordHash!);
    expect(rawBody).not.toContain(keyHash);
    expect(rawBody).not.toContain(rawApiKey);
  });

  it("enforces email confirmation, password check, last-admin protection, and full cleanup on account deletion", async () => {
    const adminSid = await loginAndGetSid("sole-admin@tsptw.local", "AdminPassword123!");
    const deleteAdminRes = await server.app.inject({
      method: "DELETE",
      url: "/api/v1/auth/account",
      headers: { cookie: `tsptw_sid=${adminSid}` },
      payload: {
        confirmEmail: "sole-admin@tsptw.local",
        password: "AdminPassword123!",
      },
    });
    expect(deleteAdminRes.statusCode).toBe(400);
    expect(deleteAdminRes.json().error.code).toBe("LAST_ADMIN_CANNOT_DELETE");

    const { sid, user } = await registerAndGetSid(
      "delete-me@example.com",
      "DeletePass123!",
      "Delete Me",
    );

    const wrongEmailRes = await server.app.inject({
      method: "DELETE",
      url: "/api/v1/auth/account",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        confirmEmail: "wrong@example.com",
        password: "DeletePass123!",
      },
    });
    expect(wrongEmailRes.statusCode).toBe(400);
    expect(wrongEmailRes.json().error.code).toBe("EMAIL_CONFIRMATION_MISMATCH");

    const missingPasswordRes = await server.app.inject({
      method: "DELETE",
      url: "/api/v1/auth/account",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        confirmEmail: "delete-me@example.com",
      },
    });
    expect(missingPasswordRes.statusCode).toBe(401);
    expect(missingPasswordRes.json().error.code).toBe("INVALID_PASSWORD");

    const wrongPasswordRes = await server.app.inject({
      method: "DELETE",
      url: "/api/v1/auth/account",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        confirmEmail: "delete-me@example.com",
        password: "WrongPassword!",
      },
    });
    expect(wrongPasswordRes.statusCode).toBe(401);
    expect(wrongPasswordRes.json().error.code).toBe("INVALID_PASSWORD");

    const deleteRes = await server.app.inject({
      method: "DELETE",
      url: "/api/v1/auth/account",
      headers: { cookie: `tsptw_sid=${sid}` },
      payload: {
        confirmEmail: "DELETE-ME@example.com",
        password: "DeletePass123!",
      },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json()).toEqual({ ok: true });
    const clearedCookie = findSetCookieHeader(deleteRes.headers["set-cookie"], "tsptw_sid") ?? "";
    expect(clearedCookie).toContain("Max-Age=0");

    const meAfterDelete = await server.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: `tsptw_sid=${sid}` },
    });
    expect(meAfterDelete.json().authenticated).toBe(false);

    const loginAfterDelete = await server.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "delete-me@example.com", password: "DeletePass123!" },
    });
    expect(loginAfterDelete.statusCode).toBe(401);
    expect(server.authRepo.findUserById(user.id)).toBeNull();

    const auditLogs = server.authRepo.listAuditLogsAdmin({
      limit: 10,
      offset: 0,
      action: "auth.account_deleted",
    });
    expect(auditLogs.items.some((log) => log.targetId === user.id)).toBe(true);
  });
});
