"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  Globe,
  Info,
  Loader2,
  Lock,
  Map as MapIcon,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import type {
  SolverEngine,
  UpdateUserPreferencesRequest,
  UserPreferences,
} from "@tsptw/shared";
import {
  PageHeader,
  PageShell,
  SegmentedControl,
  ToggleSwitch,
} from "@/components/ui/primitives";
import { useAuthStore } from "@/store/auth-store";
import {
  DEFAULT_USER_PREFERENCES,
  getUiLabel,
  usePreferencesStore,
  type UiLanguage,
} from "@/store/preferences-store";
import { useWorkbenchStore } from "@/store/workbench-store";

type SettingsSectionId = "general" | "appearance" | "localization" | "map" | "solver";

const SECTION_KEYS: Record<SettingsSectionId, ReadonlyArray<keyof UserPreferences>> = {
  general: [],
  appearance: ["themeMode", "density", "reducedMotion"],
  localization: ["language", "distanceUnit", "timeFormat"],
  map: ["mapStyle", "defaultSpeedKmh", "defaultCircuity"],
  solver: ["defaultSolver", "defaultTimeLimitSec"],
};

const ALL_PREF_KEYS = Object.keys(DEFAULT_USER_PREFERENCES) as Array<keyof UserPreferences>;

interface CopyStrings {
  nav: Record<SettingsSectionId, { label: string; short: string; desc: string }>;
  mobileNavLabel: string;
  sync: {
    saving: string;
    failed: string;
    unsaved: string;
    synced: string;
    local: string;
    retry: string;
    lastSyncedPrefix: string;
  };
  actions: {
    save: string;
    saving: string;
    discard: string;
    resetSection: string;
    resetAll: string;
    confirmResetAll: string;
    cancel: string;
    applyWorkspace: string;
    unsavedCount: (n: number) => string;
    fixErrorsHint: string;
    savedSyncedToast: string;
    savedLocalToast: string;
    resetAllToast: string;
    appliedWorkspaceToast: (solver: string, sec: number) => string;
  };
  general: {
    scopesTitle: string;
    scopesDesc: string;
    colScope: string;
    colIncludes: string;
    colPersistence: string;
    scopeAccount: string;
    scopeAccountIncludes: string;
    scopeAccountPersist: string;
    scopeWorkspace: string;
    scopeWorkspaceIncludes: string;
    scopeWorkspacePersist: string;
    scopeSystem: string;
    scopeSystemIncludes: string;
    scopeSystemPersist: string;
    applyTitle: string;
    applyDesc: string;
    applyWillSet: string;
    applyGeoNote: string;
    applyNonGeoNote: string;
    applyUnsavedNote: string;
    dangerTitle: string;
    dangerDesc: string;
    dangerConfirmText: string;
    activeAccount: string;
    guestDevice: string;
  };
  appearance: {
    themeLabel: string;
    themeDesc: string;
    themes: Record<UserPreferences["themeMode"], { label: string; desc: string }>;
    densityLabel: string;
    densityDesc: string;
    densities: Record<UserPreferences["density"], { label: string; desc: string; meta: string }>;
    reducedMotionLabel: string;
    reducedMotionDesc: string;
  };
  localization: {
    languageLabel: string;
    languageDesc: string;
    languageApplyNote: string;
    distanceLabel: string;
    distanceDesc: string;
    distances: Record<UserPreferences["distanceUnit"], { label: string; desc: string }>;
    timeFormatLabel: string;
    timeFormatDesc: string;
    time24: string;
    time12: string;
  };
  map: {
    basemapLabel: string;
    basemapDesc: string;
    basemaps: Record<UserPreferences["mapStyle"], { label: string; desc: string }>;
    speedLabel: string;
    speedDesc: string;
    speedDefaultBadge: string;
    speedError: string;
    circuityLabel: string;
    circuityDesc: string;
    circuityDefaultBadge: string;
    circuityError: string;
    routingNoteTitle: string;
    routingNoteBody: string;
  };
  solver: {
    engineLabel: string;
    engineDesc: string;
    planLocked: string;
    planLockedHint: string;
    engines: Record<
      SolverEngine,
      { label: string; fullName: string; desc: string; useCase: string }
    >;
    limitsTitle: string;
    limitsDesc: string;
    defaultTimeLabel: string;
    defaultTimeHelp: (maxSec: number) => string;
    defaultTimeError: (maxSec: number) => string;
    capsTitle: string;
    capsReadOnly: string;
    planCapLabel: string;
    serverCapLabel: string;
    effectiveCapLabel: string;
    adminUnlimitedLabel: string;
    summaryTitle: string;
    summaryEngine: string;
    summaryTimeLimit: string;
    summaryEffectiveCap: string;
    summaryRouting: string;
    pendingTag: string;
  };
}

