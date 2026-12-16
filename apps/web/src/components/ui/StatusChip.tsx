"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Info, Sparkles, XCircle } from "lucide-react";

export type StatusChipVariant =
  | "feasible"
  | "tight"
  | "violated"
  | "selected"
  | "info"
  | "neutral"
  | "accent";

export interface StatusChipProps {
  /** Semantic status tone: green feasible, amber tight, red violated, blue selected/info, neutral default. */
  variant: StatusChipVariant;
  /** Visible pill text. */
  label: string;
  /** Optional leading icon matching status tone (ensures state is never color-only). */
  showIcon?: boolean;
  className?: string;
  title?: string;
}

const VARIANT_CLASSES: Record<StatusChipVariant, string> = {
  feasible:
    "border-[var(--status-feasible)]/30 bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]",
  tight:
    "border-[var(--warning-soft-text)]/25 bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]",
  violated:
    "border-[var(--danger-soft-text)]/25 bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]",
  selected:
    "border-[var(--info-soft-text)]/25 bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
  info:
    "border-[var(--info-soft-text)]/25 bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]",
  neutral:
    "border-[var(--border-subtle)] bg-[var(--neutral-soft-bg)] text-[var(--neutral-soft-text)]",
  accent:
    "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]",
};

/**
 * Reusable pill badge adhering to research-workbench semantic tokens (>= 4.5:1 AA contrast).
 */
export function StatusChip({
  variant,
  label,
  showIcon = false,
  className = "",
  title,
}: StatusChipProps) {
  const Icon =
    variant === "feasible"
      ? CheckCircle2
      : variant === "tight"
        ? AlertTriangle
        : variant === "violated"
          ? XCircle
          : variant === "accent"
            ? Sparkles
            : Info;

  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium leading-[1.4] tabular-nums ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {showIcon && <Icon strokeWidth={1.6} className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
