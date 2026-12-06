import { create } from "zustand";
import type { AuthMeResponse, AuthUser, PlanInfo, UsageSummary } from "@tsptw/shared";
import {
  getAuthMe,
  loginAccount,
  logoutAccount,
  registerAccount,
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
  error: string | null;

  applyMe: (me: AuthMeResponse) => void;
  hydrateAuth: (force?: boolean) => Promise<void>;
  login: (email: string, password: string) => Promise<boolean>;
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
  error: null,

  applyMe: (me) => {
    authEpoch += 1;
    set(mapAuthPayload(me));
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
      const me = await loginAccount({ email, password });
      if (seq !== authEpoch) return false;
      set({
        ...mapAuthPayload(me),
        authModalOpen: false,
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

  register: async (displayName, email, password) => {
    const seq = ++authEpoch;
    set({ loading: true, error: null });
    try {
      const me = await registerAccount({ displayName, email, password });
      if (seq !== authEpoch) return false;
      set({
        ...mapAuthPayload(me),
        authModalOpen: false,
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
      set(mapAuthPayload(me));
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
      error: null,
    }),

  closeAuthModal: () =>
    set({
      authModalOpen: false,
      error: null,
    }),

  clearError: () => set({ error: null }),
}));
