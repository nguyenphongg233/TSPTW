"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  MapPin,
  RefreshCw,
  Square,
  Upload,
  X,
} from "lucide-react";
import { GeoSearchResponseSchema } from "@tsptw/shared";
import { getApiBaseUrl } from "@/lib/api-client";
import {
  DEFAULT_CSV_START_TIME_SEC,
  parseCsvOrders,
  SAMPLE_CSV_CONTENT,
  type ParsedCsvOrderRow,
} from "@/lib/csv-order-parser";
import { formatClockRange, formatDurationCompact } from "@/lib/geo-time";
import { useWorkbenchStore, type LoadedInstance } from "@/store/workbench-store";

export interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
}

function triggerCsvDownload(filename: string, content: string): void {
  const blob = new Blob([`\uFEFF${content}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function sanitizeLabel(filename: string): string {
  const withoutExt = filename.replace(/\.csv$/i, "");
  const cleaned = withoutExt
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : "csv_import";
}

export function CsvImportModal({ open, onClose }: CsvImportModalProps) {
  const [rows, setRows] = useState<ParsedCsvOrderRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeProgress, setGeocodeProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [retryingRow, setRetryingRow] = useState<number | null>(null);
  const [startTimeSec] = useState<number>(DEFAULT_CSV_START_TIME_SEC);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setGeocoding(false);
      setRetryingRow(null);
      return;
    }

    const timer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        abortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const counts = useMemo(() => {
    let ready = 0;
    let needsGeocoding = 0;
    let error = 0;
    for (const row of rows) {
      if (row.status === "ready") ready += 1;
      else if (row.status === "needs_geocoding") needsGeocoding += 1;
      else error += 1;
    }
    return { ready, needsGeocoding, error };
  }, [rows]);

  if (!open) return null;

  const MAX_CSV_FILE_BYTES = 2 * 1024 * 1024;
  const MAX_CSV_ROWS = 1001;

  const ingestFile = async (file: File) => {
    setParseNotice(null);
    if (!file.name.toLowerCase().endsWith(".csv") && file.type && !file.type.includes("csv") && !file.type.includes("text")) {
      setParseNotice("Please select a valid .csv file.");
      return;
    }
    if (file.size > MAX_CSV_FILE_BYTES) {
      setParseNotice("CSV file exceeds the 2 MB limit. Split it into smaller batches.");
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseCsvOrders(text, startTimeSec);
      if (parsed.length > MAX_CSV_ROWS) {
        setFileName(file.name);
        setRows(parsed.slice(0, MAX_CSV_ROWS));
        setGeocodeProgress({ done: 0, total: 0 });
        setParseNotice(
          `Loaded the first ${MAX_CSV_ROWS} rows (1 Depot + 1,000 stops limit) out of ${parsed.length}.`,
        );
        return;
      }
      setFileName(file.name);
      setRows(parsed);
      setGeocodeProgress({ done: 0, total: 0 });
      if (parsed.length === 0) {
        setParseNotice(
          "No valid order rows found. Ensure headers include name, address or lat/lng, and optional e, l, s columns.",
        );
      }
    } catch {
      setParseNotice("Unable to read the selected CSV file.");
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void ingestFile(file);
    }
    event.target.value = "";
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void ingestFile(file);
    }
  };

  const geocodeSingleAddress = async (
    address: string,
    signal: AbortSignal,
  ): Promise<{ lat: number; lng: number } | { error: string }> => {
    const query = address.trim();
    if (!query) {
      return { error: "Address is empty" };
    }
    try {
      const url = `${getApiBaseUrl()}/api/v1/geo/search?q=${encodeURIComponent(query)}&limit=1`;
      const response = await fetch(url, {
        credentials: "include",
        signal,
      });
      if (!response.ok) {
        return { error: `Geocoding failed (HTTP ${response.status})` };
      }
      const raw = await response.json();
      const parsed = GeoSearchResponseSchema.safeParse(raw);
      if (!parsed.success || parsed.data.results.length === 0) {
        return { error: "No matching location found" };
      }
      const match = parsed.data.results[0];
      if (!match) {
        return { error: "No matching location found" };
      }
      return {
        lat: Math.round(match.lat * 100_000) / 100_000,
        lng: Math.round(match.lng * 100_000) / 100_000,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      return { error: err instanceof Error ? err.message : "Network error while geocoding" };
    }
  };

  const handleGeocodeAll = async () => {
    const targets = rows.filter(
      (row) =>
        (row.status === "needs_geocoding" ||
          (row.status === "error" && row.address.trim().length > 0 && row.lat === null)) &&
        row.address.trim().length > 0,
    );
    if (targets.length === 0 || geocoding) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setGeocoding(true);
    setGeocodeProgress({ done: 0, total: targets.length });

    let done = 0;
    try {
      for (const target of targets) {
        if (controller.signal.aborted) break;
        const result = await geocodeSingleAddress(target.address, controller.signal);
        done += 1;
        setGeocodeProgress({ done, total: targets.length });
        setRows((prev) =>
          prev.map((row) => {
            if (row.rowNumber !== target.rowNumber) return row;
            if ("error" in result) {
              return { ...row, status: "error", error: result.error };
            }
            return {
              ...row,
              lat: result.lat,
              lng: result.lng,
              status: "ready",
              error: null,
            };
          }),
        );
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setParseNotice("Geocoding stopped unexpectedly.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setGeocoding(false);
    }
  };

  const handleRetryRow = async (rowNumber: number) => {
    const target = rows.find((row) => row.rowNumber === rowNumber);
    if (!target || geocoding || retryingRow !== null) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRetryingRow(rowNumber);
    try {
      const result = await geocodeSingleAddress(target.address, controller.signal);
      setRows((prev) =>
        prev.map((row) => {
          if (row.rowNumber !== rowNumber) return row;
          if ("error" in result) {
            return { ...row, status: "error", error: result.error };
          }
          return {
            ...row,
            lat: result.lat,
            lng: result.lng,
            status: "ready",
            error: null,
          };
        }),
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setRows((prev) =>
          prev.map((row) =>
            row.rowNumber === rowNumber
              ? { ...row, status: "error", error: "Retry failed" }
              : row,
          ),
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setRetryingRow(null);
    }
  };

  const handleAddressChange = (rowNumber: number, nextAddress: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.rowNumber === rowNumber
          ? {
              ...row,
              address: nextAddress,
              lat: null,
              lng: null,
              status: nextAddress.trim().length > 0 ? "needs_geocoding" : "error",
              error: nextAddress.trim().length > 0 ? null : "Missing coordinates and address",
            }
          : row,
      ),
    );
  };

  const handleLoadIntoMap = () => {
    const readyRows = rows.filter(
      (row) => row.status === "ready" && row.lat !== null && row.lng !== null,
    );
    if (readyRows.length === 0) return;

    const depotRow = readyRows[0]!;
    const customerRows = readyRows.slice(1);

    const stopNames: Record<number, string> = {
      0: depotRow.name || "Depot #0",
    };

    const coords = [
      { id: 0, x: depotRow.lng!, y: depotRow.lat! },
      ...customerRows.map((row, idx) => {
        const customerId = idx + 1;
        stopNames[customerId] = row.name || `Stop #${customerId}`;
        return { id: customerId, x: row.lng!, y: row.lat! };
      }),
    ];

    const customers = customerRows.map((row, idx) => ({
      id: idx + 1,
      e: row.e,
      l: row.l,
      s: row.s,
    }));

    const avgLng = coords.reduce((sum, pt) => sum + pt.x, 0) / coords.length;
    const avgLat = coords.reduce((sum, pt) => sum + pt.y, 0) / coords.length;

    const loadedInstance: LoadedInstance = {
      label: fileName ? sanitizeLabel(fileName) : "csv_import",
      n: customers.length,
      customers,
      coords,
      coordinateSource: "geo",
      dirty: true,
      geoMeta: {
        startTimeSec,
        distanceMetric: "osrm",
        speedKmh: 30,
        circuity: 1.3,
        routeMode: "open",
        center: [
          Math.round(avgLng * 100_000) / 100_000,
          Math.round(avgLat * 100_000) / 100_000,
        ],
        zoom: 12.2,
        stopNames,
      },
    };

    const store = useWorkbenchStore.getState();
    store.setInstance(loadedInstance);
    store.setActiveNav("studio");
    store.setToast({
      kind: "info",
      text: `Loaded ${readyRows.length} stop${readyRows.length === 1 ? "" : "s"} from CSV (Depot + ${customers.length} customer${customers.length === 1 ? "" : "s"}).`,
    });
    onClose();
  };

  const progressPct =
    geocodeProgress.total > 0
      ? Math.round((geocodeProgress.done / geocodeProgress.total) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          abortRef.current?.abort();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import orders from CSV"
        className="flex max-h-[88vh] w-full max-w-[920px] flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-float)]"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Import Orders (CSV)
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Upload a CSV file with addresses or GPS coordinates and time windows.
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            aria-label="Close CSV import modal"
            className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-5 py-6 text-center transition-colors ${
              dragging
                ? "border-[var(--accent-solid)] bg-[var(--accent-soft-bg)]"
                : "border-[var(--border-strong)] bg-[var(--bg-subtle)]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-solid)]">
              <Upload className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {fileName ? `Loaded: ${fileName}` : "Drag and drop a CSV file here"}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Columns: name, address, lat, lng, e, l, s (supports HH:MM or seconds from 08:00).
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Choose CSV file</span>
              </button>
              <button
                type="button"
                onClick={() => triggerCsvDownload("tsptw-sample-orders.csv", SAMPLE_CSV_CONTENT)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download sample CSV</span>
              </button>
            </div>
          </div>

          {parseNotice && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--warning-soft-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{parseNotice}</span>
            </div>
          )}

          {rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft-bg)] px-2.5 py-1 text-xs font-medium text-[var(--success-soft-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{counts.ready} Ready</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--warning-soft-bg)] px-2.5 py-1 text-xs font-medium text-[var(--warning-soft-text)]">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>{counts.needsGeocoding} Needs Geocoding</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger-soft-text)]">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span>{counts.error} Error</span>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {geocoding ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Cancel</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        counts.needsGeocoding === 0 &&
                        !rows.some(
                          (row) =>
                            row.status === "error" &&
                            row.address.trim().length > 0 &&
                            row.lat === null,
                        )
                      }
                      onClick={() => void handleGeocodeAll()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <MapPin className="h-3.5 w-3.5 text-[var(--accent-solid)]" />
                      <span>Geocode addresses</span>
                    </button>
                  )}
                </div>
              </div>

              {(geocoding || geocodeProgress.total > 0) && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>
                      {geocoding ? "Geocoding addresses…" : "Geocoding finished"}
                    </span>
                    <span className="font-mono-tabular">
                      {geocodeProgress.done} / {geocodeProgress.total} ({progressPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-solid)] transition-all duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      <th className="px-3 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">Stop</th>
                      <th className="px-3 py-2 font-medium">Address / Coordinates</th>
                      <th className="px-3 py-2 font-medium">Window</th>
                      <th className="px-3 py-2 font-medium">Service</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {rows.map((row) => {
                      const canEditAddress = row.status !== "ready";
                      const isRetrying = retryingRow === row.rowNumber;
                      return (
                        <tr key={row.rowNumber} className="align-top">
                          <td className="font-mono-tabular px-3 py-2.5 text-[var(--text-secondary)]">
                            {row.rowNumber}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-[var(--text-primary)]">{row.name}</div>
                            {row.rowNumber === 1 && row.status === "ready" && (
                              <span className="mt-0.5 inline-block text-xs text-[var(--text-secondary)]">
                                Depot (row 1)
                              </span>
                            )}
                          </td>
                          <td className="min-w-[230px] px-3 py-2.5">
                            {canEditAddress ? (
                              <div className="space-y-1">
                                <input
                                  type="text"
                                  value={row.address}
                                  disabled={geocoding || isRetrying}
                                  onChange={(event) =>
                                    handleAddressChange(row.rowNumber, event.target.value)
                                  }
                                  placeholder="Enter street address..."
                                  className="h-8 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-solid)]"
                                />
                                {row.error && (
                                  <p className="text-xs text-[var(--danger-soft-text)]">
                                    {row.error}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                {row.address && (
                                  <p className="text-[var(--text-primary)]">{row.address}</p>
                                )}
                                <p className="font-mono-tabular text-[var(--text-secondary)]">
                                  {row.lat?.toFixed(5)}, {row.lng?.toFixed(5)}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-3 py-2.5 text-[var(--text-primary)]">
                            {formatClockRange(row.e, row.l, startTimeSec)}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-3 py-2.5 text-[var(--text-secondary)]">
                            {formatDurationCompact(row.s)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {row.status === "ready" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                                Ready
                              </span>
                            )}
                            {row.status === "needs_geocoding" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--warning-soft-text)]">
                                Needs Geocoding
                              </span>
                            )}
                            {row.status === "error" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--danger-soft-text)]">
                                Error
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            {canEditAddress ? (
                              <button
                                type="button"
                                disabled={geocoding || isRetrying || !row.address.trim()}
                                onClick={() => void handleRetryRow(row.rowNumber)}
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {isRetrying ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-3 w-3" />
                                )}
                                <span>Retry</span>
                              </button>
                            ) : (
                              <span className="text-xs text-[var(--text-secondary)]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-5 py-3">
          <p className="text-xs text-[var(--text-secondary)]">
            {counts.ready > 0
              ? `Row 1 becomes Depot; remaining ${Math.max(0, counts.ready - 1)} ready row(s) become customers.`
              : "Upload a CSV or geocode addresses to enable loading into the map."}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                onClose();
              }}
              className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={counts.ready === 0 || geocoding}
              onClick={handleLoadIntoMap}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Load into Map ({counts.ready})</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
