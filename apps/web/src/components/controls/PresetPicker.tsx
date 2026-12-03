"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Database, Loader2, Search, X } from "lucide-react";
import type { PresetSummary } from "@tsptw/shared";
import { useWorkbenchStore } from "../../store/workbench-store";

type ScaleFilter = "all" | "small" | "medium" | "large";

const SCALE_FILTERS: ReadonlyArray<{ id: ScaleFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "small", label: "Small <=50" },
  { id: "medium", label: "Medium 51-250" },
  { id: "large", label: "Large >250" },
];

function matchesScale(n: number, filter: ScaleFilter): boolean {
  if (filter === "small") return n <= 50;
  if (filter === "medium") return n >= 51 && n <= 250;
  if (filter === "large") return n > 250;
  return true;
}

export interface PresetPickerProps {
  onSelectPreset: (suite: string, name: string) => Promise<void>;
}

export function PresetPicker({ onSelectPreset }: PresetPickerProps) {
  const presetCatalog = useWorkbenchStore((s) => s.presetCatalog);
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [scale, setScale] = useState<ScaleFilter>("all");
  const [loadingKey, setLoadingKey] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isLocked = status === "running" || status === "queued";

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const filteredSuites = useMemo(() => {
    if (!presetCatalog) return [];
    const normalizedQuery = query.trim().toLowerCase();

    return presetCatalog.suites
      .map((group) => {
        const suiteMatches = normalizedQuery.length > 0 && group.suite.toLowerCase().includes(normalizedQuery);
        const instances = group.instances.filter((item) => {
          if (!matchesScale(item.n, scale)) return false;
          if (normalizedQuery.length === 0 || suiteMatches) return true;
          return (
            item.name.toLowerCase().includes(normalizedQuery) ||
            String(item.n).includes(normalizedQuery) ||
            (item.tightness ? item.tightness.toLowerCase().includes(normalizedQuery) : false)
          );
        });
        return { suite: group.suite, instances };
      })
      .filter((group) => group.instances.length > 0);
  }, [presetCatalog, query, scale]);

  const totalVisible = useMemo(
    () => filteredSuites.reduce((sum, group) => sum + group.instances.length, 0),
    [filteredSuites],
  );

  const handlePick = async (item: PresetSummary) => {
    const key = `${item.suite}/${item.name}`;
    setLoadingKey(key);
    try {
      await onSelectPreset(item.suite, item.name);
      setOpen(false);
    } finally {
      setLoadingKey(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={isLocked}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={isLocked ? "Wait for active solve to finish before switching instances" : "Select benchmark instance"}
        className="flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Database className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
        <span className="max-w-[180px] truncate font-medium">
          {instance ? instance.label : "Select Preset"}
        </span>
        {instance && (
          <span className="font-mono-tabular rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
            N={instance.n}
          </span>
        )}
        {instance && instance.bks !== null && instance.bks !== undefined && (
          <span className="font-mono-tabular rounded border border-[var(--status-feasible)]/30 bg-[var(--status-feasible-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--status-feasible)]">
            BKS {instance.bks}
          </span>
        )}
        {loadingKey ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-brand)]" />
        ) : (
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Preset benchmark picker"
          className="absolute left-0 top-full z-50 mt-1.5 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-workbench)] shadow-2xl"
        >
          <div className="border-b border-[var(--border-subtle)] p-2.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search suite, instance, or N..."
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-16 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-brand)] focus:outline-none focus-visible:outline-none"
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span className="font-mono-tabular pointer-events-none absolute right-2.5 text-xs text-[var(--text-muted)]">
                  {totalVisible}
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1">
              {SCALE_FILTERS.map((pill) => {
                const active = scale === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setScale(pill.id)}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[340px] overflow-y-auto px-1.5 pb-1.5 pt-0">
            {!presetCatalog ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading preset catalog...
              </div>
            ) : filteredSuites.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                No benchmark instances match your filter.
              </div>
            ) : (
              filteredSuites.map((group) => (
                <div key={group.suite} className="mb-2 last:mb-0">
                  <div className="sticky top-0 z-10 -mx-1.5 flex items-center justify-between border-b border-[var(--border-subtle)]/70 bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>{group.suite}</span>
                    <span className="font-mono-tabular">{group.instances.length}</span>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {group.instances.map((item) => {
                      const key = `${item.suite}/${item.name}`;
                      const isActive =
                        instance?.presetRef?.suite === item.suite &&
                        instance?.presetRef?.name === item.name;
                      const isLoading = loadingKey === key;

                      return (
                        <button
                          key={key}
                          type="button"
                          disabled={loadingKey !== null}
                          onClick={() => void handlePick(item)}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            isActive
                              ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          } disabled:opacity-60`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {isLoading ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-brand)]" />
                            ) : isActive ? (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-soft-text)]" />
                            ) : (
                              <span className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span className="truncate font-medium text-[var(--text-primary)]">
                              {item.name}
                            </span>
                            {item.tightness && (
                              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
                                {item.tightness}
                              </span>
                            )}
                          </div>
                          <div className="font-mono-tabular flex shrink-0 items-center gap-1.5 text-xs">
                            <span className="text-[var(--text-secondary)]">N={item.n}</span>
                            {item.bks !== null && (
                              <span className="rounded bg-[var(--status-feasible-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--status-feasible)]">
                                BKS {item.bks}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
