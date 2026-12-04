"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { FileText, Printer, X } from "lucide-react";
import { getJobSchedule, type JobScheduleStop } from "@/lib/api-client";
import { buildReportModel } from "@/lib/report/reportAnalytics";
import { SolutionReportView } from "@/components/report/SolutionReportView";
import {
  getDefaultReportSections,
  resolveHeroVisualMode,
  type ReportHeroVisualMode,
  type ReportSectionFlags,
} from "@/components/report/reportTokens";
import { Checkbox } from "@/components/ui/primitives";
import { selectActiveSnapshot, useWorkbenchStore } from "@/store/workbench-store";

declare global {
  interface Window {
    __TSPTW_REPORT_LEG_TRAVEL__?: number[];
  }
}

export interface ExportReportModalProps {
  open: boolean;
  onClose: () => void;
}

type SolutionMode = "best" | "snapshot";

const A4_WIDTH_PX = 794;
const PRINT_ROOT_ID = "tsptw-print-root";

const SECTION_TOGGLES: ReadonlyArray<{
  key: keyof Pick<
    ReportSectionFlags,
    | "executiveSummary"
    | "routeAndConvergence"
    | "headroomAndDiagnostics"
    | "auditAndDiagnostics"
    | "solverAnalytics"
    | "appendixSchedule"
  >;
  label: string;
}> = [
  {
    key: "executiveSummary",
    label: "Executive summary & time utilization",
  },
  {
    key: "routeAndConvergence",
    label: "Primary visual & convergence",
  },
  {
    key: "headroomAndDiagnostics",
    label: "Time-window headroom, bottlenecks & cascade check",
  },
  {
    key: "auditAndDiagnostics",
    label: "Constraint verification & solver profile",
  },
  {
    key: "solverAnalytics",
    label: "Solver analytics (weights, operators & milestones)",
  },
  {
    key: "appendixSchedule",
    label: "Full dispatch schedule appendix",
  },
];

function sanitizeFilename(label: string): string {
  const cleaned = label
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : "tsptw_solution";
}