const COPY: Record<UiLanguage, CopyStrings> = {
  en: {
    nav: {
      general: {
        label: "General",
        short: "General",
        desc: "Configuration scopes, account sync status, workspace defaults, and resets.",
      },
      appearance: {
        label: "Appearance",
        short: "Appearance",
        desc: "Visual theme, table density, and motion accessibility preferences.",
      },
      localization: {
        label: "Language & Localization",
        short: "Language",
        desc: "Interface language, distance measurement units, and clock format.",
      },
      map: {
        label: "Map & Routing",
        short: "Map & Routing",
        desc: "Default basemap style and fallback speed estimation parameters.",
      },
      solver: {
        label: "Solver Configuration",
        short: "Solver",
        desc: "Default optimization engine and time-budget constraints.",
      },
    },
    mobileNavLabel: "Settings section",
    sync: {
      saving: "Saving…",
      failed: "Sync failed",
      unsaved: "Unsaved changes",
      synced: "Synced to account",
      local: "Saved locally",
      retry: "Retry sync",
      lastSyncedPrefix: "Last synced",
    },
    actions: {
      save: "Save changes",
      saving: "Saving…",
      discard: "Discard",
      resetSection: "Reset section",
      resetAll: "Reset all preferences",
      confirmResetAll: "Confirm reset all",
      cancel: "Cancel",
      applyWorkspace: "Apply to current workspace",
      unsavedCount: (n) => (n === 1 ? "1 unsaved change" : `${n} unsaved changes`),
      fixErrorsHint: "Fix validation errors before saving.",
      savedSyncedToast: "Preferences saved and synced to your account.",
      savedLocalToast: "Preferences saved on this device.",
      resetAllToast: "Account preferences reset to defaults.",
      appliedWorkspaceToast: (solver, sec) =>
        `Applied ${solver} (${sec}s) to the current workspace.`,
    },
    general: {
      scopesTitle: "Configuration scopes",
      scopesDesc: "How TSPTW Studio separates personal preferences from workspace and system limits.",
      colScope: "Scope",
      colIncludes: "Controls",
      colPersistence: "Behavior",
      scopeAccount: "Account preferences",
      scopeAccountIncludes: "Theme, density, reduced motion, language, units, map & solver defaults",
      scopeAccountPersist: "Saved locally and synced to your account when signed in.",
      scopeWorkspace: "Current workspace",
      scopeWorkspaceIncludes: "Active stops, time windows, solver engine, time limit, geo speed/circuity",
      scopeWorkspacePersist: "Only modified when explicitly applied below or edited in Workspace.",
      scopeSystem: "System & plan limits",
      scopeSystemIncludes: "Allowed solver engines and maximum execution time cap",
      scopeSystemPersist: "Read-only; enforced server-side according to your subscription plan.",
      applyTitle: "Apply saved defaults to current workspace",
      applyDesc:
        "Push your saved default solver profile to the currently open workspace without modifying stops or time windows.",
      applyWillSet: "Values to apply",
      applyGeoNote: "Geo instance detected: fallback speed and circuity will also be updated.",
      applyNonGeoNote: "2D / abstract instance: only solver engine and time limit will be updated.",
      applyUnsavedNote: "Save your pending changes first so the workspace receives the latest values.",
      dangerTitle: "Reset all preferences",
      dangerDesc:
        "Restore all 11 account preference fields back to factory defaults. This does not delete or modify your current workspace stops, routes, or saved projects.",
      dangerConfirmText:
        "This will overwrite all saved appearance, language, map, and solver defaults.",
      activeAccount: "Signed-in account",
      guestDevice: "Local browser only",
    },
    appearance: {
      themeLabel: "Theme",
      themeDesc: "Choose the color theme used across the workbench and analytics views.",
      themes: {
        light: { label: "Light", desc: "Neutral light surface for daylight work" },
        dark: { label: "Dark", desc: "Low-glare dark maroon shell" },
        system: { label: "System", desc: "Follows your OS color setting" },
      },
      densityLabel: "Table density",
      densityDesc: "Adjust row heights and spacing across stops and schedule tables.",
      densities: {
        comfortable: {
          label: "Comfortable",
          desc: "Balanced padding for reading addresses and time windows.",
          meta: "40px row height",
        },
        compact: {
          label: "Compact",
          desc: "Tighter spacing to display more stops per screen.",
          meta: "32px row height",
        },
      },
      reducedMotionLabel: "Reduced motion",
      reducedMotionDesc: "Reduce animations and transitions throughout the application.",
    },
    localization: {
      languageLabel: "Interface language",
      languageDesc: "Display labels for navigation, workspace controls, and settings.",
      languageApplyNote: "Changes apply across the application after saving.",
      distanceLabel: "Distance unit",
      distanceDesc: "Default unit used when displaying route lengths and distances.",
      distances: {
        km: {
          label: "Kilometers (km)",
          desc: "Standard unit for real-world geographic routes and dispatch sheets.",
        },
        m: {
          label: "Meters (m)",
          desc: "Detailed unit for short-range urban or campus deliveries.",
        },
        abstract: {
          label: "Abstract units",
          desc: "Dimensionless Euclidean cost used for 2D & benchmark TSPTW instances (Solomon, Dumas, Potvin).",
        },
      },
      timeFormatLabel: "Time format",
      timeFormatDesc: "Clock representation for arrival times, time windows, and schedules.",
      time24: "24-hour (14:30)",
      time12: "12-hour (2:30 PM)",
    },
    map: {
      basemapLabel: "Default basemap",
      basemapDesc: "Select the default CARTO tile layer for geographic route maps.",
      basemaps: {
        positron: {
          label: "Positron",
          desc: "Minimal light grey base that highlights route geometry.",
        },
        voyager: {
          label: "Voyager",
          desc: "Warm street detail with clearer parks, roads, and labels.",
        },
        "dark-matter": {
          label: "Dark Matter",
          desc: "High-contrast dark base for low-light dispatch rooms.",
        },
      },
      speedLabel: "Default fallback speed (km/h)",
      speedDesc:
        "Used for straight-line / Haversine travel-time estimation when OSRM road travel times are not active.",
      speedDefaultBadge: "Default: 30 km/h",
      speedError: "Enter a whole number between 5 and 120 km/h.",
      circuityLabel: "Default circuity factor",
      circuityDesc:
        "Multiplier converting straight-line geographic distance to estimated road distance for fallback routing.",
      circuityDefaultBadge: "Default: 1.30",
      circuityError: "Enter a value between 1.00 and 2.50.",
      routingNoteTitle: "Fallback estimation scope",
      routingNoteBody:
        "These parameters do not override real OSRM road-network durations when Real Road mode is active.",
    },
    solver: {
      engineLabel: "Default solver engine",
      engineDesc: "Pre-selected optimization algorithm for new runs and workspaces.",
      planLocked: "Plan required",
      planLockedHint: "Upgrade your plan to unlock this solver engine.",
      engines: {
        alns: {
          label: "ALNS v2",
          fullName: "Adaptive Large Neighborhood Search (ALNS-4VND-EP)",
          desc: "Adaptive destroy/repair metaheuristic with 4-neighborhood VND local search and elite pool.",
          useCase: "Recommended for general & large TSPTW instances (up to N=1000).",
        },
        heuristic: {
          label: "Heuristic",
          fullName: "Constructive Insertion + VND",
          desc: "Fast greedy feasible route construction followed by local search refinement.",
          useCase: "Best for instant baseline schedules and quick sanity checks.",
        },
        ortools_gls: {
          label: "OR-Tools GLS",
          fullName: "Google OR-Tools Guided Local Search",
          desc: "Industry routing engine using guided local search penalties to escape local optima.",
          useCase: "Best for benchmark comparison on medium to large instances.",
        },
        ortools_cpsat: {
          label: "OR-Tools CP-SAT",
          fullName: "Google OR-Tools Constraint Programming",
          desc: "Exact CP-SAT model that can prove mathematical optimality when search completes.",
          useCase: "Best for small-to-medium instances requiring optimality checks.",
        },
      },
      limitsTitle: "Execution limits",
      limitsDesc:
        "Separate your preferred default time budget from the maximum cap enforced by the server and your plan.",
      defaultTimeLabel: "Default time limit (seconds)",
      defaultTimeHelp: (maxSec) => `Allowed range: 0.1–${maxSec}s for your current plan.`,
      defaultTimeError: (maxSec) => `Enter a value between 0.1 and ${maxSec} seconds.`,
      capsTitle: "Enforced execution caps",
      capsReadOnly: "Read-only",
      planCapLabel: "Plan cap",
      serverCapLabel: "Server cap",
      effectiveCapLabel: "Effective maximum",
      adminUnlimitedLabel: "Admin (server cap)",
      summaryTitle: "Configuration summary",
      summaryEngine: "Engine",
      summaryTimeLimit: "Default limit",
      summaryEffectiveCap: "Effective cap",
      summaryRouting: "Fallback routing",
      pendingTag: "Pending save",
    },
  },
  vi: {
    nav: {
      general: {
        label: "Chung",
        short: "Chung",
        desc: "Phạm vi cấu hình, trạng thái đồng bộ, áp dụng vào không gian làm việc và đặt lại.",
      },
      appearance: {
        label: "Giao diện",
        short: "Giao diện",
        desc: "Chủ đề màu sắc, mật độ bảng dữ liệu và tùy chọn giảm chuyển động.",
      },
      localization: {
        label: "Ngôn ngữ & Định dạng",
        short: "Ngôn ngữ",
        desc: "Ngôn ngữ hiển thị, đơn vị khoảng cách và định dạng giờ.",
      },
      map: {
        label: "Bản đồ & Định tuyến",
        short: "Bản đồ",
        desc: "Lớp bản đồ nền mặc định và tham số ước lượng tốc độ dự phòng.",
      },
      solver: {
        label: "Cấu hình bộ giải",
        short: "Bộ giải",
        desc: "Thuật toán tối ưu mặc định và giới hạn thời gian thực thi.",
      },
    },
    mobileNavLabel: "Mục cài đặt",
    sync: {
      saving: "Đang lưu…",
      failed: "Lỗi đồng bộ",
      unsaved: "Có thay đổi chưa lưu",
      synced: "Đã đồng bộ tài khoản",
      local: "Lưu cục bộ",
      retry: "Thử đồng bộ lại",
      lastSyncedPrefix: "Đồng bộ lúc",
    },
    actions: {
      save: "Lưu thay đổi",
      saving: "Đang lưu…",
      discard: "Hủy thay đổi",
      resetSection: "Đặt lại mục này",
      resetAll: "Đặt lại tất cả tùy chọn",
      confirmResetAll: "Xác nhận đặt lại",
      cancel: "Hủy",
      applyWorkspace: "Áp dụng cho không gian hiện tại",
      unsavedCount: (n) => `${n} thay đổi chưa lưu`,
      fixErrorsHint: "Sửa lỗi nhập liệu trước khi lưu.",
      savedSyncedToast: "Đã lưu và đồng bộ tùy chọn lên tài khoản.",
      savedLocalToast: "Đã lưu tùy chọn trên thiết bị này.",
      resetAllToast: "Đã đặt lại tùy chọn tài khoản về mặc định.",
      appliedWorkspaceToast: (solver, sec) =>
        `Đã áp dụng ${solver} (${sec}s) vào không gian làm việc hiện tại.`,
    },
    general: {
      scopesTitle: "Phạm vi cấu hình",
      scopesDesc: "Cách TSPTW Studio tách biệt tùy chọn cá nhân với không gian làm việc và giới hạn hệ thống.",
      colScope: "Phạm vi",
      colIncludes: "Thiết lập bao gồm",
      colPersistence: "Cơ chế lưu trữ",
      scopeAccount: "Tùy chọn tài khoản",
      scopeAccountIncludes: "Giao diện, mật độ, giảm chuyển động, ngôn ngữ, đơn vị, mặc định bản đồ & bộ giải",
      scopeAccountPersist: "Lưu cục bộ và đồng bộ lên tài khoản khi đã đăng nhập.",
      scopeWorkspace: "Không gian hiện tại",
      scopeWorkspaceIncludes: "Điểm dừng, khung giờ, bộ giải đang dùng, thời gian chạy, tốc độ/hệ số vòng",
      scopeWorkspacePersist: "Chỉ thay đổi khi bạn chủ động áp dụng bên dưới hoặc chỉnh trong Workspace.",
      scopeSystem: "Giới hạn hệ thống & gói",
      scopeSystemIncludes: "Các bộ giải được phép và trần thời gian thực thi tối đa",
      scopeSystemPersist: "Chỉ đọc; được máy chủ kiểm soát theo gói dịch vụ của bạn.",
      applyTitle: "Áp dụng mặc định đã lưu vào không gian hiện tại",
      applyDesc:
        "Đẩy cấu hình bộ giải mặc định đã lưu sang không gian đang mở mà không thay đổi điểm dừng hay khung giờ.",
      applyWillSet: "Giá trị sẽ áp dụng",
      applyGeoNote: "Phát hiện bài toán bản đồ (Geo): tốc độ dự phòng và hệ số vòng cũng sẽ được cập nhật.",
      applyNonGeoNote: "Bài toán 2D / trừu tượng: chỉ cập nhật bộ giải và giới hạn thời gian.",
      applyUnsavedNote: "Hãy lưu các thay đổi đang chờ trước để áp dụng giá trị mới nhất.",
      dangerTitle: "Đặt lại tất cả tùy chọn",
      dangerDesc:
        "Khôi phục toàn bộ 11 trường tùy chọn tài khoản về mặc định. Thao tác này không xóa điểm dừng, lộ trình hay dự án đã lưu.",
      dangerConfirmText:
        "Mọi tùy chọn giao diện, ngôn ngữ, bản đồ và bộ giải đã lưu sẽ được khôi phục về mặc định.",
      activeAccount: "Tài khoản đã đăng nhập",
      guestDevice: "Chỉ lưu trên trình duyệt",
    },
    appearance: {
      themeLabel: "Chủ đề màu sắc",
      themeDesc: "Chọn chế độ hiển thị cho không gian làm việc và các trang phân tích.",
      themes: {
        light: { label: "Sáng", desc: "Nền sáng trung tính dễ quan sát ban ngày" },
        dark: { label: "Tối", desc: "Nền tối dịu mắt tông đỏ đô HUST" },
        system: { label: "Hệ thống", desc: "Tự động theo cài đặt của thiết bị" },
      },
      densityLabel: "Mật độ bảng dữ liệu",
      densityDesc: "Điều chỉnh chiều cao dòng và khoảng cách trong bảng điểm dừng và lịch trình.",
      densities: {
        comfortable: {
          label: "Thoáng",
          desc: "Khoảng đệm cân đối, dễ đọc địa chỉ và khung giờ.",
          meta: "Chiều cao dòng 40px",
        },
        compact: {
          label: "Gọn",
          desc: "Khoảng cách gọn hơn để hiển thị nhiều điểm dừng cùng lúc.",
          meta: "Chiều cao dòng 32px",
        },
      },
      reducedMotionLabel: "Giảm chuyển động",
      reducedMotionDesc: "Giảm hiệu ứng chuyển động và chuyển cảnh trong toàn bộ ứng dụng.",
    },
    localization: {
      languageLabel: "Ngôn ngữ giao diện",
      languageDesc: "Ngôn ngữ hiển thị cho thanh điều hướng, công cụ và cài đặt.",
      languageApplyNote: "Thay đổi sẽ áp dụng cho toàn ứng dụng sau khi lưu.",
      distanceLabel: "Đơn vị khoảng cách",
      distanceDesc: "Đơn vị mặc định khi hiển thị quãng đường và tổng độ dài tuyến.",
      distances: {
        km: {
          label: "Kilômét (km)",
          desc: "Đơn vị chuẩn cho tuyến đường thực tế và phiếu giao hàng.",
        },
        m: {
          label: "Mét (m)",
          desc: "Phù hợp định tuyến cự ly ngắn trong đô thị hoặc kho bãi.",
        },
        abstract: {
          label: "Đơn vị trừu tượng",
          desc: "Chi phí Euclid không thứ nguyên dùng cho bài toán 2D & benchmark (Solomon, Dumas, Potvin).",
        },
      },
      timeFormatLabel: "Định dạng giờ",
      timeFormatDesc: "Cách hiển thị thời điểm đến, khung giờ và lịch trình.",
      time24: "24 giờ (14:30)",
      time12: "12 giờ (2:30 PM)",
    },
    map: {
      basemapLabel: "Bản đồ nền mặc định",
      basemapDesc: "Chọn lớp bản đồ CARTO mặc định cho không gian định tuyến địa lý.",
      basemaps: {
        positron: {
          label: "Positron",
          desc: "Nền xám sáng tối giản giúp nổi bật lộ trình giao hàng.",
        },
        voyager: {
          label: "Voyager",
          desc: "Chi tiết đường phố, công viên và nhãn địa danh rõ ràng hơn.",
        },
        "dark-matter": {
          label: "Dark Matter",
          desc: "Nền tối tương phản cao cho môi trường ánh sáng yếu.",
        },
      },
      speedLabel: "Tốc độ dự phòng mặc định (km/h)",
      speedDesc:
        "Dùng để ước lượng thời gian di chuyển theo đường chim bay / Haversine khi chưa bật dữ liệu đường bộ OSRM.",
      speedDefaultBadge: "Mặc định: 30 km/h",
      speedError: "Nhập số nguyên từ 5 đến 120 km/h.",
      circuityLabel: "Hệ số vòng mặc định",
      circuityDesc:
        "Hệ số nhân từ khoảng cách đường chim bay sang quãng đường đường bộ ước tính khi chạy chế độ dự phòng.",
      circuityDefaultBadge: "Mặc định: 1.30",
      circuityError: "Nhập giá trị từ 1.00 đến 2.50.",
      routingNoteTitle: "Phạm vi áp dụng ước lượng",
      routingNoteBody:
        "Hai tham số này không ghi đè thời gian di chuyển thực tế từ OSRM khi chế độ Real Road đang bật.",
    },
    solver: {
      engineLabel: "Bộ giải mặc định",
      engineDesc: "Thuật toán tối ưu được chọn sẵn cho các lần chạy và không gian mới.",
      planLocked: "Cần nâng cấp",
      planLockedHint: "Nâng cấp gói dịch vụ để mở khóa bộ giải này.",
      engines: {
        alns: {
          label: "ALNS v2",
          fullName: "Adaptive Large Neighborhood Search (ALNS-4VND-EP)",
          desc: "Metaheuristic phá hủy/sửa chữa thích nghi kèm tìm kiếm lân cận VND 4 cấu trúc và elite pool.",
          useCase: "Khuyên dùng cho bài toán TSPTW tổng quát & quy mô lớn (đến N=1000).",
        },
        heuristic: {
          label: "Heuristic",
          fullName: "Constructive Insertion + VND",
          desc: "Xây dựng lời giải khả thi tham lam cực nhanh kết hợp tinh chỉnh cục bộ VND.",
          useCase: "Phù hợp tạo lịch trình nền tức thì và kiểm tra nhanh dữ liệu.",
        },
        ortools_gls: {
          label: "OR-Tools GLS",
          fullName: "Google OR-Tools Guided Local Search",
          desc: "Bộ giải định tuyến công nghiệp dùng phạt tìm kiếm cục bộ dẫn hướng để thoát cực trị.",
          useCase: "Tốt để so sánh đối chứng trên bài toán vừa và lớn.",
        },
        ortools_cpsat: {
          label: "OR-Tools CP-SAT",
          fullName: "Google OR-Tools Constraint Programming",
          desc: "Mô hình lập trình ràng buộc chính xác, có thể chứng minh tối ưu toàn cục nếu tìm kiếm hoàn tất.",
          useCase: "Phù hợp bài toán nhỏ–vừa cần kiểm chứng tính tối ưu.",
        },
      },
      limitsTitle: "Giới hạn thời gian thực thi",
      limitsDesc:
        "Tách biệt ngân sách thời gian mặc định bạn chọn với trần giới hạn do máy chủ và gói dịch vụ áp đặt.",
      defaultTimeLabel: "Thời gian chạy mặc định (giây)",
      defaultTimeHelp: (maxSec) => `Khoảng cho phép: 0.1–${maxSec}s theo gói hiện tại.`,
      defaultTimeError: (maxSec) => `Nhập giá trị từ 0.1 đến ${maxSec} giây.`,
      capsTitle: "Trần giới hạn bắt buộc",
      capsReadOnly: "Chỉ đọc",
      planCapLabel: "Trần gói dịch vụ",
      serverCapLabel: "Trần máy chủ",
      effectiveCapLabel: "Tối đa hiệu lực",
      adminUnlimitedLabel: "Admin (trần máy chủ)",
      summaryTitle: "Tóm tắt cấu hình",
      summaryEngine: "Bộ giải",
      summaryTimeLimit: "Thời gian mặc định",
      summaryEffectiveCap: "Trần hiệu lực",
      summaryRouting: "Dự phòng bản đồ",
      pendingTag: "Chưa lưu",
    },
  },
};

