"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Dices,
  Info,
  Lock,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { formatSolverLabel, type SolverConfig } from "@tsptw/shared";
import { ToggleSwitch } from "@/components/ui/primitives";
import { Tooltip } from "@/components/ui/Tooltip";
import { formatClockTime, parseClockTime } from "@/lib/geo-time";
import {
  DEFAULT_CONFIG,
  formatParamValue,
  getModifiedParams,
  PARAM_BY_KEY,
  PARAM_SCHEMA,
  SOLVER_PRESETS,
  validateSingleParam,
  validateSolverConfig,
  type ParamSchemaEntry,
} from "@/lib/solver-params";
import { useAuthStore } from "@/store/auth-store";
import { useWorkbenchStore } from "@/store/workbench-store";

const SOLVER_ENGINE_OPTIONS: ReadonlyArray<{
  value: SolverConfig["solver"];
  label: string;
}> = [
  { value: "alns", label: "ALNS v2" },
  { value: "heuristic", label: "Heuristic" },
  { value: "ortools_gls", label: "OR-Tools GLS" },
  { value: "ortools_cpsat", label: "OR-Tools CP-SAT" },
];

type SectionId = "routing" | "search" | "engine" | "localSearch";

const OPEN_GROUPS_STORAGE_KEY = "tsptw_config_open_groups_v3";

const DEFAULT_OPEN_GROUPS: Record<SectionId, boolean> = {
  routing: true,
  search: true,
  engine: false,
  localSearch: true,
};

const SEARCH_KEYS = ["timeLimitSec", "seed", "telemetryMs"] as const;

const LOCAL_SEARCH_KEYS = ["useLocalSearch", "candidateListSize"] as const;

const ENGINE_KEY_ORDER = [
  "useElitePool",
  "elitePoolSize",
  "useAdaptiveWeights",
  "eliteRestartProb",
  "enablePartitionCrossover",
  "initialTemp",
  "coolingRate",
  "minDestroyRatio",
  "maxDestroyRatio",
] as const;

const EXCLUDED_ENGINE_KEYS = new Set<string>([
  "solver",
  "ignoreTimeWindows",
  ...SEARCH_KEYS,
  ...LOCAL_SEARCH_KEYS,
]);

function stripParenthetical(label: string): string {
  return label.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
}

function getEffectiveLabel(entry: ParamSchemaEntry): string {
  if (entry.key === "enablePartitionCrossover") return "Route combine";
  if (entry.key === "useLocalSearch") return "Local search";
  if (entry.key === "ignoreTimeWindows") return "No time windows";
  if (entry.key === "rewardBest") return "Reward · new best";
  if (entry.key === "rewardImprove") return "Reward · improve";
  if (entry.key === "rewardAccept") return "Reward · accept";
  return stripParenthetical(entry.label);
}

function getEffectiveTooltip(entry: ParamSchemaEntry): string {
  if (entry.key === "ignoreTimeWindows") {
    return `${entry.help} Pure TSP sets s = 0, e = 0, l = ∞ for every stop.`;
  }
  if (entry.key === "enablePartitionCrossover") {
    return `${entry.help} Uses TW-PX partition crossover with ElitePool peers.`;
  }
  if (entry.key === "useLocalSearch") {
    return `${entry.help} Selective DLB 4-VND (relocate, swap, 2-opt, or-opt).`;
  }
  return entry.helperText ? `${entry.help} (${entry.helperText})` : entry.help;
}

function getEffectiveHelpLine(
  _entry: ParamSchemaEntry,
  disabledReason: string | null,
): string | null {
  return disabledReason ?? null;
}

interface NumericStepperProps {
  entry: ParamSchemaEntry;
  value: number;
  disabled: boolean;
  disabledReason: string | null;
  describedById?: string;
  externalError?: string;
  onCommit: (next: number) => void;
  onFieldError: (err: string | null) => void;
  inputRef?: (el: HTMLInputElement | null) => void;
}

function NumericStepper({
  entry,
  value,
  disabled,
  disabledReason,
  describedById,
  externalError,
  onCommit,
  onFieldError,
  inputRef,
}: NumericStepperProps) {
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
      entry.type === "integer" ? Math.round(rawNext) : Number(rawNext.toFixed(6));
    const min = entry.min ?? -Infinity;
    const max = entry.max ?? Infinity;
    const clamped = Math.max(min, Math.min(max, rounded));
    setDraft(String(clamped));
    setLocalError(null);
    onFieldError(null);
    onCommit(clamped);
  };

  const shownError = localError ?? externalError ?? null;
  const displayUnit =
    entry.unit === "neighbors" ? "nbrs" : entry.unit === "routes" ? "rts" : entry.unit;

  return (
    <div className="flex w-[136px] shrink-0 flex-col items-end">
      <div className="flex w-full items-center gap-1">
        <div
          className={`flex h-7 min-w-0 flex-1 items-center overflow-hidden rounded-md border bg-[var(--bg-surface)] transition-colors focus-within:border-[var(--accent)] ${
            shownError ? "border-[var(--danger)]" : "border-[var(--border-subtle)]"
          }`}
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => stepBy(-1)}
            aria-label={`Decrease ${entry.label}`}
            title={disabledReason ?? `Decrease by ${stepVal}`}
            className="flex h-full w-6 shrink-0 cursor-pointer items-center justify-center border-r border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus strokeWidth={1.75} className="h-3 w-3" />
          </button>

          <div className="flex h-full min-w-0 flex-1 items-center gap-1 pr-1.5">
            <input
              ref={inputRef}
              id={`param-${entry.key}`}
              type="text"
              size={1}
              inputMode="decimal"
              disabled={disabled}
              aria-label={entry.label}
              aria-disabled={disabled || undefined}
              aria-describedby={describedById}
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
              className="tabular-nums h-full w-0 min-w-0 flex-1 bg-transparent pl-1.5 text-right text-[12px] leading-[1.4] text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            {displayUnit && (
              <span className="shrink-0 select-none text-[11px] font-medium leading-[1.4] text-[var(--text-secondary)]">
                {displayUnit}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => stepBy(1)}
            aria-label={`Increase ${entry.label}`}
            title={disabledReason ?? `Increase by ${stepVal}`}
            className="flex h-full w-6 shrink-0 cursor-pointer items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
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
            aria-label="Randomize seed"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Dices strokeWidth={1.5} className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {shownError && (
        <p role="alert" className="mt-1 text-right text-[11px] font-medium leading-[1.4] text-[var(--danger-soft-text)]">
          {shownError}
        </p>
      )}
    </div>
  );
}

