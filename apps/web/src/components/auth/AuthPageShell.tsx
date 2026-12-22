"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
    <div className="relative flex min-h-screen flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--border-row) 1px, transparent 1px), linear-gradient(to bottom, var(--border-row) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
          maskImage: "radial-gradient(ellipse 65% 55% at 50% 42%, black 20%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 65% 55% at 50% 42%, black 20%, transparent 100%)",
        }}
      />

      <header className="relative z-10 w-full">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
          <Link href="/" className="inline-flex items-center rounded-md focus-visible:outline-none">
            <BrandLogo variant="lockup" size="sm" />
          </Link>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backLabel}</span>
          </Link>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="flex w-full max-w-[400px] justify-center">{children}</div>
      </main>

      <footer className="relative z-10 pb-6 text-center text-xs text-[var(--text-secondary)]">
        TSPTW Studio · Hanoi University of Science and Technology
      </footer>
    </div>
  );
}
