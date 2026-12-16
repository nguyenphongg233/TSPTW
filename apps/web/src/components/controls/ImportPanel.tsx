"use client";

import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, FileText, Upload } from "lucide-react";
import {
  parseInpProblem,
  serializeProblemToInp,
  type Coordinate2D,
  type CustomerWindow,
} from "@tsptw/shared";
import { parseClockTime } from "@/lib/geo-time";
import { useWorkbenchStore, type LoadedInstance } from "../../store/workbench-store";

type ParsePreviewResult =
  | { ok: true; instance: LoadedInstance; modeLabel: string }
  | { ok: false; error: string };

function buildPlaceholderCircularCoords(n: number): Coordinate2D[] {
  const coords: Coordinate2D[] = [{ id: 0, x: 500, y: 500 }];
  const radius = 360;
  for (let id = 1; id <= n; id++) {
    const angle = ((id - 1) / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    coords.push({
      id,
      x: Math.round((500 + radius * Math.cos(angle)) * 100) / 100,
      y: Math.round((500 + radius * Math.sin(angle)) * 100) / 100,
    });
  }
  return coords;
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, "").trim() || "imported_instance";
}

function parseCsvInstance(content: string, label: string): ParsePreviewResult {
  const rawLines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  if (rawLines.length === 0) {
    return { ok: false, error: "CSV content is empty." };
  }

  let startIndex = 0;
  const firstCols = rawLines[0]!.split(",").map((c) => c.trim());
  const looksLikeHeader = firstCols.some((cell) => Number.isNaN(Number(cell)));
  if (looksLikeHeader) {
    startIndex = 1;
  }

  const dataLines = rawLines.slice(startIndex);
  if (dataLines.length === 0) {
    return { ok: false, error: "CSV has a header row but no customer data rows." };
  }

  const normalizedHeaders = firstCols.map((h) => h.toLowerCase());
  const latIdx = normalizedHeaders.findIndex((h) => h === "lat" || h === "latitude");
  const lngIdx = normalizedHeaders.findIndex(
    (h) => h === "lng" || h === "lon" || h === "longitude",
  );

  if (looksLikeHeader && latIdx >= 0 && lngIdx >= 0) {
    const idIdx = normalizedHeaders.findIndex((h) => h === "id" || h === "stop_id");
    const nameIdx = normalizedHeaders.findIndex(
      (h) => h === "name" || h === "label" || h === "stop" || h === "address",
    );
    const openIdx = normalizedHeaders.findIndex(
      (h) => h === "e" || h === "opens" || h === "open" || h === "earliest" || h === "start",
    );
    const closeIdx = normalizedHeaders.findIndex(
      (h) => h === "l" || h === "closes" || h === "close" || h === "latest" || h === "end",
    );
    const svcIdx = normalizedHeaders.findIndex(
      (h) =>
        h === "s" ||
        h === "service" ||
        h === "service_sec" ||
        h === "service_s" ||
        h === "service_min" ||
        h === "svc",
    );
    const serviceInMinutes = svcIdx >= 0 && normalizedHeaders[svcIdx] === "service_min";

    const rawGeoRows: Array<{
      id: number;
      name?: string;
      lat: number;
      lng: number;
      openRaw: string;
      closeRaw: string;
      serviceSec: number;
      lineNum: number;
    }> = [];

    for (let i = 0; i < dataLines.length; i++) {
      const lineNum = i + startIndex + 1;
      const cols = dataLines[i]!.split(",").map((c) => c.trim());
      if (cols.length <= Math.max(latIdx, lngIdx)) {
        return { ok: false, error: `Geo CSV line ${lineNum}: missing lat/lng column.` };
      }
      const id = idIdx >= 0 ? Number(cols[idIdx]) : i;
      const lat = Number(cols[latIdx]);
      const lng = Number(cols[lngIdx]);
      const name = nameIdx >= 0 ? cols[nameIdx] || undefined : undefined;
      if (!Number.isInteger(id) || id < 0) {
        return { ok: false, error: `Geo CSV line ${lineNum}: invalid stop id '${cols[idIdx] ?? ""}'.` };
      }
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        return { ok: false, error: `Geo CSV line ${lineNum}: latitude '${cols[latIdx] ?? ""}' must be between -90 and 90.` };
      }
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        return { ok: false, error: `Geo CSV line ${lineNum}: longitude '${cols[lngIdx] ?? ""}' must be between -180 and 180.` };
      }

      const openRaw = openIdx >= 0 ? (cols[openIdx] ?? "0") : "0";
      const closeRaw = closeIdx >= 0 ? (cols[closeIdx] ?? "28800") : "28800";
      const svcRaw = svcIdx >= 0 ? Number(cols[svcIdx] ?? "0") : 0;
      if (!Number.isFinite(svcRaw) || svcRaw < 0) {
        return { ok: false, error: `Geo CSV line ${lineNum}: invalid service time.` };
      }

      rawGeoRows.push({
        id,
        ...(name ? { name } : {}),
        lat,
        lng,
        openRaw,
        closeRaw,
        serviceSec: Math.round(serviceInMinutes ? svcRaw * 60 : svcRaw),
        lineNum,
      });
    }

    let startTimeSec = 28800;
    const explicitDepotRow = rawGeoRows.find((r) => r.id === 0);
    if (explicitDepotRow && explicitDepotRow.openRaw.includes(":")) {
      const depotClock = parseClockTime(explicitDepotRow.openRaw, 0);
      if (depotClock !== null) {
        startTimeSec = depotClock;
      }
    }

    let geoDepot: Coordinate2D | null = null;
    const stopNames: Record<number, string> = {};
    const geoRows: Array<{
      id: number;
      name?: string;
      lat: number;
      lng: number;
      e: number;
      l: number;
      s: number;
    }> = [];

    for (const row of rawGeoRows) {
      if (row.id === 0) {
        geoDepot = {
          id: 0,
          x: row.lng,
          y: row.lat,
        };
        if (row.name) stopNames[0] = row.name;
        continue;
      }

      const eParsed = row.openRaw.includes(":")
        ? parseClockTime(row.openRaw, startTimeSec)
        : Number(row.openRaw);
      const lParsed = row.closeRaw.includes(":")
        ? parseClockTime(row.closeRaw, startTimeSec)
        : Number(row.closeRaw);

      if (eParsed === null || !Number.isFinite(eParsed) || eParsed < 0) {
        return {
          ok: false,
          error: `Geo CSV line ${row.lineNum}: invalid opening time '${row.openRaw}'.`,
        };
      }
      if (lParsed === null || !Number.isFinite(lParsed) || lParsed < 0) {
        return {
          ok: false,
          error: `Geo CSV line ${row.lineNum}: invalid closing time '${row.closeRaw}'.`,
        };
      }

      const e = Math.round(eParsed);
      const l = Math.round(lParsed);
      const s = row.serviceSec;
      if (e + s > l) {
        return {
          ok: false,
          error: `Geo CSV line ${row.lineNum} (stop #${row.id}): opens + service (${e + s}s) > closes (${l}s).`,
        };
      }
      geoRows.push({
        id: row.id,
        ...(row.name ? { name: row.name } : {}),
        lat: row.lat,
        lng: row.lng,
        e,
        l,
        s,
      });
    }

    if (geoRows.length === 0) {
      return { ok: false, error: "Geo CSV must contain at least 1 customer stop (id >= 1)." };
    }
    if (geoRows.length > 1000) {
      return { ok: false, error: `Geo CSV exceeds maximum N = 1000 (got ${geoRows.length}).` };
    }

    geoRows.sort((a, b) => a.id - b.id);
    const finalGeoDepot: Coordinate2D =
      geoDepot ??
      (() => {
        const avgLat = geoRows.reduce((sum, r) => sum + r.lat, 0) / geoRows.length;
        const avgLng = geoRows.reduce((sum, r) => sum + r.lng, 0) / geoRows.length;
        return {
          id: 0,
          x: Math.round(avgLng * 100000) / 100000,
          y: Math.round(avgLat * 100000) / 100000,
        };
      })();
    if (!stopNames[0]) {
      stopNames[0] = "Depot";
    }

    const customers: CustomerWindow[] = [];
    const coords: Coordinate2D[] = [finalGeoDepot];
    for (let idx = 0; idx < geoRows.length; idx++) {
      const row = geoRows[idx]!;
      const seqId = idx + 1;
      customers.push({ id: seqId, e: row.e, l: row.l, s: row.s });
      coords.push({
        id: seqId,
        x: row.lng,
        y: row.lat,
      });
      if (row.name) {
        stopNames[seqId] = row.name;
      }
    }

    return {
      ok: true,
      modeLabel: "Geo Coordinates (Lat/Lng)",
      instance: {
        label,
        n: customers.length,
        customers,
        coords,
        coordinateSource: "geo",
        bks: null,
        isAsymmetric: true,
        dirty: true,
        geoMeta: {
          distanceMetric: "osrm",
          routeMode: "closed",
          startTimeSec,
          speedKmh: 30,
          circuity: 1.3,
          stopNames,
        },
      },
    };
  }

  let depotCoord: Coordinate2D | null = null;
  const parsedRows: Array<{ id: number; x: number; y: number; e: number; l: number; s: number }> = [];

  for (let i = 0; i < dataLines.length; i++) {
    const lineNum = i + startIndex + 1;
    const cols = dataLines[i]!.split(",").map((c) => c.trim());
    if (cols.length < 6) {
      return {
        ok: false,
        error: `CSV line ${lineNum}: expected 6 columns (id,x,y,e,l,s), got ${cols.length}.`,
      };
    }

    const id = Number(cols[0]);
    const x = Number(cols[1]);
    const y = Number(cols[2]);
    const e = Number(cols[3]);
    const l = Number(cols[4]);
    const s = Number(cols[5]);

    if (!Number.isInteger(id) || id < 0) {
      return { ok: false, error: `CSV line ${lineNum}: invalid node id '${cols[0]}'.` };
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return { ok: false, error: `CSV line ${lineNum}: coordinates x, y must be finite numbers.` };
    }
    if (!Number.isInteger(e) || !Number.isInteger(l) || !Number.isInteger(s) || e < 0 || l < 0 || s < 0) {
      return {
        ok: false,
        error: `CSV line ${lineNum}: e, l, s must be non-negative integers.`,
      };
    }

    if (id === 0) {
      depotCoord = { id: 0, x, y };
      continue;
    }

    if (e + s > l) {
      return {
        ok: false,
        error: `CSV line ${lineNum} (stop #${id}): violates e + s <= l (${e} + ${s} > ${l}).`,
      };
    }

    parsedRows.push({ id, x, y, e, l, s });
  }

  if (parsedRows.length === 0) {
    return { ok: false, error: "CSV must contain at least 1 customer row (id >= 1)." };
  }
  if (parsedRows.length > 1000) {
    return { ok: false, error: `CSV exceeds maximum supported N = 1000 (got ${parsedRows.length}).` };
  }

  parsedRows.sort((a, b) => a.id - b.id);

  if (!depotCoord) {
    const avgX = parsedRows.reduce((sum, r) => sum + r.x, 0) / parsedRows.length;
    const avgY = parsedRows.reduce((sum, r) => sum + r.y, 0) / parsedRows.length;
    depotCoord = { id: 0, x: Math.round(avgX * 100) / 100, y: Math.round(avgY * 100) / 100 };
  }

  const customers: CustomerWindow[] = [];
  const coords: Coordinate2D[] = [depotCoord];

  for (let idx = 0; idx < parsedRows.length; idx++) {
    const row = parsedRows[idx]!;
    const sequentialId = idx + 1;
    customers.push({ id: sequentialId, e: row.e, l: row.l, s: row.s });
    coords.push({ id: sequentialId, x: row.x, y: row.y });
  }

  return {
    ok: true,
    modeLabel: "Explicit 2D",
    instance: {
      label,
      n: customers.length,
      customers,
      coords,
      coordinateSource: "explicit",
      bks: null,
      isAsymmetric: false,
      dirty: true,
    },
  };
}

