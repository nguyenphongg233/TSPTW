"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AlignJustify, ChevronDown, FileSpreadsheet, Info, Lock, Redo2, Rows3, Search, SlidersHorizontal, Trash2, Undo2, X } from "lucide-react";
import { StatusChip } from "@/components/ui/StatusChip";
import { Tooltip } from "@/components/ui/Tooltip";
import { NO_TIME_WINDOW_INF, type CustomerWindow } from "@tsptw/shared";
import { deriveGanttStops, type GanttStop } from "../../lib/gantt-schedule";
import {
  formatClockTime,
  formatDurationCompact,
  formatSignedDurationCompact,
  parseClockTime,
} from "../../lib/geo-time";
import { getTerminology } from "../../lib/ui-labels";
import { getUiLabel, usePreferencesStore } from "../../store/preferences-store";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
  type StopsFilterMode,
} from "../../store/workbench-store";

type EditableField = "e" | "l" | "s";

interface EditingCell {
  customerId: number;
  field: EditableField;
}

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
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  return "0";
}

function parseServiceDraft(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.endsWith("m")) {
    const mins = Number(trimmed.slice(0, -1).trim());
    return Number.isFinite(mins) && mins >= 0 ? Math.round(mins * 60) : null;
  }
  if (trimmed.endsWith("s")) {
    const secs = Number(trimmed.slice(0, -1).trim());
    return Number.isFinite(secs) && secs >= 0 ? Math.round(secs) : null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : null;
}

function getSeverityIcon(severity: GanttStop["severity"]): string {
  if (severity === "violated") return "✕";
  if (severity === "tight") return "▲";
  return "";
}

export interface StopsTableProps {
  externalSearchQuery?: string;
  onOpenCsvImport?: () => void;
}

