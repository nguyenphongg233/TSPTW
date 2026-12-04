export const DEFAULT_GEO_START_TIME_SEC = 8 * 3600;

export function formatClockTime(offsetSec: number, startTimeSec = DEFAULT_GEO_START_TIME_SEC): string {
  if (!Number.isFinite(offsetSec) || !Number.isFinite(startTimeSec)) return "—";
  const totalMinutes = Math.round((startTimeSec + offsetSec) / 60);
  const normalizedMin = ((totalMinutes % 1440) + 1440) % 1440;
  const dayOffset = Math.floor(totalMinutes / 1440);
  const hh = String(Math.floor(normalizedMin / 60)).padStart(2, "0");
  const mm = String(normalizedMin % 60).padStart(2, "0");
  return dayOffset > 0 ? `+${dayOffset}d ${hh}:${mm}` : `${hh}:${mm}`;
}

export function formatClockRange(
  opensSec: number,
  closesSec: number,
  startTimeSec = DEFAULT_GEO_START_TIME_SEC,
): string {
  return `${formatClockTime(opensSec, startTimeSec)}–${formatClockTime(closesSec, startTimeSec)}`;
}

export function formatDurationCompact(sec: number | null | undefined): string {
  if (typeof sec !== "number" || !Number.isFinite(sec)) return "—";
  const abs = Math.round(Math.abs(sec));
  const sign = sec < 0 && abs > 0 ? "−" : "";
  if (abs === 0) return "0m";
  if (abs < 60) return `${sign}${abs}s`;
  const totalMin = Math.round(abs / 60);
  if (totalMin >= 48 * 60) {
    const days = Math.floor(totalMin / 1440);
    const remHours = Math.round((totalMin % 1440) / 60);
    if (remHours === 24) return `${sign}${days + 1}d`;
    if (remHours === 0) return `${sign}${days}d`;
    return `${sign}${days}d ${remHours}h`;
  }
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${sign}${mins}m`;
  if (mins === 0) return `${sign}${hours}h`;
  return `${sign}${hours}h ${mins}m`;
}

export function formatSignedDurationCompact(sec: number | null | undefined): string {
  if (typeof sec !== "number" || !Number.isFinite(sec)) return "—";
  const rounded = Math.round(sec);
  if (rounded === 0) return "0m";
  if (rounded < 0) return formatDurationCompact(rounded);
  return `+${formatDurationCompact(rounded)}`;
}

export function parseClockTime(
  raw: string,
  startTimeSec = DEFAULT_GEO_START_TIME_SEC,
): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  const dayHhmmMatch = trimmed.match(/^\+?(\d+)d\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (dayHhmmMatch) {
    const d = Number(dayHhmmMatch[1]);
    const h = Number(dayHhmmMatch[2]);
    const m = Number(dayHhmmMatch[3]);
    const s = dayHhmmMatch[4] ? Number(dayHhmmMatch[4]) : 0;
    if (d < 0 || h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return null;
    const absSec = d * 86400 + h * 3600 + m * 60 + s;
    const rel = absSec - startTimeSec;
    return rel >= 0 ? rel : null;
  }

  const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hhmmMatch) {
    const h = Number(hhmmMatch[1]);
    const m = Number(hhmmMatch[2]);
    const s = hhmmMatch[3] ? Number(hhmmMatch[3]) : 0;
    if (h < 0 || h > 47 || m < 0 || m > 59 || s < 0 || s > 59) return null;
    const absSec = h * 3600 + m * 60 + s;
    const rel = absSec - startTimeSec;
    return rel >= 0 ? rel : absSec + 86400 - startTimeSec;
  }

  const minMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*m(?:in)?$/);
  if (minMatch) {
    const val = Math.round(Number(minMatch[1]) * 60);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*s?$/);
  if (secMatch) {
    const val = Math.round(Number(secMatch[1]));
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  return null;
}

export function formatDistanceKm(meters: number | null | undefined): string {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters < 0) return "—";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
