"use client";

import React, { useMemo } from "react";
import { CalendarClock, MapPin, X } from "lucide-react";
import { formatClockTime, formatDurationCompact, formatSignedDurationCompact } from "@/lib/geo-time";
import { deriveGanttStops } from "@/lib/gantt-schedule";
import { StatusChip, type StatusChipVariant } from "@/components/ui/StatusChip";
import { MAP_FLOATING_PANEL_CLASS } from "./workspace/floating-styles";
import { selectActiveSnapshot, useWorkbenchStore } from "@/store/workbench-store";

function formatMetricValue(val: number, isGeo: boolean, startTimeSec: number): string {
  return isGeo ? formatClockTime(val, startTimeSec) : Number(val.toFixed(1)).toString();
}

function formatDurationValue(val: number, isGeo: boolean): string {
  return isGeo ? formatDurationCompact(val) : Number(val.toFixed(1)).toString();
}

function formatSlackValue(val: number, isGeo: boolean): string {
  if (isGeo) return formatSignedDurationCompact(val);
  const rounded = Number(val.toFixed(1));
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

/**
 * Contextual floating stop inspector mounted at top-right of the map/canvas when a stop is selected.
 * Surfaces exact stop coordinates, time window, schedule arrival/waiting/slack metrics, and a
 * one-click transition to the Schedule view keeping selection synchronized.
 */
export function StopInspectorCard() {
  const instance = useWorkbenchStore((s) => s.instance);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const selectedCustomerId = useWorkbenchStore((s) => s.selectedCustomerId);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);

  const legInfo = useMemo(() => {
    if (!instance || !activeSnapshot || selectedCustomerId === null || selectedCustomerId === 0) {
      return null;
    }
    const stops = deriveGanttStops(activeSnapshot, instance.customers);
    const idx = stops.findIndex((s) => s.customerId === selectedCustomerId);
    if (idx < 0) return null;
    const curr = stops[idx]!;
    const prev = idx > 0 ? stops[idx - 1]! : null;
    const next = idx < stops.length - 1 ? stops[idx + 1]! : null;
    const incomingElapsed = prev ? Math.max(0, curr.arrivalTime - prev.finishTime) : Math.max(0, curr.arrivalTime);
    const outgoingElapsed = next ? Math.max(0, next.arrivalTime - curr.finishTime) : null;
    return { curr, prev, next, incomingElapsed, outgoingElapsed };
  }, [instance, activeSnapshot, selectedCustomerId]);

  const stopMetric = legInfo?.curr ?? null;

  if (!instance || selectedCustomerId === null) {
    return null;
  }

  const isDepot = selectedCustomerId === 0;
  const isGeo = instance.coordinateSource === "geo";
  const startTimeSec = instance.geoMeta?.startTimeSec ?? 28800;
  const stopName = instance.geoMeta?.stopNames?.[selectedCustomerId];
  const coord = instance.coords.find((c) => c.id === selectedCustomerId);
  const customer = instance.customers.find((c) => c.id === selectedCustomerId);

  let chipVariant: StatusChipVariant = "neutral";
  let chipLabel = "Not solved";
  if (isDepot) {
    chipVariant = "info";
    chipLabel = "Depot";
  } else if (activeSnapshot) {
    if (!stopMetric) {
      chipVariant = "neutral";
      chipLabel = "Unvisited";
    } else if (stopMetric.severity === "violated") {
      chipVariant = "violated";
      chipLabel = "Violated";
    } else if (stopMetric.severity === "tight") {
      chipVariant = "tight";
      chipLabel = "Tight";
    } else {
      chipVariant = "feasible";
      chipLabel = "Feasible";
    }
  }

  return (
    <aside
      data-testid="stop-inspector-card"
      aria-label={isDepot ? "Depot inspector" : `Stop ${selectedCustomerId} inspector`}
      className={`pointer-events-auto absolute right-3 top-3 z-20 w-[296px] max-w-[calc(100%-24px)] p-3 text-[var(--text-primary)] ${MAP_FLOATING_PANEL_CLASS}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {isDepot ? (
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-[#1B1717] text-[11px] font-bold text-white">
                D
              </span>
            ) : (
              <span className="tabular-nums inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--info-soft-bg)] px-1.5 text-[11px] font-semibold text-[var(--info-soft-text)]">
                #{selectedCustomerId}
              </span>
            )}
            <span className="truncate text-[13px] font-semibold leading-tight text-[var(--text-primary)]">
              {isDepot ? "Depot #0" : stopName ? stopName : `Stop #${selectedCustomerId}`}
            </span>
          </div>

          {coord && (
            <div className="mt-1 flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
              <MapPin strokeWidth={1.5} className="h-3 w-3 shrink-0" />
              <span className="tabular-nums truncate font-mono">
                {isGeo
                  ? `${coord.y.toFixed(5)}, ${coord.x.toFixed(5)}`
                  : `(${coord.x.toFixed(1)}, ${coord.y.toFixed(1)})`}
              </span>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <StatusChip variant={chipVariant} label={chipLabel} showIcon={!isDepot && Boolean(activeSnapshot)} />
          <button
            type="button"
            onClick={() => setSelectedCustomerId(null)}
            aria-label="Close stop inspector"
            data-testid="stop-inspector-close"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X strokeWidth={1.75} className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!isDepot && customer && (
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-2.5 py-2 text-[12px]">
          <div className="flex flex-col">
            <span className="text-[11px] text-[var(--text-secondary)]">Time window</span>
            <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
              {formatMetricValue(customer.e, isGeo, startTimeSec)} –{" "}
              {customer.l >= 9_000_000 ? "∞" : formatMetricValue(customer.l, isGeo, startTimeSec)}
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] text-[var(--text-secondary)]">Service</span>
            <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
              {formatDurationValue(customer.s, isGeo)}
            </span>
          </div>

          {activeSnapshot && stopMetric && (
            <>
              <div className="flex flex-col">
                <span className="text-[11px] text-[var(--text-secondary)]">Arrival / Start</span>
                <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
                  {formatMetricValue(stopMetric.arrivalTime, isGeo, startTimeSec)} /{" "}
                  {formatMetricValue(stopMetric.serviceStart, isGeo, startTimeSec)}
                </span>
              </div>

              <div className="flex flex-col">
                <span className="text-[11px] text-[var(--text-secondary)]">Route order</span>
                <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
                  #{stopMetric.order} of {instance.customers.length}
                </span>
              </div>

              <div className="flex flex-col">
                <span className="text-[11px] text-[var(--text-secondary)]">Waiting</span>
                <span
                  className={`tabular-nums font-mono font-medium ${
                    stopMetric.waitingTime > 0
                      ? "text-[var(--warning-soft-text)]"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {formatDurationValue(stopMetric.waitingTime, isGeo)}
                </span>
              </div>

              <div className="flex flex-col">
                <span className="text-[11px] text-[var(--text-secondary)]">Slack</span>
                <span
                  className={`tabular-nums font-mono font-medium ${
                    stopMetric.slackToLatest < 0
                      ? "text-[var(--danger-soft-text)]"
                      : stopMetric.severity === "tight"
                        ? "text-[var(--warning-soft-text)]"
                        : "text-[var(--success-soft-text)]"
                  }`}
                >
                  {formatSlackValue(stopMetric.slackToLatest, isGeo)}
                </span>
              </div>
            </>
          )}

          {activeSnapshot && !stopMetric && (
            <div className="col-span-2 pt-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              Unvisited in current solution
            </div>
          )}
        </div>
      )}

      {!isDepot && activeSnapshot && legInfo && (
        <div className="mt-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs">
          <div className="mb-1.5 font-semibold text-[var(--text-primary)]">Leg Inspector</div>
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCustomerId(legInfo.prev ? legInfo.prev.customerId : 0, true)}
              className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              {legInfo.prev ? `← #${legInfo.prev.customerId}` : "← Depot"}
            </button>
            <span className="font-mono-tabular text-[var(--text-secondary)]">
              {formatDurationValue(legInfo.incomingElapsed, isGeo)}
            </span>
            <span className="font-semibold text-[var(--text-primary)]">#{legInfo.curr.customerId}</span>
            {legInfo.next && (
              <>
                <span className="font-mono-tabular text-[var(--text-secondary)]">
                  {formatDurationValue(legInfo.outgoingElapsed ?? 0, isGeo)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCustomerId(legInfo.next!.customerId, true)}
                  className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  #{legInfo.next.customerId} →
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {!isDepot && activeSnapshot && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            data-testid="inspect-in-schedule-btn"
            onClick={() => setWorkspaceTab("schedule")}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
          >
            <CalendarClock strokeWidth={1.6} className="h-3.5 w-3.5 text-[var(--info-soft-text)]" />
            <span>Inspect in Schedule</span>
          </button>
        </div>
      )}
    </aside>
  );
}
