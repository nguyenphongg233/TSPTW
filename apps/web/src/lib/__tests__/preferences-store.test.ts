import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserPreferencesSchema } from "@tsptw/shared";
import {
  DEFAULT_USER_PREFERENCES,
  getUiLabel,
  PREFERENCES_STORAGE_KEY,
  UI_LABELS,
  usePreferencesStore,
} from "../../store/preferences-store";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("preferences-store", () => {
  beforeEach(() => {
    const localStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage });
    usePreferencesStore.setState({
      prefs: { ...DEFAULT_USER_PREFERENCES },
      loaded: false,
      hydrated: false,
      syncing: false,
      syncError: null,
      lastSyncedAt: null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("initializes with UserPreferencesSchema defaults", () => {
    const expected = UserPreferencesSchema.parse({});
    expect(DEFAULT_USER_PREFERENCES).toEqual(expected);
    expect(usePreferencesStore.getState().prefs).toEqual(expected);
  });

  it("merges partial updates and persists to localStorage", async () => {
    await usePreferencesStore.getState().updatePrefs({
      language: "vi",
      themeMode: "dark",
      density: "compact",
      defaultSpeedKmh: 45,
      defaultCircuity: 1.5,
      defaultSolver: "heuristic",
      defaultTimeLimitSec: 8,
    });

    const state = usePreferencesStore.getState();
    expect(state.prefs.language).toBe("vi");
    expect(state.prefs.themeMode).toBe("dark");
    expect(state.prefs.density).toBe("compact");
    expect(state.prefs.defaultSpeedKmh).toBe(45);
    expect(state.prefs.defaultCircuity).toBe(1.5);
    expect(state.prefs.defaultSolver).toBe("heuristic");
    expect(state.prefs.defaultTimeLimitSec).toBe(8);
    expect(state.prefs.reducedMotion).toBe(false);

    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "{}");
    expect(saved.language).toBe("vi");
    expect(saved.defaultSpeedKmh).toBe(45);
    expect(window.localStorage.getItem("tsptw-theme")).toBe("dark");
  });

  it("rejects invalid preference patches without corrupting state", async () => {
    await usePreferencesStore.getState().updatePrefs({ defaultSpeedKmh: 40 });
    await usePreferencesStore.getState().updatePrefs({
      defaultSpeedKmh: 999,
    });
    expect(usePreferencesStore.getState().prefs.defaultSpeedKmh).toBe(40);

    await usePreferencesStore.getState().updatePrefs({
      defaultCircuity: 0.2,
    });
    expect(usePreferencesStore.getState().prefs.defaultCircuity).toBe(DEFAULT_USER_PREFERENCES.defaultCircuity);

    await usePreferencesStore.getState().updatePrefs({
      language: "fr" as unknown as "en",
    });
    expect(usePreferencesStore.getState().prefs.language).toBe("en");
  });

  it("loads local preferences and recovers safely from invalid JSON or fields", () => {
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ language: "vi", defaultSpeedKmh: 999, density: "compact" }),
    );
    usePreferencesStore.getState().loadLocal();
    expect(usePreferencesStore.getState().prefs.language).toBe("vi");
    expect(usePreferencesStore.getState().prefs.density).toBe("compact");
    expect(usePreferencesStore.getState().prefs.defaultSpeedKmh).toBe(30);

    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, "{broken-json");
    usePreferencesStore.getState().loadLocal();
    expect(usePreferencesStore.getState().prefs).toEqual(DEFAULT_USER_PREFERENCES);
  });

  it("resets preferences back to defaults and updates localStorage", async () => {
    await usePreferencesStore.getState().updatePrefs({
      language: "vi",
      themeMode: "dark",
      reducedMotion: true,
      mapStyle: "dark-matter",
    });
    await usePreferencesStore.getState().resetPrefs();

    expect(usePreferencesStore.getState().prefs).toEqual(DEFAULT_USER_PREFERENCES);
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "{}");
    expect(saved).toEqual(DEFAULT_USER_PREFERENCES);
  });

  it("hydrates from server when ok and silently keeps local prefs on error", async () => {
    const serverPrefs = {
      ...DEFAULT_USER_PREFERENCES,
      language: "vi" as const,
      mapStyle: "voyager" as const,
    };
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ preferences: serverPrefs }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await usePreferencesStore.getState().hydrateFromServer();
    expect(usePreferencesStore.getState().prefs.language).toBe("vi");
    expect(usePreferencesStore.getState().prefs.mapStyle).toBe("voyager");
    expect(usePreferencesStore.getState().hydrated).toBe(true);

    fetchMock.mockRejectedValueOnce(new Error("Network down"));
    await usePreferencesStore.getState().hydrateFromServer();
    expect(usePreferencesStore.getState().prefs.language).toBe("vi");
  });

  it("sends PATCH request when syncServer is true and tracks lastSyncedAt", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await usePreferencesStore.getState().updatePrefs({ density: "compact" }, true);
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/v1/auth/preferences");
    expect(init.method).toBe("PATCH");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(String(init.body))).toEqual({ density: "compact" });
    expect(usePreferencesStore.getState().syncError).toBeNull();
    expect(usePreferencesStore.getState().lastSyncedAt).toBeTruthy();
  });

  it("reports syncError and returns false when PATCH returns HTTP 500", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: { message: "Database temporarily unavailable" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await usePreferencesStore.getState().updatePrefs({ language: "vi" }, true);
    expect(ok).toBe(false);
    expect(usePreferencesStore.getState().syncing).toBe(false);
    expect(usePreferencesStore.getState().syncError).toBe("Database temporarily unavailable");
    expect(usePreferencesStore.getState().prefs.language).toBe("vi");
  });

  it("reports syncError on network failure and recovers on retry", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    const failed = await usePreferencesStore.getState().updatePrefs({ themeMode: "dark" }, true);
    expect(failed).toBe(false);
    expect(usePreferencesStore.getState().syncError).toBe(
      "Network error while syncing preferences.",
    );

    const retried = await usePreferencesStore.getState().updatePrefs({ themeMode: "dark" }, true);
    expect(retried).toBe(true);
    expect(usePreferencesStore.getState().syncError).toBeNull();
    expect(usePreferencesStore.getState().lastSyncedAt).toBeTruthy();
  });

  it("tracks syncError and lastSyncedAt during resetPrefs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ error: "Maintenance" }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    const failed = await usePreferencesStore.getState().resetPrefs(true);
    expect(failed).toBe(false);
    expect(usePreferencesStore.getState().syncError).toBe("Maintenance");

    const ok = await usePreferencesStore.getState().resetPrefs(true);
    expect(ok).toBe(true);
    expect(usePreferencesStore.getState().syncError).toBeNull();
    expect(usePreferencesStore.getState().lastSyncedAt).toBeTruthy();
  });

  it("returns localized UI labels for English and Vietnamese", () => {
    const keys = Object.keys(UI_LABELS.en) as Array<keyof typeof UI_LABELS.en>;
    expect(keys).toEqual(
      expect.arrayContaining([
        "studio",
        "benchmarks",
        "history",
        "api",
        "pricing",
        "account",
        "settings",
        "admin",
        "signIn",
        "upgrade",
        "runSolver",
        "settingsTitle",
        "settingsDesc",
      ]),
    );

    expect(getUiLabel("en", "studio")).toBe("Workspace");
    expect(getUiLabel("vi", "studio")).toBe("Không gian làm việc");
    expect(getUiLabel("en", "settings")).toBe("Settings");
    expect(getUiLabel("vi", "settings")).toBe("Cài đặt");
    expect(getUiLabel("vi", "signIn")).toBe("Đăng nhập");
    expect(getUiLabel("vi", "upgrade")).toBe("Nâng cấp");
    expect(getUiLabel("vi", "runSolver")).toBe("Chạy bộ giải");
  });
});
