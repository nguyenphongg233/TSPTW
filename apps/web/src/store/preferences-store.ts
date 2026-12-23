import { create } from "zustand";
import {
  UpdateUserPreferencesRequestSchema,
  UserPreferencesSchema,
  type UpdateUserPreferencesRequest,
  type UserPreferences,
} from "@tsptw/shared";
import { getApiBaseUrl } from "@/lib/api-client";

export const PREFERENCES_STORAGE_KEY = "tsptw_user_prefs_v1";
export const DEFAULT_USER_PREFERENCES: UserPreferences = UserPreferencesSchema.parse({});

export const UI_LABELS = {
  en: {
    studio: "Workspace",
    benchmarks: "Benchmarks",
    projects: "Projects",
    history: "History",
    api: "Developer API",
    pricing: "Plans",
    account: "Account & Security",
    settings: "Settings",
    admin: "Admin",
    signIn: "Sign in",
    upgrade: "Upgrade",
    runSolver: "Run Solver",
    saveProject: "Save Project",
    importCsv: "Import CSV",
    commandPalette: "Command Palette",
    undo: "Undo",
    redo: "Redo",
    securityActivity: "Recent Security Activity",
    twoFactor: "Two-Factor Authentication",
    settingsTitle: "Settings & Preferences",
    settingsDesc: "Customize appearance, language, map defaults, and solver profile.",
    new2d: "New 2D",
    newMap: "New Map",
    generate: "Generate",
    searchStops: "Search stops...",
    save: "Save",
    saved: "Saved",
    unsaved: "Unsaved",
    share: "Share",
    export: "Export",
    stop: "Stop",
    routeMap: "Route Map",
    schedule: "Schedule",
    analytics: "Analytics",
    stops: "Stops",
    config: "Config",
    import: "Import",
    race: "Race",
    bulkActions: "Bulk Actions",
    pinBaseline: "Pin Baseline",
    unpinBaseline: "Unpin",
    bottlenecks: "Bottlenecks",
    printSheet: "Print Sheet",
    whatIfReorder: "What-If Reorder",
    resetRoute: "Reset to Solved",
    legInspector: "Leg Inspector",
    quickGenerate: "Quick Generator",
    all: "All",
    tight: "Tight",
    violated: "Violated",
    waiting: "Waiting",
    showAllStops: "Show all stops",
    noStopsMatch: "No stops match the active filter.",
    exportSolution: "Export Solution",
    savedProjectsTitle: "Saved Projects",
    savedProjectsDesc: "Save, organize, and reopen TSPTW routing workspaces across sessions.",
    saveCurrentWorkspace: "Save Current Workspace",
    quickGenTitle: "Quick Generator",
    quickGenDesc: "Create a feasible demo TSPTW instance in one click",
    generateInstance: "Generate Instance",
    cancel: "Cancel",
    printDispatchTitle: "Driver Dispatch Sheet (A4 / PDF)",
    printSavePdf: "Print / Save PDF",
    baselineComparison: "Baseline Comparison",
    unpinBaselineBtn: "Unpin Baseline",
    edit: "Edit",
    selectAll: "Select all",
    clear: "Clear",
  },
  vi: {
    studio: "Không gian làm việc",
    benchmarks: "Bộ dữ liệu chuẩn",
    projects: "Dự án đã lưu",
    history: "Lịch sử chạy",
    api: "API nhà phát triển",
    pricing: "Gói dịch vụ",
    account: "Tài khoản & Bảo mật",
    settings: "Cài đặt",
    admin: "Quản trị",
    signIn: "Đăng nhập",
    upgrade: "Nâng cấp",
    runSolver: "Chạy bộ giải",
    saveProject: "Lưu dự án",
    importCsv: "Nhập CSV",
    commandPalette: "Bảng lệnh nhanh",
    undo: "Hoàn tác",
    redo: "Làm lại",
    securityActivity: "Nhật ký bảo mật gần đây",
    twoFactor: "Xác thực 2 lớp (2FA)",
    settingsTitle: "Cài đặt & Tùy chọn",
    settingsDesc: "Tùy chỉnh giao diện, ngôn ngữ, mặc định bản đồ và cấu hình bộ giải.",
    new2d: "2D mới",
    newMap: "Bản đồ mới",
    generate: "Tạo mẫu",
    searchStops: "Tìm điểm dừng...",
    save: "Lưu",
    saved: "Đã lưu",
    unsaved: "Chưa lưu",
    share: "Chia sẻ",
    export: "Xuất",
    stop: "Dừng",
    routeMap: "Bản đồ tuyến",
    schedule: "Lịch trình",
    analytics: "Phân tích",
    stops: "Điểm dừng",
    config: "Cấu hình",
    import: "Nhập liệu",
    race: "So tài",
    bulkActions: "Thao tác hàng loạt",
    pinBaseline: "Ghim đối chứng",
    unpinBaseline: "Bỏ ghim",
    bottlenecks: "Điểm nghẽn",
    printSheet: "In phiếu giao",
    whatIfReorder: "Thử đổi thứ tự",
    resetRoute: "Về lộ trình gốc",
    legInspector: "Chi tiết chặng",
    quickGenerate: "Tạo nhanh bài toán",
    all: "Tất cả",
    tight: "Sát giờ",
    violated: "Vi phạm",
    waiting: "Chờ",
    showAllStops: "Hiện tất cả điểm dừng",
    noStopsMatch: "Không có điểm dừng nào khớp bộ lọc hiện tại.",
    exportSolution: "Xuất lời giải",
    savedProjectsTitle: "Dự án đã lưu",
    savedProjectsDesc: "Lưu, sắp xếp và mở lại các không gian định tuyến TSPTW giữa các phiên.",
    saveCurrentWorkspace: "Lưu không gian hiện tại",
    quickGenTitle: "Tạo nhanh bài toán",
    quickGenDesc: "Sinh nhanh bài toán mẫu TSPTW khả thi chỉ với 1 lần bấm",
    generateInstance: "Tạo bài toán",
    cancel: "Hủy",
    printDispatchTitle: "Phiếu giao hàng tài xế (A4 / PDF)",
    printSavePdf: "In / Lưu PDF",
    baselineComparison: "So sánh đối chứng",
    unpinBaselineBtn: "Bỏ ghim đối chứng",
    edit: "Sửa",
    selectAll: "Chọn tất cả",
    clear: "Bỏ chọn",
  },
} as const;

