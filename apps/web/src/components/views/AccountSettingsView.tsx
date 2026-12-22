"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  MailCheck,
  Monitor,
  ShieldAlert,
  Trash2,
  User,
} from "lucide-react";
import type { SessionItem } from "@tsptw/shared";
import { PageHeader, PageShell } from "@/components/ui/primitives";
import {
  changePassword,
  listSessions,
  requestEmailVerification,
  revokeSession,
} from "../../lib/api-client";
import { useAuthStore } from "../../store/auth-store";
import { useWorkbenchStore } from "../../store/workbench-store";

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

export function AccountSettingsView() {
  const authenticated = useAuthStore((s) => s.authenticated);
  const user = useAuthStore((s) => s.user);
  const plan = useAuthStore((s) => s.plan);
  const usage = useAuthStore((s) => s.usage);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);
  const setToast = useWorkbenchStore((s) => s.setToast);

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

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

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

  const initials =
    user.displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
      .join("") || "U";

  const usageLimitText = usage.solvesLimit === null ? "∞" : String(usage.solvesLimit);
  const usagePct =
    usage.solvesLimit && usage.solvesLimit > 0
      ? Math.min(100, Math.round((usage.solvesUsed / usage.solvesLimit) * 100))
      : 0;
  const periodLabel = usage.periodType === "day" ? "Solves today" : "Solves this month";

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
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : "Failed to revoke session");
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="Account & Security"
        description="Manage your profile, email verification, usage quotas, password, and active sessions."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Profile Card */}
        <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-sm font-semibold text-[var(--accent-soft-text)]">
              {initials}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {user.displayName}
              </h2>
              <p className="truncate text-xs text-[var(--text-secondary)]">{user.email}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="rounded-full border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)] capitalize">
                  {user.role}
                </span>
                <span className="rounded-full bg-[var(--info-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--info-soft-text)]">
                  {plan.name}
                </span>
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
            </div>
          </div>

          {!user.emailVerifiedAt && (
            <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">
                  Verify your email address to protect your account.
                </span>
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={() => void handleRequestVerification()}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:opacity-50"
                >
                  {verifyBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MailCheck className="h-3.5 w-3.5" />
                  )}
                  <span>Send verification link</span>
                </button>
              </div>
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

        {/* Usage Breakdown Card */}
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

        {/* Change Password Card */}
        <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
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
                  className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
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
                className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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

        {/* Active Sessions Table */}
        <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)] lg:col-span-2">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Active Sessions</h2>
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
      </div>
    </PageShell>
  );
}
