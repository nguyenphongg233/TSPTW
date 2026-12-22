"use client";

import React from "react";
import Link from "next/link";
import { Activity, ArrowLeft, Cpu, Map as MapIcon } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { AuthRouteBackdrop } from "@/components/brand/BrandIllustrations";

export interface AuthPageShellProps {
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
}

const HIGHLIGHTS = [
  {
    icon: Cpu,
    title: "C++20 ALNS-4VND-EP Engine",
    description: "Feasibility-preserving neighborhood search up to N = 1,000 stops.",
  },
  {
    icon: MapIcon,
    title: "64-Province OSRM Street Maps",
    description: "Real road-network travel matrices across Vietnam with instant fallback.",
  },
  {
    icon: Activity,
    title: "Live SSE Replay & Verification",
    description: "Real-time route streaming, edge diffs, and Gantt window validation.",
  },
] as const;

export function AuthPageShell({
  children,
  backHref = "/",
  backLabel = "Back to TSPTW Studio",
}: AuthPageShellProps) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-app)] text-[var(--text-primary)] lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <aside
        className="relative hidden flex-col justify-between overflow-hidden border-r bg-[#1A0F12] px-10 py-10 text-[#F7EDF0] lg:flex xl:px-14"
        style={{ borderColor: "rgba(255, 232, 236, 0.11)" }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full"
          style={{
            background: "radial-gradient(circle, rgba(200, 16, 46, 0.24) 0%, transparent 70%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -right-24 h-[360px] w-[360px] rounded-full"
          style={{
            background: "radial-gradient(circle, rgba(200, 16, 46, 0.14) 0%, transparent 70%)",
          }}
        />

        <div className="relative z-10">
          <Link href="/" className="inline-flex rounded-lg focus-visible:outline-none">
            <BrandLogo
              variant="lockup"
              size="lg"
              inverted
              subtitle="Hanoi University of Science and Technology"
            />
          </Link>
        </div>

        <div className="relative z-10 my-8 space-y-6">
          <div className="max-w-lg space-y-3">
            <span
              className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: "rgba(200, 16, 46, 0.25)",
                borderColor: "rgba(253, 164, 175, 0.35)",
                color: "#FDA4AF",
              }}
            >
              IT4663 · Operations Research Workbench
            </span>
            <h1 className="text-3xl font-semibold leading-[1.16] tracking-[-0.025em] text-[#F7EDF0] xl:text-[34px]">
              Route optimization engineered for tight time windows.
            </h1>
          </div>

          <AuthRouteBackdrop tone="dark" className="w-full max-w-[540px]" />
        </div>

        <ul className="relative z-10 grid grid-cols-1 gap-3.5 xl:grid-cols-3">
          {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
            <li
              key={title}
              className="flex flex-col gap-2 rounded-lg border p-3.5"
              style={{
                backgroundColor: "#231519",
                borderColor: "rgba(255, 232, 236, 0.10)",
              }}
            >
              <div
                className="flex h-7 w-7 items-center justify-center rounded-md border"
                style={{
                  backgroundColor: "rgba(200, 16, 46, 0.22)",
                  borderColor: "rgba(253, 164, 175, 0.28)",
                  color: "#FDA4AF",
                }}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.85} />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#F7EDF0]">{title}</p>
                <p className="text-xs leading-relaxed text-[#C6B1B6]">{description}</p>
              </div>
            </li>
          ))}
        </ul>
      </aside>

      <main className="flex min-h-screen flex-col px-6 py-8 sm:px-10">
        <div className="flex items-center justify-between gap-4">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backLabel}</span>
          </Link>
          <div className="lg:hidden">
            <Link href="/" className="inline-flex items-center">
              <BrandLogo variant="lockup" size="sm" />
            </Link>
          </div>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center py-8">{children}</div>

        <footer className="text-center text-xs text-[var(--text-secondary)]">
          TSPTW Studio · Open &amp; Closed Time-Window Route Optimization
        </footer>
      </main>
    </div>
  );
}
