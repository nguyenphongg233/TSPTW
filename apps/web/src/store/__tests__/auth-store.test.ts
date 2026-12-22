import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthMeResponse } from "@tsptw/shared";

const mockGetAuthMe = vi.fn<() => Promise<AuthMeResponse>>();
const mockLoginAccount = vi.fn();
const mockRegisterAccount = vi.fn();
const mockLogoutAccount = vi.fn<() => Promise<AuthMeResponse>>();

vi.mock("../../lib/api-client", () => ({
  getAuthMe: () => mockGetAuthMe(),
  loginAccount: (payload: unknown) => mockLoginAccount(payload),
  registerAccount: (payload: unknown) => mockRegisterAccount(payload),
  logoutAccount: () => mockLogoutAccount(),
}));

import { useAuthStore } from "../auth-store";

const GUEST_ME: AuthMeResponse = {
  authenticated: false,
  user: null,
  plan: {
    id: "guest",
    name: "Guest Trial",
    monthlySolveLimit: null,
    dailySolveLimit: 5,
    maxN: 100,
    maxTimeLimitSec: 5,
    allowedSolvers: ["alns", "heuristic"],
    rateLimitPerMin: 2,
    maxApiKeys: 0,
    historyRetentionDays: 1,
    allowPdfExport: false,
    priceVndMonth: 0,
  },
  usage: {
    period: "2026-12-06",
    periodType: "day",
    solvesUsed: 1,
    solvesLimit: 5,
    cpuSecondsUsed: 0,
    geoRoutesUsed: 0,
  },
  googleOAuthEnabled: true,
  guestSolveEnabled: true,
};

const USER_ME: AuthMeResponse = {
  authenticated: true,
  user: {
    id: "user-42",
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
    solvesUsed: 4,
    solvesLimit: 30,
    cpuSecondsUsed: 10,
    geoRoutesUsed: 2,
  },
  googleOAuthEnabled: true,
  guestSolveEnabled: true,
};

describe("useAuthStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      loaded: false,
      hydrating: false,
      loading: false,
      authenticated: false,
      user: null,
      plan: GUEST_ME.plan,
      usage: GUEST_ME.usage,
      googleOAuthEnabled: false,
      guestSolveEnabled: true,
      authModalOpen: false,
      authModalMode: "login",
      error: null,
    });
  });

  it("deduplicates concurrent hydrateAuth calls and marks loaded on failure without throwing", async () => {
    mockGetAuthMe.mockRejectedValueOnce(new Error("API offline"));
    await Promise.all([useAuthStore.getState().hydrateAuth(), useAuthStore.getState().hydrateAuth()]);

    expect(mockGetAuthMe).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().loaded).toBe(true);
    expect(useAuthStore.getState().hydrating).toBe(false);
    expect(useAuthStore.getState().authenticated).toBe(false);
  });

  it("prevents stale hydrateAuth responses from overwriting a newer login", async () => {
    let resolveHydrate!: (val: AuthMeResponse) => void;
    mockGetAuthMe.mockImplementationOnce(
      () =>
        new Promise<AuthMeResponse>((resolve) => {
          resolveHydrate = resolve;
        }),
    );
    mockLoginAccount.mockResolvedValueOnce(USER_ME);

    const hydratePromise = useAuthStore.getState().hydrateAuth(true);
    const loginOk = await useAuthStore.getState().login("alice@example.com", "Password123!");
    expect(loginOk).toBe(true);
    expect(useAuthStore.getState().authenticated).toBe(true);

    resolveHydrate(GUEST_ME);
    await hydratePromise;

    expect(useAuthStore.getState().authenticated).toBe(true);
    expect(useAuthStore.getState().user?.email).toBe("alice@example.com");
  });

  it("handles login errors, modal state, register, and logout transitions", async () => {
    useAuthStore.getState().openAuthModal("login");
    expect(useAuthStore.getState().authModalOpen).toBe(true);

    mockLoginAccount.mockRejectedValueOnce(new Error("Invalid email or password"));
    const failOk = await useAuthStore.getState().login("alice@example.com", "wrong");
    expect(failOk).toBe(false);
    expect(useAuthStore.getState().error).toBe("Invalid email or password");
    expect(useAuthStore.getState().authModalOpen).toBe(true);

    mockRegisterAccount.mockResolvedValueOnce(USER_ME);
    const regOk = await useAuthStore.getState().register("Alice", "alice@example.com", "Password123!");
    expect(regOk).toBe(true);
    expect(useAuthStore.getState().authenticated).toBe(true);
    expect(useAuthStore.getState().authModalOpen).toBe(false);

    mockLogoutAccount.mockResolvedValueOnce(GUEST_ME);
    await useAuthStore.getState().logout();
    expect(useAuthStore.getState().authenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().plan.id).toBe("guest");
  });
});
