import { describe, expect, it } from "vitest";
import {
  formatClockRange,
  formatClockTime,
  formatDistanceKm,
  formatDurationCompact,
  formatSignedDurationCompact,
  parseClockTime,
} from "../geo-time";

describe("geo-time formatters and parsers", () => {
  it("formats offsets cleanly relative to 08:00 shift start", () => {
    expect(formatClockTime(0, 28800)).toBe("08:00");
    expect(formatClockTime(1800, 28800)).toBe("08:30");
    expect(formatClockTime(32400, 28800)).toBe("17:00");
    expect(formatClockRange(1800, 6300, 28800)).toBe("08:30–09:45");
  });

  it("formats compact and signed durations and distances", () => {
    expect(formatDurationCompact(0)).toBe("0m");
    expect(formatDurationCompact(45)).toBe("45s");
    expect(formatDurationCompact(300)).toBe("5m");
    expect(formatDurationCompact(4680)).toBe("1h 18m");
    expect(formatSignedDurationCompact(720)).toBe("+12m");
    expect(formatSignedDurationCompact(-180)).toBe("−3m");
    expect(formatDistanceKm(840)).toBe("840 m");
    expect(formatDistanceKm(24640)).toBe("24.6 km");
  });

  it("parses HH:MM clock times, minute strings, and raw seconds", () => {
    expect(parseClockTime("09:30", 28800)).toBe(5400);
    expect(parseClockTime("8:00", 28800)).toBe(0);
    expect(parseClockTime("+2d 14:30", 28800)).toBe(2 * 86400 + 6.5 * 3600);
    expect(parseClockTime("15m", 28800)).toBe(900);
    expect(parseClockTime("3600", 28800)).toBe(3600);
    expect(parseClockTime("invalid", 28800)).toBeNull();
  });

  it("formats multi-day durations compactly when >= 48h", () => {
    expect(formatDurationCompact(112.5 * 3600)).toBe("4d 17h");
    expect(formatDurationCompact(48 * 3600)).toBe("2d");
    expect(formatDurationCompact(36 * 3600)).toBe("36h");
  });
});
