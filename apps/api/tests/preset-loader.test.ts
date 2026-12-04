import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PresetLoader } from "../src/services/preset-loader.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_ROOT = path.resolve(__dirname, "../../../data");

describe("PresetLoader security and benchmark indexing", () => {
  const loader = new PresetLoader(DATA_ROOT);

  it("indexes generated and literature open/closed suites with BKS values", () => {
    const catalog = loader.getCatalog();
    expect(catalog.totalInstances).toBeGreaterThan(50);

    const genSuite = catalog.suites.find((s) => s.suite === "generated");
    expect(genSuite).toBeDefined();
    expect(genSuite!.count).toBeGreaterThanOrEqual(30);

    const n50 = loader.loadPresetProblem("generated", "n50_01");
    expect(n50).not.toBeNull();
    expect(n50!.problem.n).toBe(50);
    expect(n50!.resolved.summary.bks).toBeTypeOf("number");

    const litSuite = catalog.suites.find((s) => s.suite === "lit_open_Dumas");
    expect(litSuite).toBeDefined();
    expect(litSuite!.count).toBeGreaterThan(0);
  });

  it("rejects path traversal, encoded slashes, absolute paths, and unknown suites", () => {
    const attacks: Array<[string, string]> = [
      ["..", "etc/passwd"],
      ["generated", "../lit_inp/lit_bks_reference"],
      ["generated", "..%2F..%2Fetc%2Fpasswd"],
      ["/etc", "passwd"],
      ["generated", "/etc/passwd"],
      ["unknown_suite", "n50_01"],
      ["generated", "nonexistent_instance"],
    ];

    for (const [suite, name] of attacks) {
      expect(loader.resolvePreset(suite, name)).toBeNull();
      expect(loader.loadPresetProblem(suite, name)).toBeNull();
    }
  });
});
