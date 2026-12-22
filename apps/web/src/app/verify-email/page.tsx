"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Compass, Loader2 } from "lucide-react";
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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-app)] px-4 py-10 text-[var(--text-primary)]">
      <div className="w-full max-w-[400px] space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-float)]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
            <Compass className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-base font-semibold text-[var(--text-primary)]">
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
          className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-[var(--accent-solid)] px-3 text-xs font-medium text-[var(--cta-primary-text)] hover:opacity-95"
        >
          Back to TSPTW Studio
        </Link>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] text-xs text-[var(--text-secondary)]">
          Loading verification...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
