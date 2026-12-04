import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6 text-center text-[var(--text-primary)]">
      <div className="max-w-md space-y-4">
        <p className="font-mono-tabular text-sm font-semibold text-[var(--accent-brand)]">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          The route you requested does not exist in TSPTW Studio. Return to the main workspace to
          load a benchmark, inspect schedules, or run the solver.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center rounded-md bg-[var(--cta-primary)] px-4 py-2 text-sm font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)]"
          >
            Back to TSPTW Studio
          </Link>
        </div>
      </div>
    </main>
  );
}
