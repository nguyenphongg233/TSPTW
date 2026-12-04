import fs from "node:fs";
import path from "node:path";
import {
  PRESET_NAME_REGEX,
  PRESET_SUITE_REGEX,
  parseInpProblem,
  type ParsedProblem,
  type PresetCatalogResponse,
  type PresetSummary,
} from "@tsptw/shared";

export interface ResolvedPreset {
  summary: PresetSummary;
  filePath: string;
}

interface GeneratedRefRow {
  n: number;
  type: string;
  plantedTravelCost: number | null;
}

interface LitRefRow {
  nOrig: number;
  nClosed: number;
  bksClosed: number | null;
  bksOpen: number | null;
}

function readFirstIntToken(filePath: string): number {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    const header = buf.toString("utf8", 0, bytesRead).trim();
    const first = header.split(/\s+/)[0];
    const parsed = first ? Number.parseInt(first, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } finally {
    fs.closeSync(fd);
  }
}

function parseGeneratedCsv(csvPath: string): Map<string, GeneratedRefRow> {
  const map = new Map<string, GeneratedRefRow>();
  if (!fs.existsSync(csvPath)) return map;
  const lines = fs.readFileSync(csvPath, "utf8").split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]?.trim();
    if (!line) continue;
    const cols = line.split(",");
    if (cols.length < 6) continue;
    const filename = cols[0]!.trim();
    const name = filename.endsWith(".inp") ? filename.slice(0, -4) : filename;
    const n = Number.parseInt(cols[1]!.trim(), 10);
    const type = cols[2]!.trim();
    const cost = Number.parseInt(cols[5]!.trim(), 10);
    map.set(name, {
      n: Number.isFinite(n) ? n : 0,
      type,
      plantedTravelCost: Number.isFinite(cost) ? cost : null,
    });
  }
  return map;
}

function parseLitBksCsv(csvPath: string): Map<string, LitRefRow> {
  const map = new Map<string, LitRefRow>();
  if (!fs.existsSync(csvPath)) return map;
  const lines = fs.readFileSync(csvPath, "utf8").split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]?.trim();
    if (!line) continue;
    const cols = line.split(",");
    if (cols.length < 6) continue;
    const suite = cols[0]!.trim();
    const instance = cols[1]!.trim();
    const nOrig = Number.parseInt(cols[2]!.trim(), 10);
    const nClosed = Number.parseInt(cols[3]!.trim(), 10);
    const bksClosed = Number.parseInt(cols[4]!.trim(), 10);
    const bksOpen = Number.parseInt(cols[5]!.trim(), 10);
    map.set(`${suite}/${instance}`, {
      nOrig: Number.isFinite(nOrig) ? nOrig : 0,
      nClosed: Number.isFinite(nClosed) ? nClosed : 0,
      bksClosed: Number.isFinite(bksClosed) ? bksClosed : null,
      bksOpen: Number.isFinite(bksOpen) ? bksOpen : null,
    });
  }
  return map;
}

function deriveTightnessFromName(name: string): string | null {
  if (name.includes("_tight_")) return "tight";
  if (name.includes("_med_")) return "med";
  if (name.includes("_wide_")) return "wide";
  const wMatch = name.match(/w(\d+)/i);
  if (wMatch) return `w${wMatch[1]}`;
  return null;
}

export class PresetLoader {
  private readonly resolvedDataRoot: string;
  private readonly allowlist = new Map<string, ResolvedPreset>();
  private readonly suitesOrder: string[] = [];
  private readonly bySuite = new Map<string, PresetSummary[]>();

  constructor(dataRoot: string) {
    this.resolvedDataRoot = path.resolve(dataRoot);
    this.indexAll();
  }

  private addEntry(suite: string, summary: PresetSummary, absFilePath: string): void {
    const normalizedPath = path.resolve(absFilePath);
    if (!normalizedPath.startsWith(this.resolvedDataRoot + path.sep)) {
      return;
    }
    const key = `${suite}/${summary.name}`;
    this.allowlist.set(key, { summary, filePath: normalizedPath });
    let list = this.bySuite.get(suite);
    if (!list) {
      list = [];
      this.bySuite.set(suite, list);
      this.suitesOrder.push(suite);
    }
    list.push(summary);
  }

