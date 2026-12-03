"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Dices, RotateCcw, Sliders } from "lucide-react";
import type { SolverConfig } from "@tsptw/shared";
import { useWorkbenchStore } from "../../store/workbench-store";

const TIME_CHIPS = [2, 5, 10, 20] as const;

type BooleanConfigKey =
  | "useLocalSearch"
  | "enablePartitionCrossover"
  | "useAdaptiveWeights"
  | "useElitePool"
  | "enableRandomRemoval"
  | "enableSegmentRemoval"
  | "enableRelatedRemoval"
  | "enableEliteEdgeRemoval"
  | "enableGreedyInsertion"
  | "enableTwoRegret"
  | "enableThreeRegret";

const CORE_TOGGLES: ReadonlyArray<{
  key: BooleanConfigKey;
  label: string;
  description: string;
}> = [
  {
    key: "useLocalSearch",
    label: "4-VND Local Search",
    description: "Relocate, Or-Opt, 2-Opt, and Swap feasibility-preserving descent",
  },
  {
    key: "enablePartitionCrossover",
    label: "TW-PX Partition Crossover",
    description: "Recombines elite routes along shared time-window articulation cuts",
  },
  {
    key: "useAdaptiveWeights",
    label: "Adaptive Operator Weights",
    description: "Roulette-wheel reinforcement across destroy & repair operators",
  },
  {
    key: "useElitePool",
    label: "Elite Pool",
    description: "Maintains diverse top feasible routes for crossover & edge guidance",
  },
];

const DESTROY_OPERATORS: ReadonlyArray<{ key: BooleanConfigKey; label: string }> = [
  { key: "enableRandomRemoval", label: "Random Removal" },
  { key: "enableSegmentRemoval", label: "Segment Removal" },
  { key: "enableRelatedRemoval", label: "Related (Shaw) Removal" },
  { key: "enableEliteEdgeRemoval", label: "Elite-Edge Removal" },
];

const REPAIR_OPERATORS: ReadonlyArray<{ key: BooleanConfigKey; label: string }> = [
  { key: "enableGreedyInsertion", label: "Greedy Insertion" },
  { key: "enableTwoRegret", label: "2-Regret Insertion" },
  { key: "enableThreeRegret", label: "3-Regret Insertion" },
];

