import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { EmptyStateGraphic } from "@/components/brand/BrandIllustrations";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-app)] px-6 py-12 text-center text-[var(--text-primary)]">
      <div className="mb-8">
        <Link href="/" className="inline-flex items-center">
          <BrandLogo variant="lockup" size="md" subtitle="HUST Route Optimization" />
        </Link>
      </div>

      <div className="flex w-full max-w-md flex-col items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-8 py-10 shadow-[var(--shadow-shell)]">
        <EmptyStateGraphic variant="not-found" className="mb-4" />

        <span className="font-mono-tabular mb-3 inline-flex items-center rounded-full bg-[var(--accent-soft-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-soft-text)]">
          Error 404
        </span>

        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          Page not found
        </h1>

        <p className="mt-2 max-w-sm text-sm leading-relaxed text-[var(--text-secondary)]">
          The route you requested does not exist in TSPTW Studio. Return to the main workspace to
          load a benchmark, inspect schedules, or run the solver.
        </p>

        <div className="mt-6">
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--cta-primary)] px-4 text-sm font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to TSPTW Studio</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
