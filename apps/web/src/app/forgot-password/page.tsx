"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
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
    <div className="w-full">
      <div className="space-y-1.5">
        <h1 className="text-[32px] font-bold leading-[1.15] tracking-[-0.03em] text-[var(--text-primary)]">
          Forgot password
        </h1>
        <p className="text-[14px] font-medium text-[var(--text-primary)]">
          Enter your email to receive a reset link
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {message ? (
        <div className="mt-6 space-y-3">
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
            className="inline-flex h-[44px] w-full items-center justify-center rounded-full border border-[var(--text-primary)] bg-[var(--bg-surface)] px-4 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            Return to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-7 space-y-4">
          <div>
            <label
              htmlFor="forgot-email"
              className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]"
            >
              Email
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-[44px] w-full rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-shadow focus:border-[#C8102E] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 inline-flex h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#C8102E] px-4 text-[14px] font-semibold text-white transition-all hover:bg-[#A20D25] active:scale-[0.995] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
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