export function SolverConfigPanel() {
  const config = useWorkbenchStore((s) => s.config);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const resetConfig = useWorkbenchStore((s) => s.resetConfig);

  const [advancedOpen, setAdvancedOpen] = useState(false);

  const isHeuristic = config.solver === "heuristic";

  const enabledDestroyCount = DESTROY_OPERATORS.filter((op) => config[op.key]).length;
  const enabledRepairCount = REPAIR_OPERATORS.filter((op) => config[op.key]).length;

  const setTimeLimit = (raw: number) => {
    if (!Number.isFinite(raw)) return;
    const clamped = Math.max(1, Math.min(60, Math.round(raw * 10) / 10));
    updateConfig({ timeLimitSec: clamped });
  };

  const setSeed = (raw: number) => {
    if (!Number.isFinite(raw)) return;
    const clamped = Math.max(0, Math.min(0xffffffff, Math.floor(raw)));
    updateConfig({ seed: clamped });
  };

  const randomizeSeed = () => {
    const next = Math.floor(Math.random() * 999_999) + 1;
    updateConfig({ seed: next });
  };

  const toggleFlag = (key: BooleanConfigKey, checked: boolean) => {
    updateConfig({ [key]: checked } as Partial<SolverConfig>);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3 text-xs text-[var(--text-primary)]">
      <div className="space-y-4">
        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Solver Engine
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {config.solver === "alns" ? "ALNS v2" : "Constructive"}
            </span>
          </div>
          <div className="grid grid-cols-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5">
            {(["alns", "heuristic"] as const).map((mode) => {
              const active = config.solver === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateConfig({ solver: mode })}
                  className={`rounded py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {mode === "alns" ? "ALNS" : "Heuristic"}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="tsptw-time-limit"
              className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              Time Limit (sec)
            </label>
            <div className="flex items-center gap-1">
              <input
                id="tsptw-time-limit"
                type="number"
                min={1}
                max={60}
                step={1}
                value={config.timeLimitSec}
                onChange={(e) => setTimeLimit(Number(e.target.value))}
                className="font-mono-tabular w-14 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-right text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
              />
              <span className="text-[11px] text-[var(--text-muted)]">s</span>
            </div>
          </div>

          <input
            type="range"
            min={1}
            max={60}
            step={1}
            value={Math.min(60, Math.max(1, config.timeLimitSec))}
            onChange={(e) => setTimeLimit(Number(e.target.value))}
            aria-label="Time limit in seconds"
            className="w-full accent-[var(--accent-brand)]"
          />

          <div className="mt-1.5 flex items-center gap-1.5">
            {TIME_CHIPS.map((sec) => {
              const active = config.timeLimitSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setTimeLimit(sec)}
                  className={`font-mono-tabular flex-1 rounded border py-1 text-xs transition-colors ${
                    active
                      ? "border-[var(--accent-brand)] bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {sec}s
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <label
            htmlFor="tsptw-seed"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
          >
            Random Seed
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="tsptw-seed"
              type="number"
              min={0}
              max={4294967295}
              step={1}
              value={config.seed}
              onChange={(e) => setSeed(Number(e.target.value))}
              className="font-mono-tabular flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
            />
            <button
              type="button"
              onClick={randomizeSeed}
              title="Randomize seed"
              className="flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Dices className="h-3.5 w-3.5" />
              <span>Roll</span>
            </button>
          </div>
        </section>

        <section className={isHeuristic ? "opacity-55" : ""}>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              ALNS Core Modules
            </span>
            {isHeuristic && (
              <span className="text-xs text-[var(--text-muted)]">ALNS only</span>
            )}
          </div>
          <div className="space-y-1.5">
            {CORE_TOGGLES.map((item) => {
              const checked = Boolean(config[item.key]);
              return (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">{item.label}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                      {item.description}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isHeuristic}
                    onChange={(e) => toggleFlag(item.key, e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-[var(--accent-brand)] disabled:cursor-not-allowed"
                  />
                </label>
              );
            })}
          </div>
        </section>

        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
          <button
            type="button"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="flex items-center gap-1.5">
              <Sliders className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
              <span>Advanced Params (7-Operator Portfolio)</span>
            </span>
            {advancedOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            )}
          </button>

          {advancedOpen && (
            <div
              className={`space-y-3 border-t border-[var(--border-subtle)] p-2.5 ${
                isHeuristic ? "opacity-55" : ""
              }`}
            >
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>Destroy Operators</span>
                  <span className="font-mono-tabular">
                    {enabledDestroyCount}/{DESTROY_OPERATORS.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {DESTROY_OPERATORS.map((op) => {
                    const checked = Boolean(config[op.key]);
                    const isLastEnabled = checked && enabledDestroyCount <= 1;
                    return (
                      <label
                        key={op.key}
                        title={
                          isLastEnabled
                            ? "At least one operator must remain enabled"
                            : undefined
                        }
                        className={`flex items-center justify-between rounded px-2 py-1 text-xs ${
                          isLastEnabled
                            ? "cursor-not-allowed text-[var(--text-secondary)]"
                            : "cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <span>{op.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isHeuristic || isLastEnabled}
                          title={
                            isLastEnabled
                              ? "At least one operator must remain enabled"
                              : undefined
                          }
                          onChange={(e) => {
                            if (!e.target.checked && enabledDestroyCount <= 1) return;
                            toggleFlag(op.key, e.target.checked);
                          }}
                          className="h-3.5 w-3.5 rounded accent-[var(--accent-brand)] disabled:cursor-not-allowed"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>Repair Operators</span>
                  <span className="font-mono-tabular">
                    {enabledRepairCount}/{REPAIR_OPERATORS.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {REPAIR_OPERATORS.map((op) => {
                    const checked = Boolean(config[op.key]);
                    const isLastEnabled = checked && enabledRepairCount <= 1;
                    return (
                      <label
                        key={op.key}
                        title={
                          isLastEnabled
                            ? "At least one operator must remain enabled"
                            : undefined
                        }
                        className={`flex items-center justify-between rounded px-2 py-1 text-xs ${
                          isLastEnabled
                            ? "cursor-not-allowed text-[var(--text-secondary)]"
                            : "cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <span>{op.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isHeuristic || isLastEnabled}
                          title={
                            isLastEnabled
                              ? "At least one operator must remain enabled"
                              : undefined
                          }
                          onChange={(e) => {
                            if (!e.target.checked && enabledRepairCount <= 1) return;
                            toggleFlag(op.key, e.target.checked);
                          }}
                          className="h-3.5 w-3.5 rounded accent-[var(--accent-brand)] disabled:cursor-not-allowed"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
        <button
          type="button"
          onClick={resetConfig}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset to ALNS v2 Defaults</span>
        </button>
      </div>
    </div>
  );
}
