"use client";

import React, { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, MapPin, Play, Share2, X } from "lucide-react";

export interface GuidedTourModalProps {
  open: boolean;
  onClose: () => void;
}

const TOUR_STEPS = [
  {
    icon: MapPin,
    title: "1. Load or search delivery stops",
    description:
      "Pick a Hanoi/Vietnam map preset, click directly on the map, search street addresses, or import orders in bulk from a CSV file.",
  },
  {
    icon: Clock,
    title: "2. Configure time windows",
    description:
      "Edit earliest (e), latest (l), and service time (s) for every stop in the Stops table. Use Undo/Redo (Cmd/Ctrl+Z) anytime.",
  },
  {
    icon: Play,
    title: "3. Solve & watch live progress",
    description:
      "Run ALNS-4VND-EP (or race multiple solvers side by side) with live SSE streaming, edge diffs, and time-window Gantt validation.",
  },
  {
    icon: Share2,
    title: "4. Export or share with drivers",
    description:
      "Export JSON, CSV, GeoJSON, GPX, PDF reports, or generate a time-limited read-only Driver Share Link with Google Maps navigation.",
  },
] as const;

export function GuidedTourModal({ open, onClose }: GuidedTourModalProps) {
  const [stepIndex, setStepIndex] = useState(0);

  if (!open) return null;

  const current = TOUR_STEPS[stepIndex]!;
  const Icon = current.icon;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  const handleClose = () => {
    setStepIndex(0);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick guide tour"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-float)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
            <Icon className="h-5 w-5" />
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close guide"
            className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{current.title}</h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {current.description}
          </p>
        </div>

        <div className="mt-5 flex items-center gap-1.5">
          {TOUR_STEPS.map((step, idx) => (
            <button
              key={step.title}
              type="button"
              onClick={() => setStepIndex(idx)}
              aria-label={`Step ${idx + 1}`}
              className={`h-1.5 flex-1 cursor-pointer rounded-full transition-colors ${
                idx <= stepIndex ? "bg-[#C8102E]" : "bg-[var(--border-subtle)]"
              }`}
            />
          ))}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={handleClose}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 text-xs font-semibold text-white hover:bg-[#A20D25]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Got it</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 text-xs font-semibold text-white hover:bg-[#A20D25]"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
