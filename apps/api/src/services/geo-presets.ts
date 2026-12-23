import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GeoPresetDetailSchema, type GeoPresetDetail, type GeoPresetSummary } from "@tsptw/shared";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveGeoSubdir(subdir: "featured" | "provinces"): string | null {
  const candidates = [
    process.env.DATA_ROOT ? path.join(process.env.DATA_ROOT, "geo", subdir) : "",
    path.resolve(__dirname, "../../../../data/geo", subdir),
    path.resolve(__dirname, "../../../data/geo", subdir),
    path.resolve(process.cwd(), "data/geo", subdir),
    path.resolve(process.cwd(), "../../data/geo", subdir),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

function loadPresetsFromDir(dir: string | null, filePattern: RegExp): GeoPresetDetail[] {
  if (!dir) return [];
  const items: GeoPresetDetail[] = [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => filePattern.test(f))
    .sort();
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    const parsed = GeoPresetDetailSchema.safeParse(raw);
    if (parsed.success) {
      items.push(parsed.data);
    }
  }
  return items;
}

let cachedAllPresets: GeoPresetDetail[] | null = null;
let cachedPresetMap: Map<string, GeoPresetDetail> | null = null;

function ensureLoadedPresets(): {
  list: GeoPresetDetail[];
  byName: Map<string, GeoPresetDetail>;
} {
  if (cachedAllPresets && cachedPresetMap) {
    return { list: cachedAllPresets, byName: cachedPresetMap };
  }

  const featuredPresets = loadPresetsFromDir(resolveGeoSubdir("featured"), /\.json$/i);
  const provincePresets = loadPresetsFromDir(resolveGeoSubdir("provinces"), /^vn_\d+.*\.json$/i);

  cachedAllPresets = [...featuredPresets, ...provincePresets];
  cachedPresetMap = new Map(cachedAllPresets.map((p) => [p.name, p]));
  return { list: cachedAllPresets, byName: cachedPresetMap };
}

export function listGeoPresets(): GeoPresetSummary[] {
  return ensureLoadedPresets().list.map(({
    nodes: _nodes,
    defaultSpeedKmh: _speed,
    defaultCircuity: _circuity,
    ...summary
  }) => summary);
}

export function getGeoPreset(name: string): GeoPresetDetail | null {
  return ensureLoadedPresets().byName.get(name) ?? null;
}
