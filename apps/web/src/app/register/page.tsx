"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { sanitizeClientNextPath } from "@/lib/api-client";

function RegisterPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const nextPath = sanitizeClientNextPath(searchParams.get("next"));
  const oauthError = searchParams.get("error");

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-app)] px-4 py-10 text-[var(--text-primary)]">
      <div className="mb-4 w-full max-w-[400px]">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to TSPTW Studio</span>
        </Link>
      </div>

      <AuthCard
        mode="register"
        onModeChange={(nextMode) => {
          if (nextMode === "login") {
            router.replace(`/login?next=${encodeURIComponent(nextPath)}`);
          }
        }}
        nextPath={nextPath}
        initialError={oauthError}
        onSuccess={() => router.push(nextPath)}
      />
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] text-xs text-[var(--text-secondary)]">
          Loading sign-up...
        </div>
      }
    >
      <RegisterPageContent />
    </Suspense>
  );
}
