"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  CreditCard,
  Database,
  Download,
  FileText,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  LogOut,
  Mail,
  MoreHorizontal,
  RefreshCw,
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
import { Tooltip } from "@/components/ui/Tooltip";
import { UnderlineTabs, type UnderlineTabItem } from "@/components/ui/UnderlineTabs";
import {
  adminApproveBillingOrder,
  adminCancelJob,
  adminClearQueue,
  adminFailBillingOrder,
  adminKillJob,
  adminPromoteJob,
  adminResetUserMfa,
  adminRevokeApiKey,
  adminRevokeShare,
  adminRevokeUserSessions,
  adminSendPasswordReset,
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
import { useWorkbenchStore } from "../../store/workbench-store";

type AdminTabId = "overview" | "runtime" | "users" | "billing" | "audit";
type BillingFilterStatus = "all" | BillingOrderStatus;
type BadgeTone = "success" | "warning" | "danger" | "info" | "neutral" | "charcoal";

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
  success:
    "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)] border border-[var(--border-subtle)]",
  warning:
    "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)] border border-[var(--border-subtle)]",
  danger:
    "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)] border border-[var(--border-accent)]",
  info:
    "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)] border border-[var(--border-subtle)]",
  neutral:
    "bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)] border border-[var(--border-subtle)]",
  charcoal:
    "bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-strong)]",
};