export function StopsTable({
  externalSearchQuery = "",
  onOpenCsvImport,
}: StopsTableProps = {}) {
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const ignoreTimeWindows = useWorkbenchStore((s) => s.config.ignoreTimeWindows);
  const stopsFilter = useWorkbenchStore((s) => s.stopsFilter);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const hoveredCustomerId = useWorkbenchStore((s) => s.hoveredCustomerId);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);

  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const setStopsFilter = useWorkbenchStore((s) => s.setStopsFilter);
  const updateCustomerWindow = useWorkbenchStore((s) => s.updateCustomerWindow);
  const deleteCustomer = useWorkbenchStore((s) => s.deleteCustomer);
  const bulkShiftWindows = useWorkbenchStore((s) => s.bulkShiftWindows);
  const bulkWidenWindows = useWorkbenchStore((s) => s.bulkWidenWindows);
  const bulkSetServiceTime = useWorkbenchStore((s) => s.bulkSetServiceTime);
  const bulkDeleteCustomers = useWorkbenchStore((s) => s.bulkDeleteCustomers);
  const setHoveredCustomerId = useWorkbenchStore((s) => s.setHoveredCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const canUndo = useWorkbenchStore((s) => s.instanceHistoryPast.length > 0);
  const canRedo = useWorkbenchStore((s) => s.instanceHistoryFuture.length > 0);
  const undoInstance = useWorkbenchStore((s) => s.undoInstance);
  const redoInstance = useWorkbenchStore((s) => s.redoInstance);
  const language = usePreferencesStore((s) => s.prefs.language);

  const [jumpQuery, setJumpQuery] = useState("");
  const [density, setDensity] = useState<"compact" | "comfortable">("compact");
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    setSelectedIds([]);
  }, [instance?.label]);

  useEffect(() => {
    if (!instance) {
      setSelectedIds([]);
      return;
    }
    const validIds = new Set(instance.customers.map((c) => c.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [instance?.n, instance?.customers]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const terms = useMemo(() => getTerminology(), []);
  const isLocked = status === "running" || status === "queued";
  const isGeo = instance?.coordinateSource === "geo";
  const startTimeSec = instance?.geoMeta?.startTimeSec ?? 28800;
  const stopNames = instance?.geoMeta?.stopNames;
  const hasNamedStops = Boolean(isGeo && stopNames && Object.keys(stopNames).length > 0);

  const ganttByCustomer = useMemo(() => {
    const map = new Map<number, GanttStop>();
    if (!activeSnapshot || !instance) return map;
    const stops = deriveGanttStops(activeSnapshot, instance.customers);
    for (const stop of stops) {
      map.set(stop.customerId, stop);
    }
    return map;
  }, [activeSnapshot, instance]);

  const filterCounts = useMemo(() => {
    if (!instance) return { all: 0, tight: 0, violated: 0 };
    let tight = 0;
    let violated = 0;
    for (const c of instance.customers) {
      const g = ganttByCustomer.get(c.id);
      if (g?.severity === "tight") tight += 1;
      else if (g?.severity === "violated") violated += 1;
    }
    return { all: instance.customers.length, tight, violated };
  }, [instance, ganttByCustomer]);

  const filteredCustomers = useMemo(() => {
    if (!instance) return [];
    const combinedQuery = (jumpQuery.trim() || externalSearchQuery.trim()).toLowerCase();
    return instance.customers.filter((c) => {
      if (stopsFilter !== "all") {
        const g = ganttByCustomer.get(c.id);
        if (!g || g.severity !== stopsFilter) return false;
      }
      if (combinedQuery.length > 0) {
        const name = stopNames?.[c.id]?.toLowerCase() ?? "";
        if (!String(c.id).includes(combinedQuery) && !name.includes(combinedQuery)) {
          return false;
        }
      }
      return true;
    });
  }, [instance, jumpQuery, externalSearchQuery, stopsFilter, ganttByCustomer, stopNames]);

  const rowVirtualizer = useVirtualizer({
    count: filteredCustomers.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => (hasNamedStops && density === "comfortable" ? 52 : 36),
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

  const beginEdit = (customer: CustomerWindow, field: EditableField) => {
    if (isLocked) return;
    const currentVal = customer[field];
    setEditingCell({ customerId: customer.id, field });
    if (!Number.isFinite(currentVal)) {
      setEditDraft("");
      return;
    }
    if (isGeo) {
      setEditDraft(
        field === "s"
          ? formatDurationCompact(currentVal)
          : formatClockTime(currentVal, startTimeSec),
      );
      return;
    }
    setEditDraft(String(currentVal));
  };

  const commitEdit = () => {
    if (!editingCell || isLocked) {
      setEditingCell(null);
      return;
    }
    const { customerId, field } = editingCell;
    const trimmed = editDraft.trim();
    if (trimmed === "") {
      updateCustomerWindow(customerId, { [field]: Number.NaN });
    } else if (isGeo) {
      const parsed =
        field === "s"
          ? parseServiceDraft(trimmed)
          : parseClockTime(trimmed, startTimeSec);
      if (parsed !== null && Number.isFinite(parsed)) {
        updateCustomerWindow(customerId, { [field]: Math.max(0, Math.round(parsed)) });
      }
    } else {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) {
        updateCustomerWindow(customerId, { [field]: Math.trunc(parsed) });
      }
    }
    setEditingCell(null);
  };

  const cancelEdit = () => {
    setEditingCell(null);
  };

  const handleEditKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEdit();
    }
  };

  const filterChips: ReadonlyArray<{ id: StopsFilterMode; label: string; count: number }> = [
    { id: "all", label: getUiLabel(language, "all"), count: filterCounts.all },
    { id: "tight", label: getUiLabel(language, "tight"), count: filterCounts.tight },
    { id: "violated", label: getUiLabel(language, "violated"), count: filterCounts.violated },
  ];

  return (
    <div className="flex h-full flex-col bg-transparent text-xs text-[var(--text-primary)]">
      <div className="space-y-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              data-shortcut-search="true"
              value={jumpQuery}
              onChange={(e) => setJumpQuery(e.target.value)}
              onKeyDown={handleJumpKeyDown}
              placeholder="Filter stops (/)"
              aria-label="Filter stops by ID or name"
              className="font-mono-tabular h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent-brand)] focus:outline-none"
            />
            {jumpQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setJumpQuery("")}
                aria-label="Clear stop filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Compact Filter Select */}
          <div className="relative shrink-0">
            <ChevronDown
              strokeWidth={1.5}
              className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]"
            />
            <select
              aria-label="Filter stops by status"
              value={stopsFilter}
              onChange={(e) => setStopsFilter(e.target.value as StopsFilterMode)}
              className="font-mono-tabular h-8 cursor-pointer appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-2.5 pr-7 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent-brand)] focus:outline-none"
            >
              {filterChips.map((chip) => (
                <option key={chip.id} value={chip.id}>
                  {chip.label} {chip.count}
                </option>
              ))}
            </select>
          </div>

          {hasNamedStops && (
            <Tooltip
              content={
                density === "compact"
                  ? "Switch to comfortable 2-line rows"
                  : "Switch to compact 1-line rows"
              }
              placement="bottom"
            >
              <button
                type="button"
                onClick={() =>
                  setDensity((d) => (d === "compact" ? "comfortable" : "compact"))
                }
                aria-label="Toggle stop list density"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {density === "compact" ? (
                  <Rows3 strokeWidth={1.5} className="h-3.5 w-3.5" />
                ) : (
                  <AlignJustify strokeWidth={1.5} className="h-3.5 w-3.5" />
                )}
              </button>
            </Tooltip>
          )}

          {instance && !isLocked && (
            <Tooltip content="Bulk time-window & stop actions" placement="bottom">
              <button
                type="button"
                data-testid="stops-bulk-toggle"
                aria-expanded={bulkOpen}
                onClick={() => setBulkOpen((v) => !v)}
                aria-label="Toggle bulk actions"
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors ${
                  bulkOpen || selectedIds.length > 0
                    ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <SlidersHorizontal strokeWidth={1.5} className="h-3.5 w-3.5" />
                {selectedIds.length > 0 && (
                  <span className="font-mono-tabular">{selectedIds.length}</span>
                )}
              </button>
            </Tooltip>
          )}
        </div>

        {/* Compact secondary toolbar: Undo / Redo / CSV Import */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!canUndo}
              onClick={() => undoInstance()}
              title={`${getUiLabel(language, "undo")} (Cmd/Ctrl+Z)`}
              aria-label="Undo edit"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Undo2 strokeWidth={1.75} className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={() => redoInstance()}
              title={`${getUiLabel(language, "redo")} (Cmd/Ctrl+Shift+Z)`}
              aria-label="Redo edit"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Redo2 strokeWidth={1.75} className="h-3.5 w-3.5" />
            </button>
          </div>
          {onOpenCsvImport && (
            <button
              type="button"
              onClick={onOpenCsvImport}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <FileSpreadsheet strokeWidth={1.75} className="h-3.5 w-3.5" />
              <span>{getUiLabel(language, "importCsv")}</span>
            </button>
          )}
        </div>

        {bulkOpen && instance && !isLocked && (
          <div
            data-testid="stops-bulk-drawer"
            className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                {getUiLabel(language, "bulkActions")} ({selectedIds.length > 0 ? `${selectedIds.length} selected` : "all stops"})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === filteredCustomers.length
                        ? []
                        : filteredCustomers.map((c) => c.id),
                    )
                  }
                  className="cursor-pointer font-medium text-[var(--accent-soft-text)] hover:underline"
                >
                  {selectedIds.length === filteredCustomers.length
                    ? getUiLabel(language, "clear")
                    : getUiLabel(language, "selectAll")}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  bulkShiftWindows(selectedIds.length > 0 ? selectedIds : null, isGeo ? -900 : -10)
                }
                className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
              >
                {isGeo ? "Shift −15m" : "Shift −10"}
              </button>
              <button
                type="button"
                onClick={() =>
                  bulkShiftWindows(selectedIds.length > 0 ? selectedIds : null, isGeo ? 900 : 10)
                }
                className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
              >
                {isGeo ? "Shift +15m" : "Shift +10"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const tightIds = Array.from(ganttByCustomer.values())
                    .filter((g) => g.severity === "tight" || g.severity === "violated")
                    .map((g) => g.customerId);
                  const targets =
                    selectedIds.length > 0
                      ? selectedIds
                      : tightIds.length > 0
                        ? tightIds
                        : null;
                  bulkWidenWindows(targets, isGeo ? 600 : 10);
                }}
                className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
              >
                {isGeo ? "Widen +10m" : "Widen +10"}
              </button>
              <button
                type="button"
                onClick={() =>
                  bulkSetServiceTime(selectedIds.length > 0 ? selectedIds : null, 0)
                }
                className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
              >
                Svc = 0
              </button>
              <button
                type="button"
                onClick={() =>
                  bulkSetServiceTime(selectedIds.length > 0 ? selectedIds : null, isGeo ? 300 : 5)
                }
                className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
              >
                {isGeo ? "Svc = 5m" : "Svc = 5"}
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    bulkDeleteCustomers(selectedIds);
                    setSelectedIds([]);
                  }}
                  className="cursor-pointer rounded-md bg-[var(--danger-soft-bg)] px-2 py-1 font-semibold text-[var(--danger-soft-text)] hover:opacity-90"
                >
                  Delete ({selectedIds.length})
                </button>
              )}
            </div>
          </div>
        )}

        {isLocked && (
          <div className="flex items-center gap-1.5 rounded-md bg-[var(--warning-soft-bg)] px-2 py-1 text-xs text-[var(--warning-soft-text)]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>Editing paused while solving</span>
          </div>
        )}

        {ignoreTimeWindows && (
          <div className="flex items-center gap-1.5 rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-[12px] leading-[1.4] text-[var(--text-secondary-on-subtle)]">
            <Info className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            <span>Pure TSP active (s = 0, e = 0, l = ∞)</span>
          </div>
        )}

        {instance && instance.n > 300 && (
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-tertiary)]">
            <span className="flex min-w-0 items-center gap-1 truncate">
              <Info className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="truncate">Large instance (N={instance.n}) — bulk edit via CSV</span>
            </span>
            <button
              type="button"
              onClick={() => setLeftTab("import")}
              className="shrink-0 cursor-pointer font-medium text-[var(--accent-brand)] hover:underline"
            >
              Import
            </button>
          </div>
        )}
      </div>

      {!instance ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center text-[var(--text-muted)]">
          <p className="text-xs font-medium text-[var(--text-secondary)]">No stops loaded</p>
          <p className="mt-1 text-xs leading-relaxed">
            Click on the canvas to place the Depot and stops, load a preset, or use{" "}
            <span className="font-medium text-[var(--text-primary)]">New 2D</span> /{" "}
            <span className="font-medium text-[var(--text-primary)]">New Map</span> in the top bar.
          </p>
        </div>
      ) : (
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
          {/* Sticky Header */}
          {hasNamedStops ? (
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
              <span>Stop &amp; Time Window</span>
              <span>Slack</span>
            </div>
          ) : (
            <div className="sticky top-0 z-10 grid grid-cols-[32px_62px_62px_42px_minmax(74px,1fr)_24px] items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)]">
              <span>#</span>
              <span title={terms.earliest} className="text-right">
                {terms.earliest}
              </span>
              <span title={terms.latest} className="text-right">
                {terms.latest}
              </span>
              <span title="Service time" className="text-right">
                Svc
              </span>
              <span title="Slack" className="text-right">
                Slack
              </span>
              <span />
            </div>
          )}

          {/* Depot Row */}
          <div
            onMouseEnter={() => setHoveredCustomerId(0)}
            onMouseLeave={() => setHoveredCustomerId(null)}
            onClick={() => setSelectedCustomerId(0, true)}
            className={`grid h-9 cursor-pointer grid-cols-[32px_62px_62px_42px_minmax(74px,1fr)_24px] items-center gap-1 border-b border-[var(--border-subtle)] px-2.5 text-[13px] transition-colors ${
              selectedCustomerId === 0
                ? "bg-[var(--info-soft-bg)]"
                : hoveredCustomerId === 0
                  ? "bg-[var(--bg-subtle)]"
                  : "hover:bg-[var(--bg-subtle)]"
            }`}
          >
            <span className="font-mono-tabular inline-flex h-5 w-6 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)]">
              0
            </span>
            <Tooltip content={stopNames?.[0] ?? "Depot"} placement="left">
              <span className="col-span-2 truncate font-medium text-[var(--text-primary)]">
                {stopNames?.[0] ?? "Depot"}
                {depotCoord && instance.coordinateSource === "explicit" && (
                  <span className="font-mono-tabular ml-1 text-xs font-normal text-[var(--text-muted)]">
                    ({Math.round(depotCoord.x)},{Math.round(depotCoord.y)})
                  </span>
                )}
              </span>
            </Tooltip>
            <span className="font-mono-tabular text-right text-[var(--text-muted)]">
              {isGeo ? formatClockTime(0, startTimeSec) : "t=0"}
            </span>
            <span className="font-mono-tabular text-right text-[var(--text-muted)]">—</span>
            <span />
          </div>

          {filteredCustomers.length === 0 ? (
            <div className="flex items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
              {instance.customers.length === 0
                ? "Click the canvas to add Stop #1."
                : jumpQuery.trim().length > 0
                  ? `No stop matches "${jumpQuery}".`
                  : `No ${stopsFilter} stops in this route.`}
            </div>
          ) : (
            <div
              key={`${hasNamedStops ? "named" : "num"}-${density}`}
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
                    ? "font-semibold text-[var(--danger-soft-text)]"
                    : gantt?.severity === "tight"
                      ? "font-medium text-[var(--warning-soft-text)]"
                      : gantt?.severity === "feasible"
                        ? "font-normal text-[var(--text-secondary-on-subtle)]"
                        : "font-normal text-[var(--text-muted)]";

                const renderEditableCell = (field: EditableField, label: string) => {
                  const isEditing =
                    editingCell?.customerId === customer.id && editingCell.field === field;
                  const value = customer[field];
                  const isUnboundedL = field === "l" && value >= NO_TIME_WINDOW_INF;
                  const displayValue = !Number.isFinite(value)
                    ? "—"
                    : isUnboundedL
                      ? "∞"
                      : isGeo
                        ? field === "s"
                          ? formatDurationCompact(value)
                          : formatClockTime(value, startTimeSec)
                        : String(value);
                  const cellLocked = isLocked || ignoreTimeWindows;

                  if (isEditing && !cellLocked) {
                    return (
                      <input
                        type={isGeo ? "text" : "number"}
                        autoFocus
                        value={editDraft}
                        aria-label={`Stop ${customer.id} ${label}`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onBlur={commitEdit}
                        onKeyDown={handleEditKeyDown}
                        onFocus={(e) => e.currentTarget.select()}
                        className="font-mono-tabular w-full rounded border border-[var(--accent-brand)] bg-[var(--bg-surface)] px-1 py-0.5 text-right text-[13px] text-[var(--text-primary)] focus:outline-none"
                      />
                    );
                  }

                  return (
                    <button
                      type="button"
                      disabled={cellLocked}
                      onClick={(e) => {
                        e.stopPropagation();
                        beginEdit(customer, field);
                      }}
                      title={
                        validationError ??
                        (ignoreTimeWindows
                          ? "Disable No Time Windows in Config to edit windows"
                          : isLocked
                            ? "Editing paused while solving"
                            : isGeo && field === "s"
                              ? "Click to edit service time (e.g. 5m or 120s)"
                              : isGeo
                                ? `Click to edit ${label} (HH:MM)`
                                : `Click to edit ${label}`)
                      }
                      className={`font-mono-tabular w-full truncate rounded px-1 py-0.5 text-right text-[13px] transition-colors ${
                        cellLocked
                          ? "cursor-default text-[var(--text-secondary)]"
                          : "cursor-text hover:bg-[var(--bg-subtle)]"
                      } ${
                        validationError
                          ? "text-[var(--danger-soft-text)] underline decoration-dotted"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {displayValue}
                    </button>
                  );
                };

                const stopName = stopNames?.[customer.id] ?? `Stop #${customer.id}`;
                const badgeClass =
                  gantt?.severity === "violated"
                    ? "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                    : gantt?.severity === "tight"
                      ? "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-primary)]";

                if (hasNamedStops) {
                  const showWarningChip =
                    gantt?.severity === "violated" || gantt?.severity === "tight";
                  const chipVariant = gantt?.severity === "violated" ? "violated" : "tight";
                  const chipLabel = gantt?.severity === "violated" ? "Violated" : "Tight";

                  if (density === "compact") {
                    const eLabel = !Number.isFinite(customer.e)
                      ? "—"
                      : formatClockTime(customer.e, startTimeSec);
                    const lLabel = !Number.isFinite(customer.l)
                      ? "—"
                      : customer.l >= NO_TIME_WINDOW_INF
                        ? "∞"
                        : formatClockTime(customer.l, startTimeSec);
                    const sLabel = !Number.isFinite(customer.s)
                      ? "—"
                      : formatDurationCompact(customer.s);

                    return (
                      <div
                        key={customer.id}
                        data-stop-row="true"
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
                        title={
                          validationError ??
                          `#${customer.id} · ${stopName} · ${eLabel}–${lLabel} · Svc ${sLabel}`
                        }
                        className={`group flex cursor-pointer items-center justify-between gap-2 overflow-hidden border-b border-[var(--border-subtle)] px-2.5 text-xs transition-colors ${
                          isSelected
                            ? "bg-[var(--info-soft-bg)]"
                            : isHovered
                              ? "bg-[var(--bg-subtle)]"
                              : "hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          {bulkOpen && (
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(customer.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                setSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, customer.id]
                                    : prev.filter((id) => id !== customer.id),
                                );
                              }}
                              aria-label={`Select stop ${customer.id}`}
                              className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#C8102E]"
                            />
                          )}
                          <span
                            className={`font-mono-tabular inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1 text-xs font-semibold ${badgeClass}`}
                          >
                            {customer.id}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]">
                            {stopName}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                            {eLabel}–{lLabel}
                          </span>
                          <span className="font-mono-tabular hidden text-xs text-[var(--text-muted)] sm:inline">
                            · {sLabel}
                          </span>
                          {showWarningChip && (
                            <span
                              aria-label={chipLabel}
                              className={`h-2 w-2 rounded-full ${
                                chipVariant === "violated"
                                  ? "bg-[var(--danger)]"
                                  : "bg-[#F28C28]"
                              }`}
                            />
                          )}
                          <span className={`font-mono-tabular w-11 text-right text-xs ${slackColorClass}`}>
                            {gantt
                              ? gantt.latest >= NO_TIME_WINDOW_INF
                                ? "∞"
                                : formatSignedDurationCompact(gantt.slackToLatest)
                              : "—"}
                          </span>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteCustomer(customer.id);
                            }}
                            title={`Delete stop #${customer.id}`}
                            aria-label={`Delete stop ${customer.id}`}
                            className="hidden h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-opacity hover:bg-[var(--danger-soft-bg)] hover:text-[var(--danger-soft-text)] focus:inline-flex group-hover:inline-flex disabled:cursor-not-allowed disabled:hidden"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={customer.id}
                      data-stop-row="true"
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
                      title={validationError ?? `#${customer.id} · ${stopName}`}
                      className={`group flex cursor-pointer flex-col justify-center gap-0.5 border-b border-[var(--border-subtle)] px-3 py-1 text-xs transition-colors ${
                        isSelected
                          ? "bg-[var(--info-soft-bg)]"
                          : isHovered
                            ? "bg-[var(--bg-subtle)]"
                            : "hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {bulkOpen && (
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(customer.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                setSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, customer.id]
                                    : prev.filter((id) => id !== customer.id),
                                );
                              }}
                              aria-label={`Select stop ${customer.id}`}
                              className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#C8102E]"
                            />
                          )}
                          <span
                            className={`font-mono-tabular inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1 text-xs font-semibold ${badgeClass}`}
                          >
                            {customer.id}
                          </span>
                          <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {stopName}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {showWarningChip && <StatusChip variant={chipVariant} label={chipLabel} />}
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteCustomer(customer.id);
                            }}
                            title={`Delete stop #${customer.id}`}
                            aria-label={`Delete stop ${customer.id}`}
                            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--danger-soft-bg)] hover:text-[var(--danger-soft-text)] focus:opacity-100 group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pl-7 text-xs text-[var(--text-secondary)]">
                        <div className="flex items-center gap-1">
                          <span className="w-[46px]">{renderEditableCell("e", terms.earliest)}</span>
                          <span className="text-[var(--text-muted)]">–</span>
                          <span className="w-[46px]">{renderEditableCell("l", terms.latest)}</span>
                          <span className="text-[var(--text-muted)]">·</span>
                          <span className="text-[var(--text-muted)]">Svc</span>
                          <span className="w-[38px]">{renderEditableCell("s", terms.service)}</span>
                        </div>
                        <span className={`font-mono-tabular shrink-0 text-xs ${slackColorClass}`}>
                          {gantt
                            ? gantt.latest >= NO_TIME_WINDOW_INF
                              ? "∞"
                              : formatSignedDurationCompact(gantt.slackToLatest)
                            : "—"}
                        </span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={customer.id}
                    data-stop-row="true"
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
                    title={validationError ?? (stopNames?.[customer.id] ? `#${customer.id} · ${stopName}` : undefined)}
                    className={`group grid cursor-pointer grid-cols-[32px_62px_62px_42px_minmax(74px,1fr)_24px] items-center gap-1 border-b border-[var(--border-subtle)] px-2.5 text-[13px] transition-colors ${
                      isSelected
                        ? "bg-[var(--info-soft-bg)]"
                        : isHovered
                          ? "bg-[var(--bg-subtle)]"
                          : "hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      {bulkOpen && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(customer.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, customer.id]
                                : prev.filter((id) => id !== customer.id),
                            );
                          }}
                          aria-label={`Select stop ${customer.id}`}
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#C8102E]"
                        />
                      )}
                      <span
                        title={stopNames?.[customer.id] ? `#${customer.id} · ${stopName}` : `#${customer.id}`}
                        className={`font-mono-tabular inline-flex h-5 w-6 items-center justify-center rounded-full text-xs font-semibold ${badgeClass}`}
                      >
                        {customer.id}
                      </span>
                    </div>

                    {renderEditableCell("e", terms.earliest)}
                    {renderEditableCell("l", terms.latest)}
                    {renderEditableCell("s", terms.service)}

                    <span
                      title={
                        gantt
                          ? gantt.latest >= NO_TIME_WINDOW_INF
                            ? `Finish ${isGeo ? formatClockTime(gantt.finishTime, startTimeSec) : gantt.finishTime} / ${terms.latest} ∞`
                            : isGeo
                              ? `Finish ${formatClockTime(gantt.finishTime, startTimeSec)} / ${terms.latest} ${formatClockTime(gantt.latest, startTimeSec)} (${terms.waiting} ${formatDurationCompact(gantt.waitingTime)})`
                              : `Finish ${gantt.finishTime} / ${terms.latest} ${gantt.latest} (${terms.waiting} ${gantt.waitingTime})`
                          : `Run solver to inspect ${terms.slack.toLowerCase()}`
                      }
                      className={`font-mono-tabular inline-flex items-center justify-end gap-1 truncate text-right text-[13px] ${slackColorClass}`}
                    >
                      {gantt ? (
                        <>
                          {getSeverityIcon(gantt.severity) && (
                            <span aria-hidden="true">{getSeverityIcon(gantt.severity)}</span>
                          )}
                          <span>
                            {gantt.latest >= NO_TIME_WINDOW_INF
                              ? "∞"
                              : isGeo
                                ? formatSignedDurationCompact(gantt.slackToLatest)
                                : formatSlack(gantt.slackToLatest)}
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </span>

                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCustomer(customer.id);
                      }}
                      title={`Delete stop #${customer.id}`}
                      aria-label={`Delete stop ${customer.id}`}
                      className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--danger-soft-bg)] hover:text-[var(--danger-soft-text)] focus:opacity-100 group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
