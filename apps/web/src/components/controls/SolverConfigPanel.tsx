"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Dices,
  HelpCircle,
  Lock,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Sliders,
} from "lucide-react";
import type { SolverConfig } from "@tsptw/shared";
import { ToggleSwitch } from "@/components/ui/primitives";
import { formatClockTime, parseClockTime } from "@/lib/geo-time";
import {
  DEFAULT_CONFIG,
  getModifiedParams,
  PARAM_BY_KEY,
  PARAM_GROUPS,
  PARAM_SCHEMA,
  SOLVER_PRESETS,
  validateSingleParam,
  validateSolverConfig,
  type ParamGroupId,
  type ParamSchemaEntry,
} from "@/lib/solver-params";
import { useWorkbenchStore } from "@/store/workbench-store";

interface NumericParamControlProps {
  entry: ParamSchemaEntry;
  value: number;
  disabled: boolean;
  disabledReason: string | null;
  externalError?: string;
  onCommit: (next: number) => void;
  onFieldError: (err: string | null) => void;
  inputRef?: (el: HTMLInputElement | null) => void;
}

function NumericParamControl({
  entry,
  value,
  disabled,
  disabledReason,
  externalError,
  onCommit,
  onFieldError,
  inputRef,
}: NumericParamControlProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(String(value));
    setLocalError(null);
  }, [value]);

  const stepVal = entry.step ?? (entry.type === "integer" ? 1 : 0.1);

  const commitText = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      const msg = `${entry.label} is required`;
      setLocalError(msg);
      onFieldError(msg);
      return;
    }
    const parsed = Number(trimmed);
    const err = validateSingleParam(entry, parsed);
    if (err) {
      setLocalError(err);
      onFieldError(err);
      return;
    }
    setLocalError(null);
    onFieldError(null);
    onCommit(entry.type === "integer" ? Math.round(parsed) : parsed);
  };

  const stepBy = (dir: 1 | -1) => {
    if (disabled) return;
    const base = Number.isFinite(Number(draft)) ? Number(draft) : value;
    const rawNext = base + dir * stepVal;
    const rounded =
      entry.type === "integer"
        ? Math.round(rawNext)
        : Number(rawNext.toFixed(6));
    const min = entry.min ?? -Infinity;
    const max = entry.max ?? Infinity;
    const clamped = Math.max(min, Math.min(max, rounded));
    setDraft(String(clamped));
    setLocalError(null);
    onFieldError(null);
    onCommit(clamped);
  };

  const shownError = localError ?? externalError ?? null;

  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <div className="flex flex-1 items-center rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => stepBy(-1)}
            aria-label={`Decrease ${entry.label}`}
            title={disabledReason ?? `Decrease by ${stepVal}`}
            className="flex h-7 w-7 shrink-0 items-center justify-center border-r border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus strokeWidth={1.75} className="h-3 w-3" />
          </button>

          <input
            ref={inputRef}
            id={`param-${entry.key}`}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            aria-label={entry.label}
            aria-invalid={shownError ? "true" : "false"}
            title={disabledReason ?? undefined}
            value={draft}
            onChange={(e) => {
              const next = e.target.value;
              setDraft(next);
              const parsed = Number(next.trim());
              if (next.trim() === "" || !Number.isFinite(parsed)) {
                const msg = `${entry.label} must be a valid number`;
                setLocalError(msg);
                onFieldError(msg);
              } else {
                const err = validateSingleParam(entry, parsed);
                setLocalError(err);
                onFieldError(err);
                if (!err) {
                  onCommit(entry.type === "integer" ? Math.round(parsed) : parsed);
                }
              }
            }}
            onBlur={() => commitText(draft)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                stepBy(1);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                stepBy(-1);
              } else if (e.key === "Enter") {
                e.preventDefault();
                commitText(draft);
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setDraft(String(value));
                setLocalError(null);
                onFieldError(null);
                e.currentTarget.blur();
              }
            }}
            className="font-mono-tabular h-7 min-w-0 flex-1 bg-transparent px-2 text-right text-xs text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />

          {entry.unit && (
            <span className="shrink-0 pr-2 text-xs text-[var(--text-secondary)]">
              {entry.unit}
            </span>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => stepBy(1)}
            aria-label={`Increase ${entry.label}`}
            title={disabledReason ?? `Increase by ${stepVal}`}
            className="flex h-7 w-7 shrink-0 items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus strokeWidth={1.75} className="h-3 w-3" />
          </button>
        </div>

        {entry.key === "seed" && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const nextSeed = Math.floor(Math.random() * 999_999) + 1;
              setDraft(String(nextSeed));
              setLocalError(null);
              onFieldError(null);
              onCommit(nextSeed);
            }}
            title="Randomize seed"
            className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Dices strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {entry.slider && entry.min !== undefined && entry.max !== undefined && (
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={entry.min}
            max={entry.max}
            step={stepVal}
            disabled={disabled}
            aria-label={`${entry.label} slider`}
            value={Math.max(entry.min, Math.min(entry.max, Number.isFinite(value) ? value : entry.min))}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed)) {
                const next = entry.type === "integer" ? Math.round(parsed) : parsed;
                setDraft(String(next));
                setLocalError(null);
                onFieldError(null);
                onCommit(next);
              }
            }}
            className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-45"
          />
          <span className="font-mono-tabular shrink-0 text-xs text-[var(--text-secondary)]">
            {entry.min}–{entry.max}
          </span>
        </div>
      )}

      {!entry.slider && entry.min !== undefined && entry.max !== undefined && (
        <div className="font-mono-tabular text-xs text-[var(--text-secondary)]">
          Range: {entry.min}–{entry.max}
          {entry.unit ? ` ${entry.unit}` : ""}
        </div>
      )}

      {shownError && (
        <p role="alert" className="text-xs font-medium text-[var(--danger-soft-text)]">
          {shownError}
        </p>
      )}
    </div>
  );
}

