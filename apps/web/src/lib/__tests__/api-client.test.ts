import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthMeResponse } from "@tsptw/shared";
import {
  changePassword,
  getApiBaseUrl,
  getAuthMe,
  getDisplayApiBaseUrl,
  getGoogleOAuthUrl,
  loginAccount,
  logoutAccount,
  registerAccount,
  sanitizeClientNextPath,
} from "../api-client";

const ORIGINAL_API_URL = process.env.NEXT_PUBLIC_API_URL;

const SAMPLE_ME: AuthMeResponse = {
  authenticated: true,
  user: {
    id: "user-1",
    email: "alice@example.com",
    displayName: "Alice",
    avatarUrl: null,
    role: "user",
    planId: "free",
    status: "active",
    hasPassword: true,
    providers: [],
    emailVerifiedAt: null,
    mfaEnabled: false,
    createdAt: "2026-12-06T00:00:00.000Z",
  },
  plan: {
    id: "free",
    name: "Free",
    monthlySolveLimit: 30,
    dailySolveLimit: null,
    maxN: 200,
    maxTimeLimitSec: 10,
    allowedSolvers: ["alns", "heuristic"],
    rateLimitPerMin: 3,
    maxApiKeys: 0,
    historyRetentionDays: 7,
    allowPdfExport: true,
    priceVndMonth: 0,
  },
  usage: {
    period: "2026-12",
    periodType: "month",
    solvesUsed: 2,
    solvesLimit: 30,
    cpuSecondsUsed: 4.2,
    geoRoutesUsed: 1,
  },
  googleOAuthEnabled: true,
  guestSolveEnabled: true,
};

afterEach(() => {
  vi.unstubAllGlobals();
  if (ORIGINAL_API_URL === undefined) {
    delete process.env.NEXT_PUBLIC_API_URL;
  } else {
    process.env.NEXT_PUBLIC_API_URL = ORIGINAL_API_URL;
  }
});

describe("api-client URL resolution & auth endpoints", () => {
  it("defaults to localhost:4000 when NEXT_PUBLIC_API_URL is undefined", () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    expect(getApiBaseUrl()).toBe("http://localhost:4000");
    expect(getDisplayApiBaseUrl("https://demo.trycloudflare.com")).toBe("http://localhost:4000");
  });

  it("returns empty string for same-origin and empty string modes", () => {
    process.env.NEXT_PUBLIC_API_URL = "same-origin";
    expect(getApiBaseUrl()).toBe("");

    process.env.NEXT_PUBLIC_API_URL = "";
    expect(getApiBaseUrl()).toBe("");
  });

  it("strips trailing slashes from explicit API URLs", () => {
    process.env.NEXT_PUBLIC_API_URL = "https://api.example.com///";
    expect(getApiBaseUrl()).toBe("https://api.example.com");
    expect(getDisplayApiBaseUrl("https://demo.trycloudflare.com")).toBe("https://api.example.com");
  });

  it("resolves display API URL from browserOrigin when running in same-origin mode", () => {
    process.env.NEXT_PUBLIC_API_URL = "same-origin";
    expect(getDisplayApiBaseUrl("https://demo.trycloudflare.com/")).toBe(
      "https://demo.trycloudflare.com",
    );
    expect(getDisplayApiBaseUrl("")).toBe("http://localhost:8080");
  });

  it("sanitizes next paths and constructs Google OAuth start URLs safely", () => {
    process.env.NEXT_PUBLIC_API_URL = "https://api.tsptw.studio/";

    expect(sanitizeClientNextPath("/history?tab=runs")).toBe("/history?tab=runs");
    expect(sanitizeClientNextPath("//evil.com")).toBe("/");
    expect(sanitizeClientNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeClientNextPath("/\t/evil.com")).toBe("/");
    expect(sanitizeClientNextPath("https://evil.com")).toBe("/");

    expect(getGoogleOAuthUrl("/history?tab=runs")).toBe(
      "https://api.tsptw.studio/api/v1/auth/google/start?next=%2Fhistory%3Ftab%3Druns",
    );
    expect(getGoogleOAuthUrl("/\\evil.com")).toBe(
      "https://api.tsptw.studio/api/v1/auth/google/start?next=%2F",
    );
  });

  it("sends credentials: include across all auth endpoints and validates responses", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const payload = url.endsWith("/password") ? { ok: true } : SAMPLE_ME;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(getAuthMe()).resolves.toMatchObject({ authenticated: true });
    await expect(
      registerAccount({ displayName: "Alice", email: "alice@example.com", password: "Password123!" }),
    ).resolves.toMatchObject({ user: { email: "alice@example.com" } });
    await expect(
      loginAccount({ email: "alice@example.com", password: "Password123!" }),
    ).resolves.toMatchObject({ user: { email: "alice@example.com" } });
    await expect(logoutAccount()).resolves.toMatchObject({ authenticated: true });
    await expect(
      changePassword({ currentPassword: "Password123!", newPassword: "Password456!" }),
    ).resolves.toEqual({ ok: true });

    expect(calls).toHaveLength(5);
    expect(calls[0]!.url).toBe("http://localhost:4000/api/v1/auth/me");
    expect(calls[0]!.init?.credentials).toBe("include");
    expect(calls[1]!.url).toBe("http://localhost:4000/api/v1/auth/register");
    expect(calls[1]!.init?.method).toBe("POST");
    expect(calls[1]!.init?.credentials).toBe("include");
    expect(calls[2]!.url).toBe("http://localhost:4000/api/v1/auth/login");
    expect(calls[2]!.init?.method).toBe("POST");
    expect(calls[3]!.url).toBe("http://localhost:4000/api/v1/auth/logout");
    expect(calls[3]!.init?.method).toBe("POST");
    expect(calls[4]!.url).toBe("http://localhost:4000/api/v1/auth/password");
    expect(calls[4]!.init?.method).toBe("PATCH");
  });
});
