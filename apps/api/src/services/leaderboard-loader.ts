import fs from "node:fs";
import path from "node:path";

export interface LeaderboardRow {
  suite: string;
  instance: string;
  presetSuite: string | null;
  n: number;
  refCost: number | null;
  alnsFeas: boolean;
  alnsCost: number | null;
  alnsGapPct: number | null;
  alnsTtbSec: number | null;
  alnsRamMb: number | null;
  gvnsFeas: boolean;
  gvnsCost: number | null;
  gvnsGapPct: number | null;
  ortoolsFeas: boolean;
  ortoolsCost: number | null;
  ortoolsGapPct: number | null;
  beatsBks: boolean;
  beatsGvns: boolean;
  beatsOrtools: boolean;
}

export interface HeadToHeadStats {
  total: number;
  wins: number;
  ties: number;
  losses: number;
}

export interface LeaderboardResponse {
  available: boolean;
  totalInstances: number;
  alnsFeasibleCount: number;
  bksBreakthroughCount: number;
  vsGvns: HeadToHeadStats;
  vsOrtools: HeadToHeadStats;
  suites: string[];
  rows: LeaderboardRow[];
}

function parseNum(raw: string | undefined): number | null {
  if (!raw || raw.trim().length === 0) return null;
  const val = Number(raw.trim());
  return Number.isFinite(val) ? val : null;
}

function mapCsvSuiteToPresetSuite(csvSuite: string): string | null {
  switch (csvSuite) {
    case "AFG":
      return "lit_closed_AFG";
    case "Dumas":
      return "lit_closed_Dumas";
    case "GendreauDumasExtended":
      return "lit_closed_GendreauDumasExtended";
    case "OhlmannThomas":
      return "lit_closed_OhlmannThomas";
    case "SilvaUrrutia":
      return "lit_closed_SilvaUrrutia";
    case "Generated_N1000":
    case "Generated_Other":
      return "generated";
    default:
      return null;
  }
}

let cachedLeaderboard: LeaderboardResponse | null = null;

export function loadBenchmarkLeaderboard(repoRoot: string): LeaderboardResponse {
  if (cachedLeaderboard) return cachedLeaderboard;

  const csvPath = path.join(repoRoot, "results", "bench_120s", "comparison_merged.csv");
  if (!fs.existsSync(csvPath)) {
    return {
      available: false,
      totalInstances: 0,
      alnsFeasibleCount: 0,
      bksBreakthroughCount: 0,
      vsGvns: { total: 0, wins: 0, ties: 0, losses: 0 },
      vsOrtools: { total: 0, wins: 0, ties: 0, losses: 0 },
      suites: [],
      rows: [],
    };
  }

  const raw = fs.readFileSync(csvPath, "utf8");
  const lines = raw.trim().split(/\r?\n/);
  const rows: LeaderboardRow[] = [];
  const suiteSet = new Set<string>();

  const vsGvns: HeadToHeadStats = { total: 0, wins: 0, ties: 0, losses: 0 };
  const vsOrtools: HeadToHeadStats = { total: 0, wins: 0, ties: 0, losses: 0 };
  let alnsFeasibleCount = 0;
  let bksBreakthroughCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!.split(",");
    if (cols.length < 27) continue;

    const suite = cols[0]!.trim();
    const instance = cols[1]!.trim();
    const n = parseNum(cols[2]);
    const alnsFeasRaw = parseNum(cols[4]);
    if (n === null || alnsFeasRaw === null) continue;

    const refCost = parseNum(cols[3]);
    const alnsFeas = alnsFeasRaw === 1;
    const alnsCost = parseNum(cols[5]);
    const alnsGapPct = parseNum(cols[6]);
    const alnsTtbSec = parseNum(cols[7]);
    const alnsRamMb = parseNum(cols[8]);

    const gvnsFeas = parseNum(cols[14]) === 1;
    const gvnsCost = parseNum(cols[15]);
    const gvnsGapPct = parseNum(cols[16]);

    const ortoolsFeas = parseNum(cols[24]) === 1;
    const ortoolsCost = parseNum(cols[25]);
    const ortoolsGapPct = parseNum(cols[26]);

    if (alnsFeas) alnsFeasibleCount++;

    const beatsBks =
      alnsFeas &&
      alnsCost !== null &&
      refCost !== null &&
      refCost > 0 &&
      alnsCost < refCost;
    if (beatsBks && !suite.startsWith("Generated")) {
      bksBreakthroughCount++;
    }

    let beatsGvns = false;
    vsGvns.total++;
    if (alnsFeas && !gvnsFeas) {
      vsGvns.wins++;
      beatsGvns = true;
    } else if (!alnsFeas && gvnsFeas) {
      vsGvns.losses++;
    } else if (alnsFeas && gvnsFeas && alnsCost !== null && gvnsCost !== null) {
      if (alnsCost < gvnsCost) {
        vsGvns.wins++;
        beatsGvns = true;
      } else if (alnsCost > gvnsCost) {
        vsGvns.losses++;
      } else {
        vsGvns.ties++;
      }
    } else {
      vsGvns.ties++;
    }

    let beatsOrtools = false;
    vsOrtools.total++;
    if (alnsFeas && !ortoolsFeas) {
      vsOrtools.wins++;
      beatsOrtools = true;
    } else if (!alnsFeas && ortoolsFeas) {
      vsOrtools.losses++;
    } else if (alnsFeas && ortoolsFeas && alnsCost !== null && ortoolsCost !== null) {
      if (alnsCost < ortoolsCost) {
        vsOrtools.wins++;
        beatsOrtools = true;
      } else if (alnsCost > ortoolsCost) {
        vsOrtools.losses++;
      } else {
        vsOrtools.ties++;
      }
    } else {
      vsOrtools.ties++;
    }

    suiteSet.add(suite);
    rows.push({
      suite,
      instance,
      presetSuite: mapCsvSuiteToPresetSuite(suite),
      n,
      refCost,
      alnsFeas,
      alnsCost,
      alnsGapPct,
      alnsTtbSec,
      alnsRamMb,
      gvnsFeas,
      gvnsCost,
      gvnsGapPct,
      ortoolsFeas,
      ortoolsCost,
      ortoolsGapPct,
      beatsBks,
      beatsGvns,
      beatsOrtools,
    });
  }

  cachedLeaderboard = {
    available: true,
    totalInstances: rows.length,
    alnsFeasibleCount,
    bksBreakthroughCount,
    vsGvns,
    vsOrtools,
    suites: Array.from(suiteSet),
    rows,
  };
  return cachedLeaderboard;
}
