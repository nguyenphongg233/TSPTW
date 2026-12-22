"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, Compass, Loader2, Mail } from "lucide-react";
import { requestPasswordReset } from "@/lib/api-client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);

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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-app)] px-4 py-10 text-[var(--text-primary)]">
      <div className="mb-4 w-full max-w-[400px]">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to sign in</span>
        </Link>
      </div>

      <div className="w-full max-w-[400px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-float)]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
            <Compass className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-base font-semibold text-[var(--text-primary)]">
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
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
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
                  className="h-9 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--accent-solid)] px-3 text-xs font-medium text-[var(--cta-primary-text)] transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Send reset link</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
