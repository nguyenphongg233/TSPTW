"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  CreditCard,
  Database,
  Download,
  FileText,
  Globe,
  HardDrive,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Skull,
  Square,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  formatSolverLabel,
  hasRolePermission,
  type AdminApiKeyItem,
  type AdminAuditLogItem,
  type AdminBillingOrderItem,
  type AdminRuntimeStateResponse,
  type AdminShareItem,
  type AdminStatsResponse,
  type AdminSystemHealthResponse,
  type AdminUpdateUserRequest,
  type AdminUserItem,
  type BillingOrderStatus,
  type PlanId,
  type UserRole,
  type UserStatus,
} from "@tsptw/shared";
import { Button, PageHeader, PageShell, ToggleSwitch } from "@/components/ui/primitives";
import { UnderlineTabs, type UnderlineTabItem } from "@/components/ui/UnderlineTabs";
import {
  adminApproveBillingOrder,
  adminCancelJob,
  adminClearQueue,
  adminFailBillingOrder,
  adminKillJob,
  adminPromoteJob,
  adminResetUserMfa,
  adminResetUserQuota,
  adminRevokeApiKey,
  adminRevokeShare,
  adminRevokeUserSessions,
  adminUnlockUser,
  getAdminHealth,
  getAdminRuntime,
  getAdminStats,
  listAdminApiKeys,
  listAdminAuditLogs,
  listAdminBillingOrders,
  listAdminShares,
  listAdminUsers,
  updateAdminRuntime,
  updateAdminUser,
} from "../../lib/api-client";
import { useAuthStore } from "../../store/auth-store";
import { usePreferencesStore, type UiLanguage } from "../../store/preferences-store";
import { useWorkbenchStore } from "../../store/workbench-store";

type AdminTabId = "overview" | "runtime" | "users" | "billing" | "audit";
type BillingFilterStatus = "all" | BillingOrderStatus;
type BadgeTone = "success" | "warning" | "danger" | "info" | "accent" | "neutral";

const PLAN_OPTIONS: PlanId[] = ["free", "starter", "pro", "enterprise"];
const STATUS_OPTIONS: UserStatus[] = ["active", "suspended"];
const ROLE_OPTIONS: UserRole[] = ["user", "operator", "admin"];
const BILLING_FILTER_OPTIONS: BillingFilterStatus[] = [
  "all",
  "pending",
  "paid",
  "failed",
  "expired",
];

const BADGE_CLASSES: Record<BadgeTone, string> = {
  success: "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)] border border-[var(--border-subtle)]",
  warning: "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)] border border-[var(--border-subtle)]",
  danger: "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)] border border-[var(--border-accent)]",
  info: "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)] border border-[var(--border-subtle)]",
  accent: "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)] border border-[var(--border-accent)]",
  neutral: "bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)] border border-[var(--border-subtle)]",
};

