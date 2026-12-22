"use client";

import React, { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { sanitizeClientNextPath } from "@/lib/api-client";

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const nextPath = sanitizeClientNextPath(searchParams.get("next"));
  const oauthError = searchParams.get("error");

  return (
    <AuthCard
      mode="login"
      onModeChange={(nextMode) => {
        if (nextMode === "register") {
          router.replace(`/register?next=${encodeURIComponent(nextPath)}`);
        }
      }}
      nextPath={nextPath}
      initialError={oauthError}
      embedded
      onSuccess={() => router.push(nextPath)}
    />
  );
}

export default function LoginPage() {
  return (
    <AuthPageShell>
      <Suspense
        fallback={
          <div className="flex w-full max-w-[420px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-xs text-[var(--text-secondary)]">
            Loading sign-in...
          </div>
        }
      >
        <LoginPageContent />
      </Suspense>
    </AuthPageShell>
  );
}
