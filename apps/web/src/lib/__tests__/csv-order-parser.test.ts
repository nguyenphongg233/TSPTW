import { describe, expect, it } from "vitest";
import { parseCsvOrders, SAMPLE_CSV_CONTENT } from "../csv-order-parser";

describe("parseCsvOrders", () => {
  it("strips UTF-8 BOM and parses case-insensitive header aliases", () => {
    const csv = [
      "\uFEFFCustomer,Addr,Latitude,Longitude,Open,Close,Duration",
      "Kho Tổng,Số 1 Đại Cồ Việt,21.0056,105.8431,08:00,17:00,0",
      "Đơn 1,Hồ Hoàn Kiếm,21.0285,105.8542,09:00,10:30,300",
    ].join("\n");

    const rows = parseCsvOrders(csv, 28800);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      rowNumber: 1,
      name: "Kho Tổng",
      address: "Số 1 Đại Cồ Việt",
      lat: 21.0056,
      lng: 105.8431,
      e: 0,
      l: 32400,
      s: 0,
      status: "ready",
      error: null,
    });
    expect(rows[1]?.status).toBe("ready");
    expect(rows[1]?.e).toBe(3600);
    expect(rows[1]?.l).toBe(9000);
    expect(rows[1]?.s).toBe(300);
  });

  it("handles RFC-4180 quoted Vietnamese addresses with commas, escaped quotes, and newlines", () => {
    const csv = [
      "name,address,e,l,s",
      '"Cửa hàng ""Phố Cổ""","24 Hàng Đào, Hoàn Kiếm,\nHà Nội, Việt Nam",08:30,11:00,600',
    ].join("\n");

    const rows = parseCsvOrders(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('Cửa hàng "Phố Cổ"');
    expect(rows[0]?.address).toBe("24 Hàng Đào, Hoàn Kiếm, Hà Nội, Việt Nam");
    expect(rows[0]?.status).toBe("needs_geocoding");
    expect(rows[0]?.lat).toBeNull();
    expect(rows[0]?.lng).toBeNull();
    expect(rows[0]?.e).toBe(1800);
    expect(rows[0]?.l).toBe(10800);
  });

  it("supports HH:MM clamping >= 0 relative to startTimeSec and raw seconds", () => {
    const csv = [
      "label,lat,lng,earliest,latest,service",
      "Early Clamp,21.01,105.84,07:30,09:15,120",
      "Seconds Row,21.02,105.85,600,7200,300",
    ].join("\n");

    const rows = parseCsvOrders(csv, 28800);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.e).toBe(0);
    expect(rows[0]?.l).toBe(4500);
    expect(rows[0]?.s).toBe(120);
    expect(rows[1]?.e).toBe(600);
    expect(rows[1]?.l).toBe(7200);
    expect(rows[1]?.s).toBe(300);
  });

  it("flags missing, invalid coordinates, and inconsistent time windows as error rows", () => {
    const csv = [
      "name,address,lat,lng,e,l,s",
      "Missing All,,,,,,",
      "Only Lat,,21.01,,08:00,10:00,0",
      "Bad Coords,,999,abc,08:00,10:00,0",
      "Bad Window,12 Chùa Bộc,21.0074,105.8286,11:00,09:00,0",
      "Service Overflow,12 Chùa Bộc,21.0074,105.8286,09:00,09:10,900",
      "Bad Time,12 Chùa Bộc,21.0074,105.8286,notatime,10:00,0",
    ].join("\n");

    const rows = parseCsvOrders(csv, 28800);
    expect(rows).toHaveLength(6);
    rows.forEach((row) => {
      expect(row.status).toBe("error");
      expect(row.error).toBeTruthy();
    });
    expect(rows[0]?.error).toContain("Missing coordinates and address");
    expect(rows[1]?.error).toContain("Both latitude and longitude");
    expect(rows[2]?.error).toContain("Invalid latitude");
    expect(rows[2]?.error).toContain("Invalid longitude");
    expect(rows[3]?.error).toContain("Latest time must be >=");
    expect(rows[4]?.error).toContain("exceeds latest time");
    expect(rows[5]?.error).toContain("Invalid earliest time");
  });

  it("parses SAMPLE_CSV_CONTENT cleanly with zero error rows", () => {
    const rows = parseCsvOrders(SAMPLE_CSV_CONTENT, 28800);
    expect(rows.length).toBe(5);
    expect(rows.filter((r) => r.status === "error")).toHaveLength(0);
    expect(rows.some((r) => r.status === "ready")).toBe(true);
    expect(rows.some((r) => r.status === "needs_geocoding")).toBe(true);
  });

  it("returns empty array for empty or unrecognized CSV input", () => {
    expect(parseCsvOrders("")).toEqual([]);
    expect(parseCsvOrders("foo,bar\n1,2")).toEqual([]);
  });
});
