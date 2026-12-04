"use client";

import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Info, Lock, Search, Trash2, X } from "lucide-react";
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

export function StopsTable() {
  const instance = useWorkbenchStore((s) => s.instance);
  const status = useWorkbenchStore((s) => s.status);
  const ignoreTimeWindows = useWorkbenchStore((s) => s.config.ignoreTimeWindows);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const stopsFilter = useWorkbenchStore((s) => s.stopsFilter);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const hoveredCustomerId = useWorkbenchStore((s) => s.hoveredCustomerId);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);

  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const setStopsFilter = useWorkbenchStore((s) => s.setStopsFilter);
  const updateCustomerWindow = useWorkbenchStore((s) => s.updateCustomerWindow);
  const deleteCustomer = useWorkbenchStore((s) => s.deleteCustomer);
  const setHoveredCustomerId = useWorkbenchStore((s) => s.setHoveredCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);

  const [jumpQuery, setJumpQuery] = useState("");
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const terms = useMemo(() => getTerminology(uiMode), [uiMode]);
  const isLocked = status === "running" || status === "queued";
  const isGeo = instance?.coordinateSource === "geo";
  const startTimeSec = instance?.geoMeta?.startTimeSec ?? 28800;
  const stopNames = instance?.geoMeta?.stopNames;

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
    const trimmed = jumpQuery.trim().toLowerCase();
    return instance.customers.filter((c) => {
      if (stopsFilter !== "all") {
        const g = ganttByCustomer.get(c.id);
        if (!g || g.severity !== stopsFilter) return false;
      }
      if (trimmed.length > 0) {
        const name = stopNames?.[c.id]?.toLowerCase() ?? "";
        if (!String(c.id).includes(trimmed) && !name.includes(trimmed)) {
          return false;
        }
      }
      return true;
    });
  }, [instance, jumpQuery, stopsFilter, ganttByCustomer, stopNames]);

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
    { id: "all", label: "All", count: filterCounts.all },
    { id: "tight", label: "Tight", count: filterCounts.tight },
    { id: "violated", label: "Violated", count: filterCounts.violated },
  ];

  return (
    <div className="flex h-full flex-col bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]">
      <div className="space-y-2 border-b border-[var(--border-subtle)] p-2.5">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            data-shortcut-search="true"
            value={jumpQuery}
            onChange={(e) => setJumpQuery(e.target.value)}
            onKeyDown={handleJumpKeyDown}
            placeholder="Jump to Stop # (/)"
            aria-label="Jump to Stop #"
            className="font-mono-tabular w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-app)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-brand)] focus:outline-none"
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

        {/* Quick Filter Chips */}
        <div
          className="grid grid-cols-3 gap-0.5 rounded-lg bg-[var(--bg-subtle)] p-0.5"
          role="group"
          aria-label="Filter stops by status"
        >
          {filterChips.map((chip) => {
            const active = stopsFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStopsFilter(chip.id)}
                className={`flex cursor-pointer items-center justify-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                    : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{chip.label}</span>
                <span className="font-mono-tabular text-[var(--text-secondary-on-subtle)]">({chip.count})</span>
              </button>
            );
          })}
        </div>

        {isLocked && (
          <div className="flex items-center gap-1.5 rounded-md bg-[var(--warning-soft-bg)] px-2 py-1 text-xs text-[var(--warning-soft-text)]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>Editing paused while solving</span>
          </div>
        )}

        {ignoreTimeWindows && (
          <div className="flex items-center gap-1.5 rounded-md bg-[var(--accent-soft-bg)] px-2 py-1 text-xs text-[var(--accent-soft-text)]">
            <Info className="h-3.5 w-3.5 shrink-0" />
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
            <span title={uiMode === "advanced" ? "Slack" : "Time buffer"} className="text-right">
              {uiMode === "advanced" ? "Slack" : "Buffer"}
            </span>
            <span />
          </div>

          {/* Depot Row */}
          <div
            onMouseEnter={() => setHoveredCustomerId(0)}
            onMouseLeave={() => setHoveredCustomerId(null)}
            onClick={() => setSelectedCustomerId(0, true)}
            className={`grid cursor-pointer grid-cols-[32px_62px_62px_42px_minmax(74px,1fr)_24px] items-center gap-1 border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-[13px] transition-colors ${
              selectedCustomerId === 0
                ? "bg-[var(--accent-soft-bg)]"
                : hoveredCustomerId === 0
                  ? "bg-[var(--bg-subtle)]"
                  : "hover:bg-[var(--bg-subtle)]"
            }`}
          >
            <span className="font-mono-tabular inline-flex h-5 w-6 items-center justify-center rounded bg-[var(--geo-depot-fill)] text-xs font-semibold text-[var(--geo-depot-text)]">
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

                const stopName = stopNames?.[customer.id];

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
                    title={validationError ?? (stopName ? `#${customer.id} · ${stopName}` : undefined)}
                    className={`group grid cursor-pointer grid-cols-[32px_62px_62px_42px_minmax(74px,1fr)_24px] items-center gap-1 border-b border-[var(--border-subtle)] px-2.5 text-[13px] transition-colors ${
                      isSelected
                        ? "bg-[var(--accent-soft-bg)]"
                        : isHovered
                          ? "bg-[var(--bg-subtle)]"
                          : "hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <span
                      title={stopName ? `#${customer.id} · ${stopName}` : `#${customer.id}`}
                      className="font-mono-tabular text-[13px] font-medium text-[var(--text-secondary)]"
                    >
                      {customer.id}
                    </span>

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
