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
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-surface)] text-[var(--text-primary)] lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
      {/* Mobile top bar + compact real map strip */}
      <div className="flex flex-col lg:hidden">
        <header className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5">
          <Link href="/" className="inline-flex items-center">
            <BrandLogo variant="lockup" size="sm" />
          </Link>
          <Link
            href={backHref}
            className="text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            {backLabel}
          </Link>
        </header>
        <div className="relative h-32 w-full overflow-hidden border-b border-[var(--border-subtle)]">
          <AuthHanoiMap compact />
        </div>
      </div>

      {/* Desktop left column: real MapLibre GL Hanoi map (58%) */}
      <aside className="relative hidden overflow-hidden border-r border-[var(--border-subtle)] bg-[#F4F2EE] dark:bg-[#180E11] lg:block">
        <AuthHanoiMap />

        {/* Subtle top gradient scrim for bare brand mark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[var(--bg-surface)]/80 via-[var(--bg-surface)]/35 to-transparent"
        />
        <Link
          href="/"
          className="absolute top-7 left-8 z-10 inline-flex items-center focus-visible:outline-none"
        >
          <BrandLogo variant="lockup" size="sm" />
        </Link>

        {/* Subtle bottom gradient scrim for bare location caption */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[var(--bg-surface)]/88 via-[var(--bg-surface)]/45 to-transparent"
        />
        <div className="pointer-events-none absolute bottom-7 left-8 z-10 space-y-0.5">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            Số 1 Đại Cồ Việt, Hà Nội
          </p>
          <p className="font-mono-tabular text-xs text-[var(--text-secondary)]">
            21.0041°N, 105.8438°E
          </p>
        </div>
      </aside>

      {/* Right column: quiet frameless auth surface (42%) */}
      <main className="flex min-h-[calc(100vh-11.5rem)] flex-col bg-[var(--bg-surface)] px-6 py-6 sm:px-10 lg:min-h-screen lg:px-12 lg:py-7">
        <header className="hidden items-center justify-end lg:flex">
          <Link
            href={backHref}
            className="text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            {backLabel}
          </Link>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center py-8">
          <div className="w-full max-w-[360px]">{children}</div>
        </div>

        <footer className="text-center text-xs text-[var(--text-secondary)]">
          TSPTW Studio, Hanoi University of Science and Technology
        </footer>
      </main>
    </div>
  );
}
