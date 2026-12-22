"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Mail } from "lucide-react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { requestPasswordReset } from "@/lib/api-client";

function ForgotPasswordContent() {
  const searchParams = useSearchParams();
  const prefilledEmail = searchParams.get("email") ?? "";

  const [email, setEmail] = useState(prefilledEmail);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);

  useEffect(() => {
    if (prefilledEmail) {
      setEmail(prefilledEmail);
    }
  }, [prefilledEmail]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setMessage(null);
    setDevToken(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setError("Please enter your email address.");
      return;
    }

    setLoading(true);
    try {
      const res = await requestPasswordReset(trimmed);
      setMessage(res.message);
      if (res.devToken) {
        setDevToken(res.devToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to request password reset.");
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
            Forgot password
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Enter your email to receive a password reset link.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {message ? (
        <div className="mt-4 space-y-3">
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--success-soft-bg)] px-3 py-2.5 text-xs text-[var(--success-soft-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{message}</span>
          </div>

          {devToken && (
            <div className="rounded-lg bg-[var(--info-soft-bg)] px-3 py-2.5 text-xs text-[var(--info-soft-text)]">
              Dev reset link:{" "}
              <Link
                href={`/reset-password?token=${encodeURIComponent(devToken)}`}
                className="font-medium underline"
              >
                Reset password now
              </Link>
            </div>
          )}

          <Link
            href="/login"
            className="inline-flex h-9 w-full items-center justify-center rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            Return to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="forgot-email"
              className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                maxLength={160}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--cta-primary)] px-3 text-[13px] font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Send reset link</span>
          </button>
        </form>
      )}
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <AuthPageShell backHref="/login" backLabel="Back to sign in">
      <Suspense
        fallback={
          <div className="flex w-full max-w-[420px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-xs text-[var(--text-secondary)]">
            Loading password reset...
          </div>
        }
      >
        <ForgotPasswordContent />
      </Suspense>
    </AuthPageShell>
  );
}
