"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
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
    <div className="w-full space-y-5">
      <div className="space-y-1.5">
        <h1 className="text-[32px] font-bold leading-[1.15] tracking-[-0.03em] text-[var(--text-primary)]">
          Email verification
        </h1>
        <p className="text-[14px] font-medium text-[var(--text-primary)]">
          Confirming your account email address
        </p>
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
        className="inline-flex h-[44px] w-full items-center justify-center rounded-full bg-[#C8102E] px-4 text-[14px] font-semibold text-white transition-all hover:bg-[#A20D25]"
      >
        Back to Studio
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
