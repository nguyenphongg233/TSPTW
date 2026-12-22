"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Globe,
  Lock,
  Map as MapIcon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import type { SolverEngine, UserPreferences } from "@tsptw/shared";
import { PageHeader, PageShell, ToggleSwitch } from "@/components/ui/primitives";
import { useAuthStore } from "@/store/auth-store";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import { useWorkbenchStore } from "@/store/workbench-store";

const THEME_OPTIONS: ReadonlyArray<{ value: UserPreferences["themeMode"]; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const DENSITY_OPTIONS: ReadonlyArray<{ value: UserPreferences["density"]; label: string }> = [
  { value: "comfortable", label: "Comfortable" },
  { value: "compact", label: "Compact" },
];

const LANGUAGE_OPTIONS: ReadonlyArray<{ value: UserPreferences["language"]; label: string }> = [
  { value: "en", label: "English" },
  { value: "vi", label: "Tiếng Việt" },
];

const DISTANCE_UNIT_OPTIONS: ReadonlyArray<{
  value: UserPreferences["distanceUnit"];
  label: string;
}> = [
  { value: "km", label: "km" },
  { value: "m", label: "m" },
  { value: "abstract", label: "abstract" },
];

const TIME_FORMAT_OPTIONS: ReadonlyArray<{
  value: UserPreferences["timeFormat"];
  label: string;
}> = [
  { value: "24h", label: "24h" },
  { value: "12h", label: "12h" },
];

const MAP_STYLE_OPTIONS: ReadonlyArray<{
  value: UserPreferences["mapStyle"];
  label: string;
}> = [
  { value: "positron", label: "Positron" },
  { value: "voyager", label: "Voyager" },
  { value: "dark-matter", label: "Dark Matter" },
];

const SOLVER_OPTIONS: ReadonlyArray<{
  value: SolverEngine;
  label: string;
  description: string;
}> = [
  { value: "alns", label: "ALNS", description: "Adaptive Large Neighborhood Search" },
  { value: "heuristic", label: "Heuristic", description: "Fast VND construction + local search" },
  { value: "ortools_gls", label: "OR-Tools GLS", description: "Guided Local Search metaheuristic" },
  { value: "ortools_cpsat", label: "OR-Tools CP-SAT", description: "Constraint Programming solver" },
];

function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
}: {
  ariaLabel: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`flex-1 cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
              active
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)] ring-1 ring-[var(--border-subtle)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function SettingsView() {
  const prefs = usePreferencesStore((s) => s.prefs);
  const syncing = usePreferencesStore((s) => s.syncing);
  const updatePrefs = usePreferencesStore((s) => s.updatePrefs);
  const resetPrefs = usePreferencesStore((s) => s.resetPrefs);

  const authenticated = useAuthStore((s) => s.authenticated);
  const authUser = useAuthStore((s) => s.user);
  const plan = useAuthStore((s) => s.plan);

  const serverLimits = useWorkbenchStore((s) => s.serverLimits);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [speedInput, setSpeedInput] = useState(String(prefs.defaultSpeedKmh));
  const [circuityInput, setCircuityInput] = useState(String(prefs.defaultCircuity));
  const [timeLimitInput, setTimeLimitInput] = useState(String(prefs.defaultTimeLimitSec));

  useEffect(() => {
    setSpeedInput(String(prefs.defaultSpeedKmh));
  }, [prefs.defaultSpeedKmh]);

  useEffect(() => {
    setCircuityInput(String(prefs.defaultCircuity));
  }, [prefs.defaultCircuity]);

  useEffect(() => {
    setTimeLimitInput(String(prefs.defaultTimeLimitSec));
  }, [prefs.defaultTimeLimitSec]);

  const isAdmin = authUser?.role === "admin";
  const allowedSolvers = new Set<SolverEngine>(plan.allowedSolvers);

  const handleSpeedCommit = () => {
    const parsed = Number(speedInput);
    if (!Number.isFinite(parsed)) {
      setSpeedInput(String(prefs.defaultSpeedKmh));
      return;
    }
    const clamped = Math.min(120, Math.max(5, Math.round(parsed)));
    setSpeedInput(String(clamped));
    if (clamped !== prefs.defaultSpeedKmh) {
      void updatePrefs({ defaultSpeedKmh: clamped }, authenticated);
    }
  };

  const handleCircuityCommit = () => {
    const parsed = Number(circuityInput);
    if (!Number.isFinite(parsed)) {
      setCircuityInput(String(prefs.defaultCircuity));
      return;
    }
    const clamped = Math.min(2.5, Math.max(1.0, Math.round(parsed * 100) / 100));
    setCircuityInput(String(clamped));
    if (clamped !== prefs.defaultCircuity) {
      void updatePrefs({ defaultCircuity: clamped }, authenticated);
    }
  };

  const handleTimeLimitCommit = () => {
    const parsed = Number(timeLimitInput);
    if (!Number.isFinite(parsed)) {
      setTimeLimitInput(String(prefs.defaultTimeLimitSec));
      return;
    }
    const clamped = Math.min(60, Math.max(0.1, Math.round(parsed * 10) / 10));
    setTimeLimitInput(String(clamped));
    if (clamped !== prefs.defaultTimeLimitSec) {
      void updatePrefs({ defaultTimeLimitSec: clamped }, authenticated);
    }
  };

  const handleApplyToWorkspace = () => {
    const workbench = useWorkbenchStore.getState();
    const effectiveTimeLimit = Math.min(serverLimits.maxTimeLimitSec, prefs.defaultTimeLimitSec);
    const effectiveSolver =
      isAdmin || allowedSolvers.has(prefs.defaultSolver) ? prefs.defaultSolver : "alns";

    workbench.updateConfig(
      {
        solver: effectiveSolver,
        timeLimitSec: effectiveTimeLimit,
      },
      { commitImmediately: true },
    );

    if (workbench.instance?.coordinateSource === "geo") {
      workbench.updateGeoMeta({
        speedKmh: prefs.defaultSpeedKmh,
        circuity: prefs.defaultCircuity,
      });
    }

    setToast({
      kind: "info",
      text: `Applied ${effectiveSolver.toUpperCase()} (${effectiveTimeLimit}s) to the current workspace.`,
    });
  };

  const handleResetDefaults = () => {
    void resetPrefs(authenticated);
    setToast({
      kind: "info",
      text: "Preferences reset to defaults.",
    });
  };

  return (
    <PageShell>
      <PageHeader
        title={getUiLabel(prefs.language, "settingsTitle")}
        description={getUiLabel(prefs.language, "settingsDesc")}
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
            <CheckCircle2 strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--success)]" />
            <span>
              {syncing
                ? "Syncing..."
                : authenticated
                  ? "Synced to account"
                  : "Saved on this device"}
            </span>
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Card 1: Appearance */}
        <section
          aria-labelledby="settings-appearance-heading"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]"
        >
          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <Palette strokeWidth={1.5} className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="settings-appearance-heading"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Appearance
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Theme, density, and motion accessibility.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Theme mode
              </label>
              <SegmentedControl
                ariaLabel="Theme mode"
                value={prefs.themeMode}
                options={THEME_OPTIONS}
                onChange={(themeMode) => void updatePrefs({ themeMode }, authenticated)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Table density
              </label>
              <SegmentedControl
                ariaLabel="Table density"
                value={prefs.density}
                options={DENSITY_OPTIONS}
                onChange={(density) => void updatePrefs({ density }, authenticated)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  Reduced motion
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Minimize animations and replay transitions.
                </div>
              </div>
              <ToggleSwitch
                id="settings-reduced-motion"
                ariaLabel="Reduced motion"
                checked={prefs.reducedMotion}
                onChange={(reducedMotion) =>
                  void updatePrefs({ reducedMotion }, authenticated)
                }
              />
            </div>
          </div>
        </section>

        {/* Card 2: Language & Format */}
        <section
          aria-labelledby="settings-language-heading"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]"
        >
          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <Globe strokeWidth={1.5} className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="settings-language-heading"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Language &amp; Format
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Interface language and display units.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Language
              </label>
              <SegmentedControl
                ariaLabel="Language"
                value={prefs.language}
                options={LANGUAGE_OPTIONS}
                onChange={(language) => void updatePrefs({ language }, authenticated)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Distance unit
              </label>
              <SegmentedControl
                ariaLabel="Distance unit"
                value={prefs.distanceUnit}
                options={DISTANCE_UNIT_OPTIONS}
                onChange={(distanceUnit) => void updatePrefs({ distanceUnit }, authenticated)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Time format
              </label>
              <SegmentedControl
                ariaLabel="Time format"
                value={prefs.timeFormat}
                options={TIME_FORMAT_OPTIONS}
                onChange={(timeFormat) => void updatePrefs({ timeFormat }, authenticated)}
              />
            </div>
          </div>
        </section>

        {/* Card 3: Map & Routing Defaults */}
        <section
          aria-labelledby="settings-map-heading"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]"
        >
          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <MapIcon strokeWidth={1.5} className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="settings-map-heading"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Map &amp; Routing Defaults
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Basemap style and fallback speed estimation parameters.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Map style
              </label>
              <SegmentedControl
                ariaLabel="Map style"
                value={prefs.mapStyle}
                options={MAP_STYLE_OPTIONS}
                onChange={(mapStyle) => void updatePrefs({ mapStyle }, authenticated)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-default-speed"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Default speed (km/h)
                </label>
                <input
                  id="settings-default-speed"
                  type="number"
                  min={5}
                  max={120}
                  step={1}
                  value={speedInput}
                  onChange={(e) => setSpeedInput(e.target.value)}
                  onBlur={handleSpeedCommit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSpeedCommit();
                  }}
                  className="tabular-nums h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/25"
                />
                <p className="text-xs text-[var(--text-secondary)]">Range: 5–120 km/h</p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="settings-default-circuity"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Default circuity
                </label>
                <input
                  id="settings-default-circuity"
                  type="number"
                  min={1.0}
                  max={2.5}
                  step={0.05}
                  value={circuityInput}
                  onChange={(e) => setCircuityInput(e.target.value)}
                  onBlur={handleCircuityCommit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCircuityCommit();
                  }}
                  className="tabular-nums h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/25"
                />
                <p className="text-xs text-[var(--text-secondary)]">Range: 1.0–2.5</p>
              </div>
            </div>
          </div>
        </section>

        {/* Card 4: Default Solver Profile */}
        <section
          aria-labelledby="settings-solver-heading"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]"
        >
          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <Cpu strokeWidth={1.5} className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="settings-solver-heading"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Default Solver Profile
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Preferred engine and time budget for new workspaces.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[var(--text-primary)]">
                Default solver
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SOLVER_OPTIONS.map((opt) => {
                  const locked = !isAdmin && !allowedSolvers.has(opt.value);
                  const active = prefs.defaultSolver === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={locked}
                      aria-pressed={active}
                      onClick={() => void updatePrefs({ defaultSolver: opt.value }, authenticated)}
                      className={`flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                        locked
                          ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-tertiary)]"
                          : active
                            ? "cursor-pointer border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                            : "cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold">
                        <span>{opt.label}</span>
                        {locked && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                            <Lock strokeWidth={1.5} className="h-3 w-3" />
                            <span>Plan</span>
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-normal text-[var(--text-secondary)]">
                        {opt.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-default-timelimit"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Default time limit (s)
              </label>
              <input
                id="settings-default-timelimit"
                type="number"
                min={0.1}
                max={60}
                step={0.5}
                value={timeLimitInput}
                onChange={(e) => setTimeLimitInput(e.target.value)}
                onBlur={handleTimeLimitCommit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleTimeLimitCommit();
                }}
                className="tabular-nums h-9 w-full max-w-[200px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/25"
              />
              <p className="text-xs text-[var(--text-secondary)]">
                Current server cap: {serverLimits.maxTimeLimitSec}s
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
              <button
                type="button"
                onClick={handleApplyToWorkspace}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--accent-solid-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
              >
                <SlidersHorizontal strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Apply to current workspace</span>
              </button>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
              >
                <RotateCcw strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Reset to defaults</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