function parseJsonInstance(content: string, fallbackLabel: string): ParsePreviewResult {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : "syntax error"}`,
    };
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "JSON root must be an object with { label?, nodes?, customers?, coordinates? }.",
    };
  }

  const obj = raw as Record<string, unknown>;
  const label =
    typeof obj.label === "string" && obj.label.trim().length > 0
      ? obj.label.trim()
      : fallbackLabel;

  const customers: CustomerWindow[] = [];
  const coordMap = new Map<number, Coordinate2D>();

  const rawCoords = Array.isArray(obj.coordinates)
    ? obj.coordinates
    : Array.isArray(obj.coords)
      ? obj.coords
      : null;

  if (rawCoords) {
    for (let i = 0; i < rawCoords.length; i++) {
      const pt = rawCoords[i] as Record<string, unknown> | null;
      if (!pt || typeof pt !== "object") {
        return { ok: false, error: `coordinates[${i}] must be an object { id, x, y }.` };
      }
      const id = Number(pt.id);
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (!Number.isInteger(id) || id < 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
        return { ok: false, error: `coordinates[${i}] has invalid id, x, or y.` };
      }
      coordMap.set(id, { id, x, y });
    }
  }

  if (Array.isArray(obj.nodes)) {
    const sortedNodes = [...(obj.nodes as Array<Record<string, unknown>>)].sort(
      (a, b) => Number(a?.id ?? 0) - Number(b?.id ?? 0),
    );
    for (let i = 0; i < sortedNodes.length; i++) {
      const node = sortedNodes[i];
      if (!node || typeof node !== "object") {
        return { ok: false, error: `nodes[${i}] must be an object.` };
      }
      const id = Number(node.id);
      if (!Number.isInteger(id) || id < 0) {
        return { ok: false, error: `nodes[${i}] has invalid id.` };
      }
      if (node.x !== undefined && node.y !== undefined) {
        const x = Number(node.x);
        const y = Number(node.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          return { ok: false, error: `nodes[${i}] (id=${id}) has non-finite x/y coordinates.` };
        }
        coordMap.set(id, { id, x, y });
      }
      if (id === 0) continue;

      const e = Number(node.e ?? 0);
      const l = Number(node.l ?? 0);
      const s = Number(node.s ?? 0);
      if (!Number.isInteger(e) || !Number.isInteger(l) || !Number.isInteger(s) || e < 0 || s < 0) {
        return { ok: false, error: `Node ${id}: e, l, s must be non-negative integers.` };
      }
      if (e + s > l) {
        return {
          ok: false,
          error: `Node ${id} violates e + s <= l (${e} + ${s} > ${l}).`,
        };
      }
      customers.push({ id, e, l, s });
    }
  } else if (Array.isArray(obj.customers)) {
    for (let i = 0; i < obj.customers.length; i++) {
      const c = obj.customers[i] as Record<string, unknown> | null;
      if (!c || typeof c !== "object") {
        return { ok: false, error: `customers[${i}] must be an object.` };
      }
      const id = Number(c.id ?? i + 1);
      const e = Number(c.e);
      const l = Number(c.l);
      const s = Number(c.s);
      if (!Number.isInteger(id) || id < 1) {
        return { ok: false, error: `customers[${i}] must have a positive integer id.` };
      }
      if (!Number.isInteger(e) || !Number.isInteger(l) || !Number.isInteger(s) || e < 0 || s < 0) {
        return { ok: false, error: `Customer ${id}: e, l, s must be non-negative integers.` };
      }
      if (e + s > l) {
        return {
          ok: false,
          error: `Customer ${id} violates e + s <= l (${e} + ${s} > ${l}).`,
        };
      }
      if (c.x !== undefined && c.y !== undefined) {
        const x = Number(c.x);
        const y = Number(c.y);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          coordMap.set(id, { id, x, y });
        }
      }
      customers.push({ id, e, l, s });
    }
  } else {
    return { ok: false, error: "JSON must contain either a 'nodes' or 'customers' array." };
  }

  if (customers.length === 0) {
    return { ok: false, error: "JSON must define at least 1 customer." };
  }
  if (customers.length > 1000) {
    return { ok: false, error: `JSON exceeds maximum supported N = 1000 (got ${customers.length}).` };
  }

  customers.sort((a, b) => a.id - b.id);
  const reindexedCustomers: CustomerWindow[] = customers.map((c, idx) => ({
    ...c,
    id: idx + 1,
  }));

  const n = reindexedCustomers.length;
  const allCustomersHaveCoords = customers.every((c) => coordMap.has(c.id));

  if (allCustomersHaveCoords) {
    const depot = coordMap.get(0) ?? { id: 0, x: 500, y: 500 };
    const coords: Coordinate2D[] = [depot];
    for (let idx = 0; idx < customers.length; idx++) {
      const orig = coordMap.get(customers[idx]!.id)!;
      coords.push({ id: idx + 1, x: orig.x, y: orig.y });
    }

    return {
      ok: true,
      modeLabel: "Explicit 2D",
      instance: {
        label,
        n,
        customers: reindexedCustomers,
        coords,
        coordinateSource: "explicit",
        bks: null,
        isAsymmetric: false,
        dirty: true,
      },
    };
  }

  if (Array.isArray(obj.travelMatrix)) {
    const totalNodes = n + 1;
    const matrix2D = obj.travelMatrix as unknown[];
    if (matrix2D.length !== totalNodes) {
      return {
        ok: false,
        error: `travelMatrix must have ${totalNodes} rows (got ${matrix2D.length}).`,
      };
    }
    const flatMatrix = new Array<number>(totalNodes * totalNodes);
    for (let i = 0; i < totalNodes; i++) {
      const row = matrix2D[i];
      if (!Array.isArray(row) || row.length !== totalNodes) {
        return { ok: false, error: `travelMatrix row ${i} must have ${totalNodes} columns.` };
      }
      for (let j = 0; j < totalNodes; j++) {
        const val = Number(row[j]);
        if (!Number.isInteger(val) || val < 0) {
          return {
            ok: false,
            error: `travelMatrix[${i}][${j}] must be a non-negative integer.`,
          };
        }
        flatMatrix[i * totalNodes + j] = val;
      }
    }

    const rawInp = serializeProblemToInp({
      n,
      customers: reindexedCustomers,
      travelMatrix: flatMatrix,
    });

    return {
      ok: true,
      modeLabel: "Matrix-only (MDS via API)",
      instance: {
        label,
        n,
        customers: reindexedCustomers,
        coords: buildPlaceholderCircularCoords(n),
        coordinateSource: "mds",
        rawInp,
        bks: null,
        dirty: true,
      },
    };
  }

  return {
    ok: false,
    error:
      "JSON is missing 2D coordinates for all customers and has no travelMatrix. Provide x/y coordinates or a travelMatrix.",
  };
}

function parseAutoContent(
  rawText: string,
  fileName: string | null,
): ParsePreviewResult | null {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) return null;

  const label = fileName ? stripExtension(fileName) : "imported_instance";
  const lowerName = fileName?.toLowerCase() ?? "";

  if (lowerName.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return parseJsonInstance(trimmed, label);
  }

  if (lowerName.endsWith(".csv") || trimmed.includes(",")) {
    return parseCsvInstance(trimmed, label);
  }

  const parsed = parseInpProblem(trimmed);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error.message };
  }

  const { n, customers } = parsed.problem;
  return {
    ok: true,
    modeLabel: "Matrix-only (MDS via API)",
    instance: {
      label,
      n,
      customers,
      coords: buildPlaceholderCircularCoords(n),
      coordinateSource: "mds",
      rawInp: trimmed,
      bks: null,
      dirty: true,
    },
  };
}

export function ImportPanel() {
  const status = useWorkbenchStore((s) => s.status);
  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const setLeftTab = useWorkbenchStore((s) => s.setLeftTab);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isLocked = status === "running" || status === "queued";

  const preview = useMemo(
    () => parseAutoContent(rawText, fileName),
    [rawText, fileName],
  );

  const readFile = async (file: File) => {
    const text = await file.text();
    setFileName(file.name);
    setRawText(text);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      void readFile(file);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void readFile(file);
    }
    event.target.value = "";
  };

  const handleLoad = () => {
    if (!preview || !preview.ok || isLocked) return;
    setInstance(preview.instance, null);
    setToast({
      kind: "info",
      text: `Loaded ${preview.instance.label} (N=${preview.instance.n})`,
    });
    setLeftTab("stops");
  };

  const hasContent = rawText.trim().length > 0;

  return (
    <div className="flex h-full flex-col gap-3.5 overflow-y-auto p-4 text-xs text-[var(--text-primary)]">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-[12px] border border-dashed px-4 py-5 text-center transition-colors ${
          isDragging
            ? "border-[var(--accent)] bg-[var(--accent-soft-bg)]"
            : "border-[var(--border-accent)] bg-[var(--accent-soft-bg)]/70 hover:border-[var(--accent)]"
        }`}
      >
        <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-accent)] bg-[#FBE0E3] text-[var(--accent)]">
          <Upload strokeWidth={1.5} className="h-4 w-4" />
        </div>
        <p className="text-[13px] font-medium text-[var(--text-primary)]">
          Drop <span className="font-mono-tabular">.inp</span>,{" "}
          <span className="font-mono-tabular">.csv</span>, or{" "}
          <span className="font-mono-tabular">.json</span> file
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          or click to browse from computer
        </p>
        {fileName && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)]">
            <FileText strokeWidth={1.5} className="h-3 w-3 text-[var(--accent)]" />
            <span className="max-w-[180px] truncate">{fileName}</span>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".inp,.csv,.json,.txt"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      <div className="flex flex-1 flex-col">
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="tsptw-import-textarea"
            className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]"
          >
            PASTE CONTENT
          </label>
          {rawText.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setRawText("");
                setFileName(null);
              }}
              className="cursor-pointer text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
            >
              Clear
            </button>
          )}
        </div>
        <textarea
          id="tsptw-import-textarea"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          spellCheck={false}
          placeholder={`Paste .inp matrix, CSV, Geo CSV (lat/lng), or JSON...\n\nid,name,lat,lng,opens,closes,service_min\n0,HUST Depot,21.0041,105.8438,08:00,18:00,0\n1,Hồ Hoàn Kiếm,21.0285,105.8542,08:30,10:00,5`}
          className="font-code min-h-[150px] flex-1 resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
        />
      </div>

      {preview && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            preview.ok
              ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
              : "border-[var(--danger-soft-text)]/25 bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
          }`}
        >
          {preview.ok ? (
            <CheckCircle2 strokeWidth={1.5} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle strokeWidth={1.5} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <div className="min-w-0 leading-snug">
            {preview.ok ? (
              <span>
                Parsed <strong className="font-mono-tabular">N = {preview.instance.n}</strong>{" "}
                customers &bull; {preview.modeLabel}
              </span>
            ) : (
              <span>{preview.error}</span>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        disabled={!preview?.ok || isLocked}
        onClick={handleLoad}
        className={`h-9 w-full cursor-pointer rounded-lg border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          hasContent && preview?.ok
            ? "border-[var(--cta-primary)] bg-[var(--cta-primary)] text-[var(--cta-primary-text)] hover:bg-[var(--cta-primary-hover)]"
            : "border-[var(--border-accent)] bg-[var(--bg-surface)] text-[var(--accent-soft-text)] hover:bg-[var(--accent-soft-bg)]"
        }`}
      >
        Load Instance
      </button>
    </div>
  );
}
