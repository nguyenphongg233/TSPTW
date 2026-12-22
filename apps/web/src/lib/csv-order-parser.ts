export type CsvOrderRowStatus = "ready" | "needs_geocoding" | "error";

export interface ParsedCsvOrderRow {
  rowNumber: number;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  e: number;
  l: number;
  s: number;
  status: CsvOrderRowStatus;
  error: string | null;
}

export const DEFAULT_CSV_START_TIME_SEC = 28800;
export const DEFAULT_CSV_WINDOW_END_SEC = 32400;

export const SAMPLE_CSV_CONTENT = [
  "name,address,lat,lng,e,l,s",
  'Kho Bách Khoa (Depot),"1 Đại Cồ Việt, Hai Bà Trưng, Hà Nội",21.0056,105.8431,08:00,18:00,0',
  'Hồ Hoàn Kiếm,"Đinh Tiên Hoàng, Hoàn Kiếm, Hà Nội",21.0285,105.8542,08:30,10:00,300',
  'Khách hàng Cầu Giấy,"144 Xuân Thủy, Cầu Giấy, Hà Nội",,,09:00,11:30,600',
  'Khách hàng Đống Đa,"12 Chùa Bộc, Đống Đa, Hà Nội",21.0074,105.8286,09:30,12:00,420',
  'Khách hàng Tây Hồ,"58 Xuân Diệu, Tây Hồ, Hà Nội",,,10:00,13:00,300',
].join("\n");

type ColumnKey = "name" | "address" | "lat" | "lng" | "e" | "l" | "s";

const HEADER_ALIASES: Record<ColumnKey, readonly string[]> = {
  name: ["name", "customer", "label", "customername", "stop", "stopname"],
  address: ["address", "addr", "street", "location"],
  lat: ["lat", "latitude", "y"],
  lng: ["lng", "lon", "long", "longitude", "x"],
  e: ["e", "open", "opens", "earliest", "twstart", "start"],
  l: ["l", "close", "closes", "latest", "twend", "end"],
  s: ["s", "service", "servicetime", "duration", "dwell"],
};

function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function parseRfc4180Csv(input: string): string[][] {
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim().length > 0)) {
    rows.push(row);
  }

  return rows;
}

function parseOrderTimeSec(
  raw: string | undefined,
  startTimeSec: number,
  fallbackSec: number,
  isDuration: boolean,
): number | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return fallbackSec;

  const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hhmmMatch) {
    const hours = Number(hhmmMatch[1]);
    const minutes = Number(hhmmMatch[2]);
    const seconds = hhmmMatch[3] ? Number(hhmmMatch[3]) : 0;
    if (
      !Number.isInteger(hours) ||
      !Number.isInteger(minutes) ||
      !Number.isInteger(seconds) ||
      hours < 0 ||
      hours > 47 ||
      minutes < 0 ||
      minutes > 59 ||
      seconds < 0 ||
      seconds > 59
    ) {
      return null;
    }
    const absoluteSec = hours * 3600 + minutes * 60 + seconds;
    return isDuration ? Math.max(0, absoluteSec) : Math.max(0, absoluteSec - startTimeSec);
  }

  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) return null;
    return Math.max(0, Math.round(numeric));
  }

  return null;
}

function parseCoordinate(raw: string | undefined, min: number, max: number): number | null | "invalid" {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return "invalid";
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < min || value > max) return "invalid";
  return Math.round(value * 100_000) / 100_000;
}

function resolveColumnMap(headers: string[]): Partial<Record<ColumnKey, number>> {
  const map: Partial<Record<ColumnKey, number>> = {};
  headers.forEach((rawHeader, index) => {
    const normalized = normalizeHeader(rawHeader);
    (Object.keys(HEADER_ALIASES) as ColumnKey[]).forEach((key) => {
      if (map[key] !== undefined) return;
      if (HEADER_ALIASES[key].includes(normalized)) {
        map[key] = index;
      }
    });
  });
  return map;
}

export function parseCsvOrders(
  csvText: string,
  startTimeSec: number = DEFAULT_CSV_START_TIME_SEC,
): ParsedCsvOrderRow[] {
  if (!csvText || !csvText.trim()) return [];
  const table = parseRfc4180Csv(csvText);
  if (table.length < 2) return [];

  const headerRow = table[0];
  if (!headerRow) return [];

  const colMap = resolveColumnMap(headerRow);
  const hasAnyRecognizedColumn = Object.keys(colMap).length > 0;
  if (!hasAnyRecognizedColumn) return [];

  const safeStartTime = Number.isFinite(startTimeSec) && startTimeSec >= 0 ? startTimeSec : DEFAULT_CSV_START_TIME_SEC;
  const results: ParsedCsvOrderRow[] = [];

  for (let i = 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    const getCell = (key: ColumnKey): string => {
      const idx = colMap[key];
      if (idx === undefined) return "";
      return (cells[idx] ?? "").trim();
    };

    const rawName = getCell("name");
    const address = getCell("address").replace(/,?\s*\r?\n\s*/g, ", ").trim();
    const rawLat = getCell("lat");
    const rawLng = getCell("lng");
    const rawE = getCell("e");
    const rawL = getCell("l");
    const rawS = getCell("s");

    const latParsed = parseCoordinate(rawLat, -90, 90);
    const lngParsed = parseCoordinate(rawLng, -180, 180);
    const eParsed = parseOrderTimeSec(rawE, safeStartTime, 0, false);
    const lParsed = parseOrderTimeSec(rawL, safeStartTime, DEFAULT_CSV_WINDOW_END_SEC, false);
    const sParsed = parseOrderTimeSec(rawS, safeStartTime, 0, true);

    const errors: string[] = [];

    let lat: number | null = null;
    let lng: number | null = null;

    if (latParsed === "invalid") {
      errors.push(`Invalid latitude "${rawLat}"`);
    } else {
      lat = latParsed;
    }

    if (lngParsed === "invalid") {
      errors.push(`Invalid longitude "${rawLng}"`);
    } else {
      lng = lngParsed;
    }

    if (latParsed !== "invalid" && lngParsed !== "invalid") {
      if ((lat === null) !== (lng === null)) {
        errors.push("Both latitude and longitude are required when providing coordinates");
      } else if (lat === null && lng === null && !address) {
        errors.push("Missing coordinates and address");
      }
    }

    if (eParsed === null) {
      errors.push(`Invalid earliest time "${rawE}"`);
    }
    if (lParsed === null) {
      errors.push(`Invalid latest time "${rawL}"`);
    }
    if (sParsed === null) {
      errors.push(`Invalid service duration "${rawS}"`);
    }

    const e = eParsed ?? 0;
    const l = lParsed ?? DEFAULT_CSV_WINDOW_END_SEC;
    const s = sParsed ?? 0;

    if (eParsed !== null && lParsed !== null && l < e) {
      errors.push("Latest time must be >= earliest time");
    } else if (eParsed !== null && lParsed !== null && sParsed !== null && e + s > l) {
      errors.push("Earliest + service time exceeds latest time");
    }

    let status: CsvOrderRowStatus;
    if (errors.length > 0) {
      status = "error";
    } else if (lat !== null && lng !== null) {
      status = "ready";
    } else {
      status = "needs_geocoding";
    }

    results.push({
      rowNumber: i,
      name: rawName || `Stop #${i}`,
      address,
      lat,
      lng,
      e,
      l,
      s,
      status,
      error: errors.length > 0 ? errors.join("; ") : null,
    });
  }

  return results;
}
