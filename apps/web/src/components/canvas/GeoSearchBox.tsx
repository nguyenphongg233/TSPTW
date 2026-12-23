"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { GeoSearchResponseSchema, type GeoSearchResult } from "@tsptw/shared";
import { getApiBaseUrl } from "../../lib/api-client";
import { useWorkbenchStore } from "../../store/workbench-store";

function roundCoord(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}

export function GeoSearchBox() {
  const instance = useWorkbenchStore((s) => s.instance);
  const addGeoNode = useWorkbenchStore((s) => s.addGeoNode);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeoSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      abortRef.current = null;
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      setOpen(true);

      const url = `${getApiBaseUrl()}/api/v1/geo/search?q=${encodeURIComponent(trimmed)}&limit=5`;
      void fetch(url, { credentials: "include", signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`Search failed (${res.status})`);
          }
          const json: unknown = await res.json();
          const parsed = GeoSearchResponseSchema.safeParse(json);
          if (!parsed.success) {
            throw new Error("Unexpected search response");
          }
          setResults(parsed.data.results);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setResults([]);
          setError(err instanceof Error ? err.message : "Unable to search places");
          setLoading(false);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleSelectResult = (result: GeoSearchResult) => {
    const lng = roundCoord(result.lng);
    const lat = roundCoord(result.lat);

    const hadDepot = Boolean(
      instance?.coordinateSource === "geo" && instance.coords.some((pt) => pt.id === 0),
    );
    addGeoNode(lng, lat, result.shortName);

    setToast({
      kind: "info",
      text: hadDepot ? `Added "${result.shortName}"` : `Set Depot: "${result.shortName}"`,
    });
    setQuery("");
    setResults([]);
    setOpen(false);
    setError(null);
  };

  const showDropdown = open && query.trim().length >= 2;

  return (
    <div
      ref={containerRef}
      data-testid="geo-search-box"
      className="absolute top-12 left-3 z-20 w-[min(300px,calc(100%-2rem))]"
    >
      <div className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 shadow-sm">
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--text-secondary)]" />
        ) : (
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
        )}
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open && e.target.value.trim().length >= 2) {
              setOpen(true);
            }
          }}
          onFocus={() => {
            if (query.trim().length >= 2) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder="Search address to add stop..."
          aria-label="Search place to add stop"
          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
        />
        {query.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setOpen(false);
              setError(null);
            }}
            aria-label="Clear search"
            className="shrink-0 rounded p-0.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          role="listbox"
          aria-label="Place search results"
          className="mt-1.5 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-md"
        >
          {loading && results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-[var(--text-secondary)]">
              Searching places...
            </div>
          ) : error ? (
            <div className="bg-[var(--danger-soft-bg)] px-3 py-2.5 text-xs text-[var(--danger-soft-text)]">
              {error}
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-[var(--text-secondary)]">
              No matching places found.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {results.map((result, idx) => (
                <li key={`${result.lat}-${result.lng}-${idx}`}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => handleSelectResult(result)}
                    className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-solid)]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {result.shortName}
                      </div>
                      <div className="truncate text-xs text-[var(--text-secondary)]">
                        {result.displayName}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
