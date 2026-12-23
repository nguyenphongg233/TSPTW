"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  History,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MailCheck,
  Monitor,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import type { MfaSetupResponse, SecurityLogItem, SessionItem } from "@tsptw/shared";
import { PageHeader, PageShell } from "@/components/ui/primitives";
import {
  changePassword,
  deleteAccount,
  disableMfa,
  enableMfa,
  exportUserData,
  listSecurityLogs,
  listSessions,
  requestEmailVerification,
  revokeOtherSessions,
  revokeSession,
  setupMfa,
  updateProfile,
} from "../../lib/api-client";
import { useAuthStore } from "../../store/auth-store";
import { useWorkbenchStore } from "../../store/workbench-store";

type AccountTabId = "profile" | "security" | "usage" | "danger";

interface AvatarPreset {
  id: string;
  value: string;
  label: string;
  bgHex: string;
  textHex: string;
}

const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: "crimson", value: "preset:crimson", label: "Crimson", bgHex: "#C8102E", textHex: "#FFFFFF" },
  { id: "charcoal", value: "preset:charcoal", label: "Charcoal", bgHex: "#262626", textHex: "#FFFFFF" },
  { id: "amber", value: "preset:amber", label: "Amber", bgHex: "#B45309", textHex: "#FFFFFF" },
  { id: "teal", value: "preset:teal", label: "Teal", bgHex: "#0F766E", textHex: "#FFFFFF" },
  { id: "indigo", value: "preset:indigo", label: "Indigo", bgHex: "#4338CA", textHex: "#FFFFFF" },
  { id: "rose", value: "preset:rose", label: "Plum", bgHex: "#7E22CE", textHex: "#FFFFFF" },
];

const MAX_AVATAR_BYTES = 200 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const ACCOUNT_TABS: ReadonlyArray<{
  id: AccountTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "profile", label: "Profile", icon: User },
  { id: "security", label: "Security & Sessions", icon: Shield },
  { id: "usage", label: "Usage & Plan", icon: BarChart3 },
  { id: "danger", label: "Danger Zone", icon: AlertTriangle },
];

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function summarizeUserAgent(ua: string | null): string {
  if (!ua || !ua.trim()) return "Unknown device";
  if (ua.length <= 64) return ua;
  return `${ua.slice(0, 61)}...`;
}

function formatSecurityAction(action: string): string {
  return action
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
}

function computeInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
      .join("") || "U"
  );
}

function formatPlanPrice(planId: string, priceVndMonth: number): string {
  if (planId === "enterprise") return "Custom";
  if (priceVndMonth <= 0) return "Free";
  return `${priceVndMonth.toLocaleString("en-US")} VND / month`;
}

function resolvePreset(avatarUrl: string | null): AvatarPreset | null {
  if (!avatarUrl || !avatarUrl.startsWith("preset:")) return null;
  return AVATAR_PRESETS.find((p) => p.value === avatarUrl) ?? null;
}

function isRenderableImageSrc(avatarUrl: string | null): boolean {
  if (!avatarUrl) return false;
  return avatarUrl.startsWith("https://") || avatarUrl.startsWith("data:image/");
}

function AvatarPreview({
  displayName,
  avatarUrl,
  sizeClass = "h-14 w-14 text-base",
}: {
  displayName: string;
  avatarUrl: string | null;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const initials = computeInitials(displayName);
  const preset = resolvePreset(avatarUrl);

  if (preset) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] font-semibold ${sizeClass}`}
        style={{ backgroundColor: preset.bgHex, color: preset.textHex }}
        aria-label={`${preset.label} monogram avatar`}
      >
        {initials}
      </div>
    );
  }

  if (avatarUrl && isRenderableImageSrc(avatarUrl) && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={`${displayName} avatar preview`}
        onError={() => setImgFailed(true)}
        className={`shrink-0 rounded-full border border-[var(--border-subtle)] object-cover ${sizeClass}`}
      />
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] font-semibold text-[var(--accent-soft-text)] ${sizeClass}`}
      aria-label="Default monogram avatar"
    >
      {initials}
    </div>
  );
}

