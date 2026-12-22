"use client";

import React from "react";
import Link from "next/link";
import { AuthHanoiMap } from "@/components/auth/AuthHanoiMap";
import { BrandLogo } from "@/components/brand/BrandLogo";

export interface AuthPageShellProps {
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
}

export function AuthPageShell({
  children,
  backHref = "/",
  backLabel = "Back to Studio",
}: AuthPageShellProps) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Full-bleed monochrome Hanoi street fabric */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <AuthHanoiMap />
      </div>

      {/* Soft radial vignette keeping center airy and perimeter crisp */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            "radial-gradient(ellipse 58% 62% at 50% 50%, var(--bg-app) 12%, transparent 100%)",
          opacity: 0.9,
        }}
      />

      {/* Quiet top bar */}
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6">
        <Link href="/" className="inline-flex items-center focus-visible:outline-none">
          <BrandLogo variant="lockup" size="sm" />
        </Link>
        <Link
          href={backHref}
          className="text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          {backLabel}
        </Link>
      </header>

      {/* Single finely proportioned floating editorial card */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-[400px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 shadow-[0_1px_2px_rgba(24,24,24,0.04),0_16px_40px_-12px_rgba(24,24,24,0.12)]">
          {children}
        </div>
      </main>

      <footer className="relative z-10 pb-6 text-center text-xs text-[var(--text-secondary)]">
        TSPTW Studio, Hanoi University of Science and Technology
      </footer>
    </div>
  );
}
