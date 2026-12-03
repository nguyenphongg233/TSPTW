"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Dices,
  FilePlus2,
  Info,
  Lock,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { CustomerWindow } from "@tsptw/shared";
import { deriveGanttStops, type GanttStop } from "../../lib/gantt-schedule";
import {
  generateSynthetic2DInstance,
  type SyntheticTightness,
} from "../../lib/synthetic-generator";
import { selectActiveSnapshot, useWorkbenchStore } from "../../store/workbench-store";

function getWindowValidationError(c: CustomerWindow): string | null {
  if (!Number.isFinite(c.e) || !Number.isFinite(c.l) || !Number.isFinite(c.s)) {
    return "Time window values must be valid numbers";
  }
  if (c.e < 0) return `Earliest time e (${c.e}) must be >= 0`;
  if (c.s < 0) return `Service time s (${c.s}) must be >= 0`;
  if (c.e + c.s > c.l) {
    return `Infeasible window: e + s (${c.e + c.s}) > l (${c.l})`;
  }
  return null;
}

function formatSlack(slack: number): string {
  const rounded = Math.round(slack);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

export function StopsTable() {
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const hoveredCustomerId = useWorkbenchStore((s) => s.hoveredCustomerId);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);

  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const updateCustomerWindow = useWorkbenchStore((s) => s.updateCustomerWindow);
  const deleteCustomer = useWorkbenchStore((s) => s.deleteCustomer);
  const clearToEmptyCanvas = useWorkbenchStore((s) => s.clearToEmptyCanvas);
  const setHoveredCustomerId = useWorkbenchStore((s) => s.setHoveredCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);

  const [jumpQuery, setJumpQuery] = useState("");
  const [genOpen, setGenOpen] = useState(false);
  const [genN, setGenN] = useState(40);
  const [genTightness, setGenTightness] = useState<SyntheticTightness>("medium");
  const [genSeed, setGenSeed] = useState(42);

  const genPopoverRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const isLocked = status === "running" || status === "queued";

  useEffect(() => {
    if (!genOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (genPopoverRef.current && !genPopoverRef.current.contains(event.target as Node)) {
        setGenOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGenOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [genOpen]);

  const ganttByCustomer = useMemo(() => {
    const map = new Map<number, GanttStop>();
    if (!activeSnapshot || !instance) return map;
    const stops = deriveGanttStops(activeSnapshot, instance.customers);
    for (const stop of stops) {
      map.set(stop.customerId, stop);
    }
    return map;
  }, [activeSnapshot, instance]);

  const filteredCustomers = useMemo(() => {
    if (!instance) return [];
    const trimmed = jumpQuery.trim();
    if (trimmed.length === 0) return instance.customers;
    return instance.customers.filter((c) => String(c.id).includes(trimmed));
  }, [instance, jumpQuery]);

  const rowVirtualizer = useVirtualizer({
    count: filteredCustomers.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 34,
    overscan: 10,
  });

  const depotCoord = useMemo(() => {
    if (!instance) return null;
    return instance.coords.find((pt) => pt.id === 0) ?? instance.coords[0] ?? null;
  }, [instance]);

  const handleJumpKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || filteredCustomers.length === 0) return;
    const exactId = Number(jumpQuery.trim());
    const exactIndex = Number.isInteger(exactId)
      ? filteredCustomers.findIndex((c) => c.id === exactId)
      : -1;
    const targetIdx = exactIndex >= 0 ? exactIndex : 0;
    const target = filteredCustomers[targetIdx];
    if (!target) return;
    rowVirtualizer.scrollToIndex(targetIdx, { align: "center" });
    setSelectedCustomerId(target.id, true);
  };

  const handleGenerate = () => {
    if (isLocked) return;
    const clampedN = Math.max(10, Math.min(500, Math.round(Number.isFinite(genN) ? genN : 40)));
    const safeSeed = Math.max(0, Math.floor(Number.isFinite(genSeed) ? genSeed : 42));
    const generated = generateSynthetic2DInstance(clampedN, genTightness, safeSeed);
    setInstance(generated, null);
    setJumpQuery("");
    setGenOpen(false);
  };

  const handleNumericChange = (
    customerId: number,
    field: "e" | "l" | "s",
    rawValue: string,
  ) => {
    if (isLocked) return;
    if (rawValue.trim() === "") {
      updateCustomerWindow(customerId, { [field]: Number.NaN });
      return;
    }
    const parsed = Number(rawValue);
    updateCustomerWindow(customerId, { [field]: Math.trunc(parsed) });
  };

  return (
    <div className="flex h-full flex-col text-xs text-[var(--text-primary)]">
      <div className="space-y-2 border-b border-[var(--border-subtle)] p-2.5">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={jumpQuery}
            onChange={(e) => setJumpQuery(e.target.value)}
            onKeyDown={handleJumpKeyDown}
            placeholder="Jump to Stop # (Enter)"
            aria-label="Jump to Stop #"
            className="font-mono-tabular w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-brand)] focus:outline-none"
          />
          {jumpQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setJumpQuery("")}
              aria-label="Clear stop filter"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div ref={genPopoverRef} className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={isLocked}
              aria-expanded={genOpen}
              onClick={() => setGenOpen((prev) => !prev)}
              className={`flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                genOpen
                  ? "border-[var(--accent-brand)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
              <span>Generate 2D</span>
            </button>

            <button
              type="button"
              disabled={isLocked}
              onClick={clearToEmptyCanvas}
              title="Clear instance and start a new empty 2D canvas"
              className="flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>New Canvas</span>
            </button>
          </div>

          {genOpen && (
            <div
              role="region"
              aria-label="Generate synthetic 2D instance"
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3"
            >
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Synthetic 2D Generator
                </span>
                <button
                  type="button"
                  onClick={() => setGenOpen(false)}
                  aria-label="Close generator"
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label
                    htmlFor="gen-n-input"
                    className="mb-1 flex items-center justify-between text-xs text-[var(--text-secondary)]"
                  >
                    <span>Customers (N)</span>
                    <span className="font-mono-tabular text-[var(--text-muted)]">10..500</span>
                  </label>
                  <input
                    id="gen-n-input"
                    type="number"
                    min={10}
                    max={500}
                    step={5}
                    value={genN}
                    onChange={(e) => setGenN(Number(e.target.value))}
                    className="font-mono-tabular w-full rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 text-xs text-[var(--text-secondary)]">Tightness</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(["loose", "medium", "tight"] as const).map((tier) => {
                      const active = genTightness === tier;
                      return (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setGenTightness(tier)}
                          className={`rounded border py-1 text-xs capitalize transition-colors ${
                            active
                              ? "border-[var(--accent-brand)] bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-workbench)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          {tier}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="gen-seed-input"
                    className="mb-1 block text-xs text-[var(--text-secondary)]"
                  >
                    Seed
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="gen-seed-input"
                      type="number"
                      min={0}
                      max={4294967295}
                      value={genSeed}
                      onChange={(e) => setGenSeed(Number(e.target.value))}
                      className="font-mono-tabular flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-brand)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setGenSeed(Math.floor(Math.random() * 999_999) + 1)}
                      title="Randomize seed"
                      className="rounded border border-[var(--border-strong)] bg-[var(--bg-workbench)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Dices className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGenerate}
                  className="w-full rounded-md bg-[var(--cta-primary)] py-1.5 text-xs font-semibold text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)]"
                >
                  Generate Stops
                </button>
              </div>
            </div>
          )}
        </div>

        {isLocked && (
          <div className="flex items-center gap-1.5 rounded-md border border-[var(--status-tight)]/30 bg-[var(--status-tight-bg)] px-2 py-1 text-xs text-[var(--status-tight)]">
            <Lock className="h-3 w-3 shrink-0" />
            <span>Editing paused while solving</span>
          </div>
        )}

        {instance && instance.n > 300 && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
              <span>Large instance (N={instance.n}). Use CSV/file import for bulk edits.</span>
            </div>
            <button
              type="button"
              onClick={() => setLeftTab("import")}
              className="shrink-0 font-medium text-[var(--accent-brand)] hover:underline"
            >
              Import
            </button>
          </div>
        )}
      </div>

      {!instance ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center text-[var(--text-muted)]">
          <p className="text-xs font-medium text-[var(--text-secondary)]">No stops loaded</p>
          <p className="mt-1 text-[11px] leading-relaxed">
            Click on the 2D canvas to place the Depot and stops, select a benchmark preset, or use{" "}
            <span className="text-[var(--text-primary)]">Gen Rand</span>.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[36px_1fr_1fr_54px_52px_24px] items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <span>#</span>
            <span>Earliest</span>
            <span>Latest</span>
            <span>Service</span>
            <span className="text-right">Slack</span>
            <span />
          </div>

          <div
            onMouseEnter={() => setHoveredCustomerId(0)}
            onMouseLeave={() => setHoveredCustomerId(null)}
            onClick={() => setSelectedCustomerId(0, true)}
            className={`grid cursor-pointer grid-cols-[36px_1fr_1fr_54px_52px_24px] items-center gap-1 border-b border-[var(--border-strong)] px-2 py-1.5 text-xs transition-colors ${
              selectedCustomerId === 0
                ? "bg-[var(--accent-soft-bg)]"
                : hoveredCustomerId === 0
                  ? "bg-[var(--bg-hover)]"
                  : "bg-[var(--bg-elevated)]/60"
            }`}
          >
            <span className="font-mono-tabular inline-flex h-5 w-6 items-center justify-center rounded bg-[var(--accent-soft-bg)] text-xs font-bold text-[var(--accent-soft-text)]">
              0
            </span>
            <span className="col-span-2 truncate font-medium text-[var(--text-primary)]">
              Depot (Start)
              {depotCoord && instance.coordinateSource === "explicit" && (
                <span className="font-mono-tabular ml-1.5 text-xs text-[var(--text-muted)]">
                  ({Math.round(depotCoord.x)}, {Math.round(depotCoord.y)})
                </span>
              )}
            </span>
            <span className="font-mono-tabular text-[var(--text-muted)]">t=0</span>
            <span className="font-mono-tabular text-right text-[var(--text-muted)]">—</span>
            <span />
          </div>

          {filteredCustomers.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-4 text-[11px] text-[var(--text-muted)]">
              {instance.customers.length === 0
                ? "Click the canvas to add Customer #1."
                : `No stop matches "${jumpQuery}".`}
            </div>
          ) : (
            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const customer = filteredCustomers[virtualRow.index]!;
                  const validationError = getWindowValidationError(customer);
                  const gantt = ganttByCustomer.get(customer.id);
                  const isHovered = hoveredCustomerId === customer.id;
                  const isSelected = selectedCustomerId === customer.id;

                  const slackColorClass =
                    gantt?.severity === "violated"
                      ? "text-[var(--status-violated)]"
                      : gantt?.severity === "tight"
                        ? "text-[var(--status-tight)]"
                        : gantt?.severity === "feasible"
                          ? "text-[var(--status-feasible)]"
                          : "text-[var(--text-muted)]";

                  const inputBorderClass = validationError
                    ? "border-[var(--status-violated)] focus:border-[var(--status-violated)]"
                    : "border-[var(--border-subtle)] focus:border-[var(--accent-brand)]";

                  return (
                    <div
                      key={customer.id}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      onMouseEnter={() => setHoveredCustomerId(customer.id)}
                      onMouseLeave={() => setHoveredCustomerId(null)}
                      onClick={() => setSelectedCustomerId(customer.id, true)}
                      title={validationError ?? undefined}
                      className={`grid cursor-pointer grid-cols-[36px_1fr_1fr_54px_52px_24px] items-center gap-1 border-b border-[var(--border-subtle)]/60 px-2 transition-colors ${
                        isSelected
                          ? "bg-[var(--accent-soft-bg)]"
                          : isHovered
                            ? "bg-[var(--bg-hover)]"
                            : ""
                      }`}
                    >
                      <span className="font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)]">
                        {customer.id}
                      </span>

                      <input
                        type="number"
                        disabled={isLocked}
                        value={Number.isFinite(customer.e) ? customer.e : ""}
                        title={validationError ?? "Earliest service start e"}
                        aria-label={`Customer ${customer.id} earliest time`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleNumericChange(customer.id, "e", e.target.value)}
                        className={`font-mono-tabular w-full rounded border bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${inputBorderClass}`}
                      />

                      <input
                        type="number"
                        disabled={isLocked}
                        value={Number.isFinite(customer.l) ? customer.l : ""}
                        title={validationError ?? "Latest finish time l"}
                        aria-label={`Customer ${customer.id} latest time`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleNumericChange(customer.id, "l", e.target.value)}
                        className={`font-mono-tabular w-full rounded border bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${inputBorderClass}`}
                      />

                      <input
                        type="number"
                        disabled={isLocked}
                        value={Number.isFinite(customer.s) ? customer.s : ""}
                        title={validationError ?? "Service duration s"}
                        aria-label={`Customer ${customer.id} service duration`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleNumericChange(customer.id, "s", e.target.value)}
                        className={`font-mono-tabular w-full rounded border bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${inputBorderClass}`}
                      />

                      <span
                        title={
                          gantt
                            ? `Finish ${gantt.finishTime} / Latest ${gantt.latest} (Wait ${gantt.waitingTime})`
                            : "Solve to inspect slack"
                        }
                        className={`font-mono-tabular truncate text-right text-[11px] font-medium ${slackColorClass}`}
                      >
                        {gantt ? formatSlack(gantt.slackToLatest) : "—"}
                      </span>

                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCustomer(customer.id);
                        }}
                        title={`Delete customer #${customer.id}`}
                        aria-label={`Delete customer ${customer.id}`}
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--status-violated-bg)] hover:text-[var(--status-violated)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
