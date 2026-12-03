"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Dices, RotateCcw, Sliders } from "lucide-react";
import type { SolverConfig } from "@tsptw/shared";
import { Checkbox } from "@/components/ui/primitives";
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
    <div className="flex h-full flex-col overflow-y-auto p-3 pb-12 text-xs text-[var(--text-primary)]">
      <div className="space-y-4">
        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Solver Engine
            </span>
            <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
              {config.solver === "alns" ? "ALNS v2" : "Constructive"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
            {(["alns", "heuristic"] as const).map((mode) => {
              const active = config.solver === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateConfig({ solver: mode })}
                  className={`flex items-center justify-center gap-1.5 rounded-md border py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                      : "border-transparent bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                  )}
                  <span>{mode === "alns" ? "ALNS" : "Heuristic"}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="tsptw-time-limit"
              className="text-xs font-medium text-[var(--text-secondary)]"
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
                className="font-mono-tabular w-14 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-right text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <span className="text-xs text-[var(--text-secondary)]">s</span>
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
            className="w-full accent-[var(--accent)]"
          />

          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {TIME_CHIPS.map((sec) => {
              const active = config.timeLimitSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setTimeLimit(sec)}
                  className={`font-mono-tabular flex h-8 items-center justify-center rounded-lg border text-xs transition-colors ${
                    active
                      ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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
            className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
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
              className="font-mono-tabular h-8 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={randomizeSeed}
              title="Randomize seed"
              className="flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <Dices className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Roll</span>
            </button>
          </div>
        </section>

        <section className={isHeuristic ? "opacity-55" : ""}>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              ALNS Core Modules
            </span>
            {isHeuristic && (
              <span className="text-xs text-[var(--text-secondary)]">ALNS only</span>
            )}
          </div>
          <div className="space-y-2">
            {CORE_TOGGLES.map((item) => {
              const checked = Boolean(config[item.key]);
              return (
                <div
                  key={item.key}
                  onClick={() => {
                    if (!isHeuristic) toggleFlag(item.key, !checked);
                  }}
                  role="switch"
                  aria-checked={checked}
                  aria-disabled={isHeuristic}
                  tabIndex={isHeuristic ? -1 : 0}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !isHeuristic) {
                      e.preventDefault();
                      toggleFlag(item.key, !checked);
                    }
                  }}
                  className="flex cursor-pointer items-start justify-between gap-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">{item.label}</div>
                    <div className="mt-0.5 text-xs leading-snug text-[var(--text-secondary)]">
                      {item.description}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`relative mt-0.5 inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                      checked ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full bg-white shadow-xs transition-transform ${
                        checked ? "translate-x-3.5" : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <button
            type="button"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            <span className="flex items-center gap-1.5">
              <Sliders className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.5} />
              <span>Advanced Params (7-Operator Portfolio)</span>
            </span>
            {advancedOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.5} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.5} />
            )}
          </button>

          {advancedOpen && (
            <div
              className={`space-y-3 border-t border-[var(--border-subtle)] p-2.5 ${
                isHeuristic ? "opacity-55" : ""
              }`}
            >
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                      <div
                        key={op.key}
                        title={
                          isLastEnabled
                            ? "At least one operator must remain enabled"
                            : undefined
                        }
                        onClick={() => {
                          if (isHeuristic || isLastEnabled) return;
                          toggleFlag(op.key, !checked);
                        }}
                        className={`flex items-center justify-between rounded px-2 py-1 text-xs ${
                          isHeuristic || isLastEnabled
                            ? "cursor-not-allowed text-[var(--text-secondary)]"
                            : "cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <span>{op.label}</span>
                        <Checkbox
                          checked={checked}
                          disabled={isHeuristic || isLastEnabled}
                          ariaLabel={op.label}
                          title={
                            isLastEnabled
                              ? "At least one operator must remain enabled"
                              : undefined
                          }
                          onChange={(nextChecked) => {
                            if (!nextChecked && enabledDestroyCount <= 1) return;
                            toggleFlag(op.key, nextChecked);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                      <div
                        key={op.key}
                        title={
                          isLastEnabled
                            ? "At least one operator must remain enabled"
                            : undefined
                        }
                        onClick={() => {
                          if (isHeuristic || isLastEnabled) return;
                          toggleFlag(op.key, !checked);
                        }}
                        className={`flex items-center justify-between rounded px-2 py-1 text-xs ${
                          isHeuristic || isLastEnabled
                            ? "cursor-not-allowed text-[var(--text-secondary)]"
                            : "cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <span>{op.label}</span>
                        <Checkbox
                          checked={checked}
                          disabled={isHeuristic || isLastEnabled}
                          ariaLabel={op.label}
                          title={
                            isLastEnabled
                              ? "At least one operator must remain enabled"
                              : undefined
                          }
                          onChange={(nextChecked) => {
                            if (!nextChecked && enabledRepairCount <= 1) return;
                            toggleFlag(op.key, nextChecked);
                          }}
                        />
                      </div>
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
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Reset to Defaults</span>
        </button>
      </div>
    </div>
  );
}
