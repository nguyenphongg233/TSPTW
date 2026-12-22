import { create } from "zustand";
import type { AuthMeResponse, AuthUser, PlanInfo, UsageSummary } from "@tsptw/shared";
import {
  getAuthMe,
  loginAccount,
  logoutAccount,
  registerAccount,
  verifyMfaLogin,
} from "../lib/api-client";

export type AuthModalMode = "login" | "register";

const FALLBACK_GUEST_PLAN: PlanInfo = {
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
};

const FALLBACK_GUEST_USAGE: UsageSummary = {
  period: "",
  periodType: "day",
  solvesUsed: 0,
  solvesLimit: 5,
  cpuSecondsUsed: 0,
  geoRoutesUsed: 0,
};

let authEpoch = 0;
let hydrationSeq = 0;
let inFlightHydration: Promise<void> | null = null;

function mapAuthPayload(me: AuthMeResponse) {
  return {
    loaded: true,
    loading: false,
    hydrating: false,
    authenticated: me.authenticated,
    user: me.user,
    plan: me.plan,
    usage: me.usage,
    googleOAuthEnabled: me.googleOAuthEnabled,
    guestSolveEnabled: me.guestSolveEnabled,
    error: null,
  };
}

export interface AuthState {
  loaded: boolean;
  hydrating: boolean;
  loading: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  plan: PlanInfo;
  usage: UsageSummary;
  googleOAuthEnabled: boolean;
  guestSolveEnabled: boolean;
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  mfaChallengeToken: string | null;
  mfaChallengeMessage: string | null;
  error: string | null;

  applyMe: (me: AuthMeResponse) => void;
  hydrateAuth: (force?: boolean) => Promise<void>;
  login: (email: string, password: string) => Promise<boolean>;
  verifyMfa: (code: string) => Promise<boolean>;
  clearMfaChallenge: () => void;
  register: (displayName: string, email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  openAuthModal: (mode?: AuthModalMode) => void;
  closeAuthModal: () => void;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  loaded: false,
  hydrating: false,
  loading: false,
  authenticated: false,
  user: null,
  plan: FALLBACK_GUEST_PLAN,
  usage: FALLBACK_GUEST_USAGE,
  googleOAuthEnabled: false,
  guestSolveEnabled: true,
  authModalOpen: false,
  authModalMode: "login",
  mfaChallengeToken: null,
  mfaChallengeMessage: null,
  error: null,

  applyMe: (me) => {
    authEpoch += 1;
    set({
      ...mapAuthPayload(me),
      mfaChallengeToken: null,
      mfaChallengeMessage: null,
    });
  },

  hydrateAuth: async (force = false) => {
    if (!force && inFlightHydration) {
      return inFlightHydration;
    }
    if (!force && get().loaded) {
      return;
    }

    const seq = ++authEpoch;
    const hSeq = ++hydrationSeq;
    set({ hydrating: true });

    const task = (async () => {
      try {
        const me = await getAuthMe();
        if (seq !== authEpoch) return;
        set(mapAuthPayload(me));
      } catch {
        if (seq !== authEpoch) return;
        set({ loaded: true, hydrating: false });
      } finally {
        if (hSeq === hydrationSeq) {
          inFlightHydration = null;
        }
      }
    })();

    inFlightHydration = task;
    return task;
  },

  login: async (email, password) => {
    const seq = ++authEpoch;
    set({ loading: true, error: null });
    try {
      const res = await loginAccount({ email, password });
      if (seq !== authEpoch) return false;
      if ("mfaRequired" in res) {
        set({
          loading: false,
          mfaChallengeToken: res.challengeToken,
          mfaChallengeMessage: res.message,
          error: null,
        });
        return false;
      }
      set({
        ...mapAuthPayload(res),
        authModalOpen: false,
        mfaChallengeToken: null,
        mfaChallengeMessage: null,
      });
      return true;
    } catch (err) {
      if (seq !== authEpoch) return false;
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Failed to sign in",
      });
      return false;
    }
  },

  verifyMfa: async (code) => {
    const challengeToken = get().mfaChallengeToken;
    if (!challengeToken) {
      set({ error: "Two-factor verification session expired. Please sign in again." });
      return false;
    }
    const seq = ++authEpoch;
    set({ loading: true, error: null });
    try {
      const me = await verifyMfaLogin({ challengeToken, code });
      if (seq !== authEpoch) return false;
      set({
        ...mapAuthPayload(me),
        authModalOpen: false,
        mfaChallengeToken: null,
        mfaChallengeMessage: null,
      });
      return true;
    } catch (err) {
      if (seq !== authEpoch) return false;
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Invalid verification code",
      });
      return false;
    }
  },

  clearMfaChallenge: () =>
    set({
      mfaChallengeToken: null,
      mfaChallengeMessage: null,
      error: null,
    }),

  register: async (displayName, email, password) => {
    const seq = ++authEpoch;
    set({ loading: true, error: null });
    try {
      const me = await registerAccount({ displayName, email, password });
      if (seq !== authEpoch) return false;
      set({
        ...mapAuthPayload(me),
        authModalOpen: false,
        mfaChallengeToken: null,
        mfaChallengeMessage: null,
      });
      return true;
    } catch (err) {
      if (seq !== authEpoch) return false;
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Failed to create account",
      });
      return false;
    }
  },

  logout: async () => {
    const seq = ++authEpoch;
    set({ loading: true, error: null });
    try {
      const me = await logoutAccount();
      if (seq !== authEpoch) return;
      set({
        ...mapAuthPayload(me),
        mfaChallengeToken: null,
        mfaChallengeMessage: null,
      });
    } catch (err) {
      if (seq !== authEpoch) return;
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Failed to sign out",
      });
    }
  },

  openAuthModal: (mode = "login") =>
    set({
      authModalOpen: true,
      authModalMode: mode,
      mfaChallengeToken: null,
      mfaChallengeMessage: null,
      error: null,
    }),

  closeAuthModal: () =>
    set({
      authModalOpen: false,
      mfaChallengeToken: null,
      mfaChallengeMessage: null,
      error: null,
    }),

  clearError: () => set({ error: null }),
}));
