import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { serializeProblemToInp } from "../packages/shared/dist/index.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const PROVINCES_DIR = path.join(REPO_ROOT, "data/geo/provinces");
const SOLVER_BIN = path.join(REPO_ROOT, "build/tsptw");

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

function haversineDistanceMeters(lng1, lat1, lng2, lat2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function buildClosedEuclidInp(preset) {
  const speedKmh = preset.defaultSpeedKmh ?? 30;
  const circuity = preset.defaultCircuity ?? 1.0;
  const metersPerSec = Math.max(0.5, (speedKmh * 1000) / 3600);
  const nodes = preset.nodes;
  const nReal = nodes.length - 1;
  const sinkId = nReal + 1;
  const totalSolverNodes = sinkId + 1;

  const flatMatrix = new Array(totalSolverNodes * totalSolverNodes).fill(0);
  for (let i = 0; i <= nReal; i++) {
    for (let j = i + 1; j <= nReal; j++) {
      const roadMeters =
        haversineDistanceMeters(nodes[i].x, nodes[i].y, nodes[j].x, nodes[j].y) * circuity;
      const sec = Math.max(1, Math.round(roadMeters / metersPerSec));
      flatMatrix[i * totalSolverNodes + j] = sec;
      flatMatrix[j * totalSolverNodes + i] = sec;
    }
  }

  const SENTINEL = 1_000_000;
  for (let i = 0; i <= nReal; i++) {
    flatMatrix[i * totalSolverNodes + sinkId] = flatMatrix[i * totalSolverNodes + 0];
  }
  for (let j = 0; j < totalSolverNodes; j++) {
    flatMatrix[sinkId * totalSolverNodes + j] = j === sinkId ? 0 : SENTINEL;
  }

  const customers = nodes.slice(1).map((n) => ({ id: n.id, e: n.e, l: n.l, s: n.s }));
  const depotL = nodes[0].l > 0 ? nodes[0].l : 86400;
  customers.push({ id: sinkId, e: 0, l: depotL, s: 0 });

  return serializeProblemToInp({ n: sinkId, customers, travelMatrix: flatMatrix });
}

async function main() {
  const files = fs
    .readdirSync(PROVINCES_DIR)
    .filter((f) => /^vn_\d+.*\.json$/i.test(f))
    .sort();

  if (files.length !== 64) {
    throw new Error(`Expected 64 province files, found ${files.length}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-vn64-verify-"));
  let passed = 0;
  const failures = [];

  try {
    let idx = 0;
    async function worker() {
      while (idx < files.length) {
        const myIdx = idx++;
        const file = files[myIdx];
        const preset = JSON.parse(fs.readFileSync(path.join(PROVINCES_DIR, file), "utf8"));
        const inpPath = path.join(tmpDir, `${preset.name}.inp`);
        fs.writeFileSync(inpPath, buildClosedEuclidInp(preset), "utf8");

        const { stdout } = await execFileAsync(SOLVER_BIN, [
          inpPath,
          "alns",
          "-t",
          "0.25",
          "--seed",
          "42",
          "--stream-json",
        ]);
        const summaryLine = stdout
          .trim()
          .split(/\r?\n/)
          .reverse()
          .find((l) => l.includes('"type":"summary"'));
        const ok = summaryLine ? JSON.parse(summaryLine)?.feasible === true : false;
        if (ok) {
          passed += 1;
        } else {
          failures.push(`${preset.name}: not feasible (${summaryLine ?? "no summary"})`);
        }
      }
    }

    await Promise.all(Array.from({ length: 8 }, () => worker()));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`Verified ${passed}/64 provinces feasible with ${SOLVER_BIN}`);
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