export type UiLanguage = keyof typeof UI_LABELS;
export type UiLabelKey = keyof typeof UI_LABELS.en;

export function getUiLabel(lang: UiLanguage, key: UiLabelKey): string {
  return UI_LABELS[lang]?.[key] ?? UI_LABELS.en[key];
}

function readLocalPrefs(): UserPreferences {
  if (typeof window === "undefined") {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      const legacyTheme = window.localStorage.getItem("tsptw-theme");
      if (legacyTheme === "dark" || legacyTheme === "light") {
        return { ...DEFAULT_USER_PREFERENCES, themeMode: legacyTheme };
      }
      return { ...DEFAULT_USER_PREFERENCES };
    }
    const parsedJson: unknown = JSON.parse(raw);
    const full = UserPreferencesSchema.safeParse(parsedJson);
    if (full.success) {
      return full.data;
    }
    if (parsedJson && typeof parsedJson === "object") {
      const candidate = { ...DEFAULT_USER_PREFERENCES };
      const record = parsedJson as Record<string, unknown>;
      for (const key of Object.keys(DEFAULT_USER_PREFERENCES) as Array<keyof UserPreferences>) {
        if (!(key in record)) continue;
        const partial = UpdateUserPreferencesRequestSchema.safeParse({ [key]: record[key] });
        if (partial.success && partial.data[key] !== undefined) {
          (candidate as Record<string, unknown>)[key] = partial.data[key];
        }
      }
      return candidate;
    }
  } catch {
    // ignore storage/parse errors and fall back to defaults
  }
  return { ...DEFAULT_USER_PREFERENCES };
}

function writeLocalPrefs(prefs: UserPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
    if (prefs.themeMode === "light" || prefs.themeMode === "dark") {
      window.localStorage.setItem("tsptw-theme", prefs.themeMode);
    }
  } catch {
    // ignore storage quota errors
  }
}