const COPY = {
  en: {
    title: "Admin Control Plane",
    description:
      "Monitor platform health, control live solver capacity, govern users and security, review billing orders, and inspect audit logs.",
    roleAdmin: "Admin",
    roleOperator: "Operator",
    refresh: "Refresh",
    unauthorizedTitle: "Unauthorized",
    unauthorizedDesc:
      "You need Operator or Administrator permissions to access the TSPTW Studio control plane.",
    tabOverview: "Overview & Health",
    tabRuntime: "Live Solvers & Queue",
    tabUsers: "Users & Security",
    tabBilling: "Billing Orders",
    tabAudit: "Audit Logs",
    kpiTotalUsers: "Total Users",
    kpiActiveUsers: "Active Users",
    kpiTotalJobs: "Total Jobs",
    kpiSolvesMonth: "Solves This Month",
    kpiCpuSeconds: "CPU Seconds",
    kpiActiveKeys: "Active API Keys",
    planBreakdownTitle: "Users by Plan",
    healthTitle: "System Health & Diagnostics",
    healthSubtitle: "Live backend runtime binaries, endpoints, database footprint, and feature flags.",
    statusHealthy: "Operational",
    statusDegraded: "Degraded",
    available: "Available",
    missing: "Missing",
    enabled: "Enabled",
    disabled: "Disabled",
    accepting: "Accepting Jobs",
    draining: "Maintenance Drain",
    diagCppSolver: "C++ Solver Binary",
    diagPythonOrtools: "Python & OR-Tools",
    diagPythonLabel: "Python",
    diagScriptLabel: "OR-Tools Script",
    diagOsrm: "OSRM Routing Endpoint",
    diagSqlite: "SQLite Database Size",
    diagMemory: "Memory (RSS / Heap)",
    diagCpuUptime: "CPU & Uptime",
    diagConcurrency: "Queue & Concurrency",
    diagFlags: "Platform Feature Flags",
    flagGuestSolve: "Guest Solve",
    flagSelfServeSwitch: "Self-Serve Plan Switch",
    cores: "cores",
    active: "active",
    queued: "queued",
    runtimeControlsTitle: "Runtime Capacity Controls",
    runtimeControlsDesc: "Adjust live solver concurrency limits or pause admission for maintenance draining.",
    autoRefresh: "Auto-refresh (2s)",
    maxConcurrent: "Max Concurrent Jobs",
    maxQueueDepth: "Max Queue Depth",
    acceptingToggleLabel: "Accepting New Jobs",
    maintenanceHint: "Turn off to enter maintenance drain mode (running jobs finish normally).",
    saveConfig: "Save Controls",
    unsavedChanges: "Unsaved changes",
    savedConfigToast: "Runtime controls updated.",
    invalidConcurrent: "Max concurrent jobs must be an integer between 1 and 16.",
    invalidQueueDepth: "Max queue depth must be an integer between 1 and 64.",
    lastUpdated: "Synced",
    runningSolversTitle: "Running Solvers",
    runningSolversDesc: "Live solver processes currently executing on the host.",
    queuedJobsTitle: "Queued Jobs",
    queuedJobsDesc: "Pending jobs waiting for an available solver slot.",
    noRunningJobs: "No active solver processes right now.",
    noQueuedJobs: "The solver queue is empty.",
    colJobId: "Job ID",
    colUser: "User",
    colInstance: "Instance",
    colEngine: "Engine",
    colPid: "PID",
    colProgress: "Elapsed / Limit",
    colBestCost: "Best Cost / Iters",
    colActions: "Actions",
    colPosition: "Pos",
    colLimit: "Limit",
    colEnqueued: "Enqueued",
    guestLabel: "Guest",
    canceling: "Canceling...",
    feasible: "Feasible",
    infeasible: "Infeasible",
    pending: "Pending",
    cancel: "Cancel",
    forceKill: "Force Kill",
    confirmKill: "Confirm Kill",
    promote: "Promote",
    clearQueue: "Clear Queue",
    confirmClearQueue: "Confirm Clear",
    usersTitle: "Users",
    usersDesc: "Manage plan tiers, account status, roles, MFA, lockouts, sessions, and monthly quotas.",
    searchUsersPlaceholder: "Search email or display name...",
    search: "Search",
    loadingUsers: "Loading users...",
    noUsersFound: "No matching users found.",
    colPlan: "Plan",
    colStatus: "Status",
    colRole: "Role",
    colSecurity: "Security",
    colSolvesMo: "Solves / Mo",
    colLastLogin: "Last Login",
    mfaOn: "2FA On",
    mfaOff: "No 2FA",
    locked: "Locked",
    verified: "Verified",
    unverified: "Unverified",
    quickActionsTitle: "Quick Account Actions",
    revokeSessions: "Revoke Sessions",
    unlockAccount: "Unlock Account",
    resetMfa: "Reset 2FA",
    resetQuota: "Reset Quota",
    createdAt: "Created",
    lockedUntil: "Locked until",
    userId: "User ID",
    apiKeysTitle: "Global API Keys",
    apiKeysDesc: "Review and revoke active developer API keys across all accounts.",
    noApiKeys: "No API keys found.",
    colKeyName: "Name & Prefix",
    colOwner: "Owner",
    colScopes: "Scopes",
    colLastUsed: "Last Used",
    colExpires: "Expires",
    revoke: "Revoke",
    revoked: "Revoked",
    expired: "Expired",
    sharesTitle: "Public Driver Shares",
    sharesDesc: "Monitor and revoke publicly shared route links across the platform.",
    noShares: "No public route shares found.",
    colShareLabel: "Label & Job",
    colViews: "Views",
    billingTitle: "Billing Orders",
    billingDesc: "Review VietQR and sandbox payment orders, verify receipts, or mark pending orders failed.",
    searchOrdersPlaceholder: "Search payment code or email...",
    filterAll: "All",
    filterPending: "Pending",
    filterPaid: "Paid",
    filterFailed: "Failed",
    filterExpired: "Expired",
    noOrders: "No billing orders match the current filter.",
    colDate: "Date",
    colCycle: "Cycle",
    colAmount: "Amount",
    colPaymentCode: "Payment Code",
    colProvider: "Provider",
    cycleMonthly: "Monthly",
    cycleAnnual: "Annual",
    approveOrder: "Approve (Mark Paid)",
    failOrder: "Mark Failed",
    auditTitle: "Audit Logs",
    auditDesc: "Immutable administrative, runtime, billing, and security event trail.",
    filterActionPlaceholder: "Filter by action (e.g. admin.runtime)...",
    applyFilter: "Filter",
    exportCsv: "Export CSV",
    noAuditLogs: "No audit log entries match the current filter.",
    colTime: "Timestamp",
    colActor: "Actor",
    colAction: "Action",
    colTarget: "Target",
    colIp: "IP",
    colMetadata: "Metadata",
    showMetadata: "Inspect",
    hideMetadata: "Hide",
    systemActor: "System",
    loading: "Loading...",
    close: "Close",
    noMatches: "None",
    toastRevokedSessions: "Revoked active sessions",
    toastUnlocked: "Account unlocked",
    toastResetMfa: "2FA has been reset",
    toastResetQuota: "Monthly quota reset",
    toastPromoted: "Job promoted to front of queue",
    toastCancelSent: "Cancel signal sent",
    toastKilled: "Job force-killed",
    toastQueueCleared: "Cleared queued jobs",
    toastApiKeyRevoked: "API key revoked",
    toastShareRevoked: "Public share revoked",
    toastOrderApproved: "Order approved and marked paid",
    toastOrderFailed: "Order marked as failed",
    toastExportedCsv: "Audit logs exported to CSV",
    errLoadTab: "Failed to load admin data",
  },
  vi: {
    title: "Trung tâm Quản trị Hệ thống",
    description:
      "Theo dõi sức khỏe nền tảng, điều phối hàng đợi bộ giải trực tiếp, quản lý người dùng & bảo mật, duyệt đơn thanh toán và tra cứu nhật ký kiểm toán.",
    roleAdmin: "Quản trị viên",
    roleOperator: "Vận hành viên",
    refresh: "Làm mới",
    unauthorizedTitle: "Không có quyền truy cập",
    unauthorizedDesc:
      "Bạn cần quyền Vận hành viên (Operator) hoặc Quản trị viên (Admin) để truy cập bảng điều khiển TSPTW Studio.",
    tabOverview: "Tổng quan & Hệ thống",
    tabRuntime: "Bộ giải & Hàng đợi",
    tabUsers: "Người dùng & Bảo mật",
    tabBilling: "Đơn thanh toán",
    tabAudit: "Nhật ký kiểm toán",
    kpiTotalUsers: "Tổng người dùng",
    kpiActiveUsers: "Đang hoạt động",
    kpiTotalJobs: "Tổng lượt chạy",
    kpiSolvesMonth: "Lượt giải tháng này",
    kpiCpuSeconds: "Giây CPU",
    kpiActiveKeys: "API Key đang bật",
    planBreakdownTitle: "Phân bố theo gói",
    healthTitle: "Chẩn đoán sức khỏe hệ thống",
    healthSubtitle: "Trạng thái binary bộ giải, kết nối OSRM, dung lượng CSDL và cờ tính năng.",
    statusHealthy: "Hoạt động tốt",
    statusDegraded: "Suy giảm",
    available: "Sẵn sàng",
    missing: "Thiếu",
    enabled: "Đang bật",
    disabled: "Đang tắt",
    accepting: "Đang nhận tác vụ",
    draining: "Tạm dừng nhận (Bảo trì)",
    diagCppSolver: "Binary bộ giải C++",
    diagPythonOrtools: "Python & OR-Tools",
    diagPythonLabel: "Python",
    diagScriptLabel: "Script OR-Tools",
    diagOsrm: "Máy chủ định tuyến OSRM",
    diagSqlite: "Dung lượng SQLite",
    diagMemory: "Bộ nhớ (RSS / Heap)",
    diagCpuUptime: "CPU & Thời gian chạy",
    diagConcurrency: "Hàng đợi & Đồng thời",
    diagFlags: "Cờ tính năng nền tảng",
    flagGuestSolve: "Giải cho khách",
    flagSelfServeSwitch: "Tự đổi gói",
    cores: "nhân",
    active: "đang chạy",
    queued: "đang chờ",
    runtimeControlsTitle: "Điều phối năng lực thực thi",
    runtimeControlsDesc: "Điều chỉnh giới hạn chạy đồng thời hoặc tạm dừng nhận job mới để bảo trì.",
    autoRefresh: "Tự làm mới (2s)",
    maxConcurrent: "Số job chạy tối đa",
    maxQueueDepth: "Độ sâu hàng đợi tối đa",
    acceptingToggleLabel: "Tiếp nhận job mới",
    maintenanceHint: "Tắt để vào chế độ rút hàng đợi bảo trì (các job đang chạy vẫn hoàn tất bình thường).",
    saveConfig: "Lưu cấu hình",
    unsavedChanges: "Có thay đổi chưa lưu",
    savedConfigToast: "Đã cập nhật cấu hình runtime.",
    invalidConcurrent: "Số job chạy tối đa phải là số nguyên từ 1 đến 16.",
    invalidQueueDepth: "Độ sâu hàng đợi tối đa phải là số nguyên từ 1 đến 64.",
    lastUpdated: "Đồng bộ",
    runningSolversTitle: "Bộ giải đang chạy",
    runningSolversDesc: "Các tiến trình bộ giải đang thực thi trực tiếp trên máy chủ.",
    queuedJobsTitle: "Tác vụ đang chờ",
    queuedJobsDesc: "Các job đang xếp hàng chờ đến lượt cấp phát tiến trình.",
    noRunningJobs: "Hiện không có bộ giải nào đang chạy.",
    noQueuedJobs: "Hàng đợi hiện đang trống.",
    colJobId: "Mã Job",
    colUser: "Người dùng",
    colInstance: "Bài toán",
    colEngine: "Bộ giải",
    colPid: "PID",
    colProgress: "Đã chạy / Giới hạn",
    colBestCost: "Chi phí tốt nhất / Vòng lặp",
    colActions: "Thao tác",
    colPosition: "Vị trí",
    colLimit: "Giới hạn",
    colEnqueued: "Thời điểm chờ",
    guestLabel: "Khách",
    canceling: "Đang hủy...",
    feasible: "Khả thi",
    infeasible: "Không khả thi",
    pending: "Đang xử lý",
    cancel: "Hủy",
    forceKill: "Dừng cưỡng bức",
    confirmKill: "Xác nhận dừng",
    promote: "Ưu tiên",
    clearQueue: "Xóa hàng đợi",
    confirmClearQueue: "Xác nhận xóa",
    usersTitle: "Người dùng",
    usersDesc: "Quản lý gói, trạng thái tài khoản, phân quyền, 2FA, mở khóa, phiên đăng nhập và hạn mức tháng.",
    searchUsersPlaceholder: "Tìm theo email hoặc tên...",
    search: "Tìm",
    loadingUsers: "Đang tải danh sách người dùng...",
    noUsersFound: "Không tìm thấy người dùng phù hợp.",
    colPlan: "Gói",
    colStatus: "Trạng thái",
    colRole: "Vai trò",
    colSecurity: "Bảo mật",
    colSolvesMo: "Lượt / Tháng",
    colLastLogin: "Đăng nhập cuối",
    mfaOn: "Đã bật 2FA",
    mfaOff: "Chưa bật 2FA",
    locked: "Đang khóa",
    verified: "Đã xác minh",
    unverified: "Chưa xác minh",
    quickActionsTitle: "Thao tác nhanh tài khoản",
    revokeSessions: "Thu hồi phiên",
    unlockAccount: "Mở khóa",
    resetMfa: "Đặt lại 2FA",
    resetQuota: "Đặt lại hạn mức",
    createdAt: "Ngày tạo",
    lockedUntil: "Khóa đến",
    userId: "Mã người dùng",
    apiKeysTitle: "API Keys toàn hệ thống",
    apiKeysDesc: "Kiểm tra và thu hồi các khóa API nhà phát triển của mọi tài khoản.",
    noApiKeys: "Chưa có API Key nào.",
    colKeyName: "Tên & Tiền tố",
    colOwner: "Chủ sở hữu",
    colScopes: "Phạm vi",
    colLastUsed: "Dùng gần nhất",
    colExpires: "Hết hạn",
    revoke: "Thu hồi",
    revoked: "Đã thu hồi",
    expired: "Đã hết hạn",
    sharesTitle: "Liên kết chia sẻ tài xế",
    sharesDesc: "Theo dõi và thu hồi các liên kết lộ trình công khai trên toàn hệ thống.",
    noShares: "Chưa có liên kết chia sẻ công khai nào.",
    colShareLabel: "Nhãn & Job",
    colViews: "Lượt xem",
    billingTitle: "Đơn thanh toán",
    billingDesc: "Duyệt đơn VietQR / sandbox, xác nhận đã thanh toán hoặc đánh dấu thất bại.",
    searchOrdersPlaceholder: "Tìm mã thanh toán hoặc email...",
    filterAll: "Tất cả",
    filterPending: "Chờ duyệt",
    filterPaid: "Đã thanh toán",
    filterFailed: "Thất bại",
    filterExpired: "Hết hạn",
    noOrders: "Không có đơn thanh toán nào khớp bộ lọc.",
    colDate: "Ngày tạo",
    colCycle: "Chu kỳ",
    colAmount: "Số tiền",
    colPaymentCode: "Mã thanh toán",
    colProvider: "Cổng",
    cycleMonthly: "Tháng",
    cycleAnnual: "Năm",
    approveOrder: "Duyệt (Đã TT)",
    failOrder: "Đánh dấu lỗi",
    auditTitle: "Nhật ký kiểm toán",
    auditDesc: "Lịch sử sự kiện quản trị, runtime, thanh toán và bảo mật toàn hệ thống.",
    filterActionPlaceholder: "Lọc theo hành động (vd: admin.runtime)...",
    applyFilter: "Lọc",
    exportCsv: "Xuất CSV",
    noAuditLogs: "Không có bản ghi kiểm toán nào khớp bộ lọc.",
    colTime: "Thời gian",
    colActor: "Người thực hiện",
    colAction: "Hành động",
    colTarget: "Đối tượng",
    colIp: "IP",
    colMetadata: "Chi tiết",
    showMetadata: "Xem",
    hideMetadata: "Ẩn",
    systemActor: "Hệ thống",
    loading: "Đang tải...",
    close: "Đóng",
    noMatches: "Không có",
    toastRevokedSessions: "Đã thu hồi các phiên hoạt động",
    toastUnlocked: "Đã mở khóa tài khoản",
    toastResetMfa: "Đã đặt lại xác thực 2FA",
    toastResetQuota: "Đã đặt lại hạn mức tháng",
    toastPromoted: "Đã đưa job lên đầu hàng đợi",
    toastCancelSent: "Đã gửi yêu cầu hủy job",
    toastKilled: "Đã dừng cưỡng bức job",
    toastQueueCleared: "Đã xóa các job trong hàng đợi",
    toastApiKeyRevoked: "Đã thu hồi API Key",
    toastShareRevoked: "Đã thu hồi liên kết chia sẻ",
    toastOrderApproved: "Đã duyệt đơn và đánh dấu thanh toán",
    toastOrderFailed: "Đã đánh dấu đơn thất bại",
    toastExportedCsv: "Đã xuất nhật ký kiểm toán ra CSV",
    errLoadTab: "Không thể tải dữ liệu quản trị",
  },
} as const;