const NAV_ITEMS: ReadonlyArray<{
  id: SettingsSectionId;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: "general", icon: ShieldCheck },
  { id: "appearance", icon: Palette },
  { id: "localization", icon: Globe },
  { id: "map", icon: MapIcon },
  { id: "solver", icon: Cpu },
];

const SOLVER_ORDER: ReadonlyArray<SolverEngine> = [
  "alns",
  "heuristic",
  "ortools_gls",
  "ortools_cpsat",
];

function ThemePreviewSvg({ mode }: { mode: UserPreferences["themeMode"] }) {
  if (mode === "light") {
    return (
      <svg viewBox="0 0 120 68" className="h-full w-full" aria-hidden="true">
        <rect width="120" height="68" fill="#FAFAFA" />
        <rect x="0" y="0" width="28" height="68" fill="#FFFFFF" stroke="#E5E7EB" />
        <rect x="6" y="10" width="16" height="4" rx="2" fill="#C8102E" />
        <rect x="6" y="20" width="16" height="3" rx="1.5" fill="#D4D4D8" />
        <rect x="6" y="27" width="13" height="3" rx="1.5" fill="#E4E4E7" />
        <rect x="36" y="10" width="74" height="12" rx="3" fill="#FFFFFF" stroke="#E5E7EB" />
        <rect x="42" y="14" width="32" height="4" rx="2" fill="#52525B" />
        <rect x="36" y="28" width="74" height="30" rx="3" fill="#FFFFFF" stroke="#E5E7EB" />
        <path d="M44 48 L58 38 L74 44 L98 34" fill="none" stroke="#C8102E" strokeWidth="2" />
        <circle cx="44" cy="48" r="2.5" fill="#181818" />
        <circle cx="58" cy="38" r="2.5" fill="#147A46" />
        <circle cx="74" cy="44" r="2.5" fill="#D98A20" />
        <circle cx="98" cy="34" r="2.5" fill="#147A46" />
      </svg>
    );
  }
  if (mode === "dark") {
    return (
      <svg viewBox="0 0 120 68" className="h-full w-full" aria-hidden="true">
        <rect width="120" height="68" fill="#150C0F" />
        <rect x="0" y="0" width="28" height="68" fill="#1A0F12" stroke="#3D242B" />
        <rect x="6" y="10" width="16" height="4" rx="2" fill="#E11D48" />
        <rect x="6" y="20" width="16" height="3" rx="1.5" fill="#6E4A54" />
        <rect x="6" y="27" width="13" height="3" rx="1.5" fill="#4A2E36" />
        <rect x="36" y="10" width="74" height="12" rx="3" fill="#231519" stroke="#3D242B" />
        <rect x="42" y="14" width="32" height="4" rx="2" fill="#D4C2C7" />
        <rect x="36" y="28" width="74" height="30" rx="3" fill="#231519" stroke="#3D242B" />
        <path d="M44 48 L58 38 L74 44 L98 34" fill="none" stroke="#FB7185" strokeWidth="2" />
        <circle cx="44" cy="48" r="2.5" fill="#FAFAFA" />
        <circle cx="58" cy="38" r="2.5" fill="#34D399" />
        <circle cx="74" cy="44" r="2.5" fill="#FBBF24" />
        <circle cx="98" cy="34" r="2.5" fill="#34D399" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 68" className="h-full w-full" aria-hidden="true">
      <defs>
        <clipPath id="settings-theme-split-left">
          <rect x="0" y="0" width="60" height="68" />
        </clipPath>
        <clipPath id="settings-theme-split-right">
          <rect x="60" y="0" width="60" height="68" />
        </clipPath>
      </defs>
      <g clipPath="url(#settings-theme-split-left)">
        <rect width="120" height="68" fill="#FAFAFA" />
        <rect x="0" y="0" width="28" height="68" fill="#FFFFFF" stroke="#E5E7EB" />
        <rect x="6" y="10" width="16" height="4" rx="2" fill="#C8102E" />
        <rect x="36" y="10" width="74" height="12" rx="3" fill="#FFFFFF" stroke="#E5E7EB" />
        <rect x="36" y="28" width="74" height="30" rx="3" fill="#FFFFFF" stroke="#E5E7EB" />
        <path d="M44 48 L58 38 L74 44 L98 34" fill="none" stroke="#C8102E" strokeWidth="2" />
        <circle cx="44" cy="48" r="2.5" fill="#181818" />
      </g>
      <g clipPath="url(#settings-theme-split-right)">
        <rect width="120" height="68" fill="#150C0F" />
        <rect x="36" y="10" width="74" height="12" rx="3" fill="#231519" stroke="#3D242B" />
        <rect x="36" y="28" width="74" height="30" rx="3" fill="#231519" stroke="#3D242B" />
        <path d="M44 48 L58 38 L74 44 L98 34" fill="none" stroke="#FB7185" strokeWidth="2" />
        <circle cx="74" cy="44" r="2.5" fill="#FBBF24" />
        <circle cx="98" cy="34" r="2.5" fill="#34D399" />
      </g>
      <line x1="60" y1="0" x2="60" y2="68" stroke="#A3A3A3" strokeDasharray="3 2" strokeWidth="1" />
    </svg>
  );
}

function BasemapPreviewSvg({ style }: { style: UserPreferences["mapStyle"] }) {
  const palette =
    style === "positron"
      ? {
          land: "#F4F5F6",
          water: "#DDE6EE",
          park: "#E8EEEA",
          roadMajor: "#FFFFFF",
          roadMinor: "#E5E7EB",
          route: "#C8102E",
          depot: "#181818",
          node: "#147A46",
          label: "#9CA3AF",
        }
      : style === "voyager"
        ? {
            land: "#F7F4EB",
            water: "#C4DFF0",
            park: "#D9EBC9",
            roadMajor: "#F7D9A8",
            roadMinor: "#E8E2D5",
            route: "#C8102E",
            depot: "#181818",
            node: "#147A46",
            label: "#8C8574",
          }
        : {
            land: "#1D2126",
            water: "#111519",
            park: "#222A25",
            roadMajor: "#383F47",
            roadMinor: "#2A3037",
            route: "#FB7185",
            depot: "#FAFAFA",
            node: "#34D399",
            label: "#6B7280",
          };

  return (
    <svg viewBox="0 0 180 86" className="h-full w-full" aria-hidden="true">
      <rect width="180" height="86" fill={palette.land} />
      <path d="M126 -4 C118 22 142 36 132 62 C126 76 118 82 114 90 L184 90 L184 -4 Z" fill={palette.water} opacity="0.7" />
      <path d="M16 14 Q42 8 56 26 Q40 38 18 32 Z" fill={palette.park} />
      <path d="M0 44 L180 34" fill="none" stroke={palette.roadMinor} strokeWidth="2" />
      <path d="M24 0 L48 86" fill="none" stroke={palette.roadMinor} strokeWidth="1.5" />
      <path d="M88 0 L76 86" fill="none" stroke={palette.roadMinor} strokeWidth="1.5" />
      <path d="M0 68 Q68 58 148 72 L180 68" fill="none" stroke={palette.roadMinor} strokeWidth="1.5" />
      <path d="M0 24 Q64 40 120 22 T180 18" fill="none" stroke={palette.roadMajor} strokeWidth="3.5" />
      <path d="M62 0 L102 86" fill="none" stroke={palette.roadMajor} strokeWidth="3" />
      <rect x="64" y="6" width="22" height="3.5" rx="1.5" fill={palette.label} opacity="0.45" />
      <rect x="142" y="42" width="24" height="3.5" rx="1.5" fill={palette.label} opacity="0.45" />
      <path
        d="M52 46 L38 26 L78 24 L108 42 L94 64 L52 46 Z"
        fill="none"
        stroke={palette.route}
        strokeWidth="2.25"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <rect x="47" y="41" width="10" height="10" rx="2.5" fill={palette.depot} stroke={palette.land} strokeWidth="1.5" />
      <circle cx="38" cy="26" r="3.5" fill={palette.node} stroke={palette.land} strokeWidth="1.25" />
      <circle cx="78" cy="24" r="3.5" fill={palette.node} stroke={palette.land} strokeWidth="1.25" />
      <circle cx="108" cy="42" r="3.5" fill={palette.node} stroke={palette.land} strokeWidth="1.25" />
      <circle cx="94" cy="64" r="3.5" fill={palette.node} stroke={palette.land} strokeWidth="1.25" />
    </svg>
  );
}

function getSectionDirtyKeys(
  section: SettingsSectionId,
  dirtyKeys: ReadonlyArray<keyof UserPreferences>,
): Array<keyof UserPreferences> {
  const keys = SECTION_KEYS[section];
  return dirtyKeys.filter((k) => keys.includes(k));
}

function formatSyncTime(iso: string | null, lang: UiLanguage): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function SettingsView() {
  const prefs = usePreferencesStore((s) => s.prefs);
  const syncing = usePreferencesStore((s) => s.syncing);
  const syncError = usePreferencesStore((s) => s.syncError);
  const lastSyncedAt = usePreferencesStore((s) => s.lastSyncedAt);
  const updatePrefs = usePreferencesStore((s) => s.updatePrefs);
  const resetPrefs = usePreferencesStore((s) => s.resetPrefs);
  const clearSyncError = usePreferencesStore((s) => s.clearSyncError);

  const authenticated = useAuthStore((s) => s.authenticated);
  const authUser = useAuthStore((s) => s.user);
  const plan = useAuthStore((s) => s.plan);

  const serverLimits = useWorkbenchStore((s) => s.serverLimits);
  const instance = useWorkbenchStore((s) => s.instance);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const isAdmin = authUser?.role === "admin";
  const allowedSolvers = useMemo(() => new Set<SolverEngine>(plan.allowedSolvers), [plan.allowedSolvers]);
  const effectiveMaxTimeLimitSec = isAdmin
    ? serverLimits.maxTimeLimitSec
    : Math.min(serverLimits.maxTimeLimitSec, plan.maxTimeLimitSec);

  const uiLang: UiLanguage = prefs.language;
  const t = COPY[uiLang];

  const [activeSection, setActiveSection] = useState<SettingsSectionId>("general");
  const [draft, setDraft] = useState<UserPreferences>(prefs);
  const [speedInput, setSpeedInput] = useState(String(prefs.defaultSpeedKmh));
  const [circuityInput, setCircuityInput] = useState(String(prefs.defaultCircuity));
  const [timeLimitInput, setTimeLimitInput] = useState(String(prefs.defaultTimeLimitSec));
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [lastFailedPatch, setLastFailedPatch] = useState<UpdateUserPreferencesRequest | null>(null);
  const [saveBanner, setSaveBanner] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const dirtyKeys = useMemo(
    () => ALL_PREF_KEYS.filter((k) => draft[k] !== prefs[k]),
    [draft, prefs],
  );
  const hasUnsavedChanges = dirtyKeys.length > 0;

  useEffect(() => {
    if (!hasUnsavedChanges) {
      setDraft(prefs);
      setSpeedInput(String(prefs.defaultSpeedKmh));
      setCircuityInput(String(prefs.defaultCircuity));
      setTimeLimitInput(String(prefs.defaultTimeLimitSec));
    }
  }, [prefs, hasUnsavedChanges]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const speedError = useMemo(() => {
    const trimmed = speedInput.trim();
    const num = Number(trimmed);
    if (!trimmed || !Number.isFinite(num) || !Number.isInteger(num) || num < 5 || num > 120) {
      return t.map.speedError;
    }
    return null;
  }, [speedInput, t.map.speedError]);

  const circuityError = useMemo(() => {
    const trimmed = circuityInput.trim();
    const num = Number(trimmed);
    if (!trimmed || !Number.isFinite(num) || num < 1.0 || num > 2.5) {
      return t.map.circuityError;
    }
    return null;
  }, [circuityInput, t.map.circuityError]);

  const timeLimitError = useMemo(() => {
    const trimmed = timeLimitInput.trim();
    const num = Number(trimmed);
    if (!trimmed || !Number.isFinite(num) || num < 0.1 || num > effectiveMaxTimeLimitSec) {
      return t.solver.defaultTimeError(effectiveMaxTimeLimitSec);
    }
    return null;
  }, [timeLimitInput, effectiveMaxTimeLimitSec, t.solver]);

  const hasValidationErrors = Boolean(speedError || circuityError || timeLimitError);

  const setDraftField = useCallback(
    <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
      setDraft((prev) => ({ ...prev, [key]: value }));
      setSaveBanner(null);
    },
    [],
  );

  const handleSpeedChange = (raw: string) => {
    setSpeedInput(raw);
    setSaveBanner(null);
    const num = Number(raw.trim());
    if (raw.trim() && Number.isInteger(num) && num >= 5 && num <= 120) {
      setDraft((prev) => ({ ...prev, defaultSpeedKmh: num }));
    }
  };

  const handleCircuityChange = (raw: string) => {
    setCircuityInput(raw);
    setSaveBanner(null);
    const num = Number(raw.trim());
    if (raw.trim() && Number.isFinite(num) && num >= 1.0 && num <= 2.5) {
      const rounded = Math.round(num * 100) / 100;
      setDraft((prev) => ({ ...prev, defaultCircuity: rounded }));
    }
  };

  const handleTimeLimitChange = (raw: string) => {
    setTimeLimitInput(raw);
    setSaveBanner(null);
    const num = Number(raw.trim());
    if (raw.trim() && Number.isFinite(num) && num >= 0.1 && num <= effectiveMaxTimeLimitSec) {
      const rounded = Math.round(num * 10) / 10;
      setDraft((prev) => ({ ...prev, defaultTimeLimitSec: rounded }));
    }
  };

  const handleDiscard = () => {
    setDraft(prefs);
    setSpeedInput(String(prefs.defaultSpeedKmh));
    setCircuityInput(String(prefs.defaultCircuity));
    setTimeLimitInput(String(prefs.defaultTimeLimitSec));
    setSaveBanner(null);
  };

  const handleResetSection = (section: SettingsSectionId) => {
    const keys = SECTION_KEYS[section];
    if (keys.length === 0) return;
    setDraft((prev) => {
      const next = { ...prev };
      for (const k of keys) {
        (next as Record<string, unknown>)[k] = DEFAULT_USER_PREFERENCES[k];
      }
      return next;
    });
    if (section === "map") {
      setSpeedInput(String(DEFAULT_USER_PREFERENCES.defaultSpeedKmh));
      setCircuityInput(String(DEFAULT_USER_PREFERENCES.defaultCircuity));
    }
    if (section === "solver") {
      setTimeLimitInput(String(DEFAULT_USER_PREFERENCES.defaultTimeLimitSec));
    }
    setSaveBanner(null);
  };

  const handleSave = async () => {
    if (hasValidationErrors || dirtyKeys.length === 0 || syncing) return;
    const patch: UpdateUserPreferencesRequest = {};
    for (const key of dirtyKeys) {
      (patch as Record<string, unknown>)[key] = draft[key];
    }
    const ok = await updatePrefs(patch, authenticated);
    if (ok) {
      setLastFailedPatch(null);
      const msg = authenticated ? t.actions.savedSyncedToast : t.actions.savedLocalToast;
      setSaveBanner({ kind: "success", text: msg });
      setToast({ kind: "info", text: msg });
    } else {
      setLastFailedPatch(patch);
      const errMsg = usePreferencesStore.getState().syncError ?? t.sync.failed;
      setSaveBanner({ kind: "error", text: errMsg });
    }
  };

  const handleRetrySync = async () => {
    if (syncing) return;
    const retryPatch: UpdateUserPreferencesRequest = lastFailedPatch ?? { ...prefs };
    const ok = await updatePrefs(retryPatch, authenticated);
    if (ok) {
      setLastFailedPatch(null);
      clearSyncError();
      setSaveBanner({ kind: "success", text: t.actions.savedSyncedToast });
      setToast({ kind: "info", text: t.actions.savedSyncedToast });
    } else {
      const errMsg = usePreferencesStore.getState().syncError ?? t.sync.failed;
      setSaveBanner({ kind: "error", text: errMsg });
    }
  };

  const handleResetAll = async () => {
    setConfirmResetAll(false);
    const ok = await resetPrefs(authenticated);
    setDraft({ ...DEFAULT_USER_PREFERENCES });
    setSpeedInput(String(DEFAULT_USER_PREFERENCES.defaultSpeedKmh));
    setCircuityInput(String(DEFAULT_USER_PREFERENCES.defaultCircuity));
    setTimeLimitInput(String(DEFAULT_USER_PREFERENCES.defaultTimeLimitSec));
    if (ok) {
      setLastFailedPatch(null);
      setSaveBanner({ kind: "success", text: t.actions.resetAllToast });
      setToast({ kind: "info", text: t.actions.resetAllToast });
    } else {
      setLastFailedPatch({ ...DEFAULT_USER_PREFERENCES });
      const errMsg = usePreferencesStore.getState().syncError ?? t.sync.failed;
      setSaveBanner({ kind: "error", text: errMsg });
    }
  };

  const handleApplyToWorkspace = () => {
    const workbench = useWorkbenchStore.getState();
    const effectiveTimeLimit = Math.min(effectiveMaxTimeLimitSec, prefs.defaultTimeLimitSec);
    const effectiveSolver =
      isAdmin || allowedSolvers.has(prefs.defaultSolver) ? prefs.defaultSolver : "alns";

    workbench.updateConfig(
      {
        solver: effectiveSolver,
        timeLimitSec: effectiveTimeLimit,
      },
      { commitImmediately: true },
    );

    if (workbench.instance?.coordinateSource === "geo") {
      workbench.updateGeoMeta({
        speedKmh: prefs.defaultSpeedKmh,
        circuity: prefs.defaultCircuity,
      });
    }

    setToast({
      kind: "info",
      text: t.actions.appliedWorkspaceToast(
        t.solver.engines[effectiveSolver].label,
        effectiveTimeLimit,
      ),
    });
  };

  const statusBadge = (() => {
    if (syncing) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--neutral-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--neutral-soft-text)]">
          <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
          <span>{t.sync.saving}</span>
        </span>
      );
    }
    if (syncError) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-violated)] bg-[var(--danger-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--danger-soft-text)]">
          <AlertCircle strokeWidth={1.75} className="h-3.5 w-3.5" />
          <span>{t.sync.failed}</span>
        </span>
      );
    }
    if (hasUnsavedChanges) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-tight)] bg-[var(--warning-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--warning-soft-text)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" aria-hidden="true" />
          <span>{t.sync.unsaved}</span>
        </span>
      );
    }
    if (authenticated) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-feasible)] bg-[var(--success-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--success-soft-text)]">
          <CheckCircle2 strokeWidth={1.75} className="h-3.5 w-3.5" />
          <span>{t.sync.synced}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--neutral-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--neutral-soft-text)]">
        <Info strokeWidth={1.75} className="h-3.5 w-3.5" />
        <span>{t.sync.local}</span>
      </span>
    );
  })();

  const isGeoInstance = instance?.coordinateSource === "geo";
  const applySolver: SolverEngine =
    isAdmin || allowedSolvers.has(prefs.defaultSolver) ? prefs.defaultSolver : "alns";
  const applyTimeLimit = Math.min(effectiveMaxTimeLimitSec, prefs.defaultTimeLimitSec);
  const formattedLastSync = formatSyncTime(lastSyncedAt, uiLang);
  const activeCopy = t.nav[activeSection];
  const canResetSection = SECTION_KEYS[activeSection].length > 0;

  return (
    <PageShell>
      <div className="mx-auto w-full max-w-6xl space-y-5 pb-16">
        <PageHeader
          title={getUiLabel(uiLang, "settingsTitle")}
          description={getUiLabel(uiLang, "settingsDesc")}
          actions={statusBadge}
        />

        {/* Mobile category selector */}
        <div className="md:hidden">
          <label
            htmlFor="settings-mobile-nav"
            className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
          >
            {t.mobileNavLabel}
          </label>
          <select
            id="settings-mobile-nav"
            value={activeSection}
            onChange={(e) => setActiveSection(e.target.value as SettingsSectionId)}
            className="h-10 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/25"
          >
            {NAV_ITEMS.map((item) => {
              const dirty = getSectionDirtyKeys(item.id, dirtyKeys).length > 0;
              return (
                <option key={item.id} value={item.id}>
                  {t.nav[item.id].label}
                  {dirty ? " •" : ""}
                </option>
              );
            })}
          </select>
        </div>

        {/* Two-column Settings shell */}
        <div className="flex flex-col gap-6 md:flex-row md:items-start">
          {/* Left navigation sidebar */}
          <nav
            aria-label={t.mobileNavLabel}
            className="hidden w-56 shrink-0 space-y-1 md:sticky md:top-4 md:block"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              const dirtyCount = getSectionDirtyKeys(item.id, dirtyKeys).length;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setActiveSection(item.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                    active
                      ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                      : "border-transparent bg-transparent text-[var(--text-secondary-on-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon strokeWidth={1.6} className="h-4 w-4 shrink-0" />
                    <span className="truncate">{t.nav[item.id].label}</span>
                  </span>
                  {dirtyCount > 0 && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-solid)]"
                      aria-label={t.actions.unsavedCount(dirtyCount)}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right active category pane */}
          <div className="min-w-0 flex-1 max-w-3xl space-y-5">
            {/* Section Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                  {activeCopy.label}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeCopy.desc}
                </p>
              </div>
              {canResetSection && (
                <button
                  type="button"
                  onClick={() => handleResetSection(activeSection)}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary-on-subtle)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                >
                  <RotateCcw strokeWidth={1.5} className="h-3.5 w-3.5" />
                  <span>{t.actions.resetSection}</span>
                </button>
              )}
            </div>

            {/* Inline Save / Sync Alert Banner */}
            {syncError && !hasUnsavedChanges && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-violated)] bg-[var(--danger-soft-bg)] px-4 py-3 text-xs text-[var(--danger-soft-text)]"
              >
                <span className="flex items-center gap-2 font-medium">
                  <AlertCircle strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                  <span>{syncError}</span>
                </span>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void handleRetrySync()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--status-violated)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--danger-soft-text)] transition-colors hover:bg-[var(--danger-soft-bg)] disabled:opacity-50"
                >
                  <RefreshCw strokeWidth={1.5} className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                  <span>{t.sync.retry}</span>
                </button>
              </div>
            )}

            {saveBanner && saveBanner.kind === "success" && !hasUnsavedChanges && !syncError && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-[var(--status-feasible)] bg-[var(--success-soft-bg)] px-4 py-2.5 text-xs font-medium text-[var(--success-soft-text)]"
              >
                <CheckCircle2 strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                <span>{saveBanner.text}</span>
              </div>
            )}

            {/* SECTION: GENERAL */}
            {activeSection === "general" && (
              <div className="space-y-6">
                {/* Account Sync Status Row */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {authenticated ? t.general.activeAccount : t.general.guestDevice}
                    </div>
                    <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                      {authenticated && authUser?.email ? authUser.email : t.sync.local}
                      {authenticated && formattedLastSync && !syncError
                        ? ` · ${t.sync.lastSyncedPrefix} ${formattedLastSync}`
                        : ""}
                    </div>
                  </div>
                  {statusBadge}
                </div>

                {/* Configuration Scopes */}
                <div className="space-y-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.general.scopesTitle}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">{t.general.scopesDesc}</p>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)]">
                          <th className="px-4 py-2.5 font-semibold">{t.general.colScope}</th>
                          <th className="px-4 py-2.5 font-semibold">{t.general.colIncludes}</th>
                          <th className="px-4 py-2.5 font-semibold">{t.general.colPersistence}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-row)]">
                        <tr>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {t.general.scopeAccount}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary-on-subtle)]">
                            {t.general.scopeAccountIncludes}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary)]">
                            {t.general.scopeAccountPersist}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {t.general.scopeWorkspace}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary-on-subtle)]">
                            {t.general.scopeWorkspaceIncludes}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary)]">
                            {t.general.scopeWorkspacePersist}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {t.general.scopeSystem}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary-on-subtle)]">
                            {t.general.scopeSystemIncludes}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-secondary)]">
                            {t.general.scopeSystemPersist}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Apply to Current Workspace */}
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {t.general.applyTitle}
                      </h3>
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {t.general.applyDesc}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
                    <span className="font-medium text-[var(--text-secondary-on-subtle)]">
                      {t.general.applyWillSet}:
                    </span>
                    <span className="tabular-nums font-semibold">
                      {t.solver.engines[applySolver].label}
                    </span>
                    <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                      ·
                    </span>
                    <span className="tabular-nums font-semibold">{applyTimeLimit}s</span>
                    {isGeoInstance && (
                      <>
                        <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                          ·
                        </span>
                        <span className="tabular-nums font-semibold">
                          {prefs.defaultSpeedKmh} km/h
                        </span>
                        <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                          ·
                        </span>
                        <span className="tabular-nums font-semibold">
                          ×{prefs.defaultCircuity.toFixed(2)}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isGeoInstance ? t.general.applyGeoNote : t.general.applyNonGeoNote}
                    {hasUnsavedChanges ? ` ${t.general.applyUnsavedNote}` : ""}
                  </p>
                  <div>
                    <button
                      type="button"
                      onClick={handleApplyToWorkspace}
                      className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                    >
                      <SlidersHorizontal strokeWidth={1.6} className="h-3.5 w-3.5" />
                      <span>{t.actions.applyWorkspace}</span>
                    </button>
                  </div>
                </div>

                {/* Reset All Preferences */}
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.general.dangerTitle}
                    </h3>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {t.general.dangerDesc}
                    </p>
                  </div>

                  {!confirmResetAll ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResetAll(true)}
                      className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--status-violated)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--danger-soft-text)] transition-colors hover:bg-[var(--danger-soft-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                    >
                      <RotateCcw strokeWidth={1.6} className="h-3.5 w-3.5" />
                      <span>{t.actions.resetAll}</span>
                    </button>
                  ) : (
                    <div
                      role="alertdialog"
                      aria-label={t.general.dangerTitle}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-violated)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5"
                    >
                      <p className="text-xs font-medium text-[var(--danger-soft-text)]">
                        {t.general.dangerConfirmText}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmResetAll(false)}
                          className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          {t.actions.cancel}
                        </button>
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void handleResetAll()}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                        >
                          <RotateCcw strokeWidth={1.6} className="h-3.5 w-3.5" />
                          <span>{t.actions.confirmResetAll}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SECTION: APPEARANCE */}
            {activeSection === "appearance" && (
              <div className="space-y-6">
                {/* Theme Selection Cards */}
                <div className="space-y-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.appearance.themeLabel}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">{t.appearance.themeDesc}</p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={t.appearance.themeLabel}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                  >
                    {(["light", "dark", "system"] as const).map((mode) => {
                      const active = draft.themeMode === mode;
                      const info = t.appearance.themes[mode];
                      return (
                        <button
                          key={mode}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setDraftField("themeMode", mode)}
                          className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                            active
                              ? "border-[var(--accent-solid)] bg-[var(--accent-soft-bg)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="aspect-[120/68] w-full overflow-hidden border-b border-[var(--border-subtle)]">
                            <ThemePreviewSvg mode={mode} />
                          </div>
                          <div className="flex items-start justify-between gap-2 p-3">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--text-primary)]">
                                {info.label}
                              </div>
                              <div className={`mt-0.5 text-xs ${active ? "text-[var(--text-secondary-on-subtle)]" : "text-[var(--text-secondary)]"}`}>
                                {info.desc}
                              </div>
                            </div>
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                active
                                  ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"
                                  : "border-[var(--border-control)] bg-transparent text-transparent"
                              }`}
                            >
                              <Check strokeWidth={2.5} className="h-2.5 w-2.5" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Table Density Cards */}
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-6">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.appearance.densityLabel}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t.appearance.densityDesc}
                    </p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={t.appearance.densityLabel}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                  >
                    {(["comfortable", "compact"] as const).map((density) => {
                      const active = draft.density === density;
                      const info = t.appearance.densities[density];
                      return (
                        <button
                          key={density}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setDraftField("density", density)}
                          className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                            active
                              ? "border-[var(--accent-solid)] bg-[var(--accent-soft-bg)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                {info.label}
                              </span>
                              <span className="tabular-nums rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                                {info.meta}
                              </span>
                            </div>
                            <p className={`text-xs leading-relaxed ${active ? "text-[var(--text-secondary-on-subtle)]" : "text-[var(--text-secondary)]"}`}>
                              {info.desc}
                            </p>
                          </div>
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"
                                : "border-[var(--border-control)] bg-transparent text-transparent"
                            }`}
                          >
                            <Check strokeWidth={2.5} className="h-2.5 w-2.5" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Reduced Motion Toggle */}
                <div className="flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-6">
                  <div className="min-w-0 space-y-0.5">
                    <label
                      htmlFor="settings-reduced-motion"
                      className="block cursor-pointer text-sm font-semibold text-[var(--text-primary)]"
                    >
                      {t.appearance.reducedMotionLabel}
                    </label>
                    <p
                      id="settings-reduced-motion-desc"
                      className="text-xs text-[var(--text-secondary)]"
                    >
                      {t.appearance.reducedMotionDesc}
                    </p>
                  </div>
                  <ToggleSwitch
                    id="settings-reduced-motion"
                    ariaLabel={t.appearance.reducedMotionLabel}
                    ariaDescribedBy="settings-reduced-motion-desc"
                    checked={draft.reducedMotion}
                    onChange={(reducedMotion) => setDraftField("reducedMotion", reducedMotion)}
                  />
                </div>
              </div>
            )}

            {/* SECTION: LANGUAGE & LOCALIZATION */}
            {activeSection === "localization" && (
              <div className="space-y-6">
                {/* Interface Language Select */}
                <div className="space-y-2">
                  <label
                    htmlFor="settings-language-select"
                    className="block text-sm font-semibold text-[var(--text-primary)]"
                  >
                    {t.localization.languageLabel}
                  </label>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t.localization.languageDesc}
                  </p>
                  <div className="max-w-xs pt-1">
                    <select
                      id="settings-language-select"
                      value={draft.language}
                      onChange={(e) =>
                        setDraftField("language", e.target.value as UserPreferences["language"])
                      }
                      className="h-10 w-full cursor-pointer rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/25"
                    >
                      <option value="en">English (EN)</option>
                      <option value="vi">Tiếng Việt (VI)</option>
                    </select>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t.localization.languageApplyNote}
                  </p>
                </div>

                {/* Distance Unit Radio Rows */}
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-6">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.localization.distanceLabel}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t.localization.distanceDesc}
                    </p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={t.localization.distanceLabel}
                    className="space-y-2"
                  >
                    {(["km", "m", "abstract"] as const).map((unit) => {
                      const active = draft.distanceUnit === unit;
                      const info = t.localization.distances[unit];
                      return (
                        <button
                          key={unit}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setDraftField("distanceUnit", unit)}
                          className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                            active
                              ? "border-[var(--accent-solid)] bg-[var(--accent-soft-bg)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"
                                : "border-[var(--border-control)] bg-transparent text-transparent"
                            }`}
                          >
                            <Check strokeWidth={2.5} className="h-2.5 w-2.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-primary)]">
                              {info.label}
                            </div>
                            <div className={`mt-0.5 text-xs ${active ? "text-[var(--text-secondary-on-subtle)]" : "text-[var(--text-secondary)]"}`}>
                              {info.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Time Format Segmented Control */}
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-6">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.localization.timeFormatLabel}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t.localization.timeFormatDesc}
                    </p>
                  </div>
                  <div className="max-w-sm">
                    <SegmentedControl
                      ariaLabel={t.localization.timeFormatLabel}
                      fullWidth
                      value={draft.timeFormat}
                      options={[
                        { id: "24h", label: t.localization.time24 },
                        { id: "12h", label: t.localization.time12 },
                      ]}
                      onChange={(next) =>
                        setDraftField("timeFormat", next as UserPreferences["timeFormat"])
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {/* SECTION: MAP & ROUTING */}
            {activeSection === "map" && (
              <div className="space-y-6">
                {/* Visual Basemap Preview Cards */}
                <div className="space-y-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.map.basemapLabel}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">{t.map.basemapDesc}</p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={t.map.basemapLabel}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                  >
                    {(["positron", "voyager", "dark-matter"] as const).map((style) => {
                      const active = draft.mapStyle === style;
                      const info = t.map.basemaps[style];
                      return (
                        <button
                          key={style}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setDraftField("mapStyle", style)}
                          className={`flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                            active
                              ? "border-[var(--accent-solid)] bg-[var(--accent-soft-bg)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="aspect-[180/86] w-full overflow-hidden border-b border-[var(--border-subtle)]">
                            <BasemapPreviewSvg style={style} />
                          </div>
                          <div className="flex items-start justify-between gap-2 p-3">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--text-primary)]">
                                {info.label}
                              </div>
                              <div className={`mt-0.5 text-xs ${active ? "text-[var(--text-secondary-on-subtle)]" : "text-[var(--text-secondary)]"}`}>
                                {info.desc}
                              </div>
                            </div>
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                active
                                  ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"
                                  : "border-[var(--border-control)] bg-transparent text-transparent"
                              }`}
                            >
                              <Check strokeWidth={2.5} className="h-2.5 w-2.5" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fallback Speed & Circuity Inputs */}
                <div className="space-y-4 border-t border-[var(--border-subtle)] pt-6">
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="settings-default-speed"
                          className="text-xs font-semibold text-[var(--text-primary)]"
                        >
                          {t.map.speedLabel}
                        </label>
                        <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                          {t.map.speedDefaultBadge}
                        </span>
                      </div>
                      <div className="relative">
                        <input
                          id="settings-default-speed"
                          type="number"
                          min={5}
                          max={120}
                          step={1}
                          value={speedInput}
                          aria-invalid={Boolean(speedError)}
                          aria-describedby={speedError ? "settings-speed-error" : "settings-speed-help"}
                          onChange={(e) => handleSpeedChange(e.target.value)}
                          className={`tabular-nums h-10 w-full rounded-lg border bg-[var(--bg-surface)] pl-3 pr-14 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 ${
                            speedError
                              ? "border-[var(--danger)] focus:border-[var(--danger)] focus:ring-[#DC2626]/25"
                              : "border-[var(--border-control)] focus:border-[var(--accent)] focus:ring-[#C8102E]/25"
                          }`}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[var(--text-secondary)]">
                          km/h
                        </span>
                      </div>
                      {speedError ? (
                        <p id="settings-speed-error" className="text-xs text-[var(--danger-soft-text)]">
                          {speedError}
                        </p>
                      ) : (
                        <p id="settings-speed-help" className="text-xs leading-relaxed text-[var(--text-secondary)]">
                          {t.map.speedDesc}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="settings-default-circuity"
                          className="text-xs font-semibold text-[var(--text-primary)]"
                        >
                          {t.map.circuityLabel}
                        </label>
                        <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                          {t.map.circuityDefaultBadge}
                        </span>
                      </div>
                      <input
                        id="settings-default-circuity"
                        type="number"
                        min={1.0}
                        max={2.5}
                        step={0.05}
                        value={circuityInput}
                        aria-invalid={Boolean(circuityError)}
                        aria-describedby={
                          circuityError ? "settings-circuity-error" : "settings-circuity-help"
                        }
                        onChange={(e) => handleCircuityChange(e.target.value)}
                        className={`tabular-nums h-10 w-full rounded-lg border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 ${
                          circuityError
                            ? "border-[var(--danger)] focus:border-[var(--danger)] focus:ring-[#DC2626]/25"
                            : "border-[var(--border-control)] focus:border-[var(--accent)] focus:ring-[#C8102E]/25"
                        }`}
                      />
                      {circuityError ? (
                        <p id="settings-circuity-error" className="text-xs text-[var(--danger-soft-text)]">
                          {circuityError}
                        </p>
                      ) : (
                        <p
                          id="settings-circuity-help"
                          className="text-xs leading-relaxed text-[var(--text-secondary)]"
                        >
                          {t.map.circuityDesc}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary-on-subtle)]">
                    <Info strokeWidth={1.6} className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {t.map.routingNoteTitle}:{" "}
                      </span>
                      <span>{t.map.routingNoteBody}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* SECTION: SOLVER CONFIGURATION */}
            {activeSection === "solver" && (
              <div className="space-y-6">
                {/* Solver Engine Technical Cards */}
                <div className="space-y-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.solver.engineLabel}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">{t.solver.engineDesc}</p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={t.solver.engineLabel}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                  >
                    {SOLVER_ORDER.map((engine) => {
                      const info = t.solver.engines[engine];
                      const locked = !isAdmin && !allowedSolvers.has(engine);
                      const active = draft.defaultSolver === engine;
                      return (
                        <button
                          key={engine}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={locked}
                          onClick={() => setDraftField("defaultSolver", engine)}
                          className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                            locked
                              ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-subtle)] opacity-75"
                              : active
                                ? "cursor-pointer border-[var(--accent-solid)] bg-[var(--accent-soft-bg)]"
                                : "cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="flex w-full items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {info.label}
                              </div>
                              <div className="text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                                {info.fullName}
                              </div>
                            </div>
                            {locked ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                                <Lock strokeWidth={1.6} className="h-3 w-3" />
                                <span>{t.solver.planLocked}</span>
                              </span>
                            ) : (
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                  active
                                    ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"
                                    : "border-[var(--border-control)] bg-transparent text-transparent"
                                }`}
                              >
                                <Check strokeWidth={2.5} className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                          <p className={`text-xs leading-relaxed ${active || locked ? "text-[var(--text-secondary-on-subtle)]" : "text-[var(--text-secondary)]"}`}>
                            {info.desc}
                          </p>
                          <p className="mt-auto border-t border-[var(--border-subtle)] pt-2 text-xs font-medium text-[var(--text-secondary-on-subtle)] w-full">
                            {locked ? t.solver.planLockedHint : info.useCase}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Execution Limits: User Default vs System/Plan Cap */}
                <div className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.solver.limitsTitle}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">{t.solver.limitsDesc}</p>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                      <label
                        htmlFor="settings-default-timelimit"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {t.solver.defaultTimeLabel}
                      </label>
                      <div className="relative">
                        <input
                          id="settings-default-timelimit"
                          type="number"
                          min={0.1}
                          max={effectiveMaxTimeLimitSec}
                          step={0.5}
                          value={timeLimitInput}
                          aria-invalid={Boolean(timeLimitError)}
                          aria-describedby={
                            timeLimitError ? "settings-timelimit-error" : "settings-timelimit-help"
                          }
                          onChange={(e) => handleTimeLimitChange(e.target.value)}
                          className={`tabular-nums h-10 w-full rounded-lg border bg-[var(--bg-surface)] pl-3 pr-10 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 ${
                            timeLimitError
                              ? "border-[var(--danger)] focus:border-[var(--danger)] focus:ring-[#DC2626]/25"
                              : "border-[var(--border-control)] focus:border-[var(--accent)] focus:ring-[#C8102E]/25"
                          }`}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[var(--text-secondary)]">
                          s
                        </span>
                      </div>
                      {timeLimitError ? (
                        <p id="settings-timelimit-error" className="text-xs text-[var(--danger-soft-text)]">
                          {timeLimitError}
                        </p>
                      ) : (
                        <p id="settings-timelimit-help" className="text-xs text-[var(--text-secondary)]">
                          {t.solver.defaultTimeHelp(effectiveMaxTimeLimitSec)}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {t.solver.capsTitle}
                        </span>
                        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                          {t.solver.capsReadOnly}
                        </span>
                      </div>
                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-[var(--text-secondary-on-subtle)]">
                            {t.solver.planCapLabel} ({plan.name})
                          </dt>
                          <dd className="tabular-nums font-medium text-[var(--text-primary)]">
                            {isAdmin ? t.solver.adminUnlimitedLabel : `${plan.maxTimeLimitSec}s`}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-[var(--text-secondary-on-subtle)]">
                            {t.solver.serverCapLabel}
                          </dt>
                          <dd className="tabular-nums font-medium text-[var(--text-primary)]">
                            {serverLimits.maxTimeLimitSec}s
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-1.5">
                          <dt className="font-semibold text-[var(--text-primary)]">
                            {t.solver.effectiveCapLabel}
                          </dt>
                          <dd className="tabular-nums font-semibold text-[var(--accent-soft-text)]">
                            {effectiveMaxTimeLimitSec}s
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </div>

                {/* Live Configuration Summary */}
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-6">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t.solver.summaryTitle}
                    </h3>
                    {hasUnsavedChanges && (
                      <span className="rounded-full border border-[var(--status-tight)] bg-[var(--warning-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--warning-soft-text)]">
                        {t.solver.pendingTag}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:grid-cols-4">
                    <div>
                      <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                        {t.solver.summaryEngine}
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                        {t.solver.engines[draft.defaultSolver].label}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                        {t.solver.summaryTimeLimit}
                      </div>
                      <div className="tabular-nums mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                        {draft.defaultTimeLimitSec}s
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                        {t.solver.summaryEffectiveCap}
                      </div>
                      <div className="tabular-nums mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                        {effectiveMaxTimeLimitSec}s
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                        {t.solver.summaryRouting}
                      </div>
                      <div className="tabular-nums mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                        {draft.defaultSpeedKmh} km/h · ×{draft.defaultCircuity.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Sticky Save / Discard Action Bar */}
            {hasUnsavedChanges && (
              <div
                role="region"
                aria-label={t.sync.unsaved}
                className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-float)]"
              >
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      hasValidationErrors ? "bg-[var(--danger)]" : "bg-[var(--warning)]"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-[var(--text-primary)]">
                    {hasValidationErrors
                      ? t.actions.fixErrorsHint
                      : t.actions.unsavedCount(dirtyKeys.length)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleDiscard}
                    className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                  >
                    {t.actions.discard}
                  </button>
                  <button
                    type="button"
                    disabled={syncing || hasValidationErrors}
                    onClick={() => void handleSave()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                  >
                    {syncing ? (
                      <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save strokeWidth={1.6} className="h-3.5 w-3.5" />
                    )}
                    <span>{syncing ? t.actions.saving : t.actions.save}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
