"use client";

import React, { useEffect, useState } from "react";
import { MapPin, Sparkles, X } from "lucide-react";
import {
  generateRandomInstance,
  type RandomCity,
  type RandomTightness,
} from "@/lib/random-instance";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import { useWorkbenchStore } from "@/store/workbench-store";

export interface QuickGeneratorModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickGeneratorModal({ open, onClose }: QuickGeneratorModalProps) {
  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const language = usePreferencesStore((s) => s.prefs.language);

  const [mode, setMode] = useState<"geo" | "2d">("geo");
  const [city, setCity] = useState<RandomCity>("hanoi");
  const [count, setCount] = useState<10 | 25 | 50>(25);
  const [tightness, setTightness] = useState<RandomTightness>("medium");
  const [routeMode, setRouteMode] = useState<"closed" | "open">("closed");
  const [seed, setSeed] = useState<number>(42);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleGenerate = () => {
    const instance = generateRandomInstance({
      mode,
      city: mode === "geo" ? city : undefined,
      count,
      tightness,
      routeMode,
      seed: Number.isFinite(seed) ? seed : 42,
    });
    setInstance(
      instance,
      `Generated feasible ${mode === "geo" ? "street map" : "2D"} instance (${count} stops, ${tightness} windows, seed ${seed}).`,
    );
    setWorkspaceTab("map");
    setToast({
      kind: "info",
      text: `Loaded ${count}-stop ${tightness} ${routeMode.toUpperCase()} instance.`,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick random instance generator"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <Sparkles strokeWidth={1.75} className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {getUiLabel(language, "quickGenTitle")}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {getUiLabel(language, "quickGenDesc")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close generator"
            className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5 text-xs">
          <div>
            <span className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              Workspace Mode
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("geo")}
                className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors ${
                  mode === "geo"
                    ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>Street Map</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("2d")}
                className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors ${
                  mode === "2d"
                    ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <span>2D Euclidean</span>
              </button>
            </div>
          </div>

          {mode === "geo" && (
            <div>
              <span className="mb-1.5 block font-medium text-[var(--text-secondary)]">City</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "hanoi", label: "Hà Nội" },
                    { id: "hcmc", label: "TP.HCM" },
                    { id: "danang", label: "Đà Nẵng" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCity(item.id)}
                    className={`h-8 cursor-pointer rounded-lg border font-medium transition-colors ${
                      city === item.id
                        ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="mb-1.5 block font-medium text-[var(--text-secondary)]">Stops</span>
              <div className="grid grid-cols-3 gap-1.5">
                {([10, 25, 50] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={`tabular-nums h-8 cursor-pointer rounded-lg border font-medium transition-colors ${
                      count === n
                        ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block font-medium text-[var(--text-secondary)]">
                Route Type
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["closed", "open"] as const).map((rm) => (
                  <button
                    key={rm}
                    type="button"
                    onClick={() => setRouteMode(rm)}
                    className={`h-8 cursor-pointer rounded-lg border font-medium capitalize transition-colors ${
                      routeMode === rm
                        ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {rm}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              Time Window Tightness
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "tight", label: "Tight" },
                  { id: "medium", label: "Medium" },
                  { id: "wide", label: "Wide" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTightness(item.id)}
                  className={`h-8 cursor-pointer rounded-lg border font-medium transition-colors ${
                    tightness === item.id
                      ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label htmlFor="quick-gen-seed" className="font-medium text-[var(--text-secondary)]">
              Random Seed
            </label>
            <input
              id="quick-gen-seed"
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 1)}
              className="font-mono-tabular h-8 w-28 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-right text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {getUiLabel(language, "cancel")}
          </button>
          <button
            type="button"
            data-testid="quick-gen-submit"
            onClick={handleGenerate}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--cta-primary)] px-4 text-xs font-semibold text-[var(--cta-primary-text)] hover:bg-[var(--cta-primary-hover)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{getUiLabel(language, "generateInstance")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
