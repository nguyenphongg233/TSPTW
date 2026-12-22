"use client";

import React, { useMemo } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import { analyzeBottlenecks } from "@/lib/what-if-route";
import type { GanttStop } from "@/lib/gantt-schedule";
import { formatDurationCompact, formatSignedDurationCompact } from "@/lib/geo-time";
import { useWorkbenchStore } from "@/store/workbench-store";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";

export interface BottleneckAdvisorCardProps {
  stops: GanttStop[];
  compact?: boolean;
}

export function BottleneckAdvisorCard({ stops, compact = false }: BottleneckAdvisorCardProps) {
  const instance = useWorkbenchStore((s) => s.instance);
  const setSelectedCustomerId = useWorkbenchStore((s) => s.setSelectedCustomerId);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const language = usePreferencesStore((s) => s.prefs.language);

  const isGeo = instance?.coordinateSource === "geo";
  const stopNames = instance?.geoMeta?.stopNames ?? {};

  const { topWaiting, topTight } = useMemo(() => analyzeBottlenecks(stops, 3), [stops]);

  if (topWaiting.length === 0 && topTight.length === 0) {
    return null;
  }

  const jumpToStop = (customerId: number) => {
    setSelectedCustomerId(customerId, true);
    setWorkspaceTab("map");
    setLeftTab("stops");
  };

  const fmtWait = (val: number) =>
    isGeo ? formatDurationCompact(val) : String(Math.round(val));
  const fmtSlack = (val: number) =>
    isGeo
      ? formatSignedDurationCompact(val)
      : val > 0
        ? `+${Math.round(val)}`
        : String(Math.round(val));

  if (compact) {
    return (
      <div
        data-testid="bottleneck-advisor-strip"
        className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
      >
        <span className="font-semibold text-[var(--text-primary)]">
          {getUiLabel(language, "bottlenecks")}:
        </span>
        {topTight.map((stop) => (
          <button
            key={`tight-${stop.customerId}`}
            type="button"
            onClick={() => jumpToStop(stop.customerId)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-medium transition-opacity hover:opacity-85 ${
              stop.severity === "violated"
                ? "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                : "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
            }`}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span>#{stop.customerId}</span>
            <span className="font-mono-tabular">({fmtSlack(stop.slackToLatest)})</span>
          </button>
        ))}
        {topWaiting.map((stop) => (
          <button
            key={`wait-${stop.customerId}`}
            type="button"
            onClick={() => jumpToStop(stop.customerId)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--info-soft-bg)] px-2 py-0.5 font-medium text-[var(--info-soft-text)] transition-opacity hover:opacity-85"
          >
            <Clock className="h-3 w-3 shrink-0" />
            <span>#{stop.customerId}</span>
            <span className="font-mono-tabular">wait {fmtWait(stop.waitingTime)}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <section
      data-testid="bottleneck-advisor-card"
      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)]"
    >
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {getUiLabel(language, "bottlenecks")}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Click any stop to locate it on the route map and adjust its time window
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning-soft-text)]" />
            <span>Tightest / Violated Windows</span>
          </div>
          {topTight.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No tight or violated stops.</p>
          ) : (
            <ul className="space-y-1.5">
              {topTight.map((stop) => (
                <li key={stop.customerId}>
                  <button
                    type="button"
                    onClick={() => jumpToStop(stop.customerId)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-md bg-[var(--bg-surface)] px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-app)]"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {stopNames[stop.customerId] ?? `Stop #${stop.customerId}`}
                    </span>
                    <span
                      className={`font-mono-tabular shrink-0 rounded-full px-2 py-0.5 font-semibold ${
                        stop.severity === "violated"
                          ? "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                          : "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]"
                      }`}
                    >
                      {fmtSlack(stop.slackToLatest)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Clock className="h-3.5 w-3.5 text-[var(--info-soft-text)]" />
            <span>Longest Waiting Stops</span>
          </div>
          {topWaiting.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">Zero waiting time across route.</p>
          ) : (
            <ul className="space-y-1.5">
              {topWaiting.map((stop) => (
                <li key={stop.customerId}>
                  <button
                    type="button"
                    onClick={() => jumpToStop(stop.customerId)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-md bg-[var(--bg-surface)] px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-app)]"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {stopNames[stop.customerId] ?? `Stop #${stop.customerId}`}
                    </span>
                    <span className="font-mono-tabular shrink-0 rounded-full bg-[var(--info-soft-bg)] px-2 py-0.5 font-semibold text-[var(--info-soft-text)]">
                      {fmtWait(stop.waitingTime)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