  private indexAll(): void {
    const genDir = path.join(this.resolvedDataRoot, "input");
    const genCsv = parseGeneratedCsv(path.join(genDir, "reference_costs.csv"));
    if (fs.existsSync(genDir)) {
      const files = fs
        .readdirSync(genDir)
        .filter((f) => f.endsWith(".inp"))
        .sort();
      for (const file of files) {
        const name = file.slice(0, -4);
        const fullPath = path.join(genDir, file);
        const ref = genCsv.get(name);
        const n = ref && ref.n > 0 ? ref.n : readFirstIntToken(fullPath);
        if (n <= 0) continue;
        this.addEntry(
          "generated",
          {
            suite: "generated",
            name,
            n,
            bks: ref?.plantedTravelCost ?? null,
            tightness: ref?.type ?? deriveTightnessFromName(name),
            routeMode: "open",
          },
          fullPath,
        );
      }
    }

    const litRoot = path.join(this.resolvedDataRoot, "lit_inp");
    const litCsv = parseLitBksCsv(path.join(litRoot, "lit_bks_reference.csv"));
    const families = ["AFG", "Dumas", "GendreauDumasExtended", "OhlmannThomas", "SilvaUrrutia"];

    for (const mode of ["open", "closed"] as const) {
      const modeDir = path.join(litRoot, mode);
      if (!fs.existsSync(modeDir)) continue;
      for (const family of families) {
        const famDir = path.join(modeDir, family);
        if (!fs.existsSync(famDir)) continue;
        const suiteId = `lit_${mode}_${family}`;
        const files = fs
          .readdirSync(famDir)
          .filter((f) => f.endsWith(".inp"))
          .sort();
        for (const file of files) {
          const name = file.slice(0, -4);
          const fullPath = path.join(famDir, file);
          const ref = litCsv.get(`${family}/${name}`);
          const n =
            ref && (mode === "closed" ? ref.nClosed : ref.nOrig) > 0
              ? mode === "closed"
                ? ref.nClosed
                : ref.nOrig
              : readFirstIntToken(fullPath);
          if (n <= 0) continue;
          this.addEntry(
            suiteId,
            {
              suite: suiteId,
              name,
              n,
              bks: ref ? (mode === "closed" ? ref.bksClosed : ref.bksOpen) : null,
              tightness: deriveTightnessFromName(name),
              routeMode: mode,
            },
            fullPath,
          );
        }
      }
    }
  }

  getCatalog(): PresetCatalogResponse {
    const suites = this.suitesOrder.map((suite) => {
      const instances = this.bySuite.get(suite) ?? [];
      return { suite, count: instances.length, instances };
    });
    return {
      suites,
      totalInstances: this.allowlist.size,
    };
  }

  resolvePreset(suite: string, name: string): ResolvedPreset | null {
    if (!PRESET_SUITE_REGEX.test(suite) || !PRESET_NAME_REGEX.test(name)) {
      return null;
    }
    if (suite.includes("..") || name.includes("..")) {
      return null;
    }
    const resolved = this.allowlist.get(`${suite}/${name}`);
    if (!resolved) return null;
    const realTarget = path.resolve(resolved.filePath);
    if (!realTarget.startsWith(this.resolvedDataRoot + path.sep)) {
      return null;
    }
    return resolved;
  }

  loadPresetProblem(suite: string, name: string, maxN = 1000): {
    resolved: ResolvedPreset;
    problem: ParsedProblem;
    rawContent: string;
  } | null {
    const resolved = this.resolvePreset(suite, name);
    if (!resolved) return null;
    const rawContent = fs.readFileSync(resolved.filePath, "utf8");
    const parsed = parseInpProblem(rawContent, { maxN });
    if (!parsed.ok) return null;
    return { resolved, problem: parsed.problem, rawContent };
  }
}