function formatGeneratedAtUtc(): string {
  return `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function nextRaf(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]:not([tabindex="-1"])',
    'button:not([disabled]):not([tabindex="-1"])',
    'input:not([disabled]):not([tabindex="-1"])',
    'select:not([disabled]):not([tabindex="-1"])',
    'textarea:not([disabled]):not([tabindex="-1"])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.offsetParent !== null,
  );
}

export function ExportReportModal({ open, onClose }: ExportReportModalProps) {
  const instance = useWorkbenchStore((s) => s.instance);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const telemetry = useWorkbenchStore((s) => s.telemetry);
  const summary = useWorkbenchStore((s) => s.summary);
  const initEvent = useWorkbenchStore((s) => s.initEvent);
  const config = useWorkbenchStore((s) => s.config);
  const activeJobId = useWorkbenchStore((s) => s.activeJobId);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const geoRouteGeometry = useWorkbenchStore((s) => s.geoRouteGeometry);
  const presetCatalog = useWorkbenchStore((s) => s.presetCatalog);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const [solutionMode, setSolutionMode] = useState<SolutionMode>("best");
  const [sections, setSections] = useState<ReportSectionFlags>(() =>
    getDefaultReportSections(instance?.n),
  );
  const [scheduleStops, setScheduleStops] = useState<JobScheduleStop[] | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string>(() => formatGeneratedAtUtc());

  const [stageWidth, setStageWidth] = useState<number>(A4_WIDTH_PX + 32);
  const [unscaledHeight, setUnscaledHeight] = useState<number>(0);

  const [printMounted, setPrintMounted] = useState(false);
  const [printContainer, setPrintContainer] = useState<HTMLDivElement | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const reportContentRef = useRef<HTMLDivElement | null>(null);
  const prevTitleRef = useRef<string | null>(null);

  const bestSolution = useMemo(() => {
    if (snapshots.length > 0) {
      return snapshots[snapshots.length - 1] ?? null;
    }
    return summary?.bestSolution ?? null;
  }, [snapshots, summary]);

  const canUseSnapshot = Boolean(
    activeSnapshot &&
      snapshots.length > 1 &&
      (!bestSolution || activeSnapshot.seq !== bestSolution.seq),
  );

  const effectiveMode: SolutionMode =
    solutionMode === "snapshot" && canUseSnapshot ? "snapshot" : "best";

  const selectedSolution = effectiveMode === "snapshot" ? activeSnapshot : bestSolution;

  useEffect(() => {
    if (solutionMode === "snapshot" && !canUseSnapshot) {
      setSolutionMode("best");
    }
  }, [solutionMode, canUseSnapshot]);

  useEffect(() => {
    if (!open) return;
    setGeneratedAt(formatGeneratedAtUtc());
  }, [open, replayIndex, selectedSolution?.seq]);

  useEffect(() => {
    if (!open || !activeJobId || !selectedSolution) {
      setScheduleStops(null);
      return;
    }
    let cancelled = false;
    setScheduleStops(null);
    getJobSchedule(activeJobId, selectedSolution.seq)
      .then((res) => {
        if (!cancelled) {
          setScheduleStops(res.stops);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScheduleStops(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeJobId, selectedSolution]);

  const presetMeta = useMemo(() => {
    if (!instance?.presetRef || !presetCatalog) return null;
    const suite = presetCatalog.suites.find(
      (s) => s.suite === instance.presetRef?.suite,
    );
    return (
      suite?.instances.find((item) => item.name === instance.presetRef?.name) ??
      null
    );
  }, [instance?.presetRef, presetCatalog]);

  const injectedLegTravel =
    open && typeof window !== "undefined" && Array.isArray(window.__TSPTW_REPORT_LEG_TRAVEL__)
      ? window.__TSPTW_REPORT_LEG_TRAVEL__
      : null;

  const reportModel = useMemo(() => {
    if (!instance || !selectedSolution) return null;
    return buildReportModel({
      instance: {
        label: instance.label,
        n: instance.n,
        customers: instance.customers,
        coords: instance.coords,
        presetRef: instance.presetRef,
        bks: instance.bks,
        isAsymmetric: instance.isAsymmetric,
        coordinateSource: instance.coordinateSource,
        geoMeta: instance.coordinateSource === "geo" ? (instance.geoMeta ?? null) : null,
      },
      solution: selectedSolution,
      solutionKind: effectiveMode,
      schedule: scheduleStops,
      legTravel: injectedLegTravel,
      snapshots,
      telemetry,
      init: initEvent,
      summary,
      config,
      run: {
        runId: activeJobId,
        generatedAt,
      },
      meta: presetMeta
        ? {
            routeMode: presetMeta.routeMode,
            tightness: presetMeta.tightness,
          }
        : instance.coordinateSource === "geo" && instance.geoMeta
          ? {
              routeMode: instance.geoMeta.routeMode,
              tightness: null,
            }
          : undefined,
      geo:
        instance.coordinateSource === "geo"
          ? {
              distanceMetric: instance.geoMeta?.distanceMetric ?? "osrm",
              startTimeSec: instance.geoMeta?.startTimeSec ?? 28800,
              speedKmh: instance.geoMeta?.speedKmh ?? 30,
              totalDistanceMeters: geoRouteGeometry?.distanceMeters ?? null,
              stopNames: instance.geoMeta?.stopNames ?? {},
              routeCoordinates: geoRouteGeometry?.geometry?.coordinates ?? null,
            }
          : null,
      uiMode,
    });
  }, [
    instance,
    selectedSolution,
    effectiveMode,
    scheduleStops,
    injectedLegTravel,
    snapshots,
    telemetry,
    initEvent,
    summary,
    config,
    activeJobId,
    generatedAt,
    presetMeta,
    geoRouteGeometry,
    uiMode,
  ]);

  const instanceKey = instance ? `${instance.label}:${instance.n}` : "";
  const reportN = reportModel?.header.n ?? instance?.n ?? 0;

  useEffect(() => {
    if (!open) return;
    if (reportN > 100) {
      setSections((prev) =>
        prev.appendixSchedule ? { ...prev, appendixSchedule: false } : prev,
      );
    }
  }, [open, instanceKey, reportN]);

  const mountPrintRoot = useCallback(() => {
    if (typeof document === "undefined") return;
    let root = document.getElementById(PRINT_ROOT_ID) as HTMLDivElement | null;
    if (!root) {
      root = document.createElement("div");
      root.id = PRINT_ROOT_ID;
      document.body.appendChild(root);
    }
    setPrintContainer(root);
    setPrintMounted(true);
  }, []);

  const unmountPrintRoot = useCallback(() => {
    setPrintMounted(false);
    setPrintContainer(null);
    if (typeof document !== "undefined") {
      const root = document.getElementById(PRINT_ROOT_ID);
      if (root) {
        root.remove();
      }
      if (prevTitleRef.current !== null) {
        document.title = prevTitleRef.current;
        prevTitleRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      unmountPrintRoot();
      return;
    }

    const handleBeforePrint = () => {
      if (reportModel) {
        if (prevTitleRef.current === null) {
          prevTitleRef.current = document.title;
        }
        document.title = `TSPTW-Report-${sanitizeFilename(reportModel.header.instanceName)}`;
      }
      flushSync(() => {
        mountPrintRoot();
      });
    };

    const handleAfterPrint = () => {
      unmountPrintRoot();
    };

    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
      unmountPrintRoot();
    };
  }, [open, reportModel, mountPrintRoot, unmountPrintRoot]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            event.preventDefault();
            last?.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          event.preventDefault();
          first?.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown, true);
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const stageEl = stageRef.current;
    if (!stageEl || typeof ResizeObserver === "undefined") return;

    const updateWidth = () => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width > 0) {
        setStageWidth(rect.width);
      }
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(stageEl);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const contentEl = reportContentRef.current;
    if (!contentEl || typeof ResizeObserver === "undefined") return;

    const updateHeight = () => {
      const nextHeight = contentEl.scrollHeight || contentEl.getBoundingClientRect().height;
      if (nextHeight > 0) {
        setUnscaledHeight(nextHeight);
      }
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [open, reportModel, sections]);

  const handleToggleSection = (key: (typeof SECTION_TOGGLES)[number]["key"]) => {
    setSections((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSelectHeroVisual = (mode: ReportHeroVisualMode) => {
    setSections((prev) => ({
      ...prev,
      heroVisual: mode,
    }));
  };

  const handlePrint = async () => {
    if (!reportModel) return;
    if (prevTitleRef.current === null) {
      prevTitleRef.current = document.title;
    }
    document.title = `TSPTW-Report-${sanitizeFilename(reportModel.header.instanceName)}`;
    mountPrintRoot();
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    const printRoot = document.getElementById(PRINT_ROOT_ID);
    if (printRoot) {
      const htmlImgs = Array.from(printRoot.querySelectorAll("img"));
      const svgImageHrefs = Array.from(printRoot.querySelectorAll("image"))
        .map((el) => el.getAttribute("href") ?? el.getAttributeNS("http://www.w3.org/1999/xlink", "href"))
        .filter((u): u is string => Boolean(u));
      const uniqueHrefs = Array.from(new Set(svgImageHrefs));
      if (htmlImgs.length > 0 || uniqueHrefs.length > 0) {
        const waitHtml = htmlImgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.addEventListener("load", () => res(), { once: true });
                img.addEventListener("error", () => res(), { once: true });
              }),
        );
        const waitSvg = uniqueHrefs.map(
          (src) =>
            new Promise<void>((res) => {
              const loader = new window.Image();
              loader.onload = () => res();
              loader.onerror = () => res();
              loader.src = src;
            }),
        );
        await Promise.race([
          Promise.all([...waitHtml, ...waitSvg]),
          new Promise<void>((res) => window.setTimeout(res, 2500)),
        ]);
      }
    }
    await nextRaf();
    await nextRaf();
    window.print();
  };

  if (!open) return null;

  const scale = Math.min(1, Math.max(0.35, (stageWidth - 32) / A4_WIDTH_PX));
  const scaledHeightPx = unscaledHeight > 0 ? Math.ceil(unscaledHeight * scale) : undefined;
  const isLargeInstance = reportN > 100;
  const heroVisual: ReportHeroVisualMode = sections.heroVisual ?? "auto";
  const resolvedHero = reportModel ? resolveHeroVisualMode(reportModel, heroVisual) : "timeline";
  const mapAvailable = Boolean(reportModel?.map.hasCoords);

  return (
    <>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="PDF solution report"
          data-testid="export-report-modal"
          className="flex h-[min(92vh,960px)] w-full max-w-[1280px] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
        >
          {/* Left Settings Column */}
          <aside className="flex w-[320px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <header className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--accent)]">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                    PDF Solution Report
                  </h2>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    A4 print-ready dispatch brief
                  </p>
                </div>
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close PDF solution report"
                className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* Solution selector */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Solution source
                </div>
                <div
                  role="radiogroup"
                  aria-label="Solution source"
                  className="grid grid-cols-1 gap-1.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveMode === "best"}
                    onClick={() => setSolutionMode("best")}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      effectiveMode === "best"
                        ? "border-[var(--accent)] bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>Best (default)</span>
                    {bestSolution && (
                      <span className="font-mono-tabular text-xs opacity-80">
                        Seq #{bestSolution.seq}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveMode === "snapshot"}
                    disabled={!canUseSnapshot}
                    title={
                      canUseSnapshot
                        ? "Report on the currently viewed replay snapshot"
                        : "Select an earlier snapshot in Replay to report on a non-best snapshot"
                    }
                    onClick={() => {
                      if (canUseSnapshot) setSolutionMode("snapshot");
                    }}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                      effectiveMode === "snapshot"
                        ? "border-[var(--accent)] bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>Currently viewed snapshot</span>
                    {activeSnapshot && (
                      <span className="font-mono-tabular text-xs opacity-80">
                        Seq #{activeSnapshot.seq}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Primary visual selector */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Primary visual
                </div>
                <div
                  role="radiogroup"
                  aria-label="Primary visual"
                  className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1"
                >
                  {(
                    [
                      { mode: "auto", label: "Auto", testId: "report-hero-auto" },
                      { mode: "timeline", label: "Timeline", testId: "report-hero-timeline" },
                      { mode: "map", label: "2D Map", testId: "report-hero-map" },
                    ] as const
                  ).map(({ mode, label, testId }) => {
                    const selected = heroVisual === mode;
                    const disabled = mode === "map" && !mapAvailable;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={testId}
                        disabled={disabled}
                        title={disabled ? "2D coordinates unavailable" : undefined}
                        onClick={() => {
                          if (!disabled) handleSelectHeroVisual(mode);
                        }}
                        className={`rounded-md px-2 py-1.5 text-center text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          selected
                            ? "border border-[var(--accent)] bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                            : "border border-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                {heroVisual === "auto" && reportModel && (
                  <p className="text-xs leading-snug text-[var(--text-secondary)]">
                    {`Auto selected: ${
                      resolvedHero === "map"
                        ? "2D Map (native coordinates, N ≤ 200)"
                        : "Timeline Profile (matrix/MDS or N > 200)"
                    }`}
                  </p>
                )}
              </div>

              {/* Section toggles */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Report sections
                </div>
                <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  {SECTION_TOGGLES.map(({ key, label }) => {
                    const checked = Boolean(sections[key]);
                    const showLargeHint = key === "appendixSchedule" && isLargeInstance;
                    return (
                      <div
                        key={key}
                        role="checkbox"
                        tabIndex={0}
                        aria-checked={checked}
                        data-testid={`report-toggle-${key}`}
                        onClick={() => handleToggleSection(key)}
                        onKeyDown={(e) => {
                          if (e.key === " " || e.key === "Enter") {
                            e.preventDefault();
                            handleToggleSection(key);
                          }
                        }}
                        className="flex w-full cursor-pointer items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <span className="pointer-events-none pt-0.5" aria-hidden="true">
                          <Checkbox
                            checked={checked}
                            onChange={() => {}}
                            ariaLabel={label}
                          />
                        </span>
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="block text-xs font-medium leading-snug text-[var(--text-primary)]">
                            {label}
                          </span>
                          {showLargeHint && (
                            <span className="block text-xs leading-snug text-[var(--text-secondary)]">
                              Large instance — use the CSV export for the full manifest
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Print CTA Footer */}
            <footer className="shrink-0 space-y-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-5 py-4">
              <button
                type="button"
                data-testid="report-print-cta"
                disabled={!reportModel}
                onClick={handlePrint}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--cta-primary)] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Printer className="h-4 w-4" />
                <span>Print / Save as PDF</span>
              </button>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                In the print dialog choose Destination: Save as PDF, and turn off Headers and
                footers
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Supported: Chrome &amp; Edge (Safari/Firefox best-effort).
              </p>
            </footer>
          </aside>

          {/* Right Live A4 Preview Stage */}
          <div
            ref={stageRef}
            className="report-preview-stage flex-1 overflow-y-auto bg-[#F1F5F9] p-6 dark:bg-[#0F172A]"
          >
            {reportModel ? (
              <div
                className="flex w-full justify-center"
                style={{
                  height: scaledHeightPx !== undefined ? `${scaledHeightPx}px` : undefined,
                }}
              >
                <div
                  style={{
                    width: `${A4_WIDTH_PX}px`,
                    transform: `scale(${scale})`,
                    transformOrigin: "top center",
                    flexShrink: 0,
                  }}
                >
                  <div ref={reportContentRef}>
                    <SolutionReportView model={reportModel} sections={sections} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center">
                <div className="max-w-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 text-center text-xs text-[var(--text-secondary)]">
                  No solution snapshot is available to preview. Run the solver first to generate a
                  PDF solution report.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {printMounted && printContainer && reportModel
        ? createPortal(
            <SolutionReportView model={reportModel} sections={sections} />,
            printContainer,
          )
        : null}
    </>
  );
}
