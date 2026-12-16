"use client";

import React from "react";

export interface KpiCardProps {
  /** Uppercase muted KPI label (12px/500 tracking-wide). */
  label: string;
  /** Formatted primary KPI metric (24px/600 tabular-nums). */
  value: React.ReactNode;
  /** Supporting comparison or secondary metric line. */
  subtext?: React.ReactNode;
  /** Line icon rendered inside a rounded HUST red-tint square. */
  icon: React.ReactNode;
  /** Optional status chip displayed beside or below the value. */
  statusChip?: React.ReactNode;
  /** Show skeleton shimmer while solver metrics are initializing. */
  loading?: boolean;
  /** Optional click handler (e.g. jump to first violated stop). */
  onClick?: () => void;
  title?: string;
}

/**
 * Floating KPI summary card in AdFlux style with soft shadow and hover lift.
 */
export function KpiCard({
  label,
  value,
  subtext,
  icon,
  statusChip,
  loading = false,
  onClick,
  title,
}: KpiCardProps) {
  const content = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
          {label}
        </div>
        {loading ? (
          <div className="mt-2 space-y-1.5" aria-busy="true" aria-label={`Loading ${label}`}>
            <div className="h-7 w-24 animate-pulse rounded-md bg-[var(--bg-subtle)]" />
            <div className="h-3.5 w-16 animate-pulse rounded bg-[var(--bg-subtle)]" />
          </div>
        ) : (
          <>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="tabular-nums text-[24px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                {value}
              </span>
              {statusChip}
            </div>
            {subtext !== undefined && subtext !== null && (
              <div className="mt-1 truncate text-xs text-[var(--text-secondary)]">{subtext}</div>
            )}
          </>
        )}
      </div>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent)]">
        {icon}
      </div>
    </div>
  );

  const cardClasses =
    "w-full rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-[var(--shadow-xs)] transition-all duration-150 hover:-translate-y-[1px] hover:shadow-[var(--shadow-float)]";

  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={title} className={`${cardClasses} cursor-pointer`}>
        {content}
      </button>
    );
  }

  return (
    <div title={title} className={cardClasses}>
      {content}
    </div>
  );
}
