"use client";

import React from "react";
import Link from "next/link";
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
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-surface)] text-[var(--text-primary)] lg:grid-cols-[minmax(390px,40%)_minmax(0,60%)]">
      {/* Left column: crisp white form column (Maze-style 40%) */}
      <main className="flex min-h-screen flex-col justify-between bg-[var(--bg-surface)] px-7 py-8 sm:px-12 lg:px-14 xl:px-20">
        <header className="flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center focus-visible:outline-none">
            <BrandLogo variant="lockup" size="sm" />
          </Link>
        </header>

        <div className="my-auto flex w-full max-w-[360px] flex-col py-10">{children}</div>

        <footer className="flex items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
          <span>TSPTW Studio</span>
          <Link
            href={backHref}
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75"
          >
            {backLabel}
          </Link>
        </footer>
      </main>

      {/* Right column: seamless full-bleed studio-lit 3D isometric artwork (60%) */}
      <aside className="relative hidden select-none overflow-hidden bg-[#F4F4F6] dark:bg-[#180E11] lg:block">
        <img
          src="/images/auth-hero-3d.jpg"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none h-full w-full select-none object-cover object-center dark:brightness-90 dark:contrast-105"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-40 bg-gradient-to-r from-[var(--bg-surface)] via-[var(--bg-surface)]/60 to-transparent"
        />
      </aside>
    </div>
  );
}
