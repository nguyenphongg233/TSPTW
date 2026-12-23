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
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-surface)] text-[var(--text-primary)] lg:grid-cols-2">
      {/* Left column: airy centered authentication panel */}
      <main className="flex min-h-screen flex-col justify-between bg-[var(--bg-surface)] px-6 py-8 sm:px-12 lg:px-14 xl:px-20">
        <div className="mx-auto my-auto flex w-full max-w-[380px] flex-col py-8">
          <div className="mb-7 flex justify-center">
            <Link
              href="/"
              className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/30 focus-visible:ring-offset-2"
            >
              <BrandLogo variant="lockup" size="md" />
            </Link>
          </div>
          {children}
        </div>

        <footer className="mx-auto flex w-full max-w-[380px] items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
          <span>TSPTW Studio</span>
          <Link
            href={backHref}
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75"
          >
            {backLabel}
          </Link>
        </footer>
      </main>

      {/* Right column: floating rounded card framing TSPTW 3D artwork */}
      <aside className="hidden bg-[var(--bg-surface)] lg:flex lg:p-6 xl:p-8">
        <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[#F3F4F6] dark:bg-[#1B1114]">
          <div className="relative z-10 mx-auto max-w-[440px] px-8 pt-10 text-center xl:pt-12">
            <h2 className="text-[24px] font-bold leading-[1.2] tracking-[-0.02em] text-[#181818] dark:text-[#F7EDF0] xl:text-[26px]">
              Smarter Routing Starts Here
            </h2>
            <p className="mt-2.5 text-[13.5px] leading-[1.55] text-[#52525B] dark:text-[#C6B1B6]">
              Plan delivery sequences with strict time windows, inspect schedule slack, and
              dispatch feasible routes.
            </p>
          </div>

          <div className="relative mt-4 flex-1 overflow-hidden">
            <img
              src="/images/auth-hero-3d.jpg"
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pointer-events-none h-full w-full select-none object-cover object-center dark:brightness-90 dark:contrast-105"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#F3F4F6] via-[#F3F4F6]/65 to-transparent dark:from-[#1B1114] dark:via-[#1B1114]/65"
            />
          </div>
        </div>
      </aside>
    </div>
  );
}
