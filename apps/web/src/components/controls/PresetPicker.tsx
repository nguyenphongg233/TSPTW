"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Database, Loader2, MapPin, Search, X } from "lucide-react";
import type { GeoPresetSummary, PresetSummary } from "@tsptw/shared";
import { Tooltip } from "@/components/ui/Tooltip";
import { getGeoPreset } from "@/lib/api-client";
import { formatClockTime } from "@/lib/geo-time";
import { getReferenceLabel, getReferenceTooltip } from "@/lib/ui-labels";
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

function normalizeSearch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

export interface PresetPickerProps {
  onSelectPreset: (suite: string, name: string) => Promise<void>;
  onSelectGeoPreset?: (name: string) => Promise<void>;
}

export function PresetPicker({ onSelectPreset, onSelectGeoPreset }: PresetPickerProps) {
  const presetCatalog = useWorkbenchStore((s) => s.presetCatalog);
  const geoPresets = useWorkbenchStore((s) => s.geoPresets);
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const setInstance = useWorkbenchStore((s) => s.setInstance);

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

  const filteredGeoPresets = useMemo(() => {
    const normalizedQuery = normalizeSearch(query.trim());
    return geoPresets.filter((item) => {
      if (!matchesScale(item.n, scale)) return false;
      if (normalizedQuery.length === 0) return true;
      return (
        normalizeSearch(item.name).includes(normalizedQuery) ||
        normalizeSearch(item.city).includes(normalizedQuery) ||
        normalizeSearch(item.description).includes(normalizedQuery) ||
        "geo".includes(normalizedQuery) ||
        "map".includes(normalizedQuery) ||
        "vietnam".includes(normalizedQuery) && item.name.startsWith("vn_") ||
        String(item.n).includes(normalizedQuery)
      );
    });
  }, [geoPresets, query, scale]);

  const geoGroups = useMemo(() => {
    const featured = filteredGeoPresets.filter((item) => !item.name.startsWith("vn_"));
    const provinces = filteredGeoPresets.filter((item) => item.name.startsWith("vn_"));
    return [
      { key: "featured", label: "Featured Geo Maps", items: featured },
      { key: "provinces", label: "Vietnam 64 Provinces", items: provinces },
    ].filter((g) => g.items.length > 0);
  }, [filteredGeoPresets]);

  const totalVisible = useMemo(
    () =>
      filteredGeoPresets.length +
      filteredSuites.reduce((sum, group) => sum + group.instances.length, 0),
    [filteredGeoPresets, filteredSuites],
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

  const handlePickGeo = async (item: GeoPresetSummary) => {
    const key = `geo/${item.name}`;
    setLoadingKey(key);
    try {
      if (onSelectGeoPreset) {
        await onSelectGeoPreset(item.name);
      } else {
        const res = await getGeoPreset(item.name);
        const stopNames: Record<number, string> = {};
        const customers = [];
        const coords = [];
        for (const node of res.nodes) {
          stopNames[node.id] = node.name;
          coords.push({ id: node.id, x: node.x, y: node.y });
          if (node.id > 0) {
            customers.push({ id: node.id, e: node.e, l: node.l, s: node.s });
          }
        }
        setInstance({
          label: res.title,
          n: res.n,
          customers,
          coords,
          coordinateSource: "geo",
          bks: null,
          isAsymmetric: true,
          dirty: false,
          presetRef: { suite: "geo", name: res.name },
          geoMeta: {
            distanceMetric: "osrm",
            routeMode: res.routeMode,
            startTimeSec: res.startTimeSec,
            speedKmh: res.defaultSpeedKmh ?? 30,
            circuity: res.defaultCircuity ?? 1.0,
            city: res.city,
            center: res.center,
            zoom: res.zoom,
            stopNames,
          },
        });
      }
      setOpen(false);
    } finally {
      setLoadingKey(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Tooltip
        content={
          isLocked
            ? "Wait for active solve to finish before switching instances"
            : "Select benchmark instance"
        }
        placement="bottom"
        wrapTrigger={isLocked}
      >
        <button
          type="button"
          disabled={isLocked}
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="listbox"
          data-testid="preset-picker-trigger"
          className="group flex h-8 min-w-0 max-w-full shrink items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)]"
        >
          <Database strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]" />
          <span className="max-w-[140px] truncate font-medium lg:max-w-[260px] xl:max-w-[320px]">
            {instance ? instance.label : "Select Preset"}
          </span>
          {instance && (
            <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary-on-subtle)]">
              N={instance.n}
            </span>
          )}
          {instance && instance.bks !== null && instance.bks !== undefined && (
            <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-full bg-[var(--accent-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]">
              {getReferenceLabel(instance)} {instance.bks}
            </span>
          )}
          {loadingKey ? (
            <Loader2 strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
          ) : (
            <ChevronDown
              strokeWidth={1.5}
              className={`h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform group-hover:text-[var(--text-primary)] ${open ? "rotate-180" : ""}`}
            />
          )}
        </button>
      </Tooltip>

      {open && (
        <div
          role="dialog"
          aria-label="Preset benchmark picker"
          className="absolute left-0 top-full z-50 mt-1.5 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
        >
          <div className="border-b border-[var(--border-subtle)] p-2.5">
            <div className="relative flex items-center">
              <Search strokeWidth={1.5} className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search suite, instance, or N..."
                className="w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-app)] py-1.5 pl-8 pr-16 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus-visible:outline-none"
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X strokeWidth={1.5} className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span className="font-mono-tabular pointer-events-none absolute right-2.5 text-xs text-[var(--text-secondary)]">
                  {totalVisible}
                </span>
              )}
            </div>

            <div className="mt-2 inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[var(--bg-subtle)] p-0.5">
              {SCALE_FILTERS.map((pill) => {
                const active = scale === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setScale(pill.id)}
                    className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                        : "bg-transparent text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[340px] overflow-y-auto px-1.5 pb-1.5 pt-0">
            {geoGroups.map((group) => (
              <div key={group.key} className="mb-2">
                <div className="sticky top-0 z-10 -mx-1.5 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <span>{group.label}</span>
                  <span className="font-mono-tabular">{group.items.length}</span>
                </div>
                <div className="mt-1 space-y-0.5">
                  {group.items.map((item) => {
                    const key = `geo/${item.name}`;
                    const isActive =
                      instance?.coordinateSource === "geo" &&
                      (instance?.presetRef?.name === item.name || instance?.label === item.name);
                    const isLoading = loadingKey === key;

                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={loadingKey !== null}
                        onClick={() => void handlePickGeo(item)}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                          isActive
                            ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        } disabled:opacity-60`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {isLoading ? (
                            <Loader2 strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
                          ) : isActive ? (
                            <Check strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--accent-soft-text)]" />
                          ) : (
                            <MapPin strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                          )}
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            {item.city}
                          </span>
                          <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-secondary-on-subtle)]">
                            {item.routeMode === "closed" ? "Closed" : "Open"}
                          </span>
                        </div>
                        <div className="font-mono-tabular flex shrink-0 items-center justify-end gap-1.5 text-right text-xs">
                          <span className="text-[var(--text-secondary)]">N={item.n}</span>
                          <span className="text-[var(--text-muted)]">
                            {formatClockTime(item.startTimeSec, 0)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {!presetCatalog ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                <Loader2 strokeWidth={1.5} className="h-3.5 w-3.5 animate-spin" />
                Loading preset catalog...
              </div>
            ) : filteredSuites.length === 0 && filteredGeoPresets.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-secondary)]">
                No benchmark instances match your filter.
              </div>
            ) : (
              filteredSuites.map((group) => (
                <div key={group.suite} className="mb-2 last:mb-0">
                  <div className="sticky top-0 z-10 -mx-1.5 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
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
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          } disabled:opacity-60`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {isLoading ? (
                              <Loader2 strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
                            ) : isActive ? (
                              <Check strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--accent-soft-text)]" />
                            ) : (
                              <span className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span className="truncate font-medium text-[var(--text-primary)]">
                              {item.name}
                            </span>
                            {item.tightness && (
                              <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
                                {item.tightness}
                              </span>
                            )}
                          </div>
                          <div className="font-mono-tabular flex shrink-0 items-center justify-end gap-1.5 text-right text-xs">
                            <span className="text-[var(--text-secondary)]">N={item.n}</span>
                            {item.bks !== null && (
                              <span
                                title={getReferenceTooltip(item.suite)}
                                className="rounded-full bg-[var(--accent-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]"
                              >
                                {getReferenceLabel(item.suite)} {item.bks}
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
