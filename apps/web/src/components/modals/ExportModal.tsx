"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  Image as ImageIcon,
  X,
  XCircle,
} from "lucide-react";
import { deriveGanttStops } from "../../lib/gantt-schedule";
import { selectActiveSnapshot, useWorkbenchStore } from "../../store/workbench-store";

function sanitizeFilenameSegment(label: string): string {
  const cleaned = label
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : "tsptw_solution";
}

function triggerBlobDownload(filename: string, content: BlobPart, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function triggerDataUrlDownload(filename: string, dataUrl: string): void {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function ExportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const centerView = useWorkbenchStore((s) => s.centerView);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const [confirmInfeasibleOut, setConfirmInfeasibleOut] = useState(false);
  const [pngNotice, setPngNotice] = useState<string | null>(null);
  const [lastExported, setLastExported] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmInfeasibleOut(false);
    setPngNotice(null);
    setLastExported(null);
  }, [open, activeSnapshot?.seq]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const ganttStops = useMemo(() => {
    if (!open || !activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [open, activeSnapshot, instance]);

  if (!open) return null;

  const baseName = `${sanitizeFilenameSegment(instance?.label ?? "tsptw")}-seq${activeSnapshot?.seq ?? 0}`;
  const isGanttOnly = centerView === "gantt";
  const hasSnapshot = Boolean(activeSnapshot && instance);

  const handleDownloadJson = () => {
    if (!activeSnapshot || !instance) return;
    const filename = `${baseName}.json`;
    const payload = {
      exportedAt: new Date().toISOString(),
      instance: {
        label: instance.label,
        n: instance.n,
        coordinateSource: instance.coordinateSource,
        presetRef: instance.presetRef ?? null,
        bks: instance.bks ?? null,
        isAsymmetric: instance.isAsymmetric ?? false,
      },
      config,
      snapshot: {
        seq: activeSnapshot.seq,
        iter: activeSnapshot.iter,
        elapsedMs: activeSnapshot.elapsedMs,
        travelCost: activeSnapshot.travelCost,
        completionTime: activeSnapshot.completionTime,
        waitingTime: activeSnapshot.waitingTime,
        feasible: activeSnapshot.feasible,
        source: activeSnapshot.source,
        destroyOp: activeSnapshot.destroyOp,
        repairOp: activeSnapshot.repairOp,
      },
      route: activeSnapshot.route,
      finishTime: activeSnapshot.finishTime,
      schedule: ganttStops,
    };
    triggerBlobDownload(filename, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    setLastExported(filename);
  };

  const handleDownloadCsv = () => {
    if (!activeSnapshot || !instance) return;
    const filename = `${baseName}.csv`;
    const header = "visit_order,customer_id,e,l,s,arrival,wait,start,finish,slack";
    const rows = ganttStops.map((stop) =>
      [
        stop.order,
        stop.customerId,
        stop.earliest,
        stop.latest,
        stop.service,
        stop.arrivalTime,
        stop.waitingTime,
        stop.serviceStart,
        stop.finishTime,
        stop.slackToLatest,
      ].join(","),
    );
    triggerBlobDownload(filename, `${[header, ...rows].join("\n")}\n`, "text/csv;charset=utf-8");
    setLastExported(filename);
  };

  const handleDownloadOut = () => {
    if (!activeSnapshot || !instance) return;
    if (!activeSnapshot.feasible && !confirmInfeasibleOut) {
      setConfirmInfeasibleOut(true);
      return;
    }
    const filename = `${baseName}.out`;
    const content = `${activeSnapshot.route.length}\n${activeSnapshot.route.join(" ")}\n`;
    triggerBlobDownload(filename, content, "text/plain;charset=utf-8");
    setLastExported(filename);
  };

  const handleDownloadPng = () => {
    setPngNotice(null);
    if (isGanttOnly) {
      setPngNotice(
        "The Route Canvas is hidden while Gantt-only view is active. Switch to Route Canvas or Split view to capture a PNG snapshot.",
      );
      return;
    }
    const canvas = document.querySelector("canvas");
    if (!canvas) {
      setPngNotice("No visible canvas element was found on the page. Switch to Route Canvas or Split view and try again.");
      return;
    }
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const filename = `${baseName}.png`;
      triggerDataUrlDownload(filename, dataUrl);
      setLastExported(filename);
    } catch {
      setPngNotice("Unable to export canvas image due to browser canvas restrictions.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent-brand)]">
              <Download className="h-4 w-4" />
            </div>
            <div>
              <h2 id="export-modal-title" className="text-sm font-semibold tracking-tight">
                Export Solution Artifacts
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Download structured schedules, verifier-compatible routes, or visual snapshots
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {activeSnapshot && instance ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Snapshot
                  </div>
                  <div className="font-mono-tabular text-sm font-semibold">
                    Seq #{activeSnapshot.seq}
                  </div>
                </div>
                <div className="h-7 w-px bg-[var(--border-subtle)]" />
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Travel Cost
                  </div>
                  <div className="font-mono-tabular text-sm font-semibold">
                    {activeSnapshot.travelCost.toLocaleString()}
                  </div>
                </div>
                <div className="h-7 w-px bg-[var(--border-subtle)]" />
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Completion
                  </div>
                  <div className="font-mono-tabular text-sm font-semibold">
                    {activeSnapshot.completionTime.toLocaleString()}
                  </div>
                </div>
              </div>

              {activeSnapshot.feasible ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-accent)] bg-[var(--success-soft-bg)] px-2.5 py-1 text-xs font-medium text-[var(--success-soft-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Feasible</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger-soft-text)]">
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Infeasible</span>
                </span>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-4 py-3 text-xs text-[var(--warning-soft-text)]">
              No solution snapshot is available yet. Run the solver to generate a route before
              exporting JSON, CSV, or <code className="font-mono-tabular">.out</code> files.
            </div>
          )}

          {activeSnapshot && !activeSnapshot.feasible && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-soft-text)]" />
              <div>
                <p className="font-medium text-[var(--danger-soft-text)]">
                  Active snapshot violates time-window constraints
                </p>
                <p className="mt-0.5 text-[var(--text-secondary)]">
                  Exporting a standard <code className="font-mono-tabular">.out</code> route file
                  will fail strict verification in{" "}
                  <code className="font-mono-tabular">scripts/check_solution.cpp</code>.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <FileJson className="h-4 w-4 text-[var(--accent-brand)]" />
                  <h3 className="text-xs font-semibold">JSON Solution Package</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Full instance metadata, active <code className="font-mono-tabular">SolverConfig</code>,
                  snapshot KPIs, route, finish times, and derived stop schedule.
                </p>
                <p className="font-mono-tabular text-[11px] text-[var(--text-muted)] truncate">
                  {baseName}.json
                </p>
              </div>

              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadJson}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent-brand)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-brand-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download JSON</span>
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-[var(--status-feasible)]" />
                  <h3 className="text-xs font-semibold">CSV Stop Schedule</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Tabular schedule matching{" "}
                  <code className="font-mono-tabular">GET /api/v1/jobs/:id/schedule</code> with
                  arrival, wait, start, finish, and slack columns.
                </p>
                <p className="font-mono-tabular text-[11px] text-[var(--text-muted)] truncate">
                  {baseName}.csv
                </p>
              </div>

              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadCsv}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download CSV</span>
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 text-[var(--warning-soft-text)]" />
                  <h3 className="text-xs font-semibold">Standard .out Route File</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Line 1 = <code className="font-mono-tabular">N</code>, line 2 = space-separated
                  1-based customer IDs. Compatible with{" "}
                  <code className="font-mono-tabular">check_solution.cpp</code>.
                </p>
                <p className="font-mono-tabular text-[11px] text-[var(--text-muted)] truncate">
                  {baseName}.out
                </p>
              </div>

              <div className="mt-3 space-y-2">
                {activeSnapshot && !activeSnapshot.feasible && confirmInfeasibleOut && (
                  <p className="rounded border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-2.5 py-1.5 text-xs text-[var(--warning-soft-text)]">
                    Click again to confirm downloading an infeasible{" "}
                    <code className="font-mono-tabular">.out</code> route.
                  </p>
                )}
                <button
                  type="button"
                  disabled={!hasSnapshot}
                  onClick={handleDownloadOut}
                  className={`inline-flex w-full items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    activeSnapshot && !activeSnapshot.feasible
                      ? "border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)] hover:opacity-90"
                      : "border border-[var(--border-strong)] bg-[var(--bg-workbench)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {activeSnapshot && !activeSnapshot.feasible
                      ? confirmInfeasibleOut
                        ? "Confirm Infeasible .out"
                        : "Download Infeasible .out"
                      : "Download .out"}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-[var(--info-soft-text)]" />
                  <h3 className="text-xs font-semibold">Canvas Snapshot (PNG)</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Captures the currently rendered route canvas as a high-resolution PNG image.
                </p>
                <p className="font-mono-tabular text-xs text-[var(--text-muted)] truncate">
                  {baseName}.png
                </p>
                {isGanttOnly && !pngNotice && (
                  <p className="rounded border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-2 py-1 text-xs text-[var(--warning-soft-text)]">
                    Canvas is hidden in Gantt-only view. Switch to Canvas or Split view to capture.
                  </p>
                )}
                {pngNotice && (
                  <p className="rounded border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-2 py-1 text-xs text-[var(--warning-soft-text)]">
                    {pngNotice}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={handleDownloadPng}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Capture PNG</span>
              </button>
            </div>
          </div>
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--border-subtle)] px-5 py-3 text-xs text-[var(--text-muted)]">
          <span className="font-mono-tabular">
            {lastExported ? `Saved ${lastExported}` : "Ready to export"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
