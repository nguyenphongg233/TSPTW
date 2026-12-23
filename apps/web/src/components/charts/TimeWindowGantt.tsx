"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Clock,
  Filter,
  GripVertical,
  MapPin,
  Printer,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
} from "lucide-react";
import { NO_TIME_WINDOW_INF } from "@tsptw/shared";
import { BottleneckAdvisorCard } from "@/components/analytics/BottleneckAdvisorCard";
import { PrintDispatchSheet } from "@/components/modals/PrintDispatchSheet";
import {
  deriveGanttStops,
  filterAndSortGanttStops,
  type GanttFilterMode,
  type GanttSortMode,
  type GanttStop,
} from "@/lib/gantt-schedule";
import { evaluateManualRoute, moveRouteStop } from "@/lib/what-if-route";
import { SelectListbox } from "@/components/ui/primitives";
import {
  formatClockTime,
  formatDurationCompact,
  formatSignedDurationCompact,
} from "@/lib/geo-time";
import { getTerminology } from "@/lib/ui-labels";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import { selectActiveSnapshot, useWorkbenchStore } from "@/store/workbench-store";

export interface GanttFilterRequest {
  filter?: GanttFilterMode;
  sort?: GanttSortMode;
  nonce: number;
}

interface TimeWindowGanttProps {
  filterRequest?: GanttFilterRequest | null;
}

const ROW_HEIGHT = 26;

function formatTime(val: number): string {
  if (!Number.isFinite(val)) return "0";
  return Math.round(val).toLocaleString();
}

function formatSlack(stop: GanttStop): string {
  const rounded = Math.round(stop.slackToLatest);
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  if (rounded > 0) return `+${rounded}`;
  return "0";
}

function getSeverityIcon(severity: GanttStop["severity"]): string {
  if (severity === "violated") return "✕";
  if (severity === "tight") return "⚠";
  return "✓";
}