interface PendingConfirmState {
  title: string;
  description: string;
  impactNote?: string;
  confirmLabel: string;
  destructive?: boolean;
  requireReasonMinLength?: number;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  onConfirm: (reason: string) => Promise<void>;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTimeOnly(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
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

function shortenId(id: string, len = 8): string {
  if (id.length <= len) return id;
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

function getOrderStatusLabel(status: BillingOrderStatus): string {
  switch (status) {
    case "paid":
      return "Đã thanh toán";
    case "pending":
      return "Chờ thanh toán";
    case "failed":
      return "Thất bại";
    case "expired":
      return "Hết hạn";
  }
}

function HealthLineCard({
  icon: Icon,
  label,
  statusText,
  statusTone = "neutral",
  tooltipContent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  statusText: string;
  statusTone?: "ok" | "warn" | "bad" | "neutral";
  tooltipContent?: string;
}) {
  const dotClass =
    statusTone === "ok"
      ? "bg-[var(--success)]"
      : statusTone === "warn"
        ? "bg-[var(--warning)]"
        : statusTone === "bad"
          ? "bg-[var(--danger)]"
          : "bg-[var(--text-tertiary)]";

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-secondary-on-subtle)]">
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          <span className="truncate">{label}</span>
        </span>
        {tooltipContent && (
          <Tooltip content={tooltipContent} placement="top">
            <button
              type="button"
              aria-label={`Chi tiết ${label}`}
              className="inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        <span className="font-mono-tabular truncate" title={statusText}>
          {statusText}
        </span>
      </div>
    </div>
  );
}

function JobIdCell({
  jobId,
  copiedId,
  onCopy,
}: {
  jobId: string;
  copiedId: string | null;
  onCopy: (id: string) => void;
}) {
  const shortId = jobId.slice(0, 8);
  const isCopied = copiedId === jobId;
  return (
    <div className="inline-flex items-center gap-1.5">
      <Tooltip content={jobId} placement="top">
        <span className="font-mono-tabular cursor-default font-medium text-[var(--text-primary)]">
          {shortId}
        </span>
      </Tooltip>
      <Tooltip content={isCopied ? "Đã sao chép" : "Sao chép Job ID"} placement="top">
        <button
          type="button"
          aria-label={`Sao chép Job ID ${jobId}`}
          onClick={() => onCopy(jobId)}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
        >
          {isCopied ? (
            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </Tooltip>
    </div>
  );
}

function ConfirmActionModal({
  state,
  submitting,
  onCancel,
  onSubmit,
}: {
  state: PendingConfirmState | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setReason("");
    if (state?.requireReasonMinLength) {
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, submitting, onCancel]);

  if (!state) return null;

  const minLen = state.requireReasonMinLength ?? 0;
  const trimmedLen = reason.trim().length;
  const reasonValid = minLen === 0 || trimmedLen >= minLen;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-title"
      onClick={() => {
        if (!submitting) onCancel();
      }}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h3
            id="admin-confirm-title"
            className="text-sm font-semibold text-[var(--text-primary)]"
          >
            {state.title}
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Đóng"
            className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs leading-relaxed text-[var(--text-secondary-on-subtle)]">
          <p>{state.description}</p>
          {state.impactNote && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
              {state.impactNote}
            </div>
          )}
        </div>

        {minLen > 0 && (
          <div className="space-y-1.5">
            <label
              htmlFor="admin-confirm-reason"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              {state.reasonLabel ?? "Lý do thực hiện"} *
            </label>
            <textarea
              ref={inputRef}
              id="admin-confirm-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={state.reasonPlaceholder ?? `Nhập ít nhất ${minLen} ký tự...`}
              className="w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
            />
            <div className="flex items-center justify-between text-xs">
              <span
                className={
                  reasonValid ? "text-[var(--success-soft-text)]" : "text-[var(--text-secondary)]"
                }
              >
                {reasonValid
                  ? "Lý do hợp lệ"
                  : `Tối thiểu ${minLen} ký tự (hiện có ${trimmedLen})`}
              </span>
              <span className="font-mono-tabular text-[var(--text-secondary)]">
                {trimmedLen}/300
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" disabled={submitting} onClick={onCancel}>
            Hủy
          </Button>
          <Button
            variant={state.destructive ? "danger-outline" : "primary"}
            disabled={submitting || !reasonValid}
            onClick={() => onSubmit(reason.trim())}
            className={
              state.destructive
                ? "border-[var(--danger)] bg-[var(--danger)] text-white hover:opacity-90"
                : ""
            }
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{state.confirmLabel}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

interface OpenUserMenuState {
  userId: string;
  top: number;
  left: number;
}

export function AdminDashboardView() {
  const authUser = useAuthStore((s) => s.user);
  const setToast = useWorkbenchStore((s) => s.setToast);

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
        label: "Overview & Health",
        icon: Activity,
        domId: "admin-tab-overview",
        panelId: "admin-panel-overview",
        dataTestId: "admin-tab-overview",
      });
    }
    if (canRuntimeRead) {
      items.push({
        id: "runtime",
        label: "Live Solvers & Queue",
        icon: Cpu,
        domId: "admin-tab-runtime",
        panelId: "admin-panel-runtime",
        dataTestId: "admin-tab-runtime",
      });
    }
    if (canUsersRead || canSecurityManage || canSharesManage) {
      items.push({
        id: "users",
        label: "Users & Security",
        icon: Users,
        domId: "admin-tab-users",
        panelId: "admin-panel-users",
        dataTestId: "admin-tab-users",
      });
    }
    if (canBillingManage) {
      items.push({
        id: "billing",
        label: "Billing Orders",
        icon: CreditCard,
        domId: "admin-tab-billing",
        panelId: "admin-panel-billing",
        dataTestId: "admin-tab-billing",
      });
    }
    if (canAuditRead) {
      items.push({
        id: "audit",
        label: "Audit Logs",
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
  ]);

  const [activeTab, setActiveTab] = useState<AdminTabId>("overview");
  const [error, setError] = useState<string | null>(null);
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [health, setHealth] = useState<AdminSystemHealthResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [runtime, setRuntime] = useState<AdminRuntimeStateResponse | null>(null);
  const [runtimeLoading, setRuntimeLoading] = useState(false);
  const [runtimeAutoRefresh, setRuntimeAutoRefresh] = useState(true);
  const [runtimeDraftMaxConcurrent, setRuntimeDraftMaxConcurrent] = useState("2");
  const [runtimeDraftMaxQueue, setRuntimeDraftMaxQueue] = useState("16");
  const [runtimeDraftAccepting, setRuntimeDraftAccepting] = useState(true);
  const [runtimeSavedAt, setRuntimeSavedAt] = useState<string | null>(null);
  const [runtimeSaving, setRuntimeSaving] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [clearingQueue, setClearingQueue] = useState(false);

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState("");
  const [appliedUserSearch, setAppliedUserSearch] = useState("");
  const [usersLoading, setUsersLoading] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [openUserMenu, setOpenUserMenu] = useState<OpenUserMenuState | null>(null);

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

  const runtimeDirty = useMemo(() => {
    if (!runtime) return false;
    return (
      runtimeDraftMaxConcurrent !== String(runtime.maxConcurrentJobs) ||
      runtimeDraftMaxQueue !== String(runtime.maxQueueDepth) ||
      runtimeDraftAccepting !== runtime.acceptingNewJobs
    );
  }, [runtime, runtimeDraftMaxConcurrent, runtimeDraftMaxQueue, runtimeDraftAccepting]);

  const runtimeDirtyRef = useRef(false);
  useEffect(() => {
    runtimeDirtyRef.current = runtimeDirty;
  }, [runtimeDirty]);

  useEffect(() => {
    if (!openUserMenu) return;
    const close = () => setOpenUserMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [openUserMenu]);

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
      setError(err instanceof Error ? err.message : "Không thể tải dữ liệu.");
    } finally {
      setOverviewLoading(false);
    }
  }, [canStats, canHealth]);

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
          setError(err instanceof Error ? err.message : "Không thể tải dữ liệu runtime.");
        }
      } finally {
        if (!silent) setRuntimeLoading(false);
      }
    },
    [canRuntimeRead, syncRuntimeDraft],
  );

  const loadUsersAndSecurity = useCallback(
    async (searchQuery?: string) => {
      if (!canUsersRead && !canSecurityManage && !canSharesManage) return;
      setUsersLoading(true);
      setError(null);
      try {
        const q = (searchQuery ?? appliedUserSearch).trim() || undefined;
        const [usersRes, keysRes, sharesRes, statsRes] = await Promise.all([
          canUsersRead ? listAdminUsers({ limit: 50, search: q }) : Promise.resolve(null),
          canSecurityManage ? listAdminApiKeys({ limit: 50 }) : Promise.resolve(null),
          canSharesManage ? listAdminShares({ limit: 50 }) : Promise.resolve(null),
          canStats ? getAdminStats() : Promise.resolve(null),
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
        if (statsRes) {
          setStats(statsRes);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không thể tải danh sách người dùng.");
      } finally {
        setUsersLoading(false);
      }
    },
    [canUsersRead, canSecurityManage, canSharesManage, canStats, appliedUserSearch],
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
        setError(err instanceof Error ? err.message : "Không thể tải danh sách đơn hàng.");
      } finally {
        setBillingLoading(false);
      }
    },
    [canBillingManage, billingStatusFilter, appliedBillingSearch],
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
        setError(err instanceof Error ? err.message : "Không thể tải Audit Logs.");
      } finally {
        setAuditLoading(false);
      }
    },
    [canAuditRead, appliedAuditFilter],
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

  const handleCopyJobId = useCallback(
    (jobId: string) => {
      void navigator.clipboard
        ?.writeText(jobId)
        .then(() => {
          setCopiedJobId(jobId);
          setToast({ kind: "info", text: "Đã sao chép Job ID." });
          window.setTimeout(() => {
            setCopiedJobId((prev) => (prev === jobId ? null : prev));
          }, 1800);
        })
        .catch(() => {
          setToast({ kind: "amber", text: "Không thể sao chép vào clipboard." });
        });
    },
    [setToast],
  );

  const executeConfirmedAction = async (reason: string) => {
    if (!pendingConfirm) return;
    setConfirmSubmitting(true);
    try {
      await pendingConfirm.onConfirm(reason);
      setPendingConfirm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Thao tác thất bại.");
      setPendingConfirm(null);
    } finally {
      setConfirmSubmitting(false);
    }
  };

  if (visibleTabs.length === 0) {
    return (
      <PageShell>
        <PageHeader
          title="Admin Control Plane"
          description="Giám sát hệ thống, điều phối luồng solver, quản lý người dùng, đơn hàng và Audit Logs."
        />
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-xs)]">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)]">
            <Shield className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">Không có quyền truy cập</p>
          <p className="max-w-sm text-xs text-[var(--text-secondary)]">
            Bạn cần role Operator hoặc Admin để mở màn hình Admin Control Plane.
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
    if (!canRuntimeManage || !runtimeDirty) return;
    const maxConcurrent = Number(runtimeDraftMaxConcurrent);
    const maxQueue = Number(runtimeDraftMaxQueue);
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 16) {
      setError("Max Concurrent Jobs phải là số nguyên từ 1 đến 16.");
      return;
    }
    if (!Number.isInteger(maxQueue) || maxQueue < 1 || maxQueue > 64) {
      setError("Max Queue Depth phải là số nguyên từ 1 đến 64.");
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
      const merged = { ...refreshed, ...updatedLimits };
      setRuntime(merged);
      syncRuntimeDraft(merged);
      setRuntimeSavedAt(new Date().toISOString());
      setToast({ kind: "info", text: "Đã lưu cấu hình luồng solver." });
      if (canHealth) {
        void getAdminHealth().then(setHealth).catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu cấu hình runtime.");
    } finally {
      setRuntimeSaving(false);
    }
  };

  const requestCancelJob = (jobId: string) => {
    setPendingConfirm({
      title: `Hủy job ${jobId.slice(0, 8)}?`,
      description: `Hệ thống sẽ gửi tín hiệu dừng nhẹ (SIGTERM) tới job ${jobId}.`,
      impactNote: "Job sẽ dừng sau khi hoàn tất dọn dẹp tài nguyên và được ghi vào Audit Logs.",
      confirmLabel: "Xác nhận hủy job",
      onConfirm: async () => {
        setBusyJobId(jobId);
        try {
          await adminCancelJob(jobId);
          setToast({ kind: "info", text: `Đã gửi lệnh hủy job ${jobId.slice(0, 8)}.` });
          await loadRuntime(true);
        } finally {
          setBusyJobId(null);
        }
      },
    });
  };

  const requestKillJob = (jobId: string) => {
    setPendingConfirm({
      title: `Force Kill job ${jobId.slice(0, 8)}?`,
      description: `Tiến trình của job ${jobId} sẽ bị ngắt ngay lập tức bằng SIGKILL.`,
      impactNote: "Kết quả trung gian chưa lưu có thể bị mất. Hành động này được ghi vào Audit Logs.",
      confirmLabel: "Force Kill",
      destructive: true,
      requireReasonMinLength: 10,
      reasonLabel: "Lý do Force Kill",
      reasonPlaceholder: "Ví dụ: Tiến trình bị treo vượt thời gian giới hạn...",
      onConfirm: async (reason) => {
        setBusyJobId(jobId);
        try {
          await adminKillJob(jobId, reason);
          setToast({ kind: "amber", text: `Đã Force Kill job ${jobId.slice(0, 8)}.` });
          await loadRuntime(true);
        } finally {
          setBusyJobId(null);
        }
      },
    });
  };

  const handlePromoteJob = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      await adminPromoteJob(jobId);
      setToast({ kind: "info", text: `Đã đẩy job ${jobId.slice(0, 8)} lên đầu hàng đợi.` });
      await loadRuntime(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể ưu tiên job.");
    } finally {
      setBusyJobId(null);
    }
  };

  const requestClearQueue = () => {
    const count = runtime?.queuedCount ?? 0;
    setPendingConfirm({
      title: "Xóa sạch hàng đợi (Clear Queue)?",
      description: `Thao tác này sẽ hủy toàn bộ ${count} job đang chờ trong hàng đợi.`,
      impactNote: `Tổng số job bị xóa: ${count}. Các job đang chạy sẽ không bị ảnh hưởng.`,
      confirmLabel: `Xóa ${count} job`,
      destructive: true,
      onConfirm: async () => {
        setClearingQueue(true);
        try {
          const res = await adminClearQueue();
          setToast({ kind: "amber", text: `Đã xóa ${res.clearedCount} job khỏi hàng đợi.` });
          await loadRuntime(true);
        } finally {
          setClearingQueue(false);
        }
      },
    });
  };

  const applyUpdateUser = async (userId: string, patch: AdminUpdateUserRequest, msg: string) => {
    setUpdatingUserId(userId);
    setError(null);
    try {
      await updateAdminUser(userId, patch);
      setToast({ kind: "info", text: msg });
      await loadUsersAndSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật tài khoản.");
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRoleSelect = (row: AdminUserItem, nextRole: UserRole) => {
    if (nextRole === row.role) return;
    if (nextRole === "admin") {
      setPendingConfirm({
        title: "Nâng role lên admin?",
        description: `Bạn sắp cấp toàn quyền quản trị (admin) cho ${row.email}.`,
        impactNote: "Tài khoản này sẽ có thể quản lý người dùng, billing, API key và hệ thống.",
        confirmLabel: "Cấp quyền admin",
        destructive: true,
        onConfirm: async () => {
          await applyUpdateUser(
            row.id,
            { role: "admin" },
            `Đã đổi role của ${row.email} sang admin.`,
          );
        },
      });
      return;
    }
    void applyUpdateUser(row.id, { role: nextRole }, `Đã đổi role của ${row.email} sang ${nextRole}.`);
  };

  const handleStatusSelect = (row: AdminUserItem, nextStatus: UserStatus) => {
    if (nextStatus === row.status) return;
    if (nextStatus === "suspended") {
      setPendingConfirm({
        title: "Tạm khóa (suspend) tài khoản?",
        description: `Tài khoản ${row.email} sẽ bị tạm khóa và thu hồi toàn bộ phiên đăng nhập.`,
        impactNote: "Người dùng sẽ không thể đăng nhập hoặc chạy solver cho đến khi được mở lại.",
        confirmLabel: "Xác nhận tạm khóa",
        destructive: true,
        onConfirm: async () => {
          await applyUpdateUser(
            row.id,
            { status: "suspended" },
            `Đã tạm khóa tài khoản ${row.email}.`,
          );
        },
      });
      return;
    }
    void applyUpdateUser(
      row.id,
      { status: nextStatus },
      `Đã kích hoạt lại tài khoản ${row.email}.`,
    );
  };

  const requestUserSecurityAction = (
    row: AdminUserItem,
    action: "resetMfa" | "unlock" | "revokeSessions" | "sendPasswordReset",
  ) => {
    setOpenUserMenu(null);
    if (action === "resetMfa") {
      setPendingConfirm({
        title: "Reset 2FA cho người dùng?",
        description: `Tắt xác thực hai lớp (2FA) của ${row.email} và vô hiệu hóa mã khôi phục hiện tại.`,
        impactNote: "Người dùng cần thiết lập lại 2FA sau khi đăng nhập.",
        confirmLabel: "Reset 2FA",
        destructive: true,
        onConfirm: async () => {
          setUpdatingUserId(row.id);
          try {
            await adminResetUserMfa(row.id);
            setToast({ kind: "amber", text: `Đã reset 2FA cho ${row.email}.` });
            await loadUsersAndSecurity();
          } finally {
            setUpdatingUserId(null);
          }
        },
      });
    } else if (action === "unlock") {
      setPendingConfirm({
        title: "Mở khóa tài khoản?",
        description: `Gỡ trạng thái tạm khóa do đăng nhập sai cho ${row.email}.`,
        impactNote: "Bộ đếm đăng nhập sai sẽ được đặt lại về 0.",
        confirmLabel: "Unlock account",
        onConfirm: async () => {
          setUpdatingUserId(row.id);
          try {
            await adminUnlockUser(row.id);
            setToast({ kind: "info", text: `Đã mở khóa tài khoản ${row.email}.` });
            await loadUsersAndSecurity();
          } finally {
            setUpdatingUserId(null);
          }
        },
      });
    } else if (action === "revokeSessions") {
      setPendingConfirm({
        title: "Thu hồi tất cả phiên đăng nhập?",
        description: `Đăng xuất ${row.email} khỏi mọi thiết bị đang hoạt động.`,
        impactNote: "Người dùng sẽ phải đăng nhập lại ngay lập tức.",
        confirmLabel: "Revoke all sessions",
        destructive: true,
        onConfirm: async () => {
          setUpdatingUserId(row.id);
          try {
            const res = await adminRevokeUserSessions(row.id);
            setToast({
              kind: "info",
              text: `Đã thu hồi ${res.revokedCount} phiên của ${row.email}.`,
            });
            await loadUsersAndSecurity();
          } finally {
            setUpdatingUserId(null);
          }
        },
      });
    } else {
      setPendingConfirm({
        title: "Gửi liên kết đặt lại mật khẩu?",
        description: `Hệ thống sẽ tạo yêu cầu đặt lại mật khẩu cho ${row.email}.`,
        impactNote: "Hành động được ghi nhận vào Audit Logs.",
        confirmLabel: "Send password reset",
        onConfirm: async () => {
          setUpdatingUserId(row.id);
          try {
            await adminSendPasswordReset(row.id);
            setToast({ kind: "info", text: `Đã gửi đặt lại mật khẩu tới ${row.email}.` });
          } finally {
            setUpdatingUserId(null);
          }
        },
      });
    }
  };

  const requestRevokeApiKey = (key: AdminApiKeyItem) => {
    setPendingConfirm({
      title: `Thu hồi API key "${key.name}"?`,
      description: `API key ${key.name} (${key.keyPrefix}…) của ${key.userEmail} sẽ bị vô hiệu hóa ngay lập tức.`,
      impactNote: "Mọi tích hợp đang dùng key này sẽ nhận lỗi xác thực 401.",
      confirmLabel: "Revoke API key",
      destructive: true,
      onConfirm: async () => {
        setBusyApiKeyId(key.id);
        try {
          await adminRevokeApiKey(key.id);
          setToast({ kind: "amber", text: `Đã thu hồi API key "${key.name}".` });
          await loadUsersAndSecurity();
          if (canStats) void getAdminStats().then(setStats).catch(() => undefined);
        } finally {
          setBusyApiKeyId(null);
        }
      },
    });
  };

  const requestRevokeShare = (share: AdminShareItem) => {
    const shareName = share.label?.trim() || shortenId(share.id, 8);
    setPendingConfirm({
      title: `Thu hồi Driver Share "${shareName}"?`,
      description: `Liên kết chia sẻ "${shareName}" của ${share.userEmail} sẽ ngừng truy cập ngay lập tức.`,
      impactNote: "Tài xế đang mở liên kết này sẽ không còn xem được lộ trình.",
      confirmLabel: "Revoke Driver Share",
      destructive: true,
      onConfirm: async () => {
        setBusyShareId(share.id);
        try {
          await adminRevokeShare(share.id);
          setToast({ kind: "amber", text: `Đã thu hồi Driver Share "${shareName}".` });
          await loadUsersAndSecurity();
        } finally {
          setBusyShareId(null);
        }
      },
    });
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
        setToast({ kind: "info", text: `Đã duyệt đơn hàng ${order.paymentCode}.` });
      } else {
        await adminFailBillingOrder(order.id);
        setToast({ kind: "amber", text: `Đã đánh dấu thất bại đơn ${order.paymentCode}.` });
      }
      await loadBilling();
      if (canStats) void getAdminStats().then(setStats).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật đơn hàng.");
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleExportAuditCsv = () => {
    const header = [
      "id",
      "createdAt",
      "actor",
      "action",
      "targetType",
      "targetId",
      "ipAddress",
      "metadataJson",
    ];
    const lines = [
      header.map(escapeCsvCell).join(","),
      ...auditLogs.map((log) =>
        [
          String(log.id),
          log.createdAt,
          log.actorEmail ?? log.actorUserId ?? "system",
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
    setToast({ kind: "info", text: "Đã xuất Audit Logs ra CSV." });
  };

  const kpis = [
    { label: "Tổng người dùng", value: stats ? stats.totalUsers.toLocaleString() : "—" },
    { label: "Đang hoạt động", value: stats ? stats.activeUsers.toLocaleString() : "—" },
    { label: "Tổng số job", value: stats ? stats.totalJobs.toLocaleString() : "—" },
    { label: "Solves This Month", value: stats ? stats.solvesThisMonth.toLocaleString() : "—" },
    { label: "CPU Seconds", value: stats ? `${stats.cpuSecondsThisMonth.toFixed(1)}s` : "—" },
    { label: "API key hoạt động", value: stats ? stats.activeApiKeys.toLocaleString() : "—" },
  ];

  const planEntries = stats ? Object.entries(stats.usersByPlan) : [];
  const activeUserMenuRow = openUserMenu
    ? users.find((u) => u.id === openUserMenu.userId) ?? null
    : null;

  return (
    <PageShell>
      <PageHeader
        title="Admin Control Plane"
        description="Giám sát hệ thống, điều phối luồng solver, quản lý người dùng, đơn hàng và Audit Logs."
        actions={
          <>
            <StatusBadge tone="charcoal">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{role === "admin" ? "Admin" : "Operator"}</span>
            </StatusBadge>
            <Button variant="secondary" disabled={activeLoading} onClick={handleGlobalRefresh}>
              <RefreshCw className={`h-3.5 w-3.5 ${activeLoading ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </Button>
          </>
        }
      />

      <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
        <UnderlineTabs
          tone="neutral"
          items={visibleTabs}
          activeId={activeTab}
          onSelect={(tab) => {
            setError(null);
            setActiveTab(tab);
          }}
          ariaLabel="Admin Control Plane"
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
            aria-label="Đóng"
            className="shrink-0 cursor-pointer rounded p-0.5 hover:opacity-80"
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
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 shadow-[var(--shadow-xs)]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Phân bố tài khoản theo plan
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {planEntries.map(([planId, count]) => (
                        <StatusBadge key={planId} tone="neutral">
                          <span className="uppercase">{planId}</span>
                          <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                            {count}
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
                    System Health
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Trạng thái thành phần chạy solver, cơ sở dữ liệu và tài nguyên tiến trình.
                  </p>
                </div>
                {health && (
                  <StatusBadge tone={health.status === "ok" ? "success" : "warning"}>
                    {health.status === "ok" ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    <span>{health.status === "ok" ? "Operational" : "Degraded"}</span>
                  </StatusBadge>
                )}
              </div>

              {overviewLoading && !health ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" />
                  <span>Đang tải...</span>
                </div>
              ) : health ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <HealthLineCard
                    icon={Cpu}
                    label="C++ Solver Binary"
                    statusText={
                      health.solverBinaryAvailable
                        ? `Available · ${health.solverVersion}`
                        : "Missing"
                    }
                    statusTone={health.solverBinaryAvailable ? "ok" : "bad"}
                    tooltipContent={health.solverBinPath}
                  />
                  <HealthLineCard
                    icon={Server}
                    label="Python & OR-Tools"
                    statusText={
                      health.pythonAvailable && health.ortoolsScriptAvailable
                        ? "Available"
                        : !health.pythonAvailable && !health.ortoolsScriptAvailable
                          ? "Missing Python & script"
                          : !health.pythonAvailable
                            ? "Missing Python"
                            : "Missing OR-Tools script"
                    }
                    statusTone={
                      health.pythonAvailable && health.ortoolsScriptAvailable ? "ok" : "warn"
                    }
                  />
                  <HealthLineCard
                    icon={Globe}
                    label="OSRM Routing"
                    statusText={health.osrmBaseUrl}
                    statusTone="ok"
                  />
                  <HealthLineCard
                    icon={Database}
                    label="Lưu trữ dữ liệu"
                    statusText={formatBytes(health.sqliteSizeBytes)}
                    statusTone="neutral"
                  />
                  <HealthLineCard
                    icon={HardDrive}
                    label="Bộ nhớ tiến trình"
                    statusText={`RSS ${formatBytes(health.memoryRssBytes)} · Heap ${formatBytes(health.memoryHeapUsedBytes)}`}
                    statusTone="neutral"
                  />
                  <HealthLineCard
                    icon={Activity}
                    label="CPU & Uptime"
                    statusText={`${health.cpuCount} cores · ${formatUptime(health.uptimeSec)}`}
                    statusTone="neutral"
                  />
                  <HealthLineCard
                    icon={ShieldAlert}
                    label="Hàng đợi & tải"
                    statusText={`${health.acceptingNewJobs ? "Nhận job" : "Đang drain"} · ${health.activeJobs} chạy / ${health.queuedJobs} chờ`}
                    statusTone={health.acceptingNewJobs ? "ok" : "warn"}
                  />
                  <HealthLineCard
                    icon={Shield}
                    label="Cờ truy cập"
                    statusText={`Guest: ${health.allowGuestSolve ? "Bật" : "Tắt"} · Tự đổi plan: ${health.allowSelfServePlanSwitch ? "Bật" : "Tắt"}`}
                    statusTone="neutral"
                  />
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
          <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Runtime Capacity Controls
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Điều chỉnh giới hạn luồng song song, độ dài hàng đợi và chế độ nhận job.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {runtimeSavedAt ? (
                  <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                    Đã lưu lúc {formatTimeOnly(runtimeSavedAt)}
                  </span>
                ) : null}
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                  <ToggleSwitch
                    tone="neutral"
                    checked={runtimeAutoRefresh}
                    onChange={setRuntimeAutoRefresh}
                    ariaLabel="Tự động làm mới"
                  />
                  <span>Tự động làm mới (2s)</span>
                </label>
              </div>
            </div>

            {canRuntimeManage ? (
              <form
                onSubmit={handleSaveRuntimeConfig}
                className="grid grid-cols-1 items-end gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 md:grid-cols-[170px_170px_minmax(0,1fr)_auto]"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-max-concurrent"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Max Concurrent Jobs (1–16)
                  </label>
                  <input
                    id="admin-max-concurrent"
                    type="number"
                    min={1}
                    max={16}
                    step={1}
                    value={runtimeDraftMaxConcurrent}
                    onChange={(e) => setRuntimeDraftMaxConcurrent(e.target.value)}
                    className="font-mono-tabular h-8 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-max-queue"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Max Queue Depth (1–64)
                  </label>
                  <input
                    id="admin-max-queue"
                    type="number"
                    min={1}
                    max={64}
                    step={1}
                    value={runtimeDraftMaxQueue}
                    onChange={(e) => setRuntimeDraftMaxQueue(e.target.value)}
                    className="font-mono-tabular h-8 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[var(--text-primary)]">
                        Accepting New Jobs
                      </span>
                      <StatusBadge tone="neutral">Cần lưu</StatusBadge>
                    </div>
                    <div className="truncate text-xs text-[var(--text-secondary)]">
                      Tắt để tạm dừng nhận job mới (drain mode).
                    </div>
                  </div>
                  <ToggleSwitch
                    tone="neutral"
                    checked={runtimeDraftAccepting}
                    onChange={setRuntimeDraftAccepting}
                    ariaLabel="Accepting New Jobs"
                  />
                </div>

                <div className="flex items-center gap-2">
                  {runtimeDirty && (
                    <StatusBadge tone="warning">Có thay đổi chưa lưu</StatusBadge>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={runtimeSaving || !runtimeDirty}
                  >
                    {runtimeSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Save Controls</span>
                  </Button>
                </div>
              </form>
            ) : (
              runtime && (
                <div className="flex flex-wrap items-center gap-3">
                  <StatusBadge tone="neutral">
                    Max Concurrent: {runtime.maxConcurrentJobs}
                  </StatusBadge>
                  <StatusBadge tone="neutral">
                    Max Queue: {runtime.maxQueueDepth}
                  </StatusBadge>
                  <StatusBadge tone={runtime.acceptingNewJobs ? "success" : "warning"}>
                    {runtime.acceptingNewJobs ? "Đang nhận job" : "Đang drain"}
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
                    Solver đang chạy
                  </h2>
                  <StatusBadge tone="neutral">
                    <span className="font-mono-tabular">
                      {runtime ? `${runtime.activeCount} / ${runtime.maxConcurrentJobs}` : "—"}
                    </span>
                  </StatusBadge>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Danh sách tiến trình solver đang thực thi trực tiếp trên máy chủ.
                </p>
              </div>
              {runtime && (
                <StatusBadge tone={runtime.acceptingNewJobs ? "success" : "warning"}>
                  {runtime.acceptingNewJobs ? "Đang nhận job" : "Đang drain"}
                </StatusBadge>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">Job ID</th>
                    <th className="px-3.5 py-2.5 font-medium">Người dùng</th>
                    <th className="px-3.5 py-2.5 font-medium">Instance</th>
                    <th className="px-3.5 py-2.5 font-medium">Engine</th>
                    <th className="px-3.5 py-2.5 font-medium">PID</th>
                    <th className="px-3.5 py-2.5 font-medium">Tiến độ</th>
                    <th className="px-3.5 py-2.5 font-medium">Best Cost</th>
                    {canJobsManage && (
                      <th className="px-3.5 py-2.5 text-right font-medium">Thao tác</th>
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
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" />
                          Đang tải...
                        </span>
                      </td>
                    </tr>
                  ) : !runtime || runtime.activeJobs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canJobsManage ? 8 : 7}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        Hiện không có job nào đang chạy.
                      </td>
                    </tr>
                  ) : (
                    runtime.activeJobs.map((job) => {
                      const pct = Math.min(
                        100,
                        Math.round((job.elapsedMs / Math.max(1, job.timeLimitSec * 1000)) * 100),
                      );
                      const busy = busyJobId === job.jobId;
                      return (
                        <tr key={job.jobId} className="hover:bg-[var(--bg-hover)]">
                          <td className="px-3.5 py-2.5">
                            <JobIdCell
                              jobId={job.jobId}
                              copiedId={copiedJobId}
                              onCopy={handleCopyJobId}
                            />
                            {job.cancelRequested && (
                              <div className="mt-1">
                                <StatusBadge tone="warning">Đang hủy</StatusBadge>
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                            {job.userEmail ?? "Guest"}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Tooltip content={job.instanceLabel} placement="top">
                              <div className="max-w-[200px] cursor-default truncate font-medium text-[var(--text-primary)]">
                                {job.instanceLabel}
                              </div>
                            </Tooltip>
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
                                className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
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
                                <StatusBadge tone="success">Feasible</StatusBadge>
                              )}
                              {job.feasible === false && (
                                <StatusBadge tone="danger">Infeasible</StatusBadge>
                              )}
                            </div>
                            <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                              {job.latestIter !== null
                                ? `${job.latestIter.toLocaleString()} iters`
                                : "Đang khởi tạo"}
                            </div>
                          </td>
                          {canJobsManage && (
                            <td className="px-3.5 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy || job.cancelRequested}
                                  onClick={() => requestCancelJob(job.jobId)}
                                >
                                  <Square className="h-3 w-3" />
                                  <span>Cancel</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger-outline"
                                  disabled={busy}
                                  onClick={() => requestKillJob(job.jobId)}
                                >
                                  <Skull className="h-3 w-3" />
                                  <span>Force Kill</span>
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

          {/* Queued Jobs Table */}
          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Hàng đợi job
                  </h2>
                  <StatusBadge tone="neutral">
                    <span className="font-mono-tabular">
                      {runtime ? `${runtime.queuedCount} / ${runtime.maxQueueDepth}` : "—"}
                    </span>
                  </StatusBadge>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Các job đang chờ đến lượt thực thi trên luồng solver.
                </p>
              </div>
              {canRuntimeManage && (
                <Button
                  size="sm"
                  variant="danger-outline"
                  disabled={!runtime || runtime.queuedCount === 0 || clearingQueue}
                  onClick={requestClearQueue}
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear Queue</span>
                </Button>
              )}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">#</th>
                    <th className="px-3.5 py-2.5 font-medium">Job ID</th>
                    <th className="px-3.5 py-2.5 font-medium">Người dùng</th>
                    <th className="px-3.5 py-2.5 font-medium">Instance</th>
                    <th className="px-3.5 py-2.5 font-medium">Engine</th>
                    <th className="px-3.5 py-2.5 font-medium">Giới hạn</th>
                    <th className="px-3.5 py-2.5 font-medium">Vào hàng đợi</th>
                    {canJobsManage && (
                      <th className="px-3.5 py-2.5 text-right font-medium">Thao tác</th>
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
                        Hàng đợi hiện đang trống.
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
                            <JobIdCell
                              jobId={job.jobId}
                              copiedId={copiedJobId}
                              onCopy={handleCopyJobId}
                            />
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                            {job.userEmail ?? "Guest"}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Tooltip content={job.instanceLabel} placement="top">
                              <div className="max-w-[200px] cursor-default truncate font-medium text-[var(--text-primary)]">
                                {job.instanceLabel}
                              </div>
                            </Tooltip>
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
                            {formatTimestamp(job.enqueuedAt)}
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
                                  <span>Ưu tiên</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => requestCancelJob(job.jobId)}
                                >
                                  <Square className="h-3 w-3" />
                                  <span>Cancel</span>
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
                    Người dùng ({usersTotal.toLocaleString()})
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Quản lý plan, trạng thái, role và thao tác bảo mật tài khoản.
                  </p>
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
                      placeholder="Tìm email hoặc tên..."
                      aria-label="Tìm người dùng"
                      className="h-8 w-60 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={usersLoading}>
                    Tìm
                  </Button>
                </form>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[880px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">Người dùng</th>
                      <th className="px-3.5 py-2.5 font-medium">Plan</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                      <th className="px-3.5 py-2.5 font-medium">Role</th>
                      <th className="px-3.5 py-2.5 font-medium">Security</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Solves / Mo</th>
                      <th className="px-3.5 py-2.5 font-medium">Đăng nhập cuối</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {usersLoading && users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" />
                            Đang tải người dùng...
                          </span>
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          Không tìm thấy người dùng phù hợp.
                        </td>
                      </tr>
                    ) : (
                      users.map((row) => {
                        const busy = updatingUserId === row.id;
                        const isSelf = row.id === authUser?.id;
                        const locked = isUserLocked(row.lockedUntil);
                        const disableControls = busy || isSelf;
                        return (
                          <tr key={row.id} className="hover:bg-[var(--bg-hover)]">
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-[var(--text-primary)]">
                                  {row.displayName}
                                </span>
                                {isSelf && <StatusBadge tone="charcoal">Bạn</StatusBadge>}
                                {row.emailVerifiedAt && (
                                  <StatusBadge tone="neutral">Đã xác minh</StatusBadge>
                                )}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {row.email}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5">
                              {canUsersManage ? (
                                <select
                                  aria-label={`Plan cho ${row.email}`}
                                  title={
                                    isSelf ? "Không thể tự thay đổi plan của chính mình" : undefined
                                  }
                                  disabled={disableControls}
                                  value={row.planId}
                                  onChange={(e) =>
                                    void applyUpdateUser(
                                      row.id,
                                      { planId: e.target.value as PlanId },
                                      `Đã đổi plan của ${row.email} sang ${e.target.value}.`,
                                    )
                                  }
                                  className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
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
                                  aria-label={`Status cho ${row.email}`}
                                  title={
                                    isSelf
                                      ? "Không thể tự thay đổi status của chính mình"
                                      : undefined
                                  }
                                  disabled={disableControls}
                                  value={row.status}
                                  onChange={(e) =>
                                    handleStatusSelect(row, e.target.value as UserStatus)
                                  }
                                  className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {STATUS_OPTIONS.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <StatusBadge
                                  tone={row.status === "active" ? "success" : "danger"}
                                >
                                  {row.status}
                                </StatusBadge>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5">
                              {canUsersManage ? (
                                <select
                                  aria-label={`Role cho ${row.email}`}
                                  title={
                                    isSelf ? "Không thể tự thay đổi role của chính mình" : undefined
                                  }
                                  disabled={disableControls}
                                  value={row.role}
                                  onChange={(e) =>
                                    handleRoleSelect(row, e.target.value as UserRole)
                                  }
                                  className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {ROLE_OPTIONS.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <StatusBadge
                                  tone={row.role === "admin" ? "charcoal" : "neutral"}
                                >
                                  {row.role}
                                </StatusBadge>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <StatusBadge tone={row.mfaEnabled ? "success" : "neutral"}>
                                    {row.mfaEnabled ? "2FA on" : "No 2FA"}
                                  </StatusBadge>
                                  {locked && (
                                    <StatusBadge tone="danger">
                                      <Lock className="h-3 w-3" />
                                      <span>Locked</span>
                                    </StatusBadge>
                                  )}
                                </div>
                                {canSecurityManage && (
                                  <button
                                    type="button"
                                    disabled={disableControls}
                                    aria-label={`Hành động bảo mật cho ${row.email}`}
                                    title={
                                      isSelf
                                        ? "Không thể thao tác bảo mật trên chính tài khoản đang đăng nhập"
                                        : "Hành động bảo mật"
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (openUserMenu?.userId === row.id) {
                                        setOpenUserMenu(null);
                                        return;
                                      }
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const menuWidth = 220;
                                      const left = Math.max(
                                        8,
                                        Math.min(
                                          window.innerWidth - menuWidth - 8,
                                          rect.right - menuWidth,
                                        ),
                                      );
                                      const top = Math.min(window.innerHeight - 190, rect.bottom + 4);
                                      setOpenUserMenu({ userId: row.id, top, left });
                                    }}
                                    className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                                  >
                                    <MoreHorizontal className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[var(--text-primary)]">
                              {row.solvesThisMonth.toLocaleString()}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(row.lastLoginAt)}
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

          {canSecurityManage && (
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <div>
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[var(--text-secondary)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Global API Keys ({apiKeysTotal.toLocaleString()})
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Kiểm tra và thu hồi các API key trên toàn hệ thống.
                </p>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">Tên API key</th>
                      <th className="px-3.5 py-2.5 font-medium">Chủ sở hữu</th>
                      <th className="px-3.5 py-2.5 font-medium">Scopes</th>
                      <th className="px-3.5 py-2.5 font-medium">Dùng gần nhất</th>
                      <th className="px-3.5 py-2.5 font-medium">Hết hạn</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {apiKeys.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          Chưa có API key nào.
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
                              {formatTimestamp(key.lastUsedAt)}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(key.expiresAt)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <StatusBadge
                                tone={revoked ? "danger" : expired ? "warning" : "success"}
                              >
                                {revoked ? "Đã thu hồi" : expired ? "Hết hạn" : "Hoạt động"}
                              </StatusBadge>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Button
                                size="sm"
                                variant="danger-outline"
                                disabled={revoked || busyApiKeyId === key.id}
                                onClick={() => requestRevokeApiKey(key)}
                              >
                                {busyApiKeyId === key.id && (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                                <span>Revoke</span>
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
                    Public Driver Shares ({sharesTotal.toLocaleString()})
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Quản lý các liên kết chia sẻ lộ trình công khai cho tài xế.
                </p>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">Nhãn / Job ID</th>
                      <th className="px-3.5 py-2.5 font-medium">Chủ sở hữu</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Lượt xem</th>
                      <th className="px-3.5 py-2.5 font-medium">Hết hạn</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {shares.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                        >
                          Chưa có Driver Share nào.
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
                              <div className="mt-0.5">
                                <JobIdCell
                                  jobId={share.jobId}
                                  copiedId={copiedJobId}
                                  onCopy={handleCopyJobId}
                                />
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                              {share.userEmail}
                            </td>
                            <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[var(--text-primary)]">
                              {share.viewCount.toLocaleString()}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {formatTimestamp(share.expiresAt)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <StatusBadge
                                tone={revoked ? "danger" : expired ? "warning" : "success"}
                              >
                                {revoked ? "Đã thu hồi" : expired ? "Hết hạn" : "Hoạt động"}
                              </StatusBadge>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Button
                                size="sm"
                                variant="danger-outline"
                                disabled={revoked || busyShareId === share.id}
                                onClick={() => requestRevokeShare(share)}
                              >
                                {busyShareId === share.id && (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                                <span>Revoke</span>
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
                  Billing Orders ({ordersTotal.toLocaleString()})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Theo dõi và duyệt thủ công các đơn hàng nâng cấp plan.
                </p>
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
                    placeholder="Tìm mã thanh toán hoặc email..."
                    aria-label="Tìm đơn hàng"
                    className="h-8 w-56 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={billingLoading}>
                  Tìm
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
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)] ${
                      active
                        ? "border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {statusOption === "all" ? "Tất cả" : getOrderStatusLabel(statusOption)}
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">Ngày tạo</th>
                    <th className="px-3.5 py-2.5 font-medium">Người dùng</th>
                    <th className="px-3.5 py-2.5 font-medium">Plan</th>
                    <th className="px-3.5 py-2.5 font-medium">Chu kỳ</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Số tiền</th>
                    <th className="px-3.5 py-2.5 font-medium">Mã thanh toán</th>
                    <th className="px-3.5 py-2.5 font-medium">Cổng</th>
                    <th className="px-3.5 py-2.5 font-medium">Status</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Thao tác</th>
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
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" />
                          Đang tải...
                        </span>
                      </td>
                    </tr>
                  ) : orders.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        Chưa có đơn hàng nào khớp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    orders.map((order) => {
                      const busy = busyOrderId === order.id;
                      return (
                        <tr key={order.id} className="hover:bg-[var(--bg-hover)]">
                          <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {formatTimestamp(order.createdAt)}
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
                            <StatusBadge tone="neutral">
                              <span className="uppercase">{order.planId}</span>
                            </StatusBadge>
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">
                            {order.billingCycle === "annual" ? "Năm" : "Tháng"}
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
                              {getOrderStatusLabel(order.status)}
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
                                  <span>Duyệt</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger-outline"
                                  disabled={busy}
                                  onClick={() => void handleOrderMutation(order, "fail")}
                                >
                                  <XCircle className="h-3 w-3" />
                                  <span>Từ chối</span>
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
                  Audit Logs ({auditTotal.toLocaleString()})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Nhật ký kiểm toán các thao tác quản trị, bảo mật và luồng solver.
                </p>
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
                      placeholder="Lọc theo action (vd: admin.job_kill)"
                      aria-label="Lọc Audit Logs theo action"
                      className="h-8 w-64 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={auditLoading}>
                    Lọc
                  </Button>
                </form>
                <Button
                  variant="secondary"
                  disabled={auditLogs.length === 0}
                  onClick={handleExportAuditCsv}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Xuất CSV</span>
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-medium">Thời gian</th>
                    <th className="px-3.5 py-2.5 font-medium">Người thực hiện</th>
                    <th className="px-3.5 py-2.5 font-medium">Action</th>
                    <th className="px-3.5 py-2.5 font-medium">Đối tượng</th>
                    <th className="px-3.5 py-2.5 font-medium">IP</th>
                    <th className="px-3.5 py-2.5 font-medium">Chi tiết</th>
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
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" />
                          Đang tải...
                        </span>
                      </td>
                    </tr>
                  ) : auditLogs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-3.5 py-8 text-center text-[var(--text-secondary)]"
                      >
                        Chưa có bản ghi Audit Logs nào.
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
                              {formatTimestamp(log.createdAt)}
                            </td>
                            <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                              {log.actorEmail ?? log.actorUserId ?? "system"}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <StatusBadge tone="neutral">
                                <span className="font-mono-tabular">{log.action}</span>
                              </StatusBadge>
                            </td>
                            <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                              {log.targetType
                                ? `${log.targetType}:${log.targetId ? shortenId(log.targetId, 8) : ""}`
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
                                    onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                    className="shrink-0 cursor-pointer text-xs font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
                                  >
                                    {isExpanded ? "Ẩn" : "Xem"}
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

      {/* Fixed-position inline Security menu for Users table (never clipped by table scroll) */}
      {openUserMenu && activeUserMenuRow && (
        <div
          role="menu"
          aria-label={`Hành động bảo mật cho ${activeUserMenuRow.email}`}
          style={{ top: openUserMenu.top, left: openUserMenu.left }}
          className="fixed z-40 w-[220px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-float)]"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            disabled={!activeUserMenuRow.mfaEnabled}
            onClick={() => requestUserSecurityAction(activeUserMenuRow, "resetMfa")}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ShieldOff className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Reset 2FA</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!isUserLocked(activeUserMenuRow.lockedUntil)}
            onClick={() => requestUserSecurityAction(activeUserMenuRow, "unlock")}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <LockOpen className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Unlock account</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => requestUserSecurityAction(activeUserMenuRow, "revokeSessions")}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <LogOut className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Revoke all sessions</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => requestUserSecurityAction(activeUserMenuRow, "sendPasswordReset")}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Mail className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Send password reset</span>
          </button>
        </div>
      )}

      {/* Two-step confirmation modal */}
      <ConfirmActionModal
        state={pendingConfirm}
        submitting={confirmSubmitting}
        onCancel={() => setPendingConfirm(null)}
        onSubmit={(reason) => void executeConfirmedAction(reason)}
      />
    </PageShell>
  );
}
