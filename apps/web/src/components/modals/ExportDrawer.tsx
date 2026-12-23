"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  Printer,
  Route,
  Share2,
  X,
} from "lucide-react";
import { CreateShareResponseSchema, ErrorResponseSchema } from "@tsptw/shared";
import { getApiBaseUrl } from "../../lib/api-client";
import { deriveGanttStops } from "../../lib/gantt-schedule";
import { formatObjective, getObjectiveUnit } from "../../lib/chart-format";
import {
  buildGeoJsonFeatureCollection,
  buildGoogleMapsDirectionsUrl,
  buildGpxXml,
} from "../../lib/route-export";
import { buildConfigApiPayload } from "../../lib/solver-params";
import { useAuthStore } from "../../store/auth-store";
import { getUiLabel, usePreferencesStore } from "../../store/preferences-store";
import { selectActiveSnapshot, useWorkbenchStore } from "../../store/workbench-store";
import { ExportReportModal } from "./ExportReportModal";

function sanitizeFilenameSegment(label: string): string {
  const normalized = label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized.length > 0 ? normalized : "tsptw-solution";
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

export function ExportDrawer({
  open,
  onClose,
  onOpenPrintSheet,
}: {
  open: boolean;
  onClose: () => void;
  onOpenPrintSheet?: () => void;
}) {
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const centerView = useWorkbenchStore((s) => s.centerView);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const geoRouteGeometry = useWorkbenchStore((s) => s.geoRouteGeometry);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);
  const activeJobId = useWorkbenchStore((s) => s.activeJobId);
  const plan = useAuthStore((s) => s.plan);
  const authenticated = useAuthStore((s) => s.authenticated);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);
  const language = usePreferencesStore((s) => s.prefs.language);

  const [confirmInfeasibleOut, setConfirmInfeasibleOut] = useState(false);
  const [pngNotice, setPngNotice] = useState<string | null>(null);
  const [lastExported, setLastExported] = useState<string | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [shareTtlHours, setShareTtlHours] = useState<number>(168);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const reportModalOpenRef = useRef(false);

  useEffect(() => {
    reportModalOpenRef.current = reportModalOpen;
  }, [reportModalOpen]);

  useEffect(() => {
    if (!open) {
      setReportModalOpen(false);
      return;
    }
    setConfirmInfeasibleOut(false);
    setPngNotice(null);
    setLastExported(null);
    setShareError(null);
    setShareCopied(false);
  }, [open, activeSnapshot?.seq]);

  useEffect(() => {
    setShareUrl(null);
    setShareError(null);
    setShareCopied(false);
  }, [activeJobId]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (reportModalOpenRef.current) return;
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  const ganttStops = useMemo(() => {
    if (!open || !activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [open, activeSnapshot, instance]);

  const isGeoInstance = instance?.coordinateSource === "geo";

  const googleMapsDirections = useMemo(() => {
    if (!open || !isGeoInstance || !activeSnapshot || !instance) {
      return { url: null, truncatedCount: 0 };
    }
    return buildGoogleMapsDirectionsUrl({ instance, snapshot: activeSnapshot });
  }, [open, isGeoInstance, activeSnapshot, instance]);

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
      config: buildConfigApiPayload(config),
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
        "The Route Canvas is hidden while Gantt-only view is active. Switch to Route Map view to capture a PNG snapshot.",
      );
      return;
    }
    const canvas = document.querySelector("canvas");
    if (!canvas) {
      setPngNotice(
        "No visible canvas element was found on the page. Switch to Route Map view and try again.",
      );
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

  const handleDownloadGeoJson = () => {
    if (!activeSnapshot || !instance) return;
    const filename = `${baseName}.geojson`;
    const collection = buildGeoJsonFeatureCollection({
      instance,
      snapshot: activeSnapshot,
      stops: ganttStops,
      geoRouteGeometry,
    });
    triggerBlobDownload(
      filename,
      JSON.stringify(collection, null, 2),
      "application/geo+json;charset=utf-8",
    );
    setLastExported(filename);
  };

  const handleDownloadGpx = () => {
    if (!activeSnapshot || !instance) return;
    const filename = `${baseName}.gpx`;
    const xml = buildGpxXml({
      instance,
      snapshot: activeSnapshot,
      stops: ganttStops,
      geoRouteGeometry,
    });
    triggerBlobDownload(filename, xml, "application/gpx+xml;charset=utf-8");
    setLastExported(filename);
  };

  const handleCreateShareLink = async () => {
    if (!activeJobId || shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    setShareCopied(false);
    try {
      const response = await fetch(
        `${getApiBaseUrl()}/api/v1/jobs/${encodeURIComponent(activeJobId)}/share`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            label: instance?.label?.slice(0, 120),
            ttlHours: shareTtlHours,
          }),
        },
      );
      if (!response.ok) {
        let message = `Unable to create driver share link (HTTP ${response.status}).`;
        try {
          const parsedErr = ErrorResponseSchema.safeParse(await response.json());
          if (parsedErr.success) message = parsedErr.data.error.message;
        } catch {
          // Keep default message
        }
        throw new Error(message);
      }
      const parsed = CreateShareResponseSchema.parse(await response.json());
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setShareUrl(`${origin}${parsed.sharePath}`);
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : "Failed to create driver share link.",
      );
    } finally {
      setShareBusy(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      setShareError("Unable to copy link automatically. Select the URL and copy manually.");
    }
  };

  const outlineButtonClass =
    "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[var(--border-strong)] disabled:hover:bg-[var(--bg-surface)] disabled:hover:text-[var(--text-primary)]";

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[2px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export solution"
        className="flex h-full w-full max-w-[420px] flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--accent)]">
              <Download className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                {getUiLabel(language, "exportSolution")}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {language === "vi"
                  ? "Tải lịch trình, tệp tuyến đường hoặc báo cáo"
                  : "Download schedules, route files, or reports"}
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close export drawer"
            className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Active Snapshot Summary Strip */}
          {activeSnapshot && instance ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3.5 py-2.5">
              <div className="flex items-center gap-4">
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Snapshot</div>
                  <div className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                    Seq #{activeSnapshot.seq}
                  </div>
                </div>
                <div className="h-6 w-px bg-[var(--border-subtle)]" />
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Travel Cost</div>
                  <div className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                    {formatObjective(
                      activeSnapshot.travelCost,
                      getObjectiveUnit(instance.coordinateSource),
                      "table",
                    )}
                  </div>
                </div>
              </div>

              {activeSnapshot.feasible ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-feasible)]">
                  <span aria-hidden="true">✓</span>
                  <span>Feasible</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-violated)]">
                  <span aria-hidden="true">✕</span>
                  <span>Infeasible</span>
                </span>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--status-tight-bg)] px-3.5 py-2.5 text-xs text-[var(--status-tight)]">
              No solution snapshot is available yet. Run the solver to generate a route before
              exporting JSON, CSV, or <code className="font-mono-tabular">.out</code> files.
            </div>
          )}

          {activeSnapshot && !activeSnapshot.feasible && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--status-violated-bg)] px-3.5 py-2.5 text-xs text-[var(--status-violated)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">Active snapshot violates time-window constraints</p>
                <p className="mt-0.5 text-[var(--text-secondary)]">
                  Exporting a standard <code className="font-mono-tabular">.out</code> route file
                  will fail strict verification in{" "}
                  <code className="font-mono-tabular">scripts/check_solution.cpp</code>.
                </p>
              </div>
            </div>
          )}

          {/* Export Format Rows */}
          <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {/* Print Dispatch Sheet (A4 / PDF) */}
            {onOpenPrintSheet && (
              <div className="flex items-start justify-between gap-3 p-3.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <Printer className="h-4 w-4 shrink-0 text-[var(--accent-soft-text)]" />
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      Driver Dispatch Sheet (A4 / PDF)
                    </h3>
                  </div>
                  <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                    {language === "vi"
                      ? "Phiếu giao hàng in A4 gồm giờ dự kiến, khung giờ và ký nhận."
                      : "Printable A4 manifest with ETAs, time windows, and sign-off."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!hasSnapshot}
                  onClick={onOpenPrintSheet}
                  className={outlineButtonClass}
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </button>
              </div>
            )}

            {/* 1. JSON Solution Package */}
            <div className="flex items-start justify-between gap-3 p-3.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <FileJson className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    JSON Solution Package
                  </h3>
                </div>
                <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                  {language === "vi"
                    ? "Toàn bộ bài toán, cấu hình bộ giải, KPI và lịch trình."
                    : "Full instance, solver settings, KPIs, and stop schedule."}
                </p>
              </div>
              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadJson}
                className={outlineButtonClass}
              >
                <Download className="h-3.5 w-3.5" />
                <span>JSON</span>
              </button>
            </div>

            {/* 2. CSV Stop Schedule */}
            <div className="flex items-start justify-between gap-3 p-3.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--status-feasible)]" />
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    CSV Stop Schedule
                  </h3>
                </div>
                <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                  {language === "vi"
                    ? "Bảng tính giờ đến, thời gian chờ, phục vụ và độ dư."
                    : "Spreadsheet of arrival, wait, service, and slack times."}
                </p>
              </div>
              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadCsv}
                className={outlineButtonClass}
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </button>
            </div>

            {/* 3. Standard .out Route File */}
            <div className="space-y-2 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 shrink-0 text-[var(--warning)]" />
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      Standard .out Route File
                    </h3>
                  </div>
                  <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                    {language === "vi"
                      ? "Định dạng chuẩn verifier gồm N và thứ tự thăm từ 1."
                      : "Verifier-compatible format with N and 1-based visit order."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!hasSnapshot}
                  onClick={handleDownloadOut}
                  className={
                    activeSnapshot && !activeSnapshot.feasible
                      ? "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-[var(--status-tight)] bg-[var(--status-tight-bg)] px-3 py-1.5 text-xs font-medium text-[var(--status-tight)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                      : outlineButtonClass
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {activeSnapshot && !activeSnapshot.feasible
                      ? confirmInfeasibleOut
                        ? "Confirm .out"
                        : ".out"
                      : ".out"}
                  </span>
                </button>
              </div>
              {activeSnapshot && !activeSnapshot.feasible && confirmInfeasibleOut && (
                <p className="rounded-md bg-[var(--status-tight-bg)] px-2.5 py-1.5 text-xs text-[var(--status-tight)]">
                  Click again to confirm downloading an infeasible{" "}
                  <code className="font-mono-tabular">.out</code> route.
                </p>
              )}
            </div>

            {/* 4. Canvas Snapshot (PNG) */}
            <div className="space-y-2 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="h-4 w-4 shrink-0 text-[var(--diff-added)]" />
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      Canvas Snapshot (PNG)
                    </h3>
                  </div>
                  <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                    {language === "vi"
                      ? "Ảnh PNG độ phân giải cao của bản đồ tuyến hiện tại."
                      : "High-resolution PNG image of the current route view."}
                  </p>
                </div>
                <button type="button" onClick={handleDownloadPng} className={outlineButtonClass}>
                  <Download className="h-3.5 w-3.5" />
                  <span>PNG</span>
                </button>
              </div>
              {isGanttOnly && !pngNotice && (
                <p className="rounded-md bg-[var(--status-tight-bg)] px-2.5 py-1.5 text-xs text-[var(--status-tight)]">
                  Canvas is hidden in Gantt-only view. Switch to Route Map view to capture.
                </p>
              )}
              {pngNotice && (
                <p className="rounded-md bg-[var(--status-tight-bg)] px-2.5 py-1.5 text-xs text-[var(--status-tight)]">
                  {pngNotice}
                </p>
              )}
            </div>

            {/* 5. PDF Solution Report */}
            <div className="space-y-2.5 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      PDF Solution Report
                    </h3>
                    {!plan.allowPdfExport && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--warning-soft-text)]">
                        <Lock className="h-3 w-3" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                    {language === "vi"
                      ? "Báo cáo phân tích A4 gồm bản đồ, hội tụ và kiểm định."
                      : "A4 analytical report with route map, convergence, and audit."}
                  </p>
                </div>
                {plan.allowPdfExport ? (
                  <button
                    type="button"
                    data-testid="open-pdf-report-btn"
                    disabled={!hasSnapshot}
                    title={
                      hasSnapshot
                        ? "Preview and print PDF solution report"
                        : "Run the solver first to generate a PDF solution report"
                    }
                    onClick={() => setReportModalOpen(true)}
                    className={outlineButtonClass}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="pdf-plan-gate-btn"
                    onClick={() => {
                      onClose();
                      if (!authenticated) {
                        openAuthModal("login");
                      } else {
                        setActiveNav("pricing");
                      }
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-soft-text)] transition-colors hover:opacity-90"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>{authenticated ? "Upgrade plan" : "Sign in to export"}</span>
                  </button>
                )}
              </div>
              {!plan.allowPdfExport && (
                <p className="rounded-md bg-[var(--warning-soft-bg)] px-2.5 py-1.5 text-xs text-[var(--warning-soft-text)]">
                  {authenticated
                    ? `PDF report export is not included in your current ${plan.name} plan.`
                    : "Sign in to unlock PDF solution report exports on eligible plans."}
                </p>
              )}
            </div>
          </div>

          {/* Share Driver Link (Authenticated + Active Job) */}
          {authenticated && activeJobId && (
            <section className="space-y-2" aria-label="Share Driver Link">
              <div className="flex items-center gap-1.5 px-0.5">
                <Share2 className="h-3.5 w-3.5 text-[var(--accent-solid)]" />
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Share Driver Link
                </h3>
              </div>
              <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                <p className="text-xs text-[var(--text-secondary)]">
                  Generate a mobile-friendly read-only manifest for drivers with delivery checklists.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Share link expiration"
                    value={shareTtlHours}
                    onChange={(event) => setShareTtlHours(Number(event.target.value))}
                    className="h-8 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-solid)]"
                  >
                    <option value={24}>Expires in 24h</option>
                    <option value={168}>Expires in 7 days</option>
                    <option value={720}>Expires in 30 days</option>
                  </select>
                  <button
                    type="button"
                    disabled={shareBusy}
                    onClick={() => void handleCreateShareLink()}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-[var(--accent-solid)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {shareBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5" />
                    )}
                    <span>Create link</span>
                  </button>
                </div>

                {shareError && (
                  <p
                    role="alert"
                    className="rounded-md bg-[var(--danger-soft-bg)] px-2.5 py-1.5 text-xs text-[var(--danger-soft-text)]"
                  >
                    {shareError}
                  </p>
                )}

                {shareUrl && (
                  <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
                    <input
                      type="text"
                      readOnly
                      aria-label="Generated driver share URL"
                      value={shareUrl}
                      onFocus={(event) => event.currentTarget.select()}
                      className="font-mono-tabular h-8 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyShareUrl()}
                        className={outlineButtonClass}
                      >
                        {shareCopied ? (
                          <Check className="h-3.5 w-3.5 text-[var(--status-feasible)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{shareCopied ? "Copied" : "Copy URL"}</span>
                      </button>
                      <a
                        href={shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={outlineButtonClass}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Driver Navigation Exports (Geo mode only) */}
          {isGeoInstance && (
            <section className="space-y-2" aria-label="Driver Navigation Exports">
              <div className="flex items-center gap-1.5 px-0.5">
                <Navigation className="h-3.5 w-3.5 text-[var(--accent-solid)]" />
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Driver Navigation Exports
                </h3>
              </div>
              <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex items-start justify-between gap-3 p-3.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0 text-[var(--accent-solid)]" />
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        GeoJSON Route
                      </h4>
                    </div>
                    <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                      {language === "vi"
                        ? "Tuyến LineString kèm tọa độ kho và khung giờ điểm dừng."
                        : "Route LineString with depot and stop time-window metadata."}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="export-geojson-btn"
                    disabled={!hasSnapshot}
                    onClick={handleDownloadGeoJson}
                    className={outlineButtonClass}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>GeoJSON</span>
                  </button>
                </div>

                <div className="flex items-start justify-between gap-3 p-3.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <Route className="h-4 w-4 shrink-0 text-[var(--status-feasible)]" />
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        GPX GPS Track
                      </h4>
                    </div>
                    <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                      {language === "vi"
                        ? "Chuẩn GPX 1.1 gồm các điểm dừng cho ứng dụng GPS."
                        : "Standard GPX 1.1 waypoints and track for GPS apps."}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="export-gpx-btn"
                    disabled={!hasSnapshot}
                    onClick={handleDownloadGpx}
                    className={outlineButtonClass}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>GPX</span>
                  </button>
                </div>

                <div className="space-y-2 p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <ExternalLink className="h-4 w-4 shrink-0 text-[var(--info-soft-text)]" />
                        <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                          Google Maps Directions
                        </h4>
                      </div>
                      <p className="text-xs leading-[1.45] text-[var(--text-secondary)]">
                        {language === "vi"
                          ? "Mở chỉ đường từng chặng trên tab Google Maps mới."
                          : "Open turn-by-turn driving directions in a new tab."}
                      </p>
                    </div>
                    {googleMapsDirections.url ? (
                      <a
                        href={googleMapsDirections.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="export-google-maps-link"
                        className={outlineButtonClass}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className={outlineButtonClass}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open</span>
                      </button>
                    )}
                  </div>
                  {googleMapsDirections.truncatedCount > 0 && (
                    <p className="rounded-md bg-[var(--status-tight-bg)] px-2.5 py-1.5 text-xs text-[var(--status-tight)]">
                      Google Maps supports up to 9 intermediate waypoints. Showing the first 9 stops (
                      {googleMapsDirections.truncatedCount} omitted). Export GeoJSON or GPX for the
                      full route.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        <footer className="flex shrink-0 flex-col gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          {lastExported && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-md bg-[var(--status-feasible-bg)] px-3 py-2 text-xs font-medium text-[var(--status-feasible)]"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono-tabular truncate">Exported {lastExported}</span>
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Shortcut: E</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              Close
            </button>
          </div>
        </footer>
      </div>
    </div>

      <ExportReportModal open={reportModalOpen} onClose={() => setReportModalOpen(false)} />
    </>
  );
}