export function TimeWindowGantt({ filterRequest }: TimeWindowGanttProps = {}) {
  const instance = useWorkbenchStore((s) => s.instance);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const hoveredCustomerId = useWorkbenchStore((s) => s.hoveredCustomerId);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);
  const setHoveredCustomerId = useWorkbenchStore((s) => s.setHoveredCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const language = usePreferencesStore((s) => s.prefs.language);

  const terms = useMemo(() => getTerminology(), []);
  const isGeo = instance?.coordinateSource === "geo";
  const startTimeSec = instance?.geoMeta?.startTimeSec ?? 28800;
  const stopNames = instance?.geoMeta?.stopNames;

  const [sortMode, setSortMode] = useState<GanttSortMode>("route");
  const [filterMode, setFilterMode] = useState<GanttFilterMode>("all");
  const [tightOrWaitingOnly, setTightOrWaitingOnly] = useState(false);
  const [jumpQuery, setJumpQuery] = useState("");
  const [zoomStartPct, setZoomStartPct] = useState(0);
  const [zoomEndPct, setZoomEndPct] = useState(100);
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [whatIfRoute, setWhatIfRoute] = useState<number[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeSnapshot) {
      setWhatIfRoute([]);
      return;
    }
    const customerIds = activeSnapshot.route.filter((id) => id > 0);
    setWhatIfRoute(customerIds);
  }, [activeSnapshot?.seq, activeSnapshot?.route.length]);

  const whatIfEval = useMemo(() => {
    if (!whatIfOpen || !instance || whatIfRoute.length === 0) return null;
    return evaluateManualRoute({
      route: whatIfRoute,
      customers: instance.customers,
      coords: instance.coords,
      coordinateSource: instance.coordinateSource,
      geoMeta: instance.geoMeta,
    });
  }, [whatIfOpen, instance, whatIfRoute]);

  useEffect(() => {
    if (!filterRequest) return;
    if (filterRequest.filter) {
      setFilterMode(filterRequest.filter);
      setTightOrWaitingOnly(false);
    }
    if (filterRequest.sort) {
      setSortMode(filterRequest.sort);
    }
  }, [filterRequest]);

  const allStops = useMemo(() => {
    if (!activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [activeSnapshot, instance]);

  const selectedLegDetail = useMemo(() => {
    if (selectedCustomerId === null || selectedCustomerId === 0) return null;
    const idx = allStops.findIndex((s) => s.customerId === selectedCustomerId);
    if (idx < 0) return null;
    const curr = allStops[idx]!;
    const prev = idx > 0 ? allStops[idx - 1]! : null;
    const travelElapsed = prev
      ? Math.max(0, curr.arrivalTime - prev.finishTime)
      : Math.max(0, curr.arrivalTime);
    return { prev, curr, travelElapsed };
  }, [allStops, selectedCustomerId]);

  const counts = useMemo(() => {
    let waiting = 0;
    let tight = 0;
    let violated = 0;
    for (const stop of allStops) {
      if (stop.waitingTime > 0) waiting += 1;
      if (stop.severity === "tight") tight += 1;
      if (stop.severity === "violated") violated += 1;
    }
    return { total: allStops.length, waiting, tight, violated };
  }, [allStops]);

  useEffect(() => {
    if (filterMode === "violated" && counts.violated === 0 && activeSnapshot && !filterRequest) {
      setFilterMode("all");
    }
  }, [activeSnapshot?.seq, instance?.label, counts.violated, filterMode, filterRequest]);

  const visibleStops = useMemo(() => {
    const base = filterAndSortGanttStops(allStops, sortMode, filterMode, jumpQuery);
    if (!tightOrWaitingOnly) return base;
    return base.filter((stop) => stop.waitingTime > 0 || stop.severity !== "feasible");
  }, [allStops, sortMode, filterMode, jumpQuery, tightOrWaitingOnly]);

  const timeDomain = useMemo(() => {
    if (allStops.length === 0) return { min: 0, max: 100 };
    let minT = Infinity;
    let maxT = -Infinity;
    for (const stop of allStops) {
      if (stop.earliest < minT) minT = stop.earliest;
      if (stop.arrivalTime < minT) minT = stop.arrivalTime;
      if (stop.latest < NO_TIME_WINDOW_INF && stop.latest > maxT) maxT = stop.latest;
      if (stop.finishTime > maxT) maxT = stop.finishTime;
    }
    if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT <= minT) {
      return { min: 0, max: 100 };
    }
    const pad = Math.max(1, (maxT - minT) * 0.02);
    return { min: Math.max(0, minT - pad), max: maxT + pad };
  }, [allStops]);

  const viewRange = useMemo(() => {
    const span = Math.max(1, timeDomain.max - timeDomain.min);
    const start = timeDomain.min + (span * zoomStartPct) / 100;
    const end = timeDomain.min + (span * zoomEndPct) / 100;
    return { start, end: Math.max(start + 1, end) };
  }, [timeDomain, zoomStartPct, zoomEndPct]);

  const axisTicks = useMemo(() => {
    const tickCount = 5;
    const ticks: Array<{ pct: number; label: string }> = [];
    for (let i = 0; i <= tickCount; i++) {
      const ratio = i / tickCount;
      const value = viewRange.start + (viewRange.end - viewRange.start) * ratio;
      ticks.push({
        pct: ratio * 100,
        label: isGeo ? formatClockTime(value, startTimeSec) : formatTime(value),
      });
    }
    return ticks;
  }, [viewRange, isGeo, startTimeSec]);

  const rowVirtualizer = useVirtualizer({
    count: visibleStops.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 15,
    paddingEnd: 48,
  });

  useEffect(() => {
    if (selectedCustomerId === null) return;
    const idx = visibleStops.findIndex((s) => s.customerId === selectedCustomerId);
    if (idx >= 0) {
      rowVirtualizer.scrollToIndex(idx, { align: "auto" });
    }
  }, [selectedCustomerId, visibleStops, rowVirtualizer]);

  const handleJumpKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const parsed = Number.parseInt(jumpQuery.trim(), 10);
    if (!Number.isFinite(parsed)) return;
    const idx = visibleStops.findIndex((s) => s.customerId === parsed);
    if (idx >= 0) {
      rowVirtualizer.scrollToIndex(idx, { align: "center" });
      setSelectedCustomerId(parsed, true);
    }
  };

  const toPct = (t: number): number => {
    const span = viewRange.end - viewRange.start;
    return ((t - viewRange.start) / span) * 100;
  };

  const isZoomed = zoomStartPct > 0 || zoomEndPct < 100;

  if (!activeSnapshot || !instance) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--bg-surface)] px-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
          <Clock className="h-5 w-5" />
        </div>
        <p className="text-sm font-medium text-[var(--text-primary)]">
          Run Solver to inspect the Time-Window Schedule
        </p>
        <p className="max-w-sm text-xs text-[var(--text-muted)]">
          Each stop&apos;s {terms.earliest.toLowerCase()}–{terms.latest.toLowerCase()} window,{" "}
          {terms.waiting.toLowerCase()}, {terms.service.toLowerCase()}, and{" "}
          {terms.slack.toLowerCase()} will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-surface)] text-[var(--text-primary)]">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/60 px-3 py-1.5 text-xs">
        {/* Sort selector */}
        <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <SelectListbox
            ariaLabel="Sort stops"
            value={sortMode}
            onChange={(val) => setSortMode(val as GanttSortMode)}
            className="w-44"
            options={[
              { value: "route", label: "Route order" },
              { value: "slack", label: `Tightest ${terms.slack.toLowerCase()} first` },
              { value: "wait", label: `Longest ${terms.waiting.toLowerCase()} first` },
              { value: "id", label: "Stop ID" },
            ]}
          />
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1" role="group" aria-label="Filter Gantt stops">
          {(
            [
              { id: "all", label: getUiLabel(language, "all"), count: counts.total },
              { id: "waiting", label: `${getUiLabel(language, "waiting")} > 0`, count: counts.waiting },
              { id: "tight", label: getUiLabel(language, "tight"), count: counts.tight },
              { id: "violated", label: getUiLabel(language, "violated"), count: counts.violated },
            ] as const
          ).map((pill) => {
            const active = filterMode === pill.id && !tightOrWaitingOnly;
            const activeClass =
              pill.id === "violated" && pill.count > 0
                ? "border-[var(--status-violated)]/40 bg-[var(--status-violated-bg)] text-[var(--status-violated)]"
                : pill.id === "tight"
                  ? "border-[var(--status-tight)]/40 bg-[var(--status-tight-bg)] text-[var(--status-tight)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs";
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilterMode(pill.id);
                  setTightOrWaitingOnly(false);
                }}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                  active
                    ? activeClass
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{pill.label}</span>
                <span className="tabular-nums opacity-80">{pill.count}</span>
              </button>
            );
          })}
        </div>

        {/* Large-N quick-filter chip */}
        {instance.n > 300 && (
          <button
            type="button"
            onClick={() => setTightOrWaitingOnly((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
              tightOrWaitingOnly
                ? "border-[var(--status-tight)]/50 bg-[var(--status-tight-bg)] text-[var(--status-tight)]"
                : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            Tight / {terms.waiting} Only
          </button>
        )}

        {/* Jump to Stop # */}
        <div className="relative ml-auto flex items-center gap-1.5">
          {selectedCustomerId !== null && (
            <button
              type="button"
              data-testid="gantt-show-on-map-btn"
              onClick={() => {
                setSelectedCustomerId(selectedCustomerId, true);
                setWorkspaceTab("map");
              }}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--selected-border)]/40 bg-[var(--info-soft-bg)] px-2 text-xs font-medium text-[var(--info-soft-text)] transition-colors hover:border-[var(--selected-border)]"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span>Show #{selectedCustomerId} on Map</span>
            </button>
          )}
          <button
            type="button"
            data-testid="gantt-whatif-btn"
            aria-pressed={whatIfOpen}
            onClick={() => setWhatIfOpen((v) => !v)}
            className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors ${
              whatIfOpen
                ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Shuffle className="h-3.5 w-3.5" />
            <span>What-If</span>
          </button>

          <button
            type="button"
            data-testid="gantt-print-btn"
            onClick={() => setPrintOpen(true)}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Print</span>
          </button>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={jumpQuery}
              onChange={(e) => setJumpQuery(e.target.value)}
              onKeyDown={handleJumpKeyDown}
              placeholder="Jump to Stop #"
              aria-label="Jump to Stop #"
              className="w-32 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] py-0.5 pl-7 pr-2 text-xs tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-brand)] focus:outline-none"
            />
          </div>
        </div>

        {/* Time-axis range zoom slider */}
        <div className="flex items-center gap-1.5 border-l border-[var(--border-subtle)] pl-2 text-xs text-[var(--text-secondary)]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span className="hidden xl:inline">Zoom</span>
          <input
            type="range"
            min={0}
            max={Math.max(0, zoomEndPct - 5)}
            step={1}
            value={zoomStartPct}
            aria-label="Time axis zoom start"
            onChange={(e) => setZoomStartPct(Number(e.target.value))}
            className="h-1 w-14 cursor-pointer accent-[var(--accent-brand)]"
          />
          <input
            type="range"
            min={Math.min(100, zoomStartPct + 5)}
            max={100}
            step={1}
            value={zoomEndPct}
            aria-label="Time axis zoom end"
            onChange={(e) => setZoomEndPct(Number(e.target.value))}
            className="h-1 w-14 cursor-pointer accent-[var(--accent-brand)]"
          />
          {isZoomed && (
            <button
              type="button"
              onClick={() => {
                setZoomStartPct(0);
                setZoomEndPct(100);
              }}
              title="Reset time-axis zoom"
              className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Bottleneck Advisor Strip */}
      <BottleneckAdvisorCard stops={allStops} compact />

      {/* Selected Leg Detail Bar */}
      {selectedLegDetail && (
        <div
          data-testid="gantt-leg-detail"
          className="flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--info-soft-bg)] px-3 py-1.5 text-xs text-[var(--info-soft-text)]"
        >
          <span className="font-semibold">
            Leg: {selectedLegDetail.prev ? `#${selectedLegDetail.prev.customerId}` : "Depot"} → #
            {selectedLegDetail.curr.customerId}
          </span>
          <span className="font-mono-tabular">
            Travel:{" "}
            {isGeo
              ? formatDurationCompact(selectedLegDetail.travelElapsed)
              : Math.round(selectedLegDetail.travelElapsed)}
          </span>
          <span className="font-mono-tabular">
            ETA:{" "}
            {isGeo
              ? formatClockTime(selectedLegDetail.curr.arrivalTime, startTimeSec)
              : Math.round(selectedLegDetail.curr.arrivalTime)}
          </span>
          <span className="font-mono-tabular">
            Wait:{" "}
            {isGeo
              ? formatDurationCompact(selectedLegDetail.curr.waitingTime)
              : Math.round(selectedLegDetail.curr.waitingTime)}
          </span>
          <span className="font-mono-tabular">
            Slack:{" "}
            {isGeo
              ? formatSignedDurationCompact(selectedLegDetail.curr.slackToLatest)
              : formatSlack(selectedLegDetail.curr)}
          </span>
        </div>
      )}

      {/* What-If Manual Reorder Panel */}
      {whatIfOpen && whatIfEval && (
        <div
          data-testid="gantt-whatif-panel"
          className="max-h-56 overflow-y-auto border-b border-[var(--border-accent)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                What-If Manual Reorder (client estimate)
              </span>
              <span className="font-mono-tabular rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                Cost: {Math.round(whatIfEval.totalTravel).toLocaleString()} (Δ{" "}
                {Math.round(whatIfEval.totalTravel - activeSnapshot.travelCost) >= 0 ? "+" : ""}
                {Math.round(whatIfEval.totalTravel - activeSnapshot.travelCost).toLocaleString()})
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-semibold ${
                  whatIfEval.feasible
                    ? "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                    : "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                }`}
              >
                {whatIfEval.feasible ? "Feasible" : `${whatIfEval.violatedCount} violated`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setWhatIfRoute(activeSnapshot.route.filter((id) => id > 0))}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset to Solved</span>
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {whatIfEval.stops.map((st, idx) => (
              <div
                key={`wi-${st.customerId}`}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    setWhatIfRoute((prev) => moveRouteStop(prev, dragIdx, idx));
                  }
                  setDragIdx(null);
                }}
                className={`flex items-center justify-between gap-1.5 rounded-md border px-2 py-1 ${
                  st.severity === "violated"
                    ? "border-[var(--danger)] bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1">
                  <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab opacity-50" />
                  <span className="font-mono-tabular font-semibold">{idx + 1}.</span>
                  <span className="truncate font-medium">
                    {stopNames?.[st.customerId] ?? `#${st.customerId}`}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => setWhatIfRoute((prev) => moveRouteStop(prev, idx, idx - 1))}
                    aria-label={`Move stop ${st.customerId} up`}
                    className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-subtle)] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === whatIfEval.stops.length - 1}
                    onClick={() => setWhatIfRoute((prev) => moveRouteStop(prev, idx, idx + 1))}
                    aria-label={`Move stop ${st.customerId} down`}
                    className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-subtle)] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Infeasibility Banner */}
      {counts.violated > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-violated)]/30 bg-[var(--status-violated-bg)] px-3 py-1.5 text-xs text-[var(--status-violated)]"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              <span className="font-semibold tabular-nums">{counts.violated}</span>{" "}
              {counts.violated === 1 ? "stop misses its" : "stops miss their"} latest deadline [l].
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFilterMode("violated");
                setTightOrWaitingOnly(false);
              }}
              className="cursor-pointer rounded-md border border-[var(--status-violated)]/50 bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--status-violated)] hover:bg-[var(--bg-hover)]"
            >
              Filter Violated Stops
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterMode("all");
                setTightOrWaitingOnly(false);
                setSortMode("slack");
              }}
              className="cursor-pointer rounded-md border border-[var(--status-violated)]/40 bg-transparent px-2 py-0.5 text-xs font-medium text-[var(--status-violated)] hover:bg-[var(--bg-surface)]/70"
            >
              Show Tightest Bottlenecks
            </button>
          </div>
        </div>
      )}

      {/* Time-axis header row */}
      <div className="flex items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)]">
        <div className="w-[92px] shrink-0 font-medium">Stop / order</div>
        <div className="relative mx-2 h-4 flex-1 overflow-hidden">
          {axisTicks.map((tick, idx) => (
            <span
              key={idx}
              style={{
                left: `${tick.pct}%`,
                transform:
                  idx === 0
                    ? "translateX(0%)"
                    : idx === axisTicks.length - 1
                      ? "translateX(-100%)"
                      : "translateX(-50%)",
              }}
              className="absolute top-0 whitespace-nowrap text-xs font-normal tabular-nums text-[var(--text-muted)]"
            >
              {tick.label}
            </span>
          ))}
        </div>
        <div className="w-[82px] shrink-0 text-right font-medium">{terms.slack}</div>
      </div>

      {/* Virtualized Gantt Rows */}
      <div ref={scrollParentRef} className="relative flex-1 overflow-y-auto overflow-x-hidden pb-12">
        {visibleStops.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-xs text-[var(--text-muted)]">
            <span>{getUiLabel(language, "noStopsMatch")}</span>
            <button
              type="button"
              data-testid="gantt-reset-filter-btn"
              onClick={() => {
                setFilterMode("all");
                setTightOrWaitingOnly(false);
                setJumpQuery("");
              }}
              className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
            >
              {getUiLabel(language, "showAllStops")}
            </button>
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const stop = visibleStops[virtualRow.index]!;
              const isSelected = selectedCustomerId === stop.customerId;
              const isHovered = hoveredCustomerId === stop.customerId;

              const isUnbounded = stop.latest >= NO_TIME_WINDOW_INF;
              const railLeft = Math.max(0, Math.min(100, toPct(stop.earliest)));
              const railRight = isUnbounded ? 100 : Math.max(0, Math.min(100, toPct(stop.latest)));
              const railWidth = Math.max(0.4, railRight - railLeft);

              const arrivalPct = toPct(stop.arrivalTime);
              const serviceStartPct = toPct(stop.serviceStart);
              const finishPct = toPct(stop.finishTime);

              const waitLeft = Math.max(0, Math.min(100, arrivalPct));
              const waitRight = Math.max(0, Math.min(100, serviceStartPct));
              const waitWidth = Math.max(0, waitRight - waitLeft);

              const inWindowFinish = Math.min(stop.finishTime, stop.latest);
              const svcLeft = Math.max(0, Math.min(100, serviceStartPct));
              const svcRight = Math.max(
                svcLeft,
                Math.min(100, toPct(Math.max(stop.serviceStart, inWindowFinish))),
              );
              const svcWidth =
                stop.finishTime > stop.latest && stop.serviceStart >= stop.latest
                  ? 0
                  : Math.max(stop.service > 0 ? 0.5 : 0.35, svcRight - svcLeft);

              const hasOverflow = stop.finishTime > stop.latest;
              const overflowStart = Math.max(stop.serviceStart, stop.latest);
              const overflowLeft = Math.max(0, Math.min(100, toPct(overflowStart)));
              const overflowRight = Math.max(overflowLeft, Math.min(100, finishPct));
              const overflowWidth = hasOverflow ? Math.max(0.5, overflowRight - overflowLeft) : 0;

              const slackColor =
                stop.severity === "violated"
                  ? "text-[var(--status-violated)] font-semibold"
                  : stop.severity === "tight"
                    ? "text-[var(--status-tight)]"
                    : "text-[var(--status-feasible)]";

              return (
                <div
                  key={stop.customerId}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setHoveredCustomerId(stop.customerId)}
                  onMouseLeave={() => {
                    if (hoveredCustomerId === stop.customerId) {
                      setHoveredCustomerId(null);
                    }
                  }}
                  onClick={() => setSelectedCustomerId(stop.customerId, true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedCustomerId(stop.customerId, true);
                    }
                  }}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${ROW_HEIGHT}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  title={
                    isUnbounded
                      ? `Stop #${stop.customerId}${stopNames?.[stop.customerId] ? ` (${stopNames[stop.customerId]})` : ""} (Order ${stop.order}) | Pure TSP [0, ∞] | Arrival ${isGeo ? formatClockTime(stop.arrivalTime, startTimeSec) : stop.arrivalTime} | Finish ${isGeo ? formatClockTime(stop.finishTime, startTimeSec) : stop.finishTime}`
                      : isGeo
                        ? `Stop #${stop.customerId}${stopNames?.[stop.customerId] ? ` (${stopNames[stop.customerId]})` : ""} (Order ${stop.order}) | ${terms.earliest}–${terms.latest} [${formatClockTime(stop.earliest, startTimeSec)}, ${formatClockTime(stop.latest, startTimeSec)}] | Arrival ${formatClockTime(stop.arrivalTime, startTimeSec)} | ${terms.waiting} ${formatDurationCompact(stop.waitingTime)} | ${terms.service} ${formatDurationCompact(stop.service)} | Finish ${formatClockTime(stop.finishTime, startTimeSec)} | ${terms.slack} ${formatSignedDurationCompact(stop.slackToLatest)}`
                        : `Stop #${stop.customerId} (Order ${stop.order}) | ${terms.earliest}–${terms.latest} [${stop.earliest}, ${stop.latest}] | Arrival ${stop.arrivalTime} | ${terms.waiting} ${stop.waitingTime} | ${terms.service} ${stop.service} | Finish ${stop.finishTime} | ${terms.slack} ${formatSlack(stop)}`
                  }
                  data-selected={isSelected ? "true" : "false"}
                  data-stop-id={stop.customerId}
                  className={`flex cursor-pointer items-center border-b border-[var(--border-subtle)]/40 px-2.5 text-xs transition-colors ${
                    isSelected
                      ? "bg-[var(--info-soft-bg)] ring-1 ring-inset ring-[var(--selected-border)]/60"
                      : isHovered
                        ? "bg-[var(--bg-hover)]"
                        : virtualRow.index % 2 === 0
                          ? "bg-[var(--bg-surface)]"
                          : "bg-[var(--bg-app)]/50"
                  }`}
                >
                  {/* Stop #id + order badge */}
                  <div className="flex w-[92px] shrink-0 items-center justify-between gap-1.5 pr-1">
                    <span className="truncate font-medium tabular-nums text-[var(--text-primary)]">
                      #{stop.customerId}
                    </span>
                    <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 text-right text-xs tabular-nums text-[var(--text-muted)]">
                      {stop.order}
                    </span>
                  </div>

                  {/* Timeline track */}
                  <div className="relative mx-2 h-full flex-1 overflow-hidden">
                    {/* Vertical gridlines */}
                    {axisTicks.slice(1, -1).map((tick, idx) => (
                      <div
                        key={idx}
                        style={{ left: `${tick.pct}%` }}
                        className="pointer-events-none absolute inset-y-0 w-px bg-[var(--border-subtle)]/35"
                      />
                    ))}

                    {/* [e, l] rail + vertical end-caps */}
                    {railRight > 0 && railLeft < 100 && (
                      <div
                        style={{ left: `${railLeft}%`, width: `${railWidth}%` }}
                        className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[var(--gantt-rail)]"
                      >
                        <span className="absolute -top-[4px] left-0 h-[11px] w-[1.5px] bg-[var(--gantt-rail)]" />
                        <span className="absolute -top-[4px] right-0 h-[11px] w-[1.5px] bg-[var(--gantt-rail)]" />
                      </div>
                    )}

                    {/* Waiting hatch bar */}
                    {stop.waitingTime > 0 && waitWidth > 0 && (
                      <div
                        style={{ left: `${waitLeft}%`, width: `${waitWidth}%` }}
                        className="waiting-hatch absolute top-1/2 h-[10px] -translate-y-1/2 rounded-sm border border-[var(--gantt-wait)]/70"
                      />
                    )}

                    {/* Solid blue service bar */}
                    {svcWidth > 0 && svcLeft < 100 && svcRight > 0 && (
                      <div
                        style={{ left: `${svcLeft}%`, width: `${svcWidth}%` }}
                        className="absolute top-1/2 h-[10px] -translate-y-1/2 rounded-sm bg-[var(--gantt-service)]"
                      />
                    )}

                    {/* Crimson overflow bar if finish > l */}
                    {hasOverflow && overflowWidth > 0 && (
                      <div
                        style={{ left: `${overflowLeft}%`, width: `${overflowWidth}%` }}
                        className="absolute top-1/2 h-[10px] -translate-y-1/2 rounded-sm bg-[var(--gantt-overflow)]"
                      />
                    )}

                    {/* Arrival diamond tick */}
                    {arrivalPct >= 0 && arrivalPct <= 100 && (
                      <div
                        style={{ left: `${arrivalPct}%` }}
                        className="pointer-events-none absolute top-1/2 h-[6px] w-[6px] -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[var(--bg-workbench)] bg-[var(--text-primary)]"
                      />
                    )}
                  </div>

                  {/* Slack / Time buffer annotation */}
                  <div
                    className={`inline-flex w-[82px] shrink-0 items-center justify-end gap-1 text-right text-xs tabular-nums ${slackColor}`}
                  >
                    <span aria-hidden="true">{getSeverityIcon(stop.severity)}</span>
                    <span>
                      {isUnbounded
                        ? "∞"
                        : isGeo
                          ? formatSignedDurationCompact(stop.slackToLatest)
                          : formatSlack(stop)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <PrintDispatchSheet open={printOpen} onClose={() => setPrintOpen(false)} />
    </div>
  );
}
