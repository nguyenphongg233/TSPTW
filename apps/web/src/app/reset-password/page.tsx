"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { resetPassword } from "@/lib/api-client";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setError(null);

    if (!token) {
      setError("Reset token is missing from the URL.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await resetPassword({ token, newPassword });
      setSuccessMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      <div className="space-y-2 text-center">
        <h1 className="text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-[var(--text-primary)]">
          Reset Password
        </h1>
        <p className="text-[14px] leading-[1.55] text-[var(--text-secondary)]">
          Choose a new password for your account.
        </p>
      </div>

      {!token && !successMessage && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Invalid or missing password reset token. Please request a new link.</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage ? (
        <div className="mt-6 space-y-3">
          <div
            role="status"
            className="flex items-start gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--success-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--success-soft-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <Link
            href="/login"
            className="inline-flex h-[46px] w-full items-center justify-center rounded-[10px] bg-[#C8102E] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#A20D25]"
          >
            Sign in with new password
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-7 space-y-4">
          <div>
            <label
              htmlFor="reset-new-password"
              className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
            >
              New password
            </label>
            <input
              id="reset-new-password"
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="h-[46px] w-full rounded-[10px] border border-[var(--border-strong)] bg-[#F7F9FC] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-colors focus:border-[#C8102E] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15 dark:bg-[var(--bg-app)]"
            />
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
            >
              Confirm new password
            </label>
            <input
              id="reset-confirm-password"
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="h-[46px] w-full rounded-[10px] border border-[var(--border-strong)] bg-[#F7F9FC] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-colors focus:border-[#C8102E] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15 dark:bg-[var(--bg-app)]"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !token}
            className="mt-2 inline-flex h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#C8102E] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#A20D25] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Reset password</span>
          </button>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthPageShell backHref="/login" backLabel="Back to sign in">
      <Suspense
        fallback={
          <div className="flex w-full items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-xs text-[var(--text-secondary)]">
            Loading password reset...
          </div>
        }
      >
        <ResetPasswordContent />
      </Suspense>
    </AuthPageShell>
  );
}
