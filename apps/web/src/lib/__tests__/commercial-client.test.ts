import { afterEach, describe, expect, it, vi } from "vitest";
import {
  changeSubscriptionPlan,
  confirmEmailVerification,
  createApiKey,
  deleteJob,
  listApiKeys,
  listPlans,
  listSessions,
  requestPasswordReset,
  resetPassword,
  revokeApiKey,
  rotateApiKey,
} from "../api-client";

const ORIGINAL_API_URL = process.env.NEXT_PUBLIC_API_URL;

const SAMPLE_KEY_ITEM = {
  id: "key-1",
  name: "Production Worker",
  keyPrefix: "tsptw_live_abcd",
  scopes: ["solve:write", "jobs:read"],
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
  createdAt: "2026-12-22T00:00:00.000Z",
};

const SAMPLE_PLAN = {
  id: "pro" as const,
  name: "Pro",
  monthlySolveLimit: 1000,
  dailySolveLimit: null,
  maxN: 1000,
  maxTimeLimitSec: 30,
  allowedSolvers: ["alns" as const, "heuristic" as const, "ortools_gls" as const],
  rateLimitPerMin: 60,
  maxApiKeys: 10,
  historyRetentionDays: 90,
  allowPdfExport: true,
  priceVndMonth: 799000,
};

afterEach(() => {
  vi.unstubAllGlobals();
  if (ORIGINAL_API_URL === undefined) {
    delete process.env.NEXT_PUBLIC_API_URL;
  } else {
    process.env.NEXT_PUBLIC_API_URL = ORIGINAL_API_URL;
  }
});

describe("commercial api-client endpoints", () => {
  it("deletes jobs via DELETE /api/v1/jobs/:id", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, jobId: "job-42" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", mockFetch);

    await expect(deleteJob("job-42")).resolves.toEqual({ ok: true, jobId: "job-42" });
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:4000/api/v1/jobs/job-42",
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
  });

  it("handles API key list, create, rotate, and revoke", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const calls: Array<{ url: string; method?: string }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method });

      if (url.endsWith("/api/v1/api-keys") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({ items: [SAMPLE_KEY_ITEM], maxApiKeys: 5 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/api-keys") && init?.method === "POST") {
        return new Response(
          JSON.stringify({ apiKey: SAMPLE_KEY_ITEM, rawKey: "tsptw_live_secret_1234" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/api-keys/key-1/rotate")) {
        return new Response(
          JSON.stringify({ apiKey: { ...SAMPLE_KEY_ITEM, id: "key-2" }, rawKey: "tsptw_live_secret_5678" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(listApiKeys()).resolves.toMatchObject({ maxApiKeys: 5, items: [SAMPLE_KEY_ITEM] });
    await expect(
      createApiKey({ name: "Production Worker", scopes: ["solve:write", "jobs:read"] }),
    ).resolves.toMatchObject({ rawKey: "tsptw_live_secret_1234" });
    await expect(rotateApiKey("key-1")).resolves.toMatchObject({
      apiKey: { id: "key-2" },
      rawKey: "tsptw_live_secret_5678",
    });
    await expect(revokeApiKey("key-1")).resolves.toEqual({ ok: true });

    expect(calls).toEqual([
      { url: "http://localhost:4000/api/v1/api-keys", method: undefined },
      { url: "http://localhost:4000/api/v1/api-keys", method: "POST" },
      { url: "http://localhost:4000/api/v1/api-keys/key-1/rotate", method: "POST" },
      { url: "http://localhost:4000/api/v1/api-keys/key-1", method: "DELETE" },
    ]);
  });

  it("handles plans listing, subscription change, and sessions listing", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const calls: Array<{ url: string; method?: string }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method });

      if (url.endsWith("/api/v1/plans")) {
        return new Response(JSON.stringify({ plans: [SAMPLE_PLAN] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/subscriptions/change")) {
        return new Response(
          JSON.stringify({
            plan: SAMPLE_PLAN,
            subscription: {
              id: "sub-1",
              planId: "pro",
              status: "active",
              provider: "manual",
              currentPeriodStart: "2026-12-01T00:00:00.000Z",
              currentPeriodEnd: "2027-01-01T00:00:00.000Z",
              createdAt: "2026-12-01T00:00:00.000Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "sess-1",
              ipAddress: "127.0.0.1",
              userAgent: "Vitest",
              createdAt: "2026-12-22T00:00:00.000Z",
              lastSeenAt: "2026-12-22T00:00:00.000Z",
              expiresAt: "2027-01-22T00:00:00.000Z",
              isCurrent: true,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(listPlans()).resolves.toEqual({ plans: [SAMPLE_PLAN] });
    await expect(changeSubscriptionPlan("pro")).resolves.toMatchObject({
      plan: { id: "pro" },
      subscription: { id: "sub-1" },
    });
    await expect(listSessions()).resolves.toMatchObject({
      items: [{ id: "sess-1", isCurrent: true }],
    });

    expect(calls).toEqual([
      { url: "http://localhost:4000/api/v1/plans", method: undefined },
      { url: "http://localhost:4000/api/v1/subscriptions/change", method: "POST" },
      { url: "http://localhost:4000/api/v1/auth/sessions", method: undefined },
    ]);
  });

  it("handles forgot password, reset password, and confirm email verification", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const calls: Array<{ url: string; method?: string; body?: BodyInit | null }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method, body: init?.body });
      return new Response(
        JSON.stringify({ ok: true, message: "Processed", devToken: "tok_1234567890abcdef" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(requestPasswordReset("alice@example.com")).resolves.toMatchObject({
      ok: true,
      devToken: "tok_1234567890abcdef",
    });
    await expect(
      resetPassword({ token: "tok_1234567890abcdef", newPassword: "NewPassword123!" }),
    ).resolves.toMatchObject({ ok: true });
    await expect(confirmEmailVerification("tok_1234567890abcdef")).resolves.toMatchObject({
      ok: true,
    });

    expect(calls.map((c) => c.url)).toEqual([
      "http://localhost:4000/api/v1/auth/forgot-password",
      "http://localhost:4000/api/v1/auth/reset-password",
      "http://localhost:4000/api/v1/auth/verify-email/confirm",
    ]);
    expect(calls.every((c) => c.method === "POST")).toBe(true);
  });
});
