"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { confirmEmailVerification } from "@/lib/api-client";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const startedRef = useRef(false);

  const [state, setState] = useState<"loading" | "verified" | "error">("loading");
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    if (!token) {
      setState("error");
      setMessage("Verification token is missing from the link.");
      return;
    }

    void confirmEmailVerification(token)
      .then((res) => {
        setState("verified");
        setMessage(res.message);
      })
      .catch((err) => {
        setState("error");
        setMessage(
          err instanceof Error ? err.message : "Unable to verify your email address.",
        );
      });
  }, [token]);

  return (
    <div className="w-full max-w-[420px] space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-float)]">
      <div className="flex items-center gap-3">
        <BrandLogo variant="mark" size="md" />
        <div>
          <h1 className="text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Email Verification
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">TSPTW Studio</p>
        </div>
      </div>

      {state === "loading" && (
        <div className="flex items-center gap-2 rounded-lg bg-[var(--info-soft-bg)] px-3 py-3 text-xs text-[var(--info-soft-text)]">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>Verifying your email address...</span>
        </div>
      )}

      {state === "verified" && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg bg-[var(--success-soft-bg)] px-3 py-3 text-xs text-[var(--success-soft-text)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message || "Your email address has been verified."}</span>
        </div>
      )}

      {state === "error" && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-[var(--danger-soft-bg)] px-3 py-3 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message || "Verification link is invalid or expired."}</span>
        </div>
      )}

      <Link
        href="/"
        className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-[var(--cta-primary)] px-3 text-[13px] font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)]"
      >
        Back to TSPTW Studio
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <AuthPageShell backHref="/" backLabel="Back to TSPTW Studio">
      <Suspense
        fallback={
          <div className="flex w-full max-w-[420px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-xs text-[var(--text-secondary)]">
            Loading verification...
          </div>
        }
      >
        <VerifyEmailContent />
      </Suspense>
    </AuthPageShell>
  );
}