export function SolverConfigPanel() {
  const config = useWorkbenchStore((s) => s.config);
  const serverLimits = useWorkbenchStore((s) => s.serverLimits);
  const status = useWorkbenchStore((s) => s.status);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const instance = useWorkbenchStore((s) => s.instance);
  const configFieldErrors = useWorkbenchStore((s) => s.configFieldErrors);
  const focusedConfigParam = useWorkbenchStore((s) => s.focusedConfigParam);
  const focusRequestNonce = useWorkbenchStore((s) => s.focusRequestNonce);

  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const resetConfig = useWorkbenchStore((s) => s.resetConfig);
  const updateGeoMeta = useWorkbenchStore((s) => s.updateGeoMeta);
  const setConfigFieldError = useWorkbenchStore((s) => s.setConfigFieldError);
  const clearFocusedConfigParam = useWorkbenchStore((s) => s.clearFocusedConfigParam);

  const [openGroups, setOpenGroups] = useState<Record<ParamGroupId, boolean>>(() => ({
    search: true,
    population: true,
    acceptance: false,
    operators: false,
    adaptive: false,
    local_search: true,
    telemetry: false,
  }));
  const [shiftDraft, setShiftDraft] = useState<string | null>(null);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const [unsupportedValues, setUnsupportedValues] = useState<Record<string, unknown>>({});

  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const controlRefs = useRef<Record<string, HTMLElement | null>>({});

  const isLocked = status === "running" || status === "queued";
  const isGeo = instance?.coordinateSource === "geo";
  const geoMeta = instance?.geoMeta ?? {
    startTimeSec: 28800,
    distanceMetric: "osrm" as const,
    speedKmh: 30,
    circuity: 1.3,
    routeMode: "closed" as const,
  };

  const schemaErrors = useMemo(() => validateSolverConfig(config), [config]);
  const allErrors = useMemo(
    () => ({ ...schemaErrors, ...configFieldErrors }),
    [schemaErrors, configFieldErrors],
  );
  const modifiedList = useMemo(() => getModifiedParams(config), [config]);
  const modifiedKeySet = useMemo(
    () => new Set(modifiedList.map((m) => m.entry.key)),
    [modifiedList],
  );

  useEffect(() => {
    if (!focusedConfigParam || focusRequestNonce === 0) return;
    const entry = PARAM_BY_KEY[focusedConfigParam];
    if (entry) {
      setOpenGroups((prev) => ({ ...prev, [entry.group]: true }));
    }
    setHighlightedKey(focusedConfigParam);
    const focusTimer = window.setTimeout(() => {
      const row = rowRefs.current[focusedConfigParam];
      row?.scrollIntoView({ block: "center", behavior: "smooth" });
      const ctrl = controlRefs.current[focusedConfigParam];
      ctrl?.focus?.();
    }, 60);
    const clearTimer = window.setTimeout(() => {
      setHighlightedKey(null);
      clearFocusedConfigParam();
    }, 1500);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusedConfigParam, focusRequestNonce, clearFocusedConfigParam]);

  const resetGroup = (groupId: ParamGroupId) => {
    if (isLocked) return;
    const patch: Partial<SolverConfig> = {};
    for (const entry of PARAM_SCHEMA) {
      if (entry.group === groupId && entry.backendSupported) {
        (patch as Record<string, unknown>)[entry.key] = (
          DEFAULT_CONFIG as Record<string, unknown>
        )[entry.key];
      }
    }
    updateConfig(patch);
  };

  const applyPreset = (patch: Partial<SolverConfig>) => {
    if (isLocked) return;
    updateConfig(patch);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3 pb-12 text-xs text-[var(--text-primary)]">
      <div className="space-y-3">
        {isLocked && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-3 py-2 text-xs font-medium text-[var(--warning-soft-text)]"
          >
            <Lock strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
            <span>Parameters are locked while solving</span>
          </div>
        )}

        {isGeo && (
          <section className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <MapPin strokeWidth={1.6} className="h-3.5 w-3.5 text-[var(--text-secondary-on-subtle)]" />
                Geo Routing
              </span>
              <span className="font-mono-tabular text-xs text-[var(--text-secondary-on-subtle)]">
                {geoMeta.distanceMetric === "osrm" ? "Real Road (OSRM)" : "Straight line"}
              </span>
            </div>

            {uiMode === "advanced" && (
              <div>
                <span className="mb-1 block text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                  Distance Engine
                </span>
                <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                  {(
                    [
                      { id: "haversine", label: "Straight line" },
                      { id: "osrm", label: "Real Road (OSRM)" },
                    ] as const
                  ).map((mode) => {
                    const active = geoMeta.distanceMetric === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={isLocked}
                        onClick={() =>
                          updateGeoMeta({
                            distanceMetric: mode.id,
                            ...(mode.id === "haversine" ? { circuity: 1.0 } : {}),
                          })
                        }
                        className={`flex items-center justify-center rounded-md py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                          active
                            ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <span className="mb-1 block text-xs font-medium text-[var(--text-secondary-on-subtle)]">
                Route Return Mode
              </span>
              <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                {(
                  [
                    { id: "closed", label: "Closed Tour" },
                    { id: "open", label: "Open Path" },
                  ] as const
                ).map((mode) => {
                  const active = geoMeta.routeMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      disabled={isLocked}
                      onClick={() => updateGeoMeta({ routeMode: mode.id })}
                      className={`flex items-center justify-center rounded-md py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                        active
                          ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-secondary-on-subtle)]">
                  Shift Start
                </span>
                <input
                  type="text"
                  disabled={isLocked}
                  value={shiftDraft ?? formatClockTime(geoMeta.startTimeSec, 0)}
                  onChange={(e) => setShiftDraft(e.target.value)}
                  onBlur={() => {
                    if (shiftDraft !== null) {
                      const parsed = parseClockTime(shiftDraft, geoMeta.startTimeSec);
                      if (parsed !== null) {
                        const nextStart = Math.max(0, Math.min(86400, Math.round(parsed)));
                        updateGeoMeta({ startTimeSec: nextStart });
                      }
                      setShiftDraft(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    else if (e.key === "Escape") {
                      setShiftDraft(null);
                      e.currentTarget.blur();
                    }
                  }}
                  className="font-mono-tabular h-7 w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-secondary-on-subtle)]">
                  Straight-line Speed (km/h)
                </span>
                <input
                  type="number"
                  min={5}
                  max={120}
                  step={1}
                  disabled={isLocked || geoMeta.distanceMetric === "osrm"}
                  value={geoMeta.speedKmh}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      updateGeoMeta({ speedKmh: Math.max(5, Math.min(120, val)) });
                    }
                  }}
                  className="font-mono-tabular h-7 w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                />
              </label>
            </div>
          </section>
        )}

        {/* Quick Problem Relaxation Card: No Time Windows (Pure TSP) */}
        <section
          data-param-quick="ignoreTimeWindows"
          className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
            config.ignoreTimeWindows
              ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Clock strokeWidth={1.6} className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>No Time Windows (Pure TSP)</span>
            </div>
            <div className="font-mono-tabular mt-0.5 text-xs text-[var(--text-secondary)]">
              s = 0, e = 0, l = ∞ for all stops
            </div>
          </div>
          <ToggleSwitch
            checked={config.ignoreTimeWindows}
            disabled={isLocked}
            ariaLabel="No Time Windows (Pure TSP)"
            onChange={(checked) => updateConfig({ ignoreTimeWindows: checked })}
          />
        </section>

        {/* Presets Bar (fill fields only; never triggers a run) */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
          <div className="flex items-center gap-1">
            <Sliders strokeWidth={1.5} className="mr-1 h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span className="text-xs font-medium text-[var(--text-secondary)]">Presets</span>
          </div>
          <div className="flex items-center gap-1">
            {SOLVER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={isLocked}
                title={preset.description}
                onClick={() => applyPreset(preset.patch)}
                className="rounded-md px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Schema-Driven In-Panel Collapsible Groups */}
        <div className="space-y-2">
          {PARAM_GROUPS.map((group) => {
            const entries = PARAM_SCHEMA.filter((p) => p.group === group.id);
            const groupModifiedCount = entries.filter((p) => modifiedKeySet.has(p.key)).length;
            const isOpen = openGroups[group.id] ?? false;

            return (
              <section
                key={group.id}
                data-param-group={group.id}
                className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              >
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpenGroups((prev) => ({ ...prev, [group.id]: !isOpen }))
                    }
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold text-[var(--text-primary)]"
                  >
                    {isOpen ? (
                      <ChevronDown strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                    ) : (
                      <ChevronRight strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                    )}
                    <span className="truncate">{group.title}</span>
                    {groupModifiedCount > 0 && (
                      <span className="font-mono-tabular rounded-full bg-[var(--accent-soft-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]">
                        {groupModifiedCount}
                      </span>
                    )}
                  </button>

                  {groupModifiedCount > 0 && (
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => resetGroup(group.id)}
                      className="shrink-0 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                    >
                      Reset group
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className="divide-y divide-[var(--border-row)] border-t border-[var(--border-subtle)]">
                    {entries.map((baseEntry) => {
                      const entry =
                        baseEntry.key === "timeLimitSec"
                          ? {
                              ...baseEntry,
                              max: Math.min(baseEntry.max ?? 60, serverLimits.maxTimeLimitSec),
                              helperText: `Public cap: ≤ ${serverLimits.maxTimeLimitSec}s · ${serverLimits.solveRateLimitMax} solves/min`,
                            }
                          : baseEntry;
                      const rawValue = entry.backendSupported
                        ? (config as Record<string, unknown>)[entry.key]
                        : (unsupportedValues[entry.key] ?? entry.defaultValue);
                      const isModified = entry.backendSupported && modifiedKeySet.has(entry.key);
                      const depReason = entry.disabledWhen?.(config) ?? null;
                      const backendReason = !entry.backendSupported
                        ? "Needs backend support"
                        : null;
                      const disabledReason = isLocked
                        ? "Parameters are locked while solving"
                        : backendReason ?? depReason;
                      const isDisabled = Boolean(disabledReason);
                      const helpText =
                        uiMode === "simple" ? entry.simpleHelp : entry.advancedHelp;
                      const isHighlighted = highlightedKey === entry.key;

                      return (
                        <div
                          key={entry.key}
                          ref={(el) => {
                            rowRefs.current[entry.key] = el;
                          }}
                          data-param-key={entry.key}
                          className={`px-3 py-2.5 transition-colors ${
                            isHighlighted
                              ? "bg-[var(--accent-soft-bg)] ring-2 ring-inset ring-[var(--accent)]"
                              : ""
                          } ${!entry.backendSupported ? "opacity-65" : ""}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <label
                                htmlFor={`param-${entry.key}`}
                                className="truncate text-xs font-medium text-[var(--text-primary)]"
                              >
                                {entry.label}
                              </label>
                              {isModified && (
                                <span
                                  title="Modified from default"
                                  aria-label="Modified from default"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                                />
                              )}
                              <span
                                title={helpText}
                                aria-label={helpText}
                                className="inline-flex shrink-0 cursor-help text-[var(--text-secondary)]"
                              >
                                <HelpCircle strokeWidth={1.5} className="h-3.5 w-3.5" />
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {!entry.backendSupported && (
                                <span
                                  title="Needs backend support"
                                  className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]"
                                >
                                  Backend N/A
                                </span>
                              )}

                              {isModified && !isLocked && (
                                <button
                                  type="button"
                                  aria-label={`Reset ${entry.label} to default`}
                                  title={`Reset to default (${String(entry.defaultValue)})`}
                                  onClick={() => {
                                    updateConfig({
                                      [entry.key]: entry.defaultValue,
                                    } as Partial<SolverConfig>);
                                  }}
                                  className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                                >
                                  <RotateCcw strokeWidth={1.5} className="h-3 w-3" />
                                </button>
                              )}

                              {entry.type === "boolean" && (
                                <div title={disabledReason ?? undefined}>
                                  <ToggleSwitch
                                    checked={Boolean(rawValue)}
                                    disabled={isDisabled}
                                    ariaLabel={entry.label}
                                    onChange={(checked) => {
                                      if (entry.backendSupported) {
                                        updateConfig({
                                          [entry.key]: checked,
                                        } as Partial<SolverConfig>);
                                      } else {
                                        setUnsupportedValues((prev) => ({
                                          ...prev,
                                          [entry.key]: checked,
                                        }));
                                      }
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          </div>

                          {entry.helperText && (
                            <p className="mt-1 text-xs leading-snug text-[var(--text-secondary)]">
                              {entry.helperText}
                            </p>
                          )}

                          {entry.type === "enum" && entry.options && (
                            <div
                              role="radiogroup"
                              aria-label={entry.label}
                              title={disabledReason ?? undefined}
                              className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
                            >
                              {entry.options.map((opt) => {
                                const active = rawValue === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={isDisabled}
                                    onClick={() => {
                                      if (entry.backendSupported) {
                                        updateConfig({
                                          [entry.key]: opt.value,
                                        } as Partial<SolverConfig>);
                                      }
                                    }}
                                    className={`rounded-md px-1.5 py-1.5 text-xs leading-tight font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                      active
                                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {(entry.type === "number" || entry.type === "integer") && (
                            <NumericParamControl
                              entry={entry}
                              value={Number(rawValue)}
                              disabled={isDisabled}
                              disabledReason={disabledReason}
                              externalError={allErrors[entry.key]}
                              inputRef={(el) => {
                                controlRefs.current[entry.key] = el;
                              }}
                              onCommit={(val) => {
                                if (entry.backendSupported) {
                                  updateConfig({
                                    [entry.key]: val,
                                  } as Partial<SolverConfig>);
                                }
                              }}
                              onFieldError={(err) => setConfigFieldError(entry.key, err)}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <button
          type="button"
          disabled={isLocked || modifiedList.length === 0}
          onClick={resetConfig}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>
            {modifiedList.length > 0
              ? `Reset All (${modifiedList.length} modified)`
              : "All Parameters at Defaults"}
          </span>
        </button>
      </div>
    </div>
  );
}