async function patchServerPrefs(
  patch: UpdateUserPreferencesRequest,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(`${getApiBaseUrl()}/api/v1/auth/preferences`, {
      method: "PATCH",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      let message: string | undefined;
      try {
        const payload: unknown = await response.json();
        if (payload && typeof payload === "object") {
          const errField = (payload as { error?: unknown; message?: unknown }).error;
          if (typeof errField === "string" && errField.trim()) {
            message = errField.trim();
          } else if (errField && typeof errField === "object" && "message" in errField) {
            const inner = (errField as { message?: unknown }).message;
            if (typeof inner === "string" && inner.trim()) {
              message = inner.trim();
            }
          } else if (
            "message" in payload &&
            typeof (payload as { message?: unknown }).message === "string"
          ) {
            message = (payload as { message: string }).message.trim();
          }
        }
      } catch {
        // ignore JSON parse failure and fall back to status text
      }
      return {
        ok: false,
        error: message || `HTTP ${response.status}`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Network error while syncing preferences.",
    };
  }
}

export interface PreferencesState {
  prefs: UserPreferences;
  loaded: boolean;
  hydrated: boolean;
  syncing: boolean;
  syncError: string | null;
  lastSyncedAt: string | null;

  loadLocal: () => void;
  hydrateFromServer: () => Promise<void>;
  updatePrefs: (patch: UpdateUserPreferencesRequest, syncServer?: boolean) => Promise<boolean>;
  resetPrefs: (syncServer?: boolean) => Promise<boolean>;
  clearSyncError: () => void;
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  prefs: { ...DEFAULT_USER_PREFERENCES },
  loaded: false,
  hydrated: false,
  syncing: false,
  syncError: null,
  lastSyncedAt: null,

  loadLocal: () => {
    const prefs = readLocalPrefs();
    set({ prefs, loaded: true });
  },

  clearSyncError: () => {
    set({ syncError: null });
  },

  hydrateFromServer: async () => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/v1/auth/preferences`, {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        return;
      }
      const data: unknown = await response.json();
      const rawPrefs =
        data && typeof data === "object" && "preferences" in data
          ? (data as { preferences: unknown }).preferences
          : data;
      const parsed = UserPreferencesSchema.safeParse(rawPrefs);
      if (parsed.success) {
        writeLocalPrefs(parsed.data);
        set({
          prefs: parsed.data,
          loaded: true,
          hydrated: true,
          syncError: null,
          lastSyncedAt: new Date().toISOString(),
        });
      }
    } catch {
      // silently keep local preferences on 401/network error
    }
  },

  updatePrefs: async (patch, syncServer = false) => {
    const parsedPatch = UpdateUserPreferencesRequestSchema.safeParse(patch);
    if (!parsedPatch.success) {
      return false;
    }
    const merged = UserPreferencesSchema.safeParse({
      ...get().prefs,
      ...parsedPatch.data,
    });
    if (!merged.success) {
      return false;
    }
    writeLocalPrefs(merged.data);
    set({ prefs: merged.data, loaded: true, syncError: null });

    if (syncServer) {
      set({ syncing: true });
      try {
        const result = await patchServerPrefs(parsedPatch.data);
        if (result.ok) {
          set({
            syncing: false,
            syncError: null,
            lastSyncedAt: new Date().toISOString(),
          });
          return true;
        }
        set({
          syncing: false,
          syncError: result.error ?? "Failed to sync preferences.",
        });
        return false;
      } catch {
        set({
          syncing: false,
          syncError: "Network error while syncing preferences.",
        });
        return false;
      }
    }
    return true;
  },

  resetPrefs: async (syncServer = false) => {
    const defaults = { ...DEFAULT_USER_PREFERENCES };
    writeLocalPrefs(defaults);
    set({ prefs: defaults, loaded: true, syncError: null });

    if (syncServer) {
      set({ syncing: true });
      try {
        const result = await patchServerPrefs(defaults);
        if (result.ok) {
          set({
            syncing: false,
            syncError: null,
            lastSyncedAt: new Date().toISOString(),
          });
          return true;
        }
        set({
          syncing: false,
          syncError: result.error ?? "Failed to sync preferences.",
        });
        return false;
      } catch {
        set({
          syncing: false,
          syncError: "Network error while syncing preferences.",
        });
        return false;
      }
    }
    return true;
  },
}));
