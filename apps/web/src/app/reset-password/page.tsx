"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Lock } from "lucide-react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { BrandLogo } from "@/components/brand/BrandLogo";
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
    <div className="w-full max-w-[420px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-float)]">
      <div className="flex items-center gap-3">
        <BrandLogo variant="mark" size="md" />
        <div>
          <h1 className="text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Reset password
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Choose a new password for your account.
          </p>
        </div>
      </div>

      {!token && !successMessage && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Invalid or missing password reset token. Please request a new link.</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage ? (
        <div className="mt-4 space-y-3">
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--success-soft-bg)] px-3 py-2.5 text-xs text-[var(--success-soft-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <Link
            href="/login"
            className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-[var(--cta-primary)] px-3 text-[13px] font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)]"
          >
            Sign in with new password
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="reset-new-password"
              className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
            >
              New password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                id="reset-new-password"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
            >
              Confirm new password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                id="reset-confirm-password"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !token}
            className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--cta-primary)] px-3 text-[13px] font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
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
          <div className="flex w-full max-w-[420px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-xs text-[var(--text-secondary)]">
            Loading password reset...
          </div>
        }
      >
        <ResetPasswordContent />
      </Suspense>
    </AuthPageShell>
  );
}
