"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Route,
} from "lucide-react";
import {
  ErrorResponseSchema,
  PublicRouteShareResponseSchema,
  type PublicRouteShareResponse,
} from "@tsptw/shared";
import { getApiBaseUrl } from "@/lib/api-client";
import { formatClockRange, formatClockTime, formatDurationCompact } from "@/lib/geo-time";

function getStorageKey(token: string): string {
  return `tsptw:share:delivered:${token}`;
}

function readDeliveredIds(token: string): number[] {
  try {
    const raw = window.localStorage.getItem(getStorageKey(token));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is number => typeof item === "number" && Number.isInteger(item));
  } catch {
    return [];
  }
}

function writeDeliveredIds(token: string, ids: number[]): void {
  try {
    window.localStorage.setItem(getStorageKey(token), JSON.stringify(ids));
  } catch {
    return;
  }
}

function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCost(cost: number | null, coordinateSource: PublicRouteShareResponse["coordinateSource"]): string {
  if (cost === null) return "—";
  if (coordinateSource === "geo") {
    return formatDurationCompact(cost);
  }
  return cost.toLocaleString();
}

export default function DriverSharePage() {
  const params = useParams<{ token?: string | string[] }>();
  const rawToken = params?.token;
  const token = Array.isArray(rawToken) ? (rawToken[0] ?? "") : (rawToken ?? "");

  const [data, setData] = useState<PublicRouteShareResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deliveredOrders, setDeliveredOrders] = useState<number[]>([]);

  useEffect(() => {
    if (!token) {
      setError("Share link token is missing.");
      setLoading(false);
      return;
    }

    setDeliveredOrders(readDeliveredIds(token));

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void fetch(`${getApiBaseUrl()}/api/v1/public/share/${encodeURIComponent(token)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          let message =
            response.status === 404 || response.status === 410
              ? "This driver route link has expired, been revoked, or does not exist."
              : `Unable to load route share (HTTP ${response.status}).`;
          try {
            const body = await response.json();
            const parsedErr = ErrorResponseSchema.safeParse(body);
            if (parsedErr.success && parsedErr.data.error.message) {
              message = parsedErr.data.error.message;
            }
          } catch {
            // Keep default message
          }
          throw new Error(message);
        }
        const raw = await response.json();
        return PublicRouteShareResponseSchema.parse(raw);
      })
      .then((parsed) => {
        setData(parsed);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "This driver route link is unavailable or has expired.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [token]);

  const deliveredSet = useMemo(() => new Set(deliveredOrders), [deliveredOrders]);

  const toggleDelivered = (order: number) => {
    setDeliveredOrders((prev) => {
      const next = prev.includes(order)
        ? prev.filter((item) => item !== order)
        : [...prev, order];
      writeDeliveredIds(token, next);
      return next;
    });
  };

  const totalStops = data?.stops.length ?? 0;
  const deliveredCount = useMemo(() => {
    if (!data) return 0;
    return data.stops.filter((stop) => deliveredSet.has(stop.order)).length;
  }, [data, deliveredSet]);

  const progressPct = totalStops > 0 ? Math.round((deliveredCount / totalStops) * 100) : 0;

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-solid)] text-white">
              <Route className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--accent-soft-text)]">
                TSPTW Driver Manifest
              </p>
              <h1 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {data?.label ?? "Shared Route"}
              </h1>
            </div>
          </div>

          <Link
            href="/"
            className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            Open Studio
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-5 pb-12">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-16 text-center">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-solid)]" />
            <p className="text-xs text-[var(--text-secondary)]">Loading driver route manifest…</p>
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-14 text-center"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Route link unavailable
              </h2>
              <p className="max-w-sm text-xs text-[var(--text-secondary)]">{error}</p>
            </div>
            <Link
              href="/"
              className="mt-1 inline-flex h-8 items-center rounded-lg bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)]"
            >
              Return to Workbench
            </Link>
          </div>
        )}

        {!loading && data && (
          <>
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    Instance: <span className="font-medium text-[var(--text-primary)]">{data.instanceLabel}</span>
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Expires: <span className="font-mono-tabular">{formatExpiry(data.expiresAt)}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {data.feasible === true && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Feasible</span>
                    </span>
                  )}
                  {data.feasible === false && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-soft-text)]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Infeasible</span>
                    </span>
                  )}
                  <span className="font-mono-tabular inline-flex items-center rounded-full bg-[var(--neutral-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                    Cost: {formatCost(data.travelCost, data.coordinateSource)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    Delivery progress
                  </span>
                  <span className="font-mono-tabular text-[var(--text-secondary)]">
                    {deliveredCount} / {totalStops} delivered ({progressPct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      progressPct === 100
                        ? "bg-[var(--status-feasible)]"
                        : "bg-[var(--accent-solid)]"
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </section>

            <section className="space-y-2.5" aria-label="Ordered stops">
              {data.stops.map((stop) => {
                const isDelivered = deliveredSet.has(stop.order);
                const isDepot = stop.customerId === 0;
                const displayName = stop.name || (isDepot ? "Depot" : `Stop #${stop.customerId}`);
                const windowLabel =
                  data.coordinateSource === "geo"
                    ? formatClockRange(stop.e, stop.l)
                    : `${stop.e}–${stop.l}`;
                const arrivalLabel =
                  stop.arrival === null
                    ? null
                    : data.coordinateSource === "geo"
                      ? formatClockTime(stop.arrival)
                      : String(stop.arrival);
                const serviceLabel =
                  data.coordinateSource === "geo"
                    ? formatDurationCompact(stop.s)
                    : `${stop.s}`;
                const directionsUrl =
                  data.coordinateSource === "geo"
                    ? `https://www.google.com/maps/dir/?api=1&destination=${stop.y},${stop.x}&travelmode=driving`
                    : null;

                return (
                  <article
                    key={`${stop.order}-${stop.customerId}`}
                    className={`rounded-xl border p-4 transition-colors ${
                      isDelivered
                        ? "border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <label className="mt-0.5 flex shrink-0 cursor-pointer items-center">
                        <input
                          type="checkbox"
                          checked={isDelivered}
                          onChange={() => toggleDelivered(stop.order)}
                          aria-label={`Mark ${displayName} delivered`}
                          className="h-5 w-5 cursor-pointer rounded border-[var(--border-control)] accent-[#C8102E]"
                        />
                      </label>

                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`font-mono-tabular inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${
                                isDelivered
                                  ? "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                                  : isDepot
                                    ? "bg-[var(--text-primary)] text-[var(--bg-surface)]"
                                    : "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                              }`}
                            >
                              {stop.order}
                            </span>
                            <h2
                              className={`truncate text-sm font-semibold ${
                                isDelivered
                                  ? "text-[var(--text-secondary)] line-through"
                                  : "text-[var(--text-primary)]"
                              }`}
                            >
                              {displayName}
                            </h2>
                          </div>

                          {isDelivered && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Delivered</span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono-tabular inline-flex items-center gap-1 rounded-md bg-[var(--neutral-soft-bg)] px-2 py-1 text-[var(--neutral-soft-text)]">
                            <Clock className="h-3.5 w-3.5" />
                            <span>Window: {windowLabel}</span>
                          </span>
                          {arrivalLabel && (
                            <span className="font-mono-tabular inline-flex items-center gap-1 rounded-md bg-[var(--info-soft-bg)] px-2 py-1 text-[var(--info-soft-text)]">
                              <Navigation className="h-3.5 w-3.5" />
                              <span>ETA: {arrivalLabel}</span>
                            </span>
                          )}
                          <span className="font-mono-tabular inline-flex items-center gap-1 rounded-md bg-[var(--neutral-soft-bg)] px-2 py-1 text-[var(--neutral-soft-text)]">
                            <span>Service: {serviceLabel}</span>
                          </span>
                        </div>

                        {directionsUrl && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="font-mono-tabular inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                              <MapPin className="h-3.5 w-3.5" />
                              <span>
                                {stop.y.toFixed(5)}, {stop.x.toFixed(5)}
                              </span>
                            </span>
                            <a
                              href={directionsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-solid)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Directions</span>
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
