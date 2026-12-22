import { describe, expect, it } from "vitest";
import { generateRandomInstance } from "../random-instance";

describe("generateRandomInstance", () => {
  it("is deterministic for a given seed and satisfies e + s <= l", () => {
    const a = generateRandomInstance({
      mode: "2d",
      count: 10,
      tightness: "tight",
      routeMode: "open",
      seed: 123,
    });
    const b = generateRandomInstance({
      mode: "2d",
      count: 10,
      tightness: "tight",
      routeMode: "open",
      seed: 123,
    });

    expect(a.n).toBe(10);
    expect(a.coords.length).toBe(11);
    expect(a.customers).toEqual(b.customers);
    for (const c of a.customers) {
      expect(c.e).toBeGreaterThanOrEqual(0);
      expect(c.s).toBeGreaterThanOrEqual(0);
      expect(c.e + c.s).toBeLessThanOrEqual(c.l);
    }
  });

  it("generates geo instances with city metadata and stop names", () => {
    const inst = generateRandomInstance({
      mode: "geo",
      city: "hcmc",
      count: 25,
      tightness: "medium",
      routeMode: "closed",
      seed: 7,
    });

    expect(inst.coordinateSource).toBe("geo");
    expect(inst.n).toBe(25);
    expect(inst.geoMeta?.city).toBe("TP. Hồ Chí Minh");
    expect(inst.geoMeta?.routeMode).toBe("closed");
    expect(Object.keys(inst.geoMeta?.stopNames ?? {}).length).toBe(26);
  });

  it("generates 50-stop instances with wider windows than tight", () => {
    const tight = generateRandomInstance({
      mode: "2d",
      count: 50,
      tightness: "tight",
      routeMode: "open",
      seed: 9,
    });
    const wide = generateRandomInstance({
      mode: "2d",
      count: 50,
      tightness: "wide",
      routeMode: "open",
      seed: 9,
    });

    const avgWidth = (arr: typeof tight.customers) =>
      arr.reduce((sum, c) => sum + (c.l - c.e), 0) / arr.length;
    expect(avgWidth(wide.customers)).toBeGreaterThan(avgWidth(tight.customers));
  });
});
