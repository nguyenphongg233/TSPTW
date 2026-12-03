"use client";

import Link from "next/link";
import { ArrowLeft, History } from "lucide-react";
import { RunHistoryPanel } from "../../components/history/RunHistoryPanel";

export default function HistoryPage() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-workbench)] px-5">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Studio
          </Link>
          <div className="h-4 w-px bg-[var(--border-subtle)]" />
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[var(--accent-brand)]" />
            <h1 className="text-sm font-semibold tracking-tight">Run History &amp; Comparison</h1>
          </div>
        </div>
        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
          TSPTW Studio · SQLite Run Store
        </span>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto h-full max-w-7xl">
          <RunHistoryPanel fullPage />
        </div>
      </main>
    </div>
  );
}