export function AccountSettingsView() {
  const authenticated = useAuthStore((s) => s.authenticated);
  const user = useAuthStore((s) => s.user);
  const plan = useAuthStore((s) => s.plan);
  const usage = useAuthStore((s) => s.usage);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);
  const hydrateAuth = useAuthStore((s) => s.hydrateAuth);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);

  const [activeTab, setActiveTab] = useState<AccountTabId>("profile");

  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [avatarDraft, setAvatarDraft] = useState<string | null>(null);
  const [avatarUrlInput, setAvatarUrlInput] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [verifyDevToken, setVerifyDevToken] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const [mfaSetup, setMfaSetup] = useState<MfaSetupResponse | null>(null);
  const [mfaSetupBusy, setMfaSetupBusy] = useState(false);
  const [mfaEnableCode, setMfaEnableCode] = useState("");
  const [mfaEnableBusy, setMfaEnableBusy] = useState(false);
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState<string[] | null>(null);
  const [mfaDisablePassword, setMfaDisablePassword] = useState("");
  const [mfaDisableCode, setMfaDisableCode] = useState("");
  const [mfaDisableBusy, setMfaDisableBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaSuccess, setMfaSuccess] = useState<string | null>(null);
  const [mfaCopiedField, setMfaCopiedField] = useState<"secret" | "uri" | "codes" | null>(null);

  const [securityLogs, setSecurityLogs] = useState<SecurityLogItem[]>([]);
  const [securityLogsLoading, setSecurityLogsLoading] = useState(false);
  const [securityLogsError, setSecurityLogsError] = useState<string | null>(null);

  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [deleteEmail, setDeleteEmail] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayNameDraft(user.displayName);
    setAvatarDraft(user.avatarUrl);
    if (user.avatarUrl && user.avatarUrl.startsWith("https://")) {
      setAvatarUrlInput(user.avatarUrl);
    } else {
      setAvatarUrlInput("");
    }
  }, [user?.id, user?.displayName, user?.avatarUrl]);

  const fetchSessions = useCallback(async () => {
    if (!authenticated) {
      setSessions([]);
      return;
    }
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await listSessions();
      setSessions(res.items);
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : "Failed to load active sessions");
    } finally {
      setSessionsLoading(false);
    }
  }, [authenticated]);

  const fetchSecurityLogs = useCallback(async () => {
    if (!authenticated) {
      setSecurityLogs([]);
      return;
    }
    setSecurityLogsLoading(true);
    setSecurityLogsError(null);
    try {
      const res = await listSecurityLogs();
      setSecurityLogs(res.items);
    } catch (err) {
      setSecurityLogsError(
        err instanceof Error ? err.message : "Failed to load security activity",
      );
    } finally {
      setSecurityLogsLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  useEffect(() => {
    if (activeTab === "security") {
      void fetchSecurityLogs();
    }
  }, [activeTab, fetchSecurityLogs]);

  if (!authenticated || !user) {
    return (
      <PageShell>
        <PageHeader
          title="Account & Security"
          description="Manage your profile, usage quotas, password, and active sessions."
        />
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-xs)]">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <User className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Sign in required
          </p>
          <p className="max-w-sm text-xs text-[var(--text-secondary)]">
            Sign in to view your account details, usage quota, email verification status, and active sessions.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("login")}
            className="mt-1 inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95"
          >
            Sign in
          </button>
        </div>
      </PageShell>
    );
  }

  const usageLimitText = usage.solvesLimit === null ? "∞" : String(usage.solvesLimit);
  const usagePct =
    usage.solvesLimit && usage.solvesLimit > 0
      ? Math.min(100, Math.round((usage.solvesUsed / usage.solvesLimit) * 100))
      : 0;
  const periodLabel = usage.periodType === "day" ? "Solves today" : "Solves this month";
  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  const hasEmailProvider =
    user.hasPassword ||
    user.providers.includes("password") ||
    user.providers.includes("local") ||
    user.providers.includes("email");
  const hasGoogleProvider = user.providers.includes("google");
  const extraProviders = user.providers.filter(
    (p) => p !== "google" && p !== "password" && p !== "local" && p !== "email",
  );

  const handleSelectPreset = (presetValue: string) => {
    setAvatarDraft(presetValue);
    setAvatarUrlInput("");
    setProfileError(null);
    setProfileSuccess(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleAvatarFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setProfileError(null);
    setProfileSuccess(null);

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setProfileError("Please choose a PNG, JPEG, WEBP, or GIF image.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setProfileError("Avatar image must be 200 KB or smaller.");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string" && result.startsWith("data:image/")) {
        setAvatarDraft(result);
        setAvatarUrlInput("");
      } else {
        setProfileError("Could not read image file.");
      }
    };
    reader.onerror = () => {
      setProfileError("Could not read image file.");
    };
    reader.readAsDataURL(file);
  };

  const handleAvatarUrlChange = (value: string) => {
    setAvatarUrlInput(value);
    setProfileError(null);
    setProfileSuccess(null);
    const trimmed = value.trim();
    if (!trimmed) {
      if (avatarDraft && avatarDraft.startsWith("https://")) {
        setAvatarDraft(null);
      }
      return;
    }
    setAvatarDraft(trimmed);
  };

  const handleClearAvatar = () => {
    setAvatarDraft(null);
    setAvatarUrlInput("");
    setProfileError(null);
    setProfileSuccess(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const trimmedName = displayNameDraft.trim();
    if (!trimmedName) {
      setProfileError("Display name is required.");
      return;
    }
    if (trimmedName.length > 80) {
      setProfileError("Display name must be 80 characters or fewer.");
      return;
    }

    const trimmedUrlInput = avatarUrlInput.trim();
    if (trimmedUrlInput && !trimmedUrlInput.startsWith("https://")) {
      setProfileError("Avatar URL must start with https://.");
      return;
    }

    const nextAvatarUrl = trimmedUrlInput ? trimmedUrlInput : avatarDraft;

    setProfileBusy(true);
    try {
      await updateProfile({
        displayName: trimmedName,
        avatarUrl: nextAvatarUrl ?? null,
      });
      await hydrateAuth(true);
      setProfileSuccess("Profile updated successfully.");
      setToast({ kind: "info", text: "Profile updated successfully." });
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setProfileBusy(false);
    }
  };

  const handleRequestVerification = async () => {
    setVerifyBusy(true);
    setVerifyError(null);
    setVerifyMessage(null);
    setVerifyDevToken(null);
    try {
      const res = await requestEmailVerification();
      setVerifyMessage(res.message);
      if (res.devToken) {
        setVerifyDevToken(res.devToken);
      }
      setToast({ kind: "info", text: res.message });
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "Failed to send verification link");
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (user.hasPassword && !currentPassword) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    setPasswordBusy(true);
    try {
      await changePassword({
        currentPassword: user.hasPassword ? currentPassword : undefined,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Password updated successfully.");
      setToast({ kind: "info", text: "Password updated successfully." });
      void fetchSecurityLogs();
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Failed to update password");
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleRevokeSession = async (session: SessionItem) => {
    setRevokingId(session.id);
    setSessionsError(null);
    try {
      await revokeSession(session.id);
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
      setToast({ kind: "info", text: "Session revoked." });
      void fetchSecurityLogs();
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : "Failed to revoke session");
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingOthers(true);
    setSessionsError(null);
    try {
      const res = await revokeOtherSessions();
      await fetchSessions();
      void fetchSecurityLogs();
      const label =
        res.revokedCount === 1
          ? "Signed out 1 other device."
          : `Signed out ${res.revokedCount} other devices.`;
      setToast({ kind: "info", text: label });
    } catch (err) {
      setSessionsError(
        err instanceof Error ? err.message : "Failed to sign out other devices",
      );
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleCopyMfaValue = async (value: string, field: "secret" | "uri" | "codes") => {
    await copyToClipboard(value);
    setMfaCopiedField(field);
    window.setTimeout(() => {
      setMfaCopiedField((curr) => (curr === field ? null : curr));
    }, 2000);
  };

  const handleStartMfaSetup = async () => {
    setMfaSetupBusy(true);
    setMfaError(null);
    setMfaSuccess(null);
    try {
      const res = await setupMfa();
      setMfaSetup(res);
      setMfaEnableCode("");
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : "Failed to initialize 2FA setup");
    } finally {
      setMfaSetupBusy(false);
    }
  };

  const handleEnableMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = mfaEnableCode.trim();
    if (trimmed.length < 6) {
      setMfaError("Please enter the 6-digit code from your authenticator app.");
      return;
    }
    setMfaEnableBusy(true);
    setMfaError(null);
    setMfaSuccess(null);
    try {
      const res = await enableMfa(trimmed);
      setMfaRecoveryCodes(res.recoveryCodes);
      setMfaSetup(null);
      setMfaEnableCode("");
      await hydrateAuth(true);
      void fetchSecurityLogs();
      setMfaSuccess("Two-factor authentication is now enabled. Save your recovery codes below.");
      setToast({ kind: "info", text: "Two-factor authentication enabled." });
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : "Failed to verify 2FA code");
    } finally {
      setMfaEnableBusy(false);
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!mfaRecoveryCodes || mfaRecoveryCodes.length === 0) return;
    const content = [
      "TSPTW Studio — Two-Factor Authentication Recovery Codes",
      `Account: ${user.email}`,
      `Generated: ${new Date().toISOString()}`,
      "",
      "Each code can be used once if you lose access to your authenticator app.",
      "",
      ...mfaRecoveryCodes,
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "tsptw-recovery-codes.txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleDisableMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    setMfaError(null);
    setMfaSuccess(null);
    if (user.hasPassword && !mfaDisablePassword) {
      setMfaError("Please enter your current password.");
      return;
    }
    const trimmedCode = mfaDisableCode.trim();
    if (trimmedCode.length < 6) {
      setMfaError("Please enter a 6-digit authenticator code or recovery code.");
      return;
    }
    setMfaDisableBusy(true);
    try {
      await disableMfa({
        password: user.hasPassword ? mfaDisablePassword : undefined,
        code: trimmedCode,
      });
      setMfaDisablePassword("");
      setMfaDisableCode("");
      setMfaRecoveryCodes(null);
      await hydrateAuth(true);
      void fetchSecurityLogs();
      setMfaSuccess("Two-factor authentication has been disabled.");
      setToast({ kind: "info", text: "Two-factor authentication disabled." });
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : "Failed to disable 2FA");
    } finally {
      setMfaDisableBusy(false);
    }
  };

  const handleExportData = async () => {
    setExportBusy(true);
    setExportError(null);
    try {
      const payload = await exportUserData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "tsptw-account-export.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setToast({ kind: "info", text: "Account data exported to tsptw-account-export.json." });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Failed to export account data");
    } finally {
      setExportBusy(false);
    }
  };

  const emailMatches = deleteEmail.trim().toLowerCase() === user.email.trim().toLowerCase();
  const canSubmitDelete =
    emailMatches && (!user.hasPassword || deletePassword.length > 0) && !deleteBusy;

  const handleDeleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setDeleteError(null);

    if (!emailMatches) {
      setDeleteError("Confirmation email must match your account email exactly.");
      return;
    }
    if (user.hasPassword && !deletePassword) {
      setDeleteError("Please enter your current password to confirm deletion.");
      return;
    }

    setDeleteBusy(true);
    try {
      await deleteAccount({
        confirmEmail: deleteEmail.trim(),
        password: user.hasPassword ? deletePassword : undefined,
      });
      await hydrateAuth(true);
      setActiveNav("studio");
      setToast({ kind: "info", text: "Your account has been permanently deleted." });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="Account & Security"
        description="Manage your profile, email verification, active sessions, usage quotas, and account lifecycle."
      />

      {/* Underline Tab Bar */}
      <div
        role="tablist"
        aria-label="Account settings sections"
        className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)]"
      >
        {ACCOUNT_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const isDanger = tab.id === "danger";
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`account-panel-${tab.id}`}
              id={`account-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`relative -mb-px inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors ${
                isActive
                  ? isDanger
                    ? "border-[var(--danger)] text-[var(--danger-soft-text)]"
                    : "border-[var(--accent-solid)] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* PROFILE TAB */}
      {activeTab === "profile" && (
        <div
          role="tabpanel"
          id="account-panel-profile"
          aria-labelledby="account-tab-profile"
          className="grid grid-cols-1 gap-5 lg:grid-cols-3"
        >
          <section className="space-y-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)] lg:col-span-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Public Profile</h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Update how your name and avatar appear across TSPTW Studio.
              </p>
            </div>

            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-5">
              <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4">
                <AvatarPreview
                  displayName={displayNameDraft || user.displayName}
                  avatarUrl={avatarDraft}
                  sizeClass="h-16 w-16 text-lg"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {displayNameDraft.trim() || user.displayName}
                  </p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">{user.email}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="rounded-full border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)] capitalize">
                      {user.role}
                    </span>
                    <span className="rounded-full bg-[var(--info-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--info-soft-text)]">
                      {plan.name}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="account-display-name"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]"
                >
                  Display name
                </label>
                <input
                  id="account-display-name"
                  type="text"
                  maxLength={80}
                  value={displayNameDraft}
                  onChange={(e) => {
                    setDisplayNameDraft(e.target.value);
                    setProfileError(null);
                    setProfileSuccess(null);
                  }}
                  placeholder="Your display name"
                  className="h-9 w-full max-w-md rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-primary)]">
                    Avatar style
                  </span>
                  {avatarDraft && (
                    <button
                      type="button"
                      onClick={handleClearAvatar}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Clear avatar</span>
                    </button>
                  )}
                </div>

                <div>
                  <p className="mb-2 text-xs text-[var(--text-secondary)]">
                    Preset monogram colors
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {AVATAR_PRESETS.map((preset) => {
                      const selected = avatarDraft === preset.value;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset.value)}
                          aria-label={`${preset.label} avatar preset`}
                          aria-pressed={selected}
                          title={preset.label}
                          className={`relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-xs font-semibold transition-transform hover:scale-105 ${
                            selected
                              ? "ring-2 ring-[var(--accent-solid)] ring-offset-2 ring-offset-[var(--bg-surface)]"
                              : "border border-[var(--border-subtle)]"
                          }`}
                          style={{ backgroundColor: preset.bgHex, color: preset.textHex }}
                        >
                          {selected ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            computeInitials(displayNameDraft || user.displayName)
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="account-avatar-file"
                      className="mb-1.5 block text-xs text-[var(--text-secondary)]"
                    >
                      Upload image (PNG, JPEG, WEBP, GIF, max 200 KB)
                    </label>
                    <input
                      ref={fileInputRef}
                      id="account-avatar-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleAvatarFileChange}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-control)] bg-[var(--bg-app)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Choose image file</span>
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="account-avatar-url"
                      className="mb-1.5 block text-xs text-[var(--text-secondary)]"
                    >
                      Or HTTPS image URL (optional)
                    </label>
                    <div className="relative">
                      <Link2 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
                      <input
                        id="account-avatar-url"
                        type="url"
                        value={avatarUrlInput}
                        onChange={(e) => handleAvatarUrlChange(e.target.value)}
                        placeholder="https://example.com/avatar.png"
                        className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {profileError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{profileError}</span>
                </div>
              )}

              {profileSuccess && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg bg-[var(--success-soft-bg)] px-3 py-2 text-xs text-[var(--success-soft-text)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={profileBusy}
                  className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  {profileBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Profile</span>
                </button>
              </div>
            </form>
          </section>

          <div className="space-y-5">
            {/* Email Verification Card */}
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Email Verification
                </h2>
                {user.emailVerifiedAt ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-feasible-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--status-feasible)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Verified</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-tight-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--status-tight)]">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Unverified</span>
                  </span>
                )}
              </div>

              <p className="text-xs text-[var(--text-secondary)]">
                {user.emailVerifiedAt
                  ? `Verified on ${formatDateTime(user.emailVerifiedAt)}.`
                  : "Verify your email address to protect your account and recovery flows."}
              </p>

              {!user.emailVerifiedAt && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={() => void handleRequestVerification()}
                    className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:opacity-50"
                  >
                    {verifyBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MailCheck className="h-3.5 w-3.5" />
                    )}
                    <span>Send verification link</span>
                  </button>

                  {verifyError && (
                    <p className="text-xs text-[var(--danger-soft-text)]">{verifyError}</p>
                  )}
                  {verifyMessage && (
                    <p className="text-xs text-[var(--success-soft-text)]">{verifyMessage}</p>
                  )}
                  {verifyDevToken && (
                    <div className="rounded-md bg-[var(--info-soft-bg)] px-2.5 py-2 text-xs text-[var(--info-soft-text)]">
                      Dev link:{" "}
                      <Link
                        href={`/verify-email?token=${encodeURIComponent(verifyDevToken)}`}
                        className="font-medium underline"
                      >
                        Verify email now
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Linked Providers Card */}
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Linked Sign-In Providers
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Authentication methods currently connected to this account.
              </p>
              <div className="flex flex-wrap gap-2">
                {hasEmailProvider && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--neutral-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--neutral-soft-text)]">
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Email &amp; Password</span>
                  </span>
                )}
                {hasGoogleProvider && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--info-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--info-soft-text)]">
                    <Shield className="h-3.5 w-3.5" />
                    <span>Google OAuth</span>
                  </span>
                )}
                {extraProviders.map((provider) => (
                  <span
                    key={provider}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--neutral-soft-bg)] px-3 py-1 text-xs font-medium text-[var(--neutral-soft-text)] capitalize"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>{provider}</span>
                  </span>
                ))}
                {!hasEmailProvider && !hasGoogleProvider && extraProviders.length === 0 && (
                  <span className="text-xs text-[var(--text-secondary)]">
                    No sign-in providers linked.
                  </span>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* SECURITY & SESSIONS TAB */}
      {activeTab === "security" && (
        <div
          role="tabpanel"
          id="account-panel-security"
          aria-labelledby="account-tab-security"
          className="space-y-5"
        >
          <section className="max-w-xl space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {user.hasPassword ? "Change Password" : "Set Password"}
              </h2>
            </div>

            <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3">
              {user.hasPassword && (
                <div>
                  <label
                    htmlFor="account-current-password"
                    className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Current password
                  </label>
                  <input
                    id="account-current-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-9 w-full max-w-md rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="account-new-password"
                  className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
                >
                  New password
                </label>
                <input
                  id="account-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="h-9 w-full max-w-md rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="account-confirm-password"
                  className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
                >
                  Confirm new password
                </label>
                <input
                  id="account-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-9 w-full max-w-md rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              {passwordError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              {passwordSuccess && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg bg-[var(--success-soft-bg)] px-3 py-2 text-xs text-[var(--success-soft-text)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={passwordBusy}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95 disabled:opacity-50"
              >
                {passwordBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{user.hasPassword ? "Update password" : "Set password"}</span>
              </button>
            </form>
          </section>

          <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Two-Factor Authentication (2FA)
                </h2>
              </div>
              {user.mfaEnabled ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Enabled</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--neutral-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                  <span>Off</span>
                </span>
              )}
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              Protect your account with time-based one-time passwords (TOTP) from an authenticator app such as Google Authenticator, 1Password, or Authy.
            </p>

            {mfaError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{mfaError}</span>
              </div>
            )}

            {mfaSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg bg-[var(--success-soft-bg)] px-3 py-2 text-xs text-[var(--success-soft-text)]"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{mfaSuccess}</span>
              </div>
            )}

            {mfaRecoveryCodes && mfaRecoveryCodes.length > 0 && (
              <div className="space-y-3 rounded-lg border border-[var(--border-accent)] bg-[var(--warning-soft-bg)] p-4 text-xs text-[var(--warning-soft-text)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">Save your 8 one-time recovery codes</p>
                  <button
                    type="button"
                    onClick={() => setMfaRecoveryCodes(null)}
                    className="cursor-pointer font-medium underline hover:opacity-80"
                  >
                    Dismiss
                  </button>
                </div>
                <p className="leading-relaxed">
                  These codes are shown once. Store them somewhere safe in case you lose access to your authenticator device.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {mfaRecoveryCodes.map((code) => (
                    <code
                      key={code}
                      className="font-code rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-center text-xs font-medium text-[var(--text-primary)]"
                    >
                      {code}
                    </code>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyMfaValue(mfaRecoveryCodes.join("\n"), "codes")}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-accent)]"
                  >
                    {mfaCopiedField === "codes" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadRecoveryCodes}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-accent)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download .txt</span>
                  </button>
                </div>
              </div>
            )}

            {!user.mfaEnabled ? (
              !mfaSetup ? (
                <button
                  type="button"
                  disabled={mfaSetupBusy}
                  onClick={() => void handleStartMfaSetup()}
                  className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  {mfaSetupBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  <span>Set up 2FA</span>
                </button>
              ) : (
                <div className="max-w-xl space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      1. Add this Base32 secret key to your authenticator app
                    </p>
                    <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                      <code className="font-code min-w-0 flex-1 break-all text-xs font-medium text-[var(--text-primary)]">
                        {mfaSetup.secret}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyMfaValue(mfaSetup.secret, "secret")}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-accent)]"
                      >
                        {mfaCopiedField === "secret" ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      Or copy the <code className="font-code">otpauth://</code> URI
                    </p>
                    <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                      <code className="font-code min-w-0 flex-1 truncate text-xs text-[var(--text-secondary)]">
                        {mfaSetup.otpauthUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyMfaValue(mfaSetup.otpauthUrl, "uri")}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-accent)]"
                      >
                        {mfaCopiedField === "uri" ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <form onSubmit={(e) => void handleEnableMfa(e)} className="space-y-2.5">
                    <label
                      htmlFor="mfa-enable-code"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      2. Confirm with the 6-digit code from your app
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="mfa-enable-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={8}
                        value={mfaEnableCode}
                        onChange={(e) => setMfaEnableCode(e.target.value)}
                        placeholder="000000"
                        className="font-mono-tabular h-9 w-40 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={mfaEnableBusy}
                        className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95 disabled:opacity-50"
                      >
                        {mfaEnableBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>Enable 2FA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMfaSetup(null);
                          setMfaEnableCode("");
                          setMfaError(null);
                        }}
                        className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )
            ) : (
              <form
                onSubmit={(e) => void handleDisableMfa(e)}
                className="max-w-xl space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4"
              >
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Disable Two-Factor Authentication
                </p>
                {user.hasPassword && (
                  <div>
                    <label
                      htmlFor="mfa-disable-password"
                      className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
                    >
                      Current password
                    </label>
                    <input
                      id="mfa-disable-password"
                      type="password"
                      autoComplete="current-password"
                      value={mfaDisablePassword}
                      onChange={(e) => setMfaDisablePassword(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                )}
                <div>
                  <label
                    htmlFor="mfa-disable-code"
                    className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Authenticator or recovery code
                  </label>
                  <input
                    id="mfa-disable-code"
                    type="text"
                    autoComplete="one-time-code"
                    maxLength={32}
                    value={mfaDisableCode}
                    onChange={(e) => setMfaDisableCode(e.target.value)}
                    placeholder="6-digit code or recovery code"
                    className="font-mono-tabular h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={mfaDisableBusy}
                  className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--danger)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  {mfaDisableBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Disable 2FA</span>
                </button>
              </form>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Monitor className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Active Sessions
                </h2>
              </div>
              <button
                type="button"
                disabled={revokingOthers || sessionsLoading || otherSessionsCount === 0}
                onClick={() => void handleRevokeOtherSessions()}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {revokingOthers ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span>Sign out all other devices</span>
              </button>
            </div>

            {sessionsError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{sessionsError}</span>
              </div>
            )}

            {sessionsLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                <span>Loading sessions...</span>
              </div>
            ) : sessions.length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-secondary)]">No active sessions found.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">Device / Browser</th>
                      <th className="px-3.5 py-2.5 font-medium">IP Address</th>
                      <th className="px-3.5 py-2.5 font-medium">Last Seen</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {sessions.map((session) => (
                      <tr key={session.id} className="hover:bg-[var(--bg-hover)]">
                        <td
                          className="px-3.5 py-2.5 text-[var(--text-primary)]"
                          title={session.userAgent ?? undefined}
                        >
                          {summarizeUserAgent(session.userAgent)}
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                          {session.ipAddress ?? "—"}
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                          {formatDateTime(session.lastSeenAt)}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {session.isCurrent ? (
                            <span className="rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                              Current
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--neutral-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                              Active
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          {session.isCurrent ? (
                            <span className="text-xs text-[var(--text-secondary)]">This device</span>
                          ) : (
                            <button
                              type="button"
                              disabled={revokingId === session.id}
                              onClick={() => void handleRevokeSession(session)}
                              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--danger-soft-text)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--danger-soft-bg)] disabled:opacity-50"
                            >
                              {revokingId === session.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              <span>Revoke</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Recent Security Activity
              </h2>
            </div>

            {securityLogsError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{securityLogsError}</span>
              </div>
            )}

            {securityLogsLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                <span>Loading security activity...</span>
              </div>
            ) : securityLogs.length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-secondary)]">
                No recent security events recorded.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">Action</th>
                      <th className="px-3.5 py-2.5 font-medium">IP Address</th>
                      <th className="px-3.5 py-2.5 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {securityLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[var(--bg-hover)]">
                        <td className="px-3.5 py-2.5 font-medium text-[var(--text-primary)]">
                          <span>{formatSecurityAction(log.action)}</span>
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                          {log.ipAddress ?? "—"}
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                          {formatDateTime(log.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* USAGE & PLAN TAB */}
      {activeTab === "usage" && (
        <div
          role="tabpanel"
          id="account-panel-usage"
          aria-labelledby="account-tab-usage"
          className="grid grid-cols-1 gap-5 lg:grid-cols-2"
        >
          <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Usage Breakdown</h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Current billing period quota and compute consumption.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">{periodLabel}</span>
                <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                  {usage.solvesUsed} / {usageLimitText}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--accent-soft-bg)]">
                <div
                  className="h-full rounded-full bg-[var(--accent-solid)] transition-all duration-300"
                  style={{ width: `${usagePct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                <div className="text-xs text-[var(--text-secondary)]">CPU seconds used</div>
                <div className="font-mono-tabular mt-1 text-base font-semibold text-[var(--text-primary)]">
                  {usage.cpuSecondsUsed.toFixed(2)}s
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                <div className="text-xs text-[var(--text-secondary)]">Geo routes used</div>
                <div className="font-mono-tabular mt-1 text-base font-semibold text-[var(--text-primary)]">
                  {usage.geoRoutesUsed.toLocaleString()}
                </div>
              </div>
            </div>
          </section>

          <section className="flex flex-col justify-between space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">Current Plan</h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Subscription tier and solver resource limits.
                  </p>
                </div>
                <span className="rounded-full bg-[var(--accent-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]">
                  {plan.name}
                </span>
              </div>

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {plan.name}
                  </span>
                  <span className="font-mono-tabular text-xs font-medium text-[var(--text-secondary)]">
                    {formatPlanPrice(plan.id, plan.priceVndMonth)}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Max customers</dt>
                    <dd className="font-mono-tabular font-medium text-[var(--text-primary)]">
                      {plan.maxN}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Max time limit</dt>
                    <dd className="font-mono-tabular font-medium text-[var(--text-primary)]">
                      {plan.maxTimeLimitSec}s
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Rate limit</dt>
                    <dd className="font-mono-tabular font-medium text-[var(--text-primary)]">
                      {plan.rateLimitPerMin}/min
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Retention</dt>
                    <dd className="font-mono-tabular font-medium text-[var(--text-primary)]">
                      {plan.historyRetentionDays}d
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveNav("pricing")}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95"
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span>Manage Plan</span>
              </button>
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)] lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Data Portability
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Download a JSON snapshot of your profile, plan, preferences, usage, and API key metadata.
                </p>
              </div>
              <button
                type="button"
                disabled={exportBusy}
                onClick={() => void handleExportData()}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:opacity-50"
              >
                {exportBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Export my data (.json)</span>
              </button>
            </div>
            {exportError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{exportError}</span>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Recent Security Activity
              </h2>
            </div>

            {securityLogsError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{securityLogsError}</span>
              </div>
            )}

            {securityLogsLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                <span>Loading security activity...</span>
              </div>
            ) : securityLogs.length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-secondary)]">
                No recent security events recorded.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-medium">Action</th>
                      <th className="px-3.5 py-2.5 font-medium">IP Address</th>
                      <th className="px-3.5 py-2.5 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)]">
                    {securityLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[var(--bg-hover)]">
                        <td className="px-3.5 py-2.5 font-medium text-[var(--text-primary)]">
                          <span>{formatSecurityAction(log.action)}</span>
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                          {log.ipAddress ?? "—"}
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                          {formatDateTime(log.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* DANGER ZONE TAB */}
      {activeTab === "danger" && (
        <div
          role="tabpanel"
          id="account-panel-danger"
          aria-labelledby="account-tab-danger"
          className="max-w-2xl"
        >
          <section className="space-y-4 rounded-xl border border-[var(--danger)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
            <div className="flex items-start gap-3 rounded-lg bg-[var(--danger-soft-bg)] p-4 text-[var(--danger-soft-text)]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold">
                  Permanent Account Deletion
                </h2>
                <p className="text-xs leading-relaxed">
                  Deleting your account is permanent and cannot be undone. All active sessions,
                  saved preferences, API keys, and personal profile data will be removed immediately.
                  Consider exporting your data from the Usage &amp; Plan tab first.
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleDeleteAccount(e)} className="space-y-3.5">
              <div>
                <label
                  htmlFor="delete-confirm-email"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]"
                >
                  Type <span className="font-mono-tabular font-semibold">{user.email}</span> to confirm
                </label>
                <input
                  id="delete-confirm-email"
                  type="email"
                  autoComplete="off"
                  value={deleteEmail}
                  onChange={(e) => {
                    setDeleteEmail(e.target.value);
                    setDeleteError(null);
                  }}
                  placeholder={user.email}
                  className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--danger)] focus:outline-none"
                />
              </div>

              {user.hasPassword && (
                <div>
                  <label
                    htmlFor="delete-confirm-password"
                    className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Current password
                  </label>
                  <input
                    id="delete-confirm-password"
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => {
                      setDeletePassword(e.target.value);
                      setDeleteError(null);
                    }}
                    placeholder="Enter your password"
                    className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--danger)] focus:outline-none"
                  />
                </div>
              )}

              {deleteError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{deleteError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmitDelete}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--danger)] px-4 text-xs font-medium text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleteBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>Delete Account Permanently</span>
              </button>
            </form>
          </section>
        </div>
      )}
    </PageShell>
  );
}