/**
 * Single-column container-responsive solver & routing configuration panel with 4 semantic groups
 * (Routing, Search, Engine Parameters, Local Search), read-only backend-fixed constants disclosure,
 * hairline dividers, 2px left modified accents, and a sticky 52px scroll-shadowed footer.
 */
export function SolverConfigPanel() {
  const plan = useAuthStore((s) => s.plan);
  const isAdmin = useAuthStore((s) => s.user?.role === "admin");

  const config = useWorkbenchStore((s) => s.config);
  const lastAppliedConfig = useWorkbenchStore((s) => s.lastAppliedConfig);
  const activeRunConfig = useWorkbenchStore((s) => s.activeRunConfig);
  const serverLimits = useWorkbenchStore((s) => s.serverLimits);
  const status = useWorkbenchStore((s) => s.status);
  const instance = useWorkbenchStore((s) => s.instance);
  const configFieldErrors = useWorkbenchStore((s) => s.configFieldErrors);
  const focusedConfigParam = useWorkbenchStore((s) => s.focusedConfigParam);
  const focusRequestNonce = useWorkbenchStore((s) => s.focusRequestNonce);

  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const applyConfigChanges = useWorkbenchStore((s) => s.applyConfigChanges);
  const resetConfig = useWorkbenchStore((s) => s.resetConfig);
  const discardConfigChanges = useWorkbenchStore((s) => s.discardConfigChanges);
  const updateGeoMeta = useWorkbenchStore((s) => s.updateGeoMeta);
  const setConfigFieldError = useWorkbenchStore((s) => s.setConfigFieldError);
  const clearFocusedConfigParam = useWorkbenchStore((s) => s.clearFocusedConfigParam);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);

  const [openGroups, setOpenGroups] = useState<Record<SectionId, boolean>>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(OPEN_GROUPS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<Record<SectionId, boolean>>;
          return { ...DEFAULT_OPEN_GROUPS, ...parsed };
        }
      } catch {
        // ignore storage errors
      }
    }
    return DEFAULT_OPEN_GROUPS;
  });

  const [shiftDraft, setShiftDraft] = useState<string | null>(null);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const [fixedConstantsOpen, setFixedConstantsOpen] = useState(false);
  const [pendingPresetConfirm, setPendingPresetConfirm] = useState<
    "fast" | "balanced" | "thorough" | null
  >(null);
  const [scrollState, setScrollState] = useState({ scrollable: false, hasMoreBelow: false });

  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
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
  const firstErrorMessage = Object.values(allErrors)[0] ?? null;
  const modifiedList = useMemo(() => getModifiedParams(config), [config]);

  const unsavedKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const entry of PARAM_SCHEMA) {
      if (!entry.backendSupported) continue;
      const cur = (config as Record<string, unknown>)[entry.key];
      const applied = (lastAppliedConfig as Record<string, unknown>)[entry.key];
      if (cur !== applied) set.add(entry.key);
    }
    return set;
  }, [config, lastAppliedConfig]);
  const unsavedCount = unsavedKeySet.size;

  const activeRunDiffCount = useMemo(() => {
    if (!activeRunConfig) return 0;
    let count = 0;
    for (const entry of PARAM_SCHEMA) {
      if (!entry.backendSupported) continue;
      if (
        (lastAppliedConfig as Record<string, unknown>)[entry.key] !==
        (activeRunConfig as Record<string, unknown>)[entry.key]
      ) {
        count += 1;
      }
    }
    return count;
  }, [lastAppliedConfig, activeRunConfig]);

  const activePresetId = useMemo(() => {
    const compareKeys = PARAM_SCHEMA.filter(
      (p) => p.backendSupported && p.key !== "solver",
    ).map((p) => p.key);

    for (const preset of SOLVER_PRESETS) {
      const target = { ...DEFAULT_CONFIG, ...preset.patch } as Record<string, unknown>;
      const matches = compareKeys.every(
        (key) => (config as Record<string, unknown>)[key] === target[key],
      );
      if (matches) return preset.id;
    }
    return null;
  }, [config]);

  const measureScroll = useCallback(() => {
    const el = scrollViewportRef.current;
    if (!el) return;
    const scrollable = el.scrollHeight > el.clientHeight + 2;
    const hasMoreBelow = scrollable && el.scrollTop + el.clientHeight < el.scrollHeight - 4;
    setScrollState((prev) =>
      prev.scrollable === scrollable && prev.hasMoreBelow === hasMoreBelow
        ? prev
        : { scrollable, hasMoreBelow },
    );
  }, []);

  useEffect(() => {
    const el = scrollViewportRef.current;
    if (!el) return;
    measureScroll();
    const ro = new ResizeObserver(measureScroll);
    ro.observe(el);
    if (el.firstElementChild) {
      ro.observe(el.firstElementChild);
    }
    return () => ro.disconnect();
  }, [measureScroll, openGroups, isGeo]);

  const toggleGroup = (id: SectionId) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(OPEN_GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (!focusedConfigParam || focusRequestNonce === 0) return;
    const targetSection: SectionId =
      focusedConfigParam === "ignoreTimeWindows" ||
      focusedConfigParam === "distanceMetric" ||
      focusedConfigParam === "routeMode" ||
      focusedConfigParam === "shiftStart" ||
      focusedConfigParam === "speedKmh"
        ? "routing"
        : (SEARCH_KEYS as readonly string[]).includes(focusedConfigParam)
          ? "search"
          : (LOCAL_SEARCH_KEYS as readonly string[]).includes(focusedConfigParam)
            ? "localSearch"
            : "engine";

    setOpenGroups((prev) => ({ ...prev, [targetSection]: true }));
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

  const commitPresetToDraft = (presetId: "fast" | "balanced" | "thorough") => {
    const preset = SOLVER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const prevSnapshot: SolverConfig = { ...config };
    const nextConfig: SolverConfig = {
      ...DEFAULT_CONFIG,
      ...preset.patch,
      solver: config.solver,
    };

    let changedCount = 0;
    for (const entry of PARAM_SCHEMA) {
      if (!entry.backendSupported) continue;
      if (
        (prevSnapshot as Record<string, unknown>)[entry.key] !==
        (nextConfig as Record<string, unknown>)[entry.key]
      ) {
        changedCount += 1;
      }
    }

    setPendingPresetConfirm(null);
    updateConfig(nextConfig);
    setToast({
      kind: "info",
      text: `${preset.label} staged in draft · ${changedCount} ${changedCount === 1 ? "parameter" : "parameters"} changed`,
      actionLabel: "Undo",
      onAction: () => {
        updateConfig(prevSnapshot);
        setToast(null);
      },
    });
  };

  const handleApplyPreset = (presetId: "fast" | "balanced" | "thorough") => {
    if (activePresetId === presetId) return;
    if (unsavedCount > 0) {
      setPendingPresetConfirm(presetId);
      return;
    }
    commitPresetToDraft(presetId);
  };

  const searchEntries = useMemo(
    () =>
      SEARCH_KEYS.map((k) => PARAM_BY_KEY[k]).filter(
        (e): e is ParamSchemaEntry => Boolean(e && e.backendSupported),
      ),
    [],
  );

  const localSearchEntries = useMemo(
    () =>
      LOCAL_SEARCH_KEYS.map((k) => PARAM_BY_KEY[k]).filter(
        (e): e is ParamSchemaEntry => Boolean(e && e.backendSupported),
      ),
    [],
  );

  const engineEntries = useMemo(() => {
    const ordered: ParamSchemaEntry[] = [];
    const seen = new Set<string>();
    for (const key of ENGINE_KEY_ORDER) {
      const e = PARAM_BY_KEY[key];
      if (e && e.backendSupported && !EXCLUDED_ENGINE_KEYS.has(e.key)) {
        ordered.push(e);
        seen.add(e.key);
      }
    }
    for (const e of PARAM_SCHEMA) {
      if (e.backendSupported && !EXCLUDED_ENGINE_KEYS.has(e.key) && !seen.has(e.key)) {
        ordered.push(e);
        seen.add(e.key);
      }
    }
    return ordered;
  }, []);

  const fixedConstantsEntries = useMemo(
    () => PARAM_SCHEMA.filter((e) => !e.backendSupported),
    [],
  );

  const renderSchemaRow = (baseEntry: ParamSchemaEntry, lockDuringSolve = false) => {
    const entry =
      baseEntry.key === "timeLimitSec"
        ? {
            ...baseEntry,
            max: isAdmin
              ? Math.min(baseEntry.max ?? 60, serverLimits.maxTimeLimitSec)
              : Math.min(
                  baseEntry.max ?? 60,
                  serverLimits.maxTimeLimitSec,
                  plan.maxTimeLimitSec,
                ),
          }
        : baseEntry;

    const rawValue = (config as Record<string, unknown>)[entry.key];
    const appliedVal = (lastAppliedConfig as Record<string, unknown>)[entry.key];
    const isModified = unsavedKeySet.has(entry.key);
    const depReason = entry.disabledWhen?.(config) ?? null;
    const isUnavailableForEngine = Boolean(depReason?.includes("ALNS"));
    const disabledReason =
      lockDuringSolve && isLocked
        ? "Routing locks while solving"
        : depReason;
    const isDisabled = Boolean(disabledReason);
    const availabilityState =
      lockDuringSolve && isLocked
        ? "locked"
        : isUnavailableForEngine
          ? "unavailable"
          : depReason
            ? "disabled-by-dep"
            : "enabled";
    const isHighlighted = highlightedKey === entry.key;

    const displayLabel = getEffectiveLabel(entry);
    const helpLine = getEffectiveHelpLine(entry, depReason ?? (lockDuringSolve && isLocked ? disabledReason : null));
    const helpId = helpLine ? `param-help-${entry.key}` : undefined;
    const appliedFormatted = formatParamValue(entry, appliedVal);
    const isMultiRowEnum = entry.type === "enum" && (entry.options?.length ?? 0) >= 4;

    return (
      <div
        key={entry.key}
        ref={(el) => {
          rowRefs.current[entry.key] = el;
        }}
        data-param-key={entry.key}
        data-config-field={entry.key}
        data-modified={isModified ? "true" : "false"}
        data-availability={availabilityState}
        aria-disabled={isDisabled || undefined}
        title={isModified ? `Unapplied draft (Applied: ${appliedFormatted})` : undefined}
        className={`group relative flex min-h-[38px] flex-col justify-center px-3.5 py-1.5 transition-colors ${
          isHighlighted ? "bg-[var(--info-soft-bg)]" : ""
        } ${isUnavailableForEngine ? "bg-[var(--bg-subtle)]/35 opacity-70" : isDisabled ? "opacity-55" : ""}`}
      >
        {isModified && !isUnavailableForEngine && (
          <span
            aria-hidden="true"
            data-modified-bar="true"
            className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-[var(--selected-border)]"
          />
        )}

        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <label
              htmlFor={`param-${entry.key}`}
              className="text-[13px] font-normal leading-[1.4] text-[var(--text-primary)]"
            >
              {displayLabel}
            </label>

            {isUnavailableForEngine && (
              <span
                data-testid={`unavailable-tag-${entry.key}`}
                className="shrink-0 rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium leading-[1.2] text-[var(--text-secondary)]"
              >
                ALNS only
              </span>
            )}

            {isModified ? (
              <Tooltip content={`Draft differs from applied (${appliedFormatted}) · Revert`} placement="top">
                <button
                  type="button"
                  disabled={lockDuringSolve && isLocked}
                  onClick={() => {
                    updateConfig({
                      [entry.key]: appliedVal,
                    } as Partial<SolverConfig>);
                  }}
                  aria-label={`Revert ${displayLabel} to applied value`}
                  className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--info-soft-text)] opacity-85 transition-opacity hover:bg-[var(--info-soft-bg)] disabled:cursor-not-allowed"
                >
                  <RotateCcw strokeWidth={1.5} className="h-3 w-3" />
                </button>
              </Tooltip>
            ) : (
              <Tooltip content={getEffectiveTooltip(entry)} placement="top">
                <button
                  type="button"
                  tabIndex={0}
                  aria-label={`${displayLabel} info`}
                  className="inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded text-[var(--text-secondary)] opacity-0 transition-opacity hover:text-[var(--text-primary)] focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  <Info strokeWidth={1.5} className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            )}
          </div>

          {entry.type === "boolean" && (
            <div title={disabledReason ?? undefined} className="shrink-0">
              <ToggleSwitch
                id={`param-${entry.key}`}
                checked={Boolean(rawValue)}
                disabled={isDisabled}
                ariaLabel={displayLabel}
                ariaDescribedBy={helpId}
                onChange={(checked) => {
                  updateConfig({
                    [entry.key]: checked,
                  } as Partial<SolverConfig>);
                }}
              />
            </div>
          )}

          {entry.type === "enum" && !isMultiRowEnum && entry.options && (
            <div
              role="radiogroup"
              aria-label={displayLabel}
              aria-disabled={isDisabled || undefined}
              aria-describedby={helpId}
              title={disabledReason ?? undefined}
              className="grid w-[184px] shrink-0 grid-cols-2 gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 @[400px]:w-[220px]"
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
                      updateConfig({
                        [entry.key]: opt.value,
                      } as Partial<SolverConfig>);
                    }}
                    className={`cursor-pointer rounded px-2 py-1 text-[12px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                        : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {(entry.type === "number" || entry.type === "integer") && (
            <NumericStepper
              entry={entry}
              value={Number(rawValue)}
              disabled={isDisabled}
              disabledReason={disabledReason}
              describedById={helpId}
              externalError={allErrors[entry.key]}
              inputRef={(el) => {
                controlRefs.current[entry.key] = el;
              }}
              onCommit={(val) => {
                updateConfig({
                  [entry.key]: val,
                } as Partial<SolverConfig>);
              }}
              onFieldError={(err) => setConfigFieldError(entry.key, err)}
            />
          )}
        </div>

        {isMultiRowEnum && entry.options && (
          <div
            role="radiogroup"
            aria-label={displayLabel}
            aria-disabled={isDisabled || undefined}
            aria-describedby={helpId}
            title={disabledReason ?? undefined}
            className="mt-1.5 grid w-full grid-cols-4 gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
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
                    updateConfig({
                      [entry.key]: opt.value,
                    } as Partial<SolverConfig>);
                  }}
                  className={`cursor-pointer rounded-md px-2 py-1 text-[12px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                      : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {entry.key === "timeLimitSec" && !isAdmin && (
          <div className="mt-1 flex items-center justify-between gap-2 text-xs leading-[1.4] text-[var(--text-secondary)]">
            <span className="font-mono-tabular">
              Plan cap: ≤ {plan.maxTimeLimitSec}s
            </span>
            {plan.maxTimeLimitSec < serverLimits.maxTimeLimitSec && (
              <button
                type="button"
                onClick={() => setActiveNav("pricing")}
                className="cursor-pointer font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                Upgrade
              </button>
            )}
          </div>
        )}

        {helpLine && (
          <p
            id={helpId}
            className="mt-0.5 text-xs font-normal leading-[1.4] text-[var(--text-secondary)]"
          >
            {helpLine}
          </p>
        )}
      </div>
    );
  };

  const renderGroupHeader = (
    id: SectionId,
    title: string,
    modifiedCount: number,
    badgeText?: string,
  ) => {
    const isOpen = openGroups[id] ?? false;
    return (
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => toggleGroup(id)}
        className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 px-3.5 text-left transition-colors hover:bg-[var(--bg-subtle)]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {isOpen ? (
            <ChevronDown strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          ) : (
            <ChevronRight strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          )}
          <span
            data-testid={`config-group-title-${id}`}
            className="text-[13px] font-semibold leading-[1.4] text-[var(--text-primary)]"
          >
            {title}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {badgeText && (
            <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium leading-[1.4] text-[var(--text-secondary-on-subtle)]">
              {badgeText}
            </span>
          )}
          {modifiedCount > 0 && (
            <span className="tabular-nums rounded-full bg-[var(--info-soft-bg)] px-2 py-0.5 text-[11px] font-medium leading-[1.4] text-[var(--info-soft-text)]">
              {modifiedCount} modified
            </span>
          )}
        </span>
      </button>
    );
  };

  const routingModifiedCount = unsavedKeySet.has("ignoreTimeWindows") ? 1 : 0;
  const searchModifiedCount = searchEntries.filter((e) => unsavedKeySet.has(e.key)).length;
  const engineModifiedCount = engineEntries.filter((e) => unsavedKeySet.has(e.key)).length;
  const localSearchModifiedCount = localSearchEntries.filter((e) =>
    unsavedKeySet.has(e.key),
  ).length;

  const isSpeedDisabled = isLocked || geoMeta.distanceMetric === "osrm";
  const speedReason = isLocked
    ? "Parameters are locked while solving"
    : geoMeta.distanceMetric === "osrm"
      ? "Uses OSRM road speed when Real Road is active"
      : null;

  const routingModeChip = isGeo
    ? geoMeta.routeMode === "closed"
      ? "Geo · Closed"
      : "Geo · Open"
    : "2D · Tour";

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-surface)] text-[13px] leading-[1.4] text-[var(--text-primary)]">
      {/* Scroll Viewport with bottom gradient fade wrapper */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          ref={scrollViewportRef}
          onScroll={measureScroll}
          data-config-scroll="true"
          className="[container-type:inline-size] min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
        >
          <div className="divide-y divide-[var(--border-subtle)]">
            {isLocked && (
              <div
                role="status"
                data-testid="config-running-notice"
                className="flex items-center gap-2 bg-[var(--info-soft-bg)] px-3.5 py-2 text-xs font-medium leading-[1.4] text-[var(--info-soft-text)]"
              >
                <Lock strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                <span>Solver running — edits update draft for next run · active run unchanged</span>
              </div>
            )}

            {instance && !isAdmin && instance.n > plan.maxN && (
              <div
                role="alert"
                data-testid="config-plan-max-n-warning"
                className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-accent)] bg-[var(--warning-soft-bg)] px-3.5 py-2 text-xs leading-[1.4] text-[var(--warning-soft-text)]"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <AlertTriangle strokeWidth={1.75} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    This instance (N={instance.n}) exceeds your {plan.name} limit ({plan.maxN}).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveNav("pricing")}
                  className="shrink-0 cursor-pointer rounded-md border border-[var(--border-accent)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-soft-text)] transition-colors hover:bg-[var(--accent-soft-bg)]"
                >
                  Upgrade
                </button>
              </div>
            )}

            {/* Presets Segmented Row */}
            <div className="space-y-1.5 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Presets
                </span>

                <div className="flex items-center gap-1.5">
                  <div
                    role="group"
                    aria-label="Configuration presets"
                    data-testid="config-presets"
                    className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
                  >
                    {SOLVER_PRESETS.map((preset) => {
                      const isActive = activePresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={isActive}
                          title={preset.description}
                          onClick={() => handleApplyPreset(preset.id)}
                          className={`cursor-pointer rounded-md px-2.5 py-0.5 text-[12px] leading-[1.4] transition-colors ${
                            isActive
                              ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                              : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {activePresetId === null && (
                    <span
                      data-testid="preset-custom-chip"
                      className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium leading-[1.4] text-[var(--text-secondary-on-subtle)]"
                    >
                      Custom
                    </span>
                  )}
                </div>
              </div>

              {(activePresetId === null || unsavedCount > 0) && (
                <div
                  data-testid="config-state-summary"
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] leading-[1.4] text-[var(--text-secondary)]"
                >
                  <span>
                    {activePresetId === null
                      ? "Custom configuration"
                      : `${SOLVER_PRESETS.find((p) => p.id === activePresetId)?.label} preset`}
                  </span>
                  {unsavedCount > 0 ? (
                    <span className="tabular-nums font-medium text-[var(--info-soft-text)]">
                      Modified from applied · {unsavedCount} {unsavedCount === 1 ? "parameter" : "parameters"} changed
                    </span>
                  ) : (
                    <span>Applied to next run</span>
                  )}
                </div>
              )}

              {pendingPresetConfirm && (
                <div
                  role="alertdialog"
                  aria-label="Confirm preset switch"
                  data-testid="preset-switch-confirm"
                  className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-[var(--warning-soft-text)]/25 bg-[var(--warning-soft-bg)] px-2.5 py-1.5 text-[12px] text-[var(--warning-soft-text)]"
                >
                  <span className="min-w-0 truncate">
                    Switch to{" "}
                    <strong>
                      {SOLVER_PRESETS.find((p) => p.id === pendingPresetConfirm)?.label}
                    </strong>
                    ? Replaces {unsavedCount} unsaved {unsavedCount === 1 ? "change" : "changes"}.
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPendingPresetConfirm(null)}
                      className="cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium hover:bg-black/[0.06]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="confirm-preset-switch-btn"
                      onClick={() => commitPresetToDraft(pendingPresetConfirm)}
                      className="cursor-pointer rounded bg-[var(--warning)] px-2 py-0.5 text-[11px] font-semibold text-white hover:opacity-90"
                    >
                      Switch preset
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Group 1: Routing */}
            <section data-param-group="routing" className="bg-[var(--bg-surface)]">
              {renderGroupHeader("routing", "Routing", routingModifiedCount, routingModeChip)}
              {openGroups.routing && (
                <div className="flex flex-col divide-y divide-[var(--border-row)] border-t border-[var(--border-row)]">
                  {isGeo && (
                    <>
                      {/* Distance mode */}
                      <div
                        ref={(el) => {
                          rowRefs.current.distanceMetric = el;
                        }}
                        data-config-field="distanceMetric"
                        data-modified={geoMeta.distanceMetric === "haversine" ? "true" : "false"}
                        className={`group relative flex min-h-[42px] items-center justify-between gap-2 px-3.5 py-2 transition-colors ${
                          highlightedKey === "distanceMetric" ? "bg-[var(--info-soft-bg)]" : ""
                        }`}
                      >
                        {geoMeta.distanceMetric === "haversine" && (
                          <span
                            aria-hidden="true"
                            data-modified-bar="true"
                            className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-[var(--selected-border)]"
                          />
                        )}
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="text-[13px] font-normal leading-[1.4] text-[var(--text-primary)]">
                            Distance mode
                          </span>
                          <Tooltip content="Straight line haversine estimate or OSRM road travel times" placement="top">
                            <button
                              type="button"
                              aria-label="Distance mode info"
                              className="inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded text-[var(--text-secondary)] opacity-0 transition-opacity hover:text-[var(--text-primary)] focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                            >
                              <Info strokeWidth={1.5} className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        </div>

                        <div
                          role="radiogroup"
                          aria-label="Distance mode"
                          className="grid w-[184px] shrink-0 grid-cols-2 gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 @[400px]:w-[220px]"
                        >
                          {(
                            [
                              { id: "haversine", label: "Straight line" },
                              { id: "osrm", label: "Real Road" },
                            ] as const
                          ).map((mode) => {
                            const active = geoMeta.distanceMetric === mode.id;
                            return (
                              <button
                                key={mode.id}
                                ref={
                                  mode.id === geoMeta.distanceMetric
                                    ? (el) => {
                                        controlRefs.current.distanceMetric = el;
                                      }
                                    : undefined
                                }
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={isLocked}
                                onClick={() =>
                                  updateGeoMeta({
                                    distanceMetric: mode.id,
                                    ...(mode.id === "haversine" ? { circuity: 1.0 } : {}),
                                  })
                                }
                                className={`cursor-pointer rounded px-2 py-1 text-[12px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                  active
                                    ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                                    : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {mode.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Return mode */}
                      <div
                        ref={(el) => {
                          rowRefs.current.routeMode = el;
                        }}
                        data-config-field="routeMode"
                        data-modified={geoMeta.routeMode === "open" ? "true" : "false"}
                        className={`group relative flex min-h-[42px] items-center justify-between gap-2 px-3.5 py-2 transition-colors ${
                          highlightedKey === "routeMode" ? "bg-[var(--info-soft-bg)]" : ""
                        }`}
                      >
                        {geoMeta.routeMode === "open" && (
                          <span
                            aria-hidden="true"
                            data-modified-bar="true"
                            className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-[var(--selected-border)]"
                          />
                        )}
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="text-[13px] font-normal leading-[1.4] text-[var(--text-primary)]">
                            Return mode
                          </span>
                          <Tooltip content="Closed tour returns to depot; Open path ends at final stop" placement="top">
                            <button
                              type="button"
                              aria-label="Return mode info"
                              className="inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded text-[var(--text-secondary)] opacity-0 transition-opacity hover:text-[var(--text-primary)] focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                            >
                              <Info strokeWidth={1.5} className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        </div>

                        <div
                          role="radiogroup"
                          aria-label="Return mode"
                          className="grid w-[184px] shrink-0 grid-cols-2 gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 @[400px]:w-[220px]"
                        >
                          {(
                            [
                              { id: "closed", label: "Closed tour" },
                              { id: "open", label: "Open path" },
                            ] as const
                          ).map((mode) => {
                            const active = geoMeta.routeMode === mode.id;
                            return (
                              <button
                                key={mode.id}
                                ref={
                                  mode.id === geoMeta.routeMode
                                    ? (el) => {
                                        controlRefs.current.routeMode = el;
                                      }
                                    : undefined
                                }
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={isLocked}
                                onClick={() => updateGeoMeta({ routeMode: mode.id })}
                                className={`cursor-pointer rounded px-2 py-1 text-[12px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                  active
                                    ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                                    : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {mode.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Shift start */}
                      <div
                        ref={(el) => {
                          rowRefs.current.shiftStart = el;
                        }}
                        data-config-field="shiftStart"
                        className="group relative flex min-h-[42px] items-center justify-between gap-2 px-3.5 py-2"
                      >
                        <label
                          htmlFor="geo-shift-start"
                          className="min-w-0 flex-1 text-[13px] font-normal leading-[1.4] text-[var(--text-primary)]"
                        >
                          Shift start
                        </label>
                        <input
                          id="geo-shift-start"
                          ref={(el) => {
                            controlRefs.current.shiftStart = el;
                          }}
                          type="text"
                          size={1}
                          disabled={isLocked}
                          value={shiftDraft ?? formatClockTime(geoMeta.startTimeSec, 0)}
                          onChange={(e) => setShiftDraft(e.target.value)}
                          onBlur={() => {
                            if (shiftDraft !== null) {
                              const parsed = parseClockTime(shiftDraft, geoMeta.startTimeSec);
                              if (parsed !== null) {
                                const nextStart = Math.max(
                                  0,
                                  Math.min(86400, Math.round(parsed)),
                                );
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
                          className="tabular-nums h-7 w-[136px] shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-right text-[12px] leading-[1.4] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                        />
                      </div>

                      {/* Speed */}
                      <div
                        ref={(el) => {
                          rowRefs.current.speedKmh = el;
                        }}
                        data-config-field="speedKmh"
                        aria-disabled={isSpeedDisabled || undefined}
                        className={`group relative flex min-h-[42px] flex-col justify-center px-3.5 py-2 ${
                          isSpeedDisabled ? "opacity-55" : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <label
                              htmlFor="geo-speed-kmh"
                              className="text-[13px] font-normal leading-[1.4] text-[var(--text-primary)]"
                            >
                              Speed
                            </label>
                            <Tooltip
                              content={speedReason ?? "Average travel speed used in Straight line mode (5–120 km/h)"}
                              placement="top"
                            >
                              <button
                                type="button"
                                aria-label="Speed info"
                                className="inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded text-[var(--text-secondary)] opacity-0 transition-opacity hover:text-[var(--text-primary)] focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                              >
                                <Info strokeWidth={1.5} className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          </div>

                          <div className="flex h-7 w-[136px] shrink-0 items-center overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] focus-within:border-[var(--accent)]">
                            <button
                              type="button"
                              disabled={isSpeedDisabled}
                              aria-label="Decrease speed"
                              onClick={() =>
                                updateGeoMeta({
                                  speedKmh: Math.max(5, geoMeta.speedKmh - 1),
                                })
                              }
                              className="flex h-full w-6 shrink-0 cursor-pointer items-center justify-center border-r border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Minus strokeWidth={1.75} className="h-3 w-3" />
                            </button>
                            <div className="flex h-full min-w-0 flex-1 items-center gap-1 pr-1.5">
                              <input
                                id="geo-speed-kmh"
                                ref={(el) => {
                                  controlRefs.current.speedKmh = el;
                                }}
                                type="text"
                                size={1}
                                inputMode="numeric"
                                disabled={isSpeedDisabled}
                                aria-disabled={isSpeedDisabled || undefined}
                                aria-describedby={speedReason ? "param-help-speedKmh" : undefined}
                                title={speedReason ?? undefined}
                                value={String(geoMeta.speedKmh)}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (Number.isFinite(val)) {
                                    updateGeoMeta({
                                      speedKmh: Math.max(5, Math.min(120, val)),
                                    });
                                  }
                                }}
                                className="tabular-nums h-full w-0 min-w-0 flex-1 bg-transparent pl-1.5 text-right text-[12px] leading-[1.4] text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed"
                              />
                              <span className="shrink-0 select-none text-[11px] font-medium leading-[1.4] text-[var(--text-secondary)]">
                                km/h
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={isSpeedDisabled}
                              aria-label="Increase speed"
                              onClick={() =>
                                updateGeoMeta({
                                  speedKmh: Math.min(120, geoMeta.speedKmh + 1),
                                })
                              }
                              className="flex h-full w-6 shrink-0 cursor-pointer items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Plus strokeWidth={1.75} className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {speedReason && (
                          <p
                            id="param-help-speedKmh"
                            className="mt-0.5 text-[11px] font-normal leading-[1.4] text-[var(--text-secondary)]"
                          >
                            {speedReason}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {PARAM_BY_KEY.ignoreTimeWindows &&
                    renderSchemaRow(PARAM_BY_KEY.ignoreTimeWindows, true)}
                </div>
              )}
            </section>

            {/* Group 2: Search */}
            <section data-param-group="search" className="bg-[var(--bg-surface)]">
              {renderGroupHeader("search", "Search", searchModifiedCount)}
              {openGroups.search && (
                <div className="flex flex-col divide-y divide-[var(--border-row)] border-t border-[var(--border-row)]">
                  <div
                    data-param-key="solver"
                    data-config-field="solver"
                    className="flex flex-col gap-2 px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-normal leading-[1.4] text-[var(--text-primary)]">
                        Solver engine
                      </span>
                      {!isAdmin &&
                        SOLVER_ENGINE_OPTIONS.some(
                          (opt) => !plan.allowedSolvers.includes(opt.value),
                        ) && (
                          <button
                            type="button"
                            onClick={() => setActiveNav("pricing")}
                            className="cursor-pointer text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
                          >
                            Upgrade for OR-Tools
                          </button>
                        )}
                    </div>
                    <div
                      role="radiogroup"
                      aria-label="Solver engine"
                      className="grid grid-cols-2 gap-1.5"
                    >
                      {SOLVER_ENGINE_OPTIONS.map((opt) => {
                        const allowed = isAdmin || plan.allowedSolvers.includes(opt.value);
                        const active = config.solver === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            data-testid={`solver-option-${opt.value}`}
                            disabled={!allowed || isLocked}
                            onClick={() => {
                              if (!allowed) return;
                              updateConfig({ solver: opt.value });
                            }}
                            title={
                              !allowed
                                ? `${opt.label} requires Starter+ plan`
                                : undefined
                            }
                            className={`flex min-h-[34px] items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs leading-[1.3] transition-colors ${
                              active
                                ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] font-semibold text-[var(--accent-soft-text)]"
                                : allowed
                                  ? "cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                                  : "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                            }`}
                          >
                            <span className="truncate">{opt.label}</span>
                            {!allowed && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                                <Lock strokeWidth={1.75} className="h-3 w-3" />
                                <span>Starter+</span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {searchEntries.map((entry) => renderSchemaRow(entry))}
                </div>
              )}
            </section>

            {/* Group 3: Dynamic Engine Parameters (tracks TopBar engine selector) */}
            <section data-param-group="engine" className="bg-[var(--bg-surface)]">
              {renderGroupHeader(
                "engine",
                `${formatSolverLabel(config.solver)} Parameters`,
                engineModifiedCount,
              )}
              {openGroups.engine && (
                <div className="flex flex-col divide-y divide-[var(--border-row)] border-t border-[var(--border-row)]">
                  {engineEntries.map((entry) => renderSchemaRow(entry))}
                </div>
              )}
            </section>

            {/* Group 4: Local Search */}
            <section data-param-group="localSearch" className="bg-[var(--bg-surface)]">
              {renderGroupHeader(
                "localSearch",
                "Local Search",
                localSearchModifiedCount,
              )}
              {openGroups.localSearch && (
                <div className="flex flex-col divide-y divide-[var(--border-row)] border-t border-[var(--border-row)]">
                  {localSearchEntries.map((entry) => renderSchemaRow(entry))}
                </div>
              )}
            </section>

            {/* Collapsed Read-Only Disclosure: Backend-fixed solver constants */}
            {fixedConstantsEntries.length > 0 && (
              <section
                data-param-group="fixedConstants"
                className="bg-[var(--bg-subtle)]/40"
              >
                <button
                  type="button"
                  aria-expanded={fixedConstantsOpen}
                  data-testid="backend-fixed-constants-toggle"
                  onClick={() => setFixedConstantsOpen((prev) => !prev)}
                  className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 px-3.5 text-left transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {fixedConstantsOpen ? (
                      <ChevronDown strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                    ) : (
                      <ChevronRight strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                    )}
                    <Lock strokeWidth={1.5} className="h-3 w-3 shrink-0 text-[var(--text-tertiary)]" />
                    <span className="truncate text-[12px] font-medium leading-[1.4] text-[var(--text-secondary)]">
                      Backend-fixed solver constants ({fixedConstantsEntries.length})
                    </span>
                  </span>

                  <span className="shrink-0 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium leading-[1.4] text-[var(--text-secondary)]">
                    Read-only
                  </span>
                </button>

                {fixedConstantsOpen && (
                  <div
                    data-testid="backend-fixed-constants-list"
                    className="flex flex-col divide-y divide-[var(--border-row)] border-t border-[var(--border-row)] bg-[var(--bg-surface)]/70"
                  >
                    {fixedConstantsEntries.map((entry) => (
                      <div
                        key={entry.key}
                        data-fixed-param-key={entry.key}
                        className="flex min-h-[36px] items-center justify-between gap-2 px-3.5 py-1.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="truncate text-[12px] font-normal leading-[1.4] text-[var(--text-secondary)]">
                            {getEffectiveLabel(entry)}
                          </span>
                          <Tooltip content={`${entry.help} (Fixed in backend C++ solver binary)`} placement="top">
                            <button
                              type="button"
                              aria-label={`${getEffectiveLabel(entry)} info`}
                              className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                            >
                              <Info strokeWidth={1.5} className="h-3 w-3" />
                            </button>
                          </Tooltip>
                        </div>
                        <span className="tabular-nums shrink-0 rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)]">
                          {formatParamValue(entry, entry.defaultValue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>

        {/* 16px bottom fade mask over scroll viewport when more content sits below */}
        {scrollState.hasMoreBelow && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-[var(--bg-surface)] to-transparent"
          />
        )}
      </div>

      {/* Sticky 2-Row Configuration Action Bar */}
      <div
        data-testid="config-footer"
        data-scrollable={scrollState.scrollable ? "true" : "false"}
        style={
          scrollState.scrollable
            ? { boxShadow: "0 -8px 12px -8px rgba(0, 0, 0, 0.08)" }
            : undefined
        }
        className="relative z-10 flex shrink-0 flex-col gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5"
      >
        <div className="flex items-center justify-between gap-2 text-[12px] leading-[1.4]">
          <span
            data-testid="config-footer-status"
            className={`tabular-nums min-w-0 truncate ${
              firstErrorMessage
                ? "font-medium text-[var(--danger-soft-text)]"
                : unsavedCount > 0
                  ? "font-medium text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)]"
            }`}
          >
            {firstErrorMessage
              ? firstErrorMessage
              : unsavedCount > 0
                ? `${unsavedCount} unsaved ${unsavedCount === 1 ? "change" : "changes"}`
                : activeRunConfig !== null
                  ? activeRunDiffCount > 0
                    ? `Applied · ${activeRunDiffCount} changed vs active run`
                    : "Applied · matches active run"
                  : "Applied · ready for Run"}
          </span>

          <button
            type="button"
            data-testid="reset-defaults-btn"
            disabled={modifiedList.length === 0 || (isLocked && config.ignoreTimeWindows)}
            onClick={resetConfig}
            title="Stage factory default parameter values in draft"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw strokeWidth={1.5} className="h-3 w-3" />
            <span>Reset defaults</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="discard-config-btn"
            disabled={unsavedCount === 0}
            onClick={() => {
              setPendingPresetConfirm(null);
              discardConfigChanges();
            }}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium leading-[1.4] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Discard
          </button>

          <button
            type="button"
            data-testid="apply-config-btn"
            disabled={unsavedCount === 0 || Boolean(firstErrorMessage)}
            onClick={() => {
              setPendingPresetConfirm(null);
              applyConfigChanges();
              setToast({
                kind: "info",
                text: isLocked
                  ? "Configuration applied for next run · active run unchanged"
                  : "Configuration applied · ready to run solver",
              });
            }}
            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#C8102E] px-3.5 text-[12px] font-semibold leading-[1.4] text-white transition-colors hover:bg-[#A20D25] disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-tertiary)]"
          >
            <Check strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
            <span>Apply changes</span>
          </button>
        </div>
      </div>
    </div>
  );
}