type CopyDict = (typeof COPY)["en"] | (typeof COPY)["vi"];

function formatTimestamp(iso: string | null | undefined, lang: UiLanguage): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === "vi" ? "vi-VN" : undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatUptime(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return "—";
  const total = Math.max(0, Math.floor(sec));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0.0s";
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatVnd(amount: number, currency: string): string {
  if (currency.toUpperCase() === "VND") {
    return `${Math.round(amount).toLocaleString("vi-VN")} ₫`;
  }
  return `${amount.toLocaleString()} ${currency}`;
}

function shortenId(id: string, len = 10): string {
  if (id.length <= len + 2) return id;
  return `${id.slice(0, len)}…`;
}

function isUserLocked(lockedUntil: string | null | undefined): boolean {
  if (!lockedUntil) return false;
  const ts = Date.parse(lockedUntil);
  return !Number.isNaN(ts) && ts > Date.now();
}

function isExpired(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  return !Number.isNaN(ts) && ts <= Date.now();
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatMetadataPreview(raw: string | null): string {
  if (!raw) return "—";
  try {
    const parsed: unknown = JSON.parse(raw);
    const compact = JSON.stringify(parsed);
    return compact.length > 60 ? `${compact.slice(0, 60)}…` : compact;
  } catch {
    return raw.length > 60 ? `${raw.slice(0, 60)}…` : raw;
  }
}

function formatMetadataPretty(raw: string | null): string {
  if (!raw) return "—";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function StatusBadge({
  tone,
  children,
}: {
  tone: BadgeTone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium leading-[1.3] ${BADGE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

function getOrderStatusTone(status: BillingOrderStatus): BadgeTone {
  switch (status) {
    case "paid":
      return "success";
    case "pending":
      return "warning";
    case "failed":
      return "danger";
    case "expired":
      return "neutral";
  }
}

function getOrderStatusLabel(status: BillingOrderStatus, copy: CopyDict): string {
  switch (status) {
    case "paid":
      return copy.filterPaid;
    case "pending":
      return copy.filterPending;
    case "failed":
      return copy.filterFailed;
    case "expired":
      return copy.filterExpired;
  }
}

function getBillingFilterLabel(status: BillingFilterStatus, copy: CopyDict): string {
  return status === "all" ? copy.filterAll : getOrderStatusLabel(status, copy);
}

function HealthCard({
  icon: Icon,
  label,
  badge,
  detail,
  subDetail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  badge: React.ReactNode;
  detail: string;
  subDetail?: string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
          <Icon className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          <span className="truncate">{label}</span>
        </div>
        {badge}
      </div>
      <div className="font-mono-tabular truncate text-xs font-semibold text-[var(--text-primary)]" title={detail}>
        {detail}
      </div>
      {subDetail && (
        <div className="font-mono-tabular truncate text-xs text-[var(--text-secondary-on-subtle)]" title={subDetail}>
          {subDetail}
        </div>
      )}
    </div>
  );
}

export function AdminDashboardView() {
  const authUser = useAuthStore((s) => s.user);
  const language = usePreferencesStore((s) => s.prefs.language);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const copy = COPY[language] ?? COPY.en;

  const role = authUser?.role;
  const canStats = hasRolePermission(role, "stats:read");
  const canHealth = hasRolePermission(role, "health:read");
  const canRuntimeRead = hasRolePermission(role, "runtime:read");
  const canRuntimeManage = hasRolePermission(role, "runtime:manage");
  const canJobsManage = hasRolePermission(role, "jobs:manage");
  const canUsersRead = hasRolePermission(role, "users:read");
  const canUsersManage = hasRolePermission(role, "users:manage");
  const canSecurityManage = hasRolePermission(role, "security:manage");
  const canBillingManage = hasRolePermission(role, "billing:manage");
  const canSharesManage = hasRolePermission(role, "shares:manage");
  const canAuditRead = hasRolePermission(role, "audit:read");

  const visibleTabs = useMemo<ReadonlyArray<UnderlineTabItem<AdminTabId>>>(() => {
    const items: Array<UnderlineTabItem<AdminTabId>> = [];
    if (canStats || canHealth) {
      items.push({
        id: "overview",
        label: copy.tabOverview,
        icon: Activity,
        domId: "admin-tab-overview",
        panelId: "admin-panel-overview",
        dataTestId: "admin-tab-overview",
      });
    }
    if (canRuntimeRead) {
      items.push({
        id: "runtime",
        label: copy.tabRuntime,
        icon: Cpu,
        domId: "admin-tab-runtime",
        panelId: "admin-panel-runtime",
        dataTestId: "admin-tab-runtime",
      });
    }
    if (canUsersRead || canSecurityManage || canSharesManage) {
      items.push({
        id: "users",
        label: copy.tabUsers,
        icon: Users,
        domId: "admin-tab-users",
        panelId: "admin-panel-users",
        dataTestId: "admin-tab-users",
      });
    }
    if (canBillingManage) {
      items.push({
        id: "billing",
        label: copy.tabBilling,
        icon: CreditCard,
        domId: "admin-tab-billing",
        panelId: "admin-panel-billing",
        dataTestId: "admin-tab-billing",
      });
    }
    if (canAuditRead) {
      items.push({
        id: "audit",
        label: copy.tabAudit,
        icon: FileText,
        domId: "admin-tab-audit",
        panelId: "admin-panel-audit",
        dataTestId: "admin-tab-audit",
      });
    }
    return items;
  }, [
    canStats,
    canHealth,
    canRuntimeRead,
    canUsersRead,
    canSecurityManage,
    canSharesManage,
    canBillingManage,
    canAuditRead,
    copy,
  ]);

  const [activeTab, setActiveTab] = useState<AdminTabId>("overview");
  const [error, setError] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [health, setHealth] = useState<AdminSystemHealthResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [runtime, setRuntime] = useState<AdminRuntimeStateResponse | null>(null);
  const [runtimeLoading, setRuntimeLoading] = useState(false);
  const [runtimeAutoRefresh, setRuntimeAutoRefresh] = useState(true);
  const [runtimeDraftMaxConcurrent, setRuntimeDraftMaxConcurrent] = useState("2");
  const [runtimeDraftMaxQueue, setRuntimeDraftMaxQueue] = useState("16");
  const [runtimeDraftAccepting, setRuntimeDraftAccepting] = useState(true);
  const [runtimeDirty, setRuntimeDirty] = useState(false);
  const [runtimeSaving, setRuntimeSaving] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [confirmKillJobId, setConfirmKillJobId] = useState<string | null>(null);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const [clearingQueue, setClearingQueue] = useState(false);
  const runtimeDirtyRef = useRef(false);

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState("");
  const [appliedUserSearch, setAppliedUserSearch] = useState("");
  const [usersLoading, setUsersLoading] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);

  const [apiKeys, setApiKeys] = useState<AdminApiKeyItem[]>([]);
  const [apiKeysTotal, setApiKeysTotal] = useState(0);
  const [busyApiKeyId, setBusyApiKeyId] = useState<string | null>(null);

  const [shares, setShares] = useState<AdminShareItem[]>([]);
  const [sharesTotal, setSharesTotal] = useState(0);
  const [busyShareId, setBusyShareId] = useState<string | null>(null);

  const [orders, setOrders] = useState<AdminBillingOrderItem[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [billingStatusFilter, setBillingStatusFilter] = useState<BillingFilterStatus>("all");
  const [billingSearch, setBillingSearch] = useState("");
  const [appliedBillingSearch, setAppliedBillingSearch] = useState("");
  const [billingLoading, setBillingLoading] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [appliedAuditFilter, setAppliedAuditFilter] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);

  useEffect(() => {
    runtimeDirtyRef.current = runtimeDirty;
  }, [runtimeDirty]);

  useEffect(() => {
    if (visibleTabs.length === 0) return;
    if (!visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleTabs[0]!.id);
    }
  }, [visibleTabs, activeTab]);

  const syncRuntimeDraft = useCallback((state: AdminRuntimeStateResponse) => {
    setRuntimeDraftMaxConcurrent(String(state.maxConcurrentJobs));
    setRuntimeDraftMaxQueue(String(state.maxQueueDepth));
    setRuntimeDraftAccepting(state.acceptingNewJobs);
    setRuntimeDirty(false);
  }, []);

  const loadOverview = useCallback(async () => {
    if (!canStats && !canHealth) return;
    setOverviewLoading(true);
    setError(null);
    try {
      const [statsRes, healthRes] = await Promise.all([
        canStats ? getAdminStats() : Promise.resolve(null),
        canHealth ? getAdminHealth() : Promise.resolve(null),
      ]);
      if (statsRes) setStats(statsRes);
      if (healthRes) setHealth(healthRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setOverviewLoading(false);
    }
  }, [canStats, canHealth, copy.errLoadTab]);

  const loadRuntime = useCallback(
    async (silent = false) => {
      if (!canRuntimeRead) return;
      if (!silent) {
        setRuntimeLoading(true);
        setError(null);
      }
      try {
        const res = await getAdminRuntime();
        setRuntime(res);
        if (!runtimeDirtyRef.current) {
          syncRuntimeDraft(res);
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : copy.errLoadTab);
        }
      } finally {
        if (!silent) setRuntimeLoading(false);
      }
    },
    [canRuntimeRead, copy.errLoadTab, syncRuntimeDraft],
  );

  const loadUsersAndSecurity = useCallback(
    async (searchQuery?: string) => {
      if (!canUsersRead && !canSecurityManage && !canSharesManage) return;
      setUsersLoading(true);
      setError(null);
      try {
        const q = (searchQuery ?? appliedUserSearch).trim() || undefined;
        const [usersRes, keysRes, sharesRes] = await Promise.all([
          canUsersRead ? listAdminUsers({ limit: 50, search: q }) : Promise.resolve(null),
          canSecurityManage ? listAdminApiKeys({ limit: 50 }) : Promise.resolve(null),
          canSharesManage ? listAdminShares({ limit: 50 }) : Promise.resolve(null),
        ]);
        if (usersRes) {
          setUsers(usersRes.items);
          setUsersTotal(usersRes.total);
        }
        if (keysRes) {
          setApiKeys(keysRes.items);
          setApiKeysTotal(keysRes.total);
        }
        if (sharesRes) {
          setShares(sharesRes.items);
          setSharesTotal(sharesRes.total);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : copy.errLoadTab);
      } finally {
        setUsersLoading(false);
      }
    },
    [canUsersRead, canSecurityManage, canSharesManage, appliedUserSearch, copy.errLoadTab],
  );

  const loadBilling = useCallback(
    async (statusFilter?: BillingFilterStatus, searchQuery?: string) => {
      if (!canBillingManage) return;
      setBillingLoading(true);
      setError(null);
      try {
        const statusVal = statusFilter ?? billingStatusFilter;
        const searchVal = (searchQuery ?? appliedBillingSearch).trim() || undefined;
        const res = await listAdminBillingOrders({
          limit: 50,
          status: statusVal,
          search: searchVal,
        });
        setOrders(res.items);
        setOrdersTotal(res.total);
      } catch (err) {
        setError(err instanceof Error ? err.message : copy.errLoadTab);
      } finally {
        setBillingLoading(false);
      }
    },
    [canBillingManage, billingStatusFilter, appliedBillingSearch, copy.errLoadTab],
  );

  const loadAuditLogs = useCallback(
    async (actionQuery?: string) => {
      if (!canAuditRead) return;
      setAuditLoading(true);
      setError(null);
      try {
        const actionVal = (actionQuery ?? appliedAuditFilter).trim() || undefined;
        const res = await listAdminAuditLogs({ limit: 100, action: actionVal });
        setAuditLogs(res.items);
        setAuditTotal(res.total);
      } catch (err) {
        setError(err instanceof Error ? err.message : copy.errLoadTab);
      } finally {
        setAuditLoading(false);
      }
    },
    [canAuditRead, appliedAuditFilter, copy.errLoadTab],
  );

  useEffect(() => {
    if (visibleTabs.length === 0) return;
    if (activeTab === "overview") void loadOverview();
    else if (activeTab === "runtime") void loadRuntime(false);
    else if (activeTab === "users") void loadUsersAndSecurity();
    else if (activeTab === "billing") void loadBilling();
    else if (activeTab === "audit") void loadAuditLogs();
  }, [
    visibleTabs.length,
    activeTab,
    loadOverview,
    loadRuntime,
    loadUsersAndSecurity,
    loadBilling,
    loadAuditLogs,
  ]);

  useEffect(() => {
    if (activeTab !== "runtime" || !canRuntimeRead || !runtimeAutoRefresh) return;
    const timer = window.setInterval(() => {
      void loadRuntime(true);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [activeTab, canRuntimeRead, runtimeAutoRefresh, loadRuntime]);

  if (visibleTabs.length === 0) {
    return (
      <PageShell>
        <PageHeader title={copy.title} description={copy.description} />
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-xs)]">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]">
            <Shield className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {copy.unauthorizedTitle}
          </p>
          <p className="max-w-sm text-xs text-[var(--text-secondary)]">
            {copy.unauthorizedDesc}
          </p>
        </div>
      </PageShell>
    );
  }

  const activeLoading =
    activeTab === "overview"
      ? overviewLoading
      : activeTab === "runtime"
        ? runtimeLoading
        : activeTab === "users"
          ? usersLoading
          : activeTab === "billing"
            ? billingLoading
            : auditLoading;

  const handleGlobalRefresh = () => {
    if (activeTab === "overview") void loadOverview();
    else if (activeTab === "runtime") void loadRuntime(false);
    else if (activeTab === "users") void loadUsersAndSecurity();
    else if (activeTab === "billing") void loadBilling();
    else if (activeTab === "audit") void loadAuditLogs();
  };

  const handleSaveRuntimeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRuntimeManage) return;
    const maxConcurrent = Number(runtimeDraftMaxConcurrent);
    const maxQueue = Number(runtimeDraftMaxQueue);
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 16) {
      setError(copy.invalidConcurrent);
      return;
    }
    if (!Number.isInteger(maxQueue) || maxQueue < 1 || maxQueue > 64) {
      setError(copy.invalidQueueDepth);
      return;
    }
    setRuntimeSaving(true);
    setError(null);
    try {
      const updatedLimits = await updateAdminRuntime({
        maxConcurrentJobs: maxConcurrent,
        maxQueueDepth: maxQueue,
        acceptingNewJobs: runtimeDraftAccepting,
      });
      const refreshed = await getAdminRuntime();
      setRuntime({
        ...refreshed,
        ...updatedLimits,
      });
      syncRuntimeDraft({
        ...refreshed,
        ...updatedLimits,
      });
      setToast({ kind: "info", text: copy.savedConfigToast });
      if (canHealth) {
        void getAdminHealth().then(setHealth).catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setRuntimeSaving(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      await adminCancelJob(jobId);
      setToast({ kind: "info", text: `${copy.toastCancelSent}: ${shortenId(jobId)}` });
      await loadRuntime(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleKillJob = async (jobId: string) => {
    setBusyJobId(jobId);
    setConfirmKillJobId(null);
    setError(null);
    try {
      await adminKillJob(jobId);
      setToast({ kind: "amber", text: `${copy.toastKilled}: ${shortenId(jobId)}` });
      await loadRuntime(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setBusyJobId(null);
    }
  };

  const handlePromoteJob = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      await adminPromoteJob(jobId);
      setToast({ kind: "info", text: `${copy.toastPromoted}: ${shortenId(jobId)}` });
      await loadRuntime(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleClearQueue = async () => {
    setClearingQueue(true);
    setConfirmClearQueue(false);
    setError(null);
    try {
      const res = await adminClearQueue();
      setToast({ kind: "amber", text: `${copy.toastQueueCleared} (${res.clearedCount}).` });
      await loadRuntime(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setClearingQueue(false);
    }
  };

  const handleUpdateUser = async (userId: string, patch: AdminUpdateUserRequest) => {
    setUpdatingUserId(userId);
    setError(null);
    try {
      const { user } = await updateAdminUser(userId, patch);
      setToast({ kind: "info", text: `${user.email} updated.` });
      await loadUsersAndSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleUserQuickAction = async (
    row: AdminUserItem,
    action: "revokeSessions" | "unlock" | "resetMfa" | "resetQuota",
  ) => {
    setUpdatingUserId(row.id);
    setError(null);
    try {
      if (action === "revokeSessions") {
        const res = await adminRevokeUserSessions(row.id);
        setToast({
          kind: "info",
          text: `${copy.toastRevokedSessions} (${res.revokedCount}) — ${row.email}`,
        });
      } else if (action === "unlock") {
        await adminUnlockUser(row.id);
        setToast({ kind: "info", text: `${copy.toastUnlocked} — ${row.email}` });
      } else if (action === "resetMfa") {
        await adminResetUserMfa(row.id);
        setToast({ kind: "info", text: `${copy.toastResetMfa} — ${row.email}` });
      } else {
        await adminResetUserQuota(row.id);
        setToast({ kind: "info", text: `${copy.toastResetQuota} — ${row.email}` });
      }
      await loadUsersAndSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRevokeApiKey = async (key: AdminApiKeyItem) => {
    setBusyApiKeyId(key.id);
    setError(null);
    try {
      await adminRevokeApiKey(key.id);
      setToast({ kind: "info", text: `${copy.toastApiKeyRevoked}: ${key.keyPrefix}` });
      await loadUsersAndSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setBusyApiKeyId(null);
    }
  };

  const handleRevokeShare = async (share: AdminShareItem) => {
    setBusyShareId(share.id);
    setError(null);
    try {
      await adminRevokeShare(share.id);
      setToast({
        kind: "info",
        text: `${copy.toastShareRevoked}: ${share.label ?? shortenId(share.jobId)}`,
      });
      await loadUsersAndSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setBusyShareId(null);
    }
  };

  const handleOrderMutation = async (
    order: AdminBillingOrderItem,
    action: "approve" | "fail",
  ) => {
    setBusyOrderId(order.id);
    setError(null);
    try {
      if (action === "approve") {
        await adminApproveBillingOrder(order.id);
        setToast({ kind: "info", text: `${copy.toastOrderApproved}: ${order.paymentCode}` });
      } else {
        await adminFailBillingOrder(order.id);
        setToast({ kind: "amber", text: `${copy.toastOrderFailed}: ${order.paymentCode}` });
      }
      await loadBilling();
      if (canStats) {
        void getAdminStats().then(setStats).catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errLoadTab);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleExportAuditCsv = () => {
    const header = ["id", "createdAt", "actor", "action", "targetType", "targetId", "ipAddress", "metadataJson"];
    const lines = [
      header.map(escapeCsvCell).join(","),
      ...auditLogs.map((log) =>
        [
          String(log.id),
          log.createdAt,
          log.actorEmail ?? log.actorUserId ?? copy.systemActor,
          log.action,
          log.targetType ?? "",
          log.targetId ?? "",
          log.ipAddress ?? "",
          log.metadataJson ?? "",
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `tsptw-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setToast({ kind: "info", text: copy.toastExportedCsv });
  };

  const kpis = [
    { label: copy.kpiTotalUsers, value: stats ? stats.totalUsers.toLocaleString() : "—" },
    { label: copy.kpiActiveUsers, value: stats ? stats.activeUsers.toLocaleString() : "—" },
    { label: copy.kpiTotalJobs, value: stats ? stats.totalJobs.toLocaleString() : "—" },
    { label: copy.kpiSolvesMonth, value: stats ? stats.solvesThisMonth.toLocaleString() : "—" },
    {
      label: copy.kpiCpuSeconds,
      value: stats ? `${stats.cpuSecondsThisMonth.toFixed(1)}s` : "—",
    },
    { label: copy.kpiActiveKeys, value: stats ? stats.activeApiKeys.toLocaleString() : "—" },
  ];

  const planEntries = stats ? Object.entries(stats.usersByPlan) : [];

  return (
    <PageShell>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <>
            <StatusBadge tone={role === "admin" ? "accent" : "info"}>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{role === "admin" ? copy.roleAdmin : copy.roleOperator}</span>
            </StatusBadge>
            <Button
              variant="secondary"
              disabled={activeLoading}
              onClick={handleGlobalRefresh}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${activeLoading ? "animate-spin" : ""}`} />
              <span>{copy.refresh}</span>
            </Button>
          </>
        }
      />

      <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
        <UnderlineTabs
          items={visibleTabs}
          activeId={activeTab}
          onSelect={(tab) => {
            setError(null);
            setActiveTab(tab);
          }}
          ariaLabel={copy.title}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={copy.close}
            className="shrink-0 cursor-pointer rounded p-0.5 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: OVERVIEW & HEALTH */}
      {activeTab === "overview" && (
        <div
          role="tabpanel"
          id="admin-panel-overview"
          aria-labelledby="admin-tab-overview"
          className="space-y-4"
        >
          {canStats && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {kpis.map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)]"
                  >
                    <div className="text-xs text-[var(--text-secondary)]">{kpi.label}</div>
                    <div className="font-mono-tabular mt-1.5 text-lg font-semibold text-[var(--text-primary)]">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              {planEntries.length > 0 && (
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5 shadow-[var(--shadow-xs)]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {copy.planBreakdownTitle}:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {planEntries.map(([planId, count]) => (
                        <StatusBadge
                          key={planId}
                          tone={planId === "pro" || planId === "enterprise" ? "accent" : "neutral"}
                        >
                          <span className="uppercase">{planId}</span>
                          <span className="font-mono-tabular font-semibold">
                            {count.toLocaleString()}
                          </span>
                        </StatusBadge>
                      ))}
                    </div>
                  </div>
                </section>
              )}
            </>
          )}

          {canHealth && (
            <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {copy.healthTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {copy.healthSubtitle}
                  </p>
                </div>
                {health && (
                  <StatusBadge tone={health.status === "ok" ? "success" : "warning"}>
                    {health.status === "ok" ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {health.status === "ok" ? copy.statusHealthy : copy.statusDegraded}
                    </span>
                  </StatusBadge>
                )}
              </div>

              {overviewLoading && !health ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                  <span>{copy.loading}</span>
                </div>
              ) : health ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <HealthCard
                    icon={Cpu}
                    label={copy.diagCppSolver}
                    badge={
                      <StatusBadge tone={health.solverBinaryAvailable ? "success" : "danger"}>
                        {health.solverBinaryAvailable ? copy.available : copy.missing}
                      </StatusBadge>
                    }
                    detail={health.solverBinPath}
                  />
                  <HealthCard
                    icon={Server}
                    label={copy.diagPythonOrtools}
                    badge={
                      <StatusBadge
                        tone={
                          health.pythonAvailable && health.ortoolsScriptAvailable
                            ? "success"
                            : "warning"
                        }
                      >
                        {health.pythonAvailable && health.ortoolsScriptAvailable
                          ? copy.available
                          : copy.missing}
                      </StatusBadge>
                    }
                    detail={`${copy.diagPythonLabel}: ${health.pythonAvailable ? copy.available : copy.missing}`}
                    subDetail={`${copy.diagScriptLabel}: ${health.ortoolsScriptAvailable ? copy.available : copy.missing}`}
                  />
                  <HealthCard
                    icon={Globe}
                    label={copy.diagOsrm}
                    badge={<StatusBadge tone="info">HTTP</StatusBadge>}
                    detail={health.osrmBaseUrl}
                  />
                  <HealthCard
                    icon={Database}
                    label={copy.diagSqlite}
                    badge={<StatusBadge tone="neutral">SQLite</StatusBadge>}
                    detail={formatBytes(health.sqliteSizeBytes)}
                  />
                  <HealthCard
                    icon={HardDrive}
                    label={copy.diagMemory}
                    badge={<StatusBadge tone="neutral">Node.js</StatusBadge>}
                    detail={`RSS ${formatBytes(health.memoryRssBytes)}`}
                    subDetail={`Heap ${formatBytes(health.memoryHeapUsedBytes)}`}
                  />
                  <HealthCard
                    icon={Activity}
                    label={copy.diagCpuUptime}
                    badge={<StatusBadge tone="neutral">{`${health.cpuCount} ${copy.cores}`}</StatusBadge>}
                    detail={formatUptime(health.uptimeSec)}
                  />
                  <HealthCard
                    icon={ShieldAlert}
                    label={copy.diagConcurrency}
                    badge={
                      <StatusBadge tone={health.acceptingNewJobs ? "success" : "warning"}>
                        {health.acceptingNewJobs ? copy.accepting : copy.draining}
                      </StatusBadge>
                    }
                    detail={`${health.activeJobs} ${copy.active} · ${health.queuedJobs} ${copy.queued}`}
                  />
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                      <Shield className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                      <span>{copy.diagFlags}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-secondary-on-subtle)]">
                        {copy.flagGuestSolve}
                      </span>
                      <StatusBadge tone={health.allowGuestSolve ? "success" : "neutral"}>
                        {health.allowGuestSolve ? copy.enabled : copy.disabled}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-secondary-on-subtle)]">
                        {copy.flagSelfServeSwitch}
                      </span>
                      <StatusBadge tone={health.allowSelfServePlanSwitch ? "success" : "neutral"}>
                        {health.allowSelfServePlanSwitch ? copy.enabled : copy.disabled}
                      </StatusBadge>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
          )}
        </div>
      )}

      {/* TAB 2: LIVE SOLVERS & QUEUE */}
      {activeTab === "runtime" && canRuntimeRead && (
        <div
          role="tabpanel"
          id="admin-panel-runtime"
          aria-labelledby="admin-tab-runtime"
          className="space-y-4"
        >
          {/* Runtime Controls Bar */}
          <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {copy.runtimeControlsTitle}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {copy.runtimeControlsDesc}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {runtime && (
                  <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                    {copy.lastUpdated}: {formatTimestamp(runtime.serverTime, language)}
                  </span>
                )}
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                  <ToggleSwitch
                    checked={runtimeAutoRefresh}
                    onChange={setRuntimeAutoRefresh}
                    ariaLabel={copy.autoRefresh}
                  />
                  <span>{copy.autoRefresh}</span>
                </label>
              </div>
            </div>

            {canRuntimeManage ? (
              <form
                onSubmit={handleSaveRuntimeConfig}
                className="grid grid-cols-1 items-end gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 md:grid-cols-[180px_180px_minmax(0,1fr)_auto]"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-max-concurrent"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {copy.maxConcurrent} (1–16)
                  </label>
                  <input
                    id="admin-max-concurrent"
                    type="number"
                    min={1}
                    max={16}
                    step={1}
                    value={runtimeDraftMaxConcurrent}
                    onChange={(e) => {
                      setRuntimeDraftMaxConcurrent(e.target.value);
                      setRuntimeDirty(true);
                    }}
                    className="font-mono-tabular h-8 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-max-queue"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {copy.maxQueueDepth} (1–64)
                  </label>
                  <input
                    id="admin-max-queue"
                    type="number"
                    min={1}
                    max={64}
                    step={1}
                    value={runtimeDraftMaxQueue}
                    onChange={(e) => {
                      setRuntimeDraftMaxQueue(e.target.value);
                      setRuntimeDirty(true);
                    }}
                    className="font-mono-tabular h-8 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      {copy.acceptingToggleLabel}
                    </div>
                    <div className="truncate text-xs text-[var(--text-secondary)]">
                      {copy.maintenanceHint}
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={runtimeDraftAccepting}
                    onChange={(next) => {
                      setRuntimeDraftAccepting(next);
                      setRuntimeDirty(true);
                    }}
                    ariaLabel={copy.acceptingToggleLabel}
                  />
                </div>

                <div className="flex items-center gap-2">
                  {runtimeDirty && (
                    <StatusBadge tone="warning">{copy.unsavedChanges}</StatusBadge>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={runtimeSaving || !runtimeDirty}
                  >
                    {runtimeSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{copy.saveConfig}</span>
                  </Button>
                </div>
              </form>
            ) : (
              runtime && (
                <div className="flex flex-wrap items-center gap-3">
                  <StatusBadge tone="neutral">
                    {copy.maxConcurrent}: {runtime.maxConcurrentJobs}
                  </StatusBadge>
                  <StatusBadge tone="neutral">
                    {copy.maxQueueDepth}: {runtime.maxQueueDepth}
                  </StatusBadge>
                  <StatusBadge tone={runtime.acceptingNewJobs ? "success" : "warning"}>
                    {runtime.acceptingNewJobs ? copy.accepting : copy.draining}
                  </StatusBadge>
                </div>
              )
            )}
          </section>

          {/* Running Solvers Table */}
          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {copy.runningSolversTitle}
                  </h2>
                  <StatusBadge tone={runtime && runtime.activeCount > 0 ? "info" : "neutral"}>
                    <span className="font-mono-tabular">
                      {runtime ? `${runtime.activeCount} / ${runtime.maxConcurrentJobs}` : "—"}
                    </span>
                  </StatusBadge>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {copy.runningSolversDesc}
                </p>
              </div>
              {runtime && (
                <StatusBadge tone={runtime.acceptingNewJobs ? "success" : "warning"}>
                  {runtime.acceptingNewJobs ? copy.accepting : copy.draining}
                </StatusBadge>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">{copy.colJobId}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colUser}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colInstance}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colEngine}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colPid}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colProgress}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colBestCost}</th>
                    {canJobsManage && (
                      <th className="px-3.5 py-2.5 text-right font-medium">{copy.colActions}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-row)]">
                  {runtimeLoading && !runtime ? (
                    <tr>
                      <td
                        colSpan={canJobsManage ? 8 : 7}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                          {copy.loading}
                        </span>
                      </td>
                    </tr>
                  ) : !runtime || runtime.activeJobs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canJobsManage ? 8 : 7}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        {copy.noRunningJobs}
                      </td>
                    </tr>
                  ) : (
                    runtime.activeJobs.map((job) => {
                      const pct = Math.min(
                        100,
                        Math.round((job.elapsedMs / Math.max(1, job.timeLimitSec * 1000)) * 100),
                      );
                      const busy = busyJobId === job.jobId;
                      const confirmingKill = confirmKillJobId === job.jobId;
                      return (
                        <tr key={job.jobId} className="hover:bg-[var(--bg-hover)]">
                          <td className="px-3.5 py-2.5">
                            <span
                              className="font-mono-tabular font-medium text-[var(--text-primary)]"
                              title={job.jobId}
                            >
                              {shortenId(job.jobId, 12)}
                            </span>
                            {job.cancelRequested && (
                              <div className="mt-1">
                                <StatusBadge tone="warning">{copy.canceling}</StatusBadge>
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                            {job.userEmail ?? copy.guestLabel}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="max-w-[200px] truncate font-medium text-[var(--text-primary)]" title={job.instanceLabel}>
                              {job.instanceLabel}
                            </div>
                            <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                              N = {job.n}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <StatusBadge tone="neutral">
                              {formatSolverLabel(job.solver)}
                            </StatusBadge>
                          </td>
                          <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {job.pid ?? "—"}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="font-mono-tabular text-[var(--text-primary)]">
                              {formatElapsed(job.elapsedMs)} / {job.timeLimitSec.toFixed(1)}s
                            </div>
                            <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                                {job.latestBestCost !== null
                                  ? job.latestBestCost.toFixed(2)
                                  : "—"}
                              </span>
                              {job.feasible === true && (
                                <StatusBadge tone="success">{copy.feasible}</StatusBadge>
                              )}
                              {job.feasible === false && (
                                <StatusBadge tone="danger">{copy.infeasible}</StatusBadge>
                              )}
                            </div>
                            <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                              {job.latestIter !== null
                                ? `${job.latestIter.toLocaleString()} iters`
                                : copy.pending}
                            </div>
                          </td>
                          {canJobsManage && (
                            <td className="px-3.5 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy || job.cancelRequested}
                                  onClick={() => void handleCancelJob(job.jobId)}
                                >
                                  <Square className="h-3 w-3" />
                                  <span>{copy.cancel}</span>
                                </Button>
                                {confirmingKill ? (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="danger-outline"
                                      disabled={busy}
                                      onClick={() => void handleKillJob(job.jobId)}
                                    >
                                      <Skull className="h-3 w-3" />
                                      <span>{copy.confirmKill}</span>
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="tertiary"
                                      disabled={busy}
                                      onClick={() => setConfirmKillJobId(null)}
                                      aria-label={copy.close}
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="danger-outline"
                                    disabled={busy}
                                    onClick={() => setConfirmKillJobId(job.jobId)}
                                  >
                                    <Skull className="h-3 w-3" />
                                    <span>{copy.forceKill}</span>
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Queued Jobs Table */}
          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {copy.queuedJobsTitle}
                  </h2>
                  <StatusBadge tone={runtime && runtime.queuedCount > 0 ? "warning" : "neutral"}>
                    <span className="font-mono-tabular">
                      {runtime ? `${runtime.queuedCount} / ${runtime.maxQueueDepth}` : "—"}
                    </span>
                  </StatusBadge>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {copy.queuedJobsDesc}
                </p>
              </div>
              {canRuntimeManage && (
                <div className="flex items-center gap-2">
                  {confirmClearQueue ? (
                    <>
                      <Button
                        size="sm"
                        variant="danger-outline"
                        disabled={clearingQueue}
                        onClick={() => void handleClearQueue()}
                      >
                        {clearingQueue ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        <span>{copy.confirmClearQueue}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={clearingQueue}
                        onClick={() => setConfirmClearQueue(false)}
                      >
                        {copy.cancel}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="danger-outline"
                      disabled={!runtime || runtime.queuedCount === 0 || clearingQueue}
                      onClick={() => setConfirmClearQueue(true)}
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{copy.clearQueue}</span>
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">{copy.colPosition}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colJobId}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colUser}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colInstance}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colEngine}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colLimit}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colEnqueued}</th>
                    {canJobsManage && (
                      <th className="px-3.5 py-2.5 text-right font-medium">{copy.colActions}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-row)]">
                  {!runtime || runtime.queuedJobs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canJobsManage ? 8 : 7}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        {copy.noQueuedJobs}
                      </td>
                    </tr>
                  ) : (
                    runtime.queuedJobs.map((job) => {
                      const busy = busyJobId === job.jobId;
                      return (
                        <tr key={job.jobId} className="hover:bg-[var(--bg-hover)]">
                          <td className="font-mono-tabular px-3.5 py-2.5 font-semibold text-[var(--text-primary)]">
                            #{job.position}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className="font-mono-tabular text-[var(--text-primary)]"
                              title={job.jobId}
                            >
                              {shortenId(job.jobId, 12)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                            {job.userEmail ?? copy.guestLabel}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="max-w-[200px] truncate font-medium text-[var(--text-primary)]" title={job.instanceLabel}>
                              {job.instanceLabel}
                            </div>
                            <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                              N = {job.n}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <StatusBadge tone="neutral">
                              {formatSolverLabel(job.solver)}
                            </StatusBadge>
                          </td>
                          <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-primary)]">
                            {job.timeLimitSec.toFixed(1)}s
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {formatTimestamp(job.enqueuedAt, language)}
                          </td>
                          {canJobsManage && (
                            <td className="px-3.5 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy || job.position === 1}
                                  onClick={() => void handlePromoteJob(job.jobId)}
                                >
                                  <ArrowUp className="h-3 w-3" />
                                  <span>{copy.promote}</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger-outline"
                                  disabled={busy}
                                  onClick={() => void handleCancelJob(job.jobId)}
                                >
                                  <Square className="h-3 w-3" />
                                  <span>{copy.cancel}</span>
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: USERS & SECURITY */}
      {activeTab === "users" && (canUsersRead || canSecurityManage || canSharesManage) && (
        <div
          role="tabpanel"
          id="admin-panel-users"
          aria-labelledby="admin-tab-users"
          className="space-y-4"
        >
          {canUsersRead && (
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {copy.usersTitle} ({usersTotal.toLocaleString()})
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{copy.usersDesc}</p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setAppliedUserSearch(userSearch);
                    void loadUsersAndSecurity(userSearch);
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder={copy.searchUsersPlaceholder}
                      aria-label={copy.searchUsersPlaceholder}
                      className="h-8 w-60 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={usersLoading}>
                    {copy.search}
                  </Button>
                </form>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="w-9 px-2 py-2.5" aria-label={copy.colActions} />
                      <th className="px-3.5 py-2.5 font-medium">{copy.colUser}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colPlan}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colStatus}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colRole}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colSecurity}</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">{copy.colSolvesMo}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colLastLogin}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {usersLoading && users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                            {copy.loadingUsers}
                          </span>
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          {copy.noUsersFound}
                        </td>
                      </tr>
                    ) : (
                      users.map((row) => {
                        const busy = updatingUserId === row.id;
                        const expanded = expandedUserId === row.id;
                        const locked = isUserLocked(row.lockedUntil);
                        return (
                          <React.Fragment key={row.id}>
                            <tr className="hover:bg-[var(--bg-hover)]">
                              <td className="px-2 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => setExpandedUserId(expanded ? null : row.id)}
                                  aria-expanded={expanded}
                                  aria-label={`${copy.quickActionsTitle}: ${row.email}`}
                                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                                >
                                  {expanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {row.displayName}
                                  </span>
                                  {row.emailVerifiedAt && (
                                    <StatusBadge tone="success">{copy.verified}</StatusBadge>
                                  )}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  {row.email}
                                </div>
                              </td>
                              <td className="px-3.5 py-2.5">
                                {canUsersManage ? (
                                  <select
                                    aria-label={`Plan for ${row.email}`}
                                    disabled={busy}
                                    value={row.planId}
                                    onChange={(e) =>
                                      void handleUpdateUser(row.id, {
                                        planId: e.target.value as PlanId,
                                      })
                                    }
                                    className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                                  >
                                    {PLAN_OPTIONS.map((p) => (
                                      <option key={p} value={p}>
                                        {p}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <StatusBadge tone="neutral">{row.planId}</StatusBadge>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5">
                                {canUsersManage ? (
                                  <select
                                    aria-label={`Status for ${row.email}`}
                                    disabled={busy}
                                    value={row.status}
                                    onChange={(e) =>
                                      void handleUpdateUser(row.id, {
                                        status: e.target.value as UserStatus,
                                      })
                                    }
                                    className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                                  >
                                    {STATUS_OPTIONS.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <StatusBadge tone={row.status === "active" ? "success" : "danger"}>
                                    {row.status}
                                  </StatusBadge>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5">
                                {canUsersManage ? (
                                  <select
                                    aria-label={`Role for ${row.email}`}
                                    disabled={busy}
                                    value={row.role}
                                    onChange={(e) =>
                                      void handleUpdateUser(row.id, {
                                        role: e.target.value as UserRole,
                                      })
                                    }
                                    className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                                  >
                                    {ROLE_OPTIONS.map((r) => (
                                      <option key={r} value={r}>
                                        {r}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <StatusBadge tone={row.role === "admin" ? "accent" : "neutral"}>
                                    {row.role}
                                  </StatusBadge>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <StatusBadge tone={row.mfaEnabled ? "success" : "neutral"}>
                                    {row.mfaEnabled ? copy.mfaOn : copy.mfaOff}
                                  </StatusBadge>
                                  {locked && (
                                    <StatusBadge tone="danger">
                                      <Lock className="h-3 w-3" />
                                      <span>{copy.locked}</span>
                                    </StatusBadge>
                                  )}
                                </div>
                              </td>
                              <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[var(--text-primary)]">
                                {row.solvesThisMonth.toLocaleString()}
                              </td>
                              <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                                {formatTimestamp(row.lastLoginAt, language)}
                              </td>
                            </tr>
                            {expanded && (
                              <tr className="bg-[var(--bg-subtle)]">
                                <td colSpan={8} className="px-5 py-3.5">
                                  <div className="flex flex-wrap items-center justify-between gap-4">
                                    <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary-on-subtle)]">
                                      <span>
                                        {copy.userId}:{" "}
                                        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                                          {row.id}
                                        </span>
                                      </span>
                                      <span>
                                        {copy.createdAt}:{" "}
                                        <span className="font-mono-tabular text-[var(--text-primary)]">
                                          {formatTimestamp(row.createdAt, language)}
                                        </span>
                                      </span>
                                      {locked && (
                                        <span className="text-[var(--danger-soft-text)]">
                                          {copy.lockedUntil}:{" "}
                                          <span className="font-mono-tabular font-medium">
                                            {formatTimestamp(row.lockedUntil, language)}
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                    {canUsersManage && (
                                      <div className="flex flex-wrap items-center gap-2">
                                        <Button
                                          size="sm"
                                          variant="secondary"
                                          disabled={busy}
                                          onClick={() =>
                                            void handleUserQuickAction(row, "revokeSessions")
                                          }
                                        >
                                          <LogOut className="h-3.5 w-3.5" />
                                          <span>{copy.revokeSessions}</span>
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant={locked ? "primary" : "secondary"}
                                          disabled={busy}
                                          onClick={() => void handleUserQuickAction(row, "unlock")}
                                        >
                                          <LockOpen className="h-3.5 w-3.5" />
                                          <span>{copy.unlockAccount}</span>
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="danger-outline"
                                          disabled={busy || !row.mfaEnabled}
                                          onClick={() =>
                                            void handleUserQuickAction(row, "resetMfa")
                                          }
                                        >
                                          <ShieldOff className="h-3.5 w-3.5" />
                                          <span>{copy.resetMfa}</span>
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="secondary"
                                          disabled={busy}
                                          onClick={() =>
                                            void handleUserQuickAction(row, "resetQuota")
                                          }
                                        >
                                          <RotateCcw className="h-3.5 w-3.5" />
                                          <span>{copy.resetQuota}</span>
                                        </Button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {canSecurityManage && (
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <div>
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[var(--text-secondary)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {copy.apiKeysTitle} ({apiKeysTotal.toLocaleString()})
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{copy.apiKeysDesc}</p>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">{copy.colKeyName}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colOwner}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colScopes}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colLastUsed}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colExpires}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colStatus}</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">{copy.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {apiKeys.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          {copy.noApiKeys}
                        </td>
                      </tr>
                    ) : (
                      apiKeys.map((key) => {
                        const revoked = Boolean(key.revokedAt);
                        const expired = isExpired(key.expiresAt);
                        return (
                          <tr key={key.id} className="hover:bg-[var(--bg-hover)]">
                            <td className="px-3.5 py-2.5">
                              <div className="font-medium text-[var(--text-primary)]">
                                {key.name}
                              </div>
                              <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                                {key.keyPrefix}…
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                              {key.userEmail}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {key.scopes.map((scope) => (
                                  <StatusBadge key={scope} tone="neutral">
                                    <span className="font-mono-tabular">{scope}</span>
                                  </StatusBadge>
                                ))}
                              </div>
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(key.lastUsedAt, language)}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(key.expiresAt, language)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <StatusBadge
                                tone={revoked ? "danger" : expired ? "warning" : "success"}
                              >
                                {revoked ? copy.revoked : expired ? copy.expired : copy.active}
                              </StatusBadge>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Button
                                size="sm"
                                variant="danger-outline"
                                disabled={revoked || busyApiKeyId === key.id}
                                onClick={() => void handleRevokeApiKey(key)}
                              >
                                {busyApiKeyId === key.id && (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                                <span>{copy.revoke}</span>
                              </Button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {canSharesManage && (
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <div>
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[var(--text-secondary)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {copy.sharesTitle} ({sharesTotal.toLocaleString()})
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{copy.sharesDesc}</p>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">{copy.colShareLabel}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colOwner}</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">{copy.colViews}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colExpires}</th>
                      <th className="px-3.5 py-2.5 font-medium">{copy.colStatus}</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">{copy.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {shares.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          {copy.noShares}
                        </td>
                      </tr>
                    ) : (
                      shares.map((share) => {
                        const revoked = Boolean(share.revokedAt);
                        const expired = isExpired(share.expiresAt);
                        return (
                          <tr key={share.id} className="hover:bg-[var(--bg-hover)]">
                            <td className="px-3.5 py-2.5">
                              <div className="font-medium text-[var(--text-primary)]">
                                {share.label ?? "—"}
                              </div>
                              <div
                                className="font-mono-tabular text-xs text-[var(--text-secondary)]"
                                title={share.jobId}
                              >
                                {shortenId(share.jobId, 14)}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                              {share.userEmail}
                            </td>
                            <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[var(--text-primary)]">
                              {share.viewCount.toLocaleString()}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(share.expiresAt, language)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <StatusBadge
                                tone={revoked ? "danger" : expired ? "warning" : "success"}
                              >
                                {revoked ? copy.revoked : expired ? copy.expired : copy.active}
                              </StatusBadge>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Button
                                size="sm"
                                variant="danger-outline"
                                disabled={revoked || busyShareId === share.id}
                                onClick={() => void handleRevokeShare(share)}
                              >
                                {busyShareId === share.id && (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                                <span>{copy.revoke}</span>
                              </Button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: BILLING ORDERS */}
      {activeTab === "billing" && canBillingManage && (
        <div
          role="tabpanel"
          id="admin-panel-billing"
          aria-labelledby="admin-tab-billing"
          className="space-y-4"
        >
          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {copy.billingTitle} ({ordersTotal.toLocaleString()})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{copy.billingDesc}</p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAppliedBillingSearch(billingSearch);
                  void loadBilling(billingStatusFilter, billingSearch);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
                  <input
                    type="text"
                    value={billingSearch}
                    onChange={(e) => setBillingSearch(e.target.value)}
                    placeholder={copy.searchOrdersPlaceholder}
                    aria-label={copy.searchOrdersPlaceholder}
                    className="h-8 w-56 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={billingLoading}>
                  {copy.search}
                </Button>
              </form>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {BILLING_FILTER_OPTIONS.map((statusOption) => {
                const active = billingStatusFilter === statusOption;
                return (
                  <button
                    key={statusOption}
                    type="button"
                    onClick={() => {
                      setBillingStatusFilter(statusOption);
                      void loadBilling(statusOption, appliedBillingSearch);
                    }}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                      active
                        ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {getBillingFilterLabel(statusOption, copy)}
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">{copy.colDate}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colUser}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colPlan}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colCycle}</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">{copy.colAmount}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colPaymentCode}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colProvider}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colStatus}</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">{copy.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-row)]">
                  {billingLoading && orders.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                          {copy.loading}
                        </span>
                      </td>
                    </tr>
                  ) : orders.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        {copy.noOrders}
                      </td>
                    </tr>
                  ) : (
                    orders.map((order) => {
                      const busy = busyOrderId === order.id;
                      return (
                        <tr key={order.id} className="hover:bg-[var(--bg-hover)]">
                          <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {formatTimestamp(order.createdAt, language)}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="font-medium text-[var(--text-primary)]">
                              {order.userDisplayName}
                            </div>
                            <div className="text-xs text-[var(--text-secondary)]">
                              {order.userEmail}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <StatusBadge tone="accent">
                              <span className="uppercase">{order.planId}</span>
                            </StatusBadge>
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {order.billingCycle === "annual"
                              ? copy.cycleAnnual
                              : copy.cycleMonthly}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-right font-medium text-[var(--text-primary)]">
                            {formatVnd(order.amountVnd, order.currency)}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-primary)]">
                            {order.paymentCode}
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {order.provider}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <StatusBadge tone={getOrderStatusTone(order.status)}>
                              {getOrderStatusLabel(order.status, copy)}
                            </StatusBadge>
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            {order.status === "pending" ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={busy}
                                  onClick={() => void handleOrderMutation(order, "approve")}
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>{copy.approveOrder}</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger-outline"
                                  disabled={busy}
                                  onClick={() => void handleOrderMutation(order, "fail")}
                                >
                                  <XCircle className="h-3 w-3" />
                                  <span>{copy.failOrder}</span>
                                </Button>
                              </div>
                            ) : (
                              <span className="text-[var(--text-tertiary)]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: AUDIT LOGS */}
      {activeTab === "audit" && canAuditRead && (
        <div
          role="tabpanel"
          id="admin-panel-audit"
          aria-labelledby="admin-tab-audit"
          className="space-y-4"
        >
          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {copy.auditTitle} ({auditTotal.toLocaleString()})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{copy.auditDesc}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setAppliedAuditFilter(auditActionFilter);
                    void loadAuditLogs(auditActionFilter);
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
                    <input
                      type="text"
                      value={auditActionFilter}
                      onChange={(e) => setAuditActionFilter(e.target.value)}
                      placeholder={copy.filterActionPlaceholder}
                      aria-label={copy.filterActionPlaceholder}
                      className="h-8 w-64 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={auditLoading}>
                    {copy.applyFilter}
                  </Button>
                </form>
                <Button
                  variant="secondary"
                  disabled={auditLogs.length === 0}
                  onClick={handleExportAuditCsv}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{copy.exportCsv}</span>
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">{copy.colTime}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colActor}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colAction}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colTarget}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colIp}</th>
                    <th className="px-3.5 py-2.5 font-medium">{copy.colMetadata}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-row)]">
                  {auditLoading && auditLogs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                          {copy.loading}
                        </span>
                      </td>
                    </tr>
                  ) : auditLogs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        {copy.noAuditLogs}
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => {
                      const hasMeta = Boolean(log.metadataJson && log.metadataJson.trim().length > 0);
                      const isExpanded = expandedLogId === log.id;
                      return (
                        <React.Fragment key={log.id}>
                          <tr className="hover:bg-[var(--bg-hover)]">
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(log.createdAt, language)}
                            </td>
                            <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                              {log.actorEmail ?? log.actorUserId ?? copy.systemActor}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <StatusBadge tone="neutral">
                                <span className="font-mono-tabular">{log.action}</span>
                              </StatusBadge>
                            </td>
                            <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {log.targetType
                                ? `${log.targetType}:${log.targetId ? shortenId(log.targetId, 12) : ""}`
                                : "—"}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {log.ipAddress ?? "—"}
                            </td>
                            <td className="px-3.5 py-2.5">
                              {hasMeta ? (
                                <div className="flex items-center gap-2">
                                  <span className="font-mono-tabular max-w-[200px] truncate text-[var(--text-secondary)]">
                                    {formatMetadataPreview(log.metadataJson)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedLogId(isExpanded ? null : log.id)
                                    }
                                    className="shrink-0 cursor-pointer text-xs font-medium text-[var(--accent-soft-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                                  >
                                    {isExpanded ? copy.hideMetadata : copy.showMetadata}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[var(--text-tertiary)]">—</span>
                              )}
                            </td>
                          </tr>
                          {isExpanded && hasMeta && (
                            <tr className="bg-[var(--bg-subtle)]">
                              <td colSpan={6} className="px-4 py-3">
                                <pre className="font-mono-tabular overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--code-bg)] p-3 text-xs text-[var(--code-text)]">
                                  {formatMetadataPretty(log.metadataJson)}
                                </pre>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </PageShell>
  );
}
