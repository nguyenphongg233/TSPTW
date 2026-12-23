"use client";

import React, { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { deriveGanttStops } from "@/lib/gantt-schedule";
import { formatObjective, getObjectiveUnit } from "@/lib/chart-format";
import {
  formatClockTime,
  formatDurationCompact,
  formatSignedDurationCompact,
} from "@/lib/geo-time";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import { selectActiveSnapshot, useWorkbenchStore } from "@/store/workbench-store";

export interface PrintDispatchSheetProps {
  open: boolean;
  onClose: () => void;
}

export function PrintDispatchSheet({ open, onClose }: PrintDispatchSheetProps) {
  const instance = useWorkbenchStore((s) => s.instance);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const activeRunConfig = useWorkbenchStore((s) => s.activeRunConfig);
  const config = useWorkbenchStore((s) => s.config);
  const language = usePreferencesStore((s) => s.prefs.language);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const stops = useMemo(() => {
    if (!open || !instance || !activeSnapshot) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [open, instance, activeSnapshot]);

  if (!open || !instance || !activeSnapshot || typeof document === "undefined") return null;

  const isGeo = instance.coordinateSource === "geo";
  const startTimeSec = instance.geoMeta?.startTimeSec ?? 28800;
  const stopNames = instance.geoMeta?.stopNames ?? {};
  const unit = getObjectiveUnit(instance.coordinateSource);
  const solver = (activeRunConfig ?? config).solver;

  const formatTime = (val: number) =>
    isGeo ? formatClockTime(val, startTimeSec) : String(Math.round(val));
  const formatDur = (val: number) =>
    isGeo ? formatDurationCompact(val) : String(Math.round(val));
  const formatSlack = (val: number) =>
    isGeo
      ? formatSignedDurationCompact(val)
      : val > 0
        ? `+${Math.round(val)}`
        : String(Math.round(val));

  return createPortal(
    <div
      id="tsptw-dispatch-print-root"
      role="dialog"
      aria-modal="true"
      aria-label="Printable dispatch manifest"
      className="print-dispatch-sheet-root fixed inset-0 z-50 flex flex-col bg-black/45 p-4 backdrop-blur-[2px] print:static print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        className="mx-auto flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-white text-[#181818] shadow-[var(--shadow-float)] print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EAEAEA] bg-[#FAFAFA] px-5 py-3 print:hidden">
          <div>
            <h2 className="text-sm font-semibold text-[#181818]">
              {getUiLabel(language, "printDispatchTitle")}
            </h2>
            <p className="text-xs text-[#5C5C5C]">
              Ready for print or Save as PDF — includes time windows, ETAs, and signature boxes
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C8102E] px-3.5 text-xs font-semibold text-white hover:bg-[#A20D25]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{getUiLabel(language, "printSavePdf")}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dispatch sheet"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#EAEAEA] bg-white text-[#5C5C5C] hover:bg-[#F7F7F7]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-8 print:overflow-visible print:p-0">
          <div className="flex items-start justify-between border-b-2 border-[#181818] pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#C8102E]">
                TSPTW Studio · Dispatch Manifest
              </p>
              <h1 className="mt-1 text-xl font-bold text-[#181818]">{instance.label}</h1>
              <p className="mt-1 text-xs text-[#5C5C5C]">
                Depot: {stopNames[0] ?? "Depot #0"} · Start: {formatTime(0)} · Solver: {solver}
              </p>
            </div>
            <div className="text-right text-xs">
              <div className="font-semibold text-[#181818]">
                {activeSnapshot.feasible ? "FEASIBLE" : "VIOLATED"}
              </div>
              <div className="tabular-nums mt-0.5 text-[#5C5C5C]">
                Travel: {formatObjective(activeSnapshot.travelCost, unit)}
              </div>
              <div className="tabular-nums text-[#5C5C5C]">
                Stops: {stops.length} · Waiting: {formatDur(activeSnapshot.waitingTime ?? 0)}
              </div>
            </div>
          </div>

          <table className="mt-5 w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#181818] bg-[#F7F7F7] text-[#181818]">
                <th className="px-2 py-2 font-semibold">#</th>
                <th className="px-2 py-2 font-semibold">Stop</th>
                <th className="px-2 py-2 font-semibold">Time Window</th>
                <th className="px-2 py-2 font-semibold">ETA</th>
                <th className="px-2 py-2 font-semibold">Wait</th>
                <th className="px-2 py-2 font-semibold">Service</th>
                <th className="px-2 py-2 font-semibold">Slack</th>
                <th className="w-28 px-2 py-2 font-semibold">Signature</th>
              </tr>
            </thead>
            <tbody>
              {stops.map((stop) => (
                <tr
                  key={`${stop.order}-${stop.customerId}`}
                  className="border-b border-[#EAEAEA]"
                >
                  <td className="tabular-nums px-2 py-2 font-semibold">{stop.order}</td>
                  <td className="px-2 py-2">
                    <div className="font-medium text-[#181818]">
                      {stopNames[stop.customerId] ?? `Stop #${stop.customerId}`}
                    </div>
                  </td>
                  <td className="tabular-nums px-2 py-2 font-mono text-[#5C5C5C]">
                    {formatTime(stop.earliest)} –{" "}
                    {stop.latest >= 9_000_000 ? "∞" : formatTime(stop.latest)}
                  </td>
                  <td className="tabular-nums px-2 py-2 font-mono font-medium">
                    {formatTime(stop.arrivalTime)}
                  </td>
                  <td className="tabular-nums px-2 py-2 font-mono text-[#5C5C5C]">
                    {stop.waitingTime > 0 ? formatDur(stop.waitingTime) : "—"}
                  </td>
                  <td className="tabular-nums px-2 py-2 font-mono text-[#5C5C5C]">
                    {formatDur(stop.service)}
                  </td>
                  <td
                    className={`tabular-nums px-2 py-2 font-mono font-medium ${
                      stop.severity === "violated"
                        ? "text-[#991B1B]"
                        : stop.severity === "tight"
                          ? "text-[#92400E]"
                          : "text-[#126B3E]"
                    }`}
                  >
                    {formatSlack(stop.slackToLatest)}
                  </td>
                  <td className="px-2 py-3">
                    <div className="h-5 border-b border-dashed border-[#A3A3A3]" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-6 flex items-center justify-between border-t border-[#EAEAEA] pt-3 text-xs text-[#5C5C5C]">
            <span>Generated by TSPTW Studio</span>
            <span>Driver confirmation: ____________________________</span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
