#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { PDFParse } from "pdf-parse";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const FIXTURES_DIR = path.join(
  REPO_ROOT,
  "apps",
  "web",
  "src",
  "lib",
  "report",
  "__tests__",
  "fixtures",
);
const OUT_DIR = path.join(REPO_ROOT, "artifacts", "report-verification");
const TARGET_URL = process.env.REPORT_VERIFY_URL ?? "http://localhost:3000";

const APP_CHROME_STRINGS = [
  "Run Solver",
  "Sample Data",
  "Solves this month",
  "Export Solution",
];

function resolveChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Could not find Chromium/Chrome executable. Checked: ${candidates.join(", ")}. Set CHROME_PATH to override.`,
  );
}

function normalizeText(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

async function extractPdfInfo(pdfPath) {
  const data = new Uint8Array(await fs.promises.readFile(pdfPath));
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    return {
      pageCount: result.total,
      text: result.text,
      pages: result.pages.map((p) => p.text),
    };
  } finally {
    await parser.destroy();
  }
}

function generateSyntheticCoords(n, route = []) {
  const coordsById = new Map();
  coordsById.set(0, { id: 0, x: 500, y: 500 });

  const orderedIds =
    Array.isArray(route) && route.length === n
      ? route
      : Array.from({ length: n }, (_, i) => i + 1);

  for (let k = 0; k < orderedIds.length; k++) {
    const id = orderedIds[k];
    const angle = (2 * Math.PI * k) / Math.max(1, orderedIds.length);
    const radius =
      260 + 110 * Math.sin(k * 0.27) + 45 * Math.cos(k * 0.61);
    const x = Math.round((500 + radius * Math.cos(angle)) * 100) / 100;
    const y = Math.round((500 + radius * Math.sin(angle)) * 100) / 100;
    coordsById.set(id, { id, x, y });
  }

  for (let id = 1; id <= n; id++) {
    if (!coordsById.has(id)) {
      const angle = (2 * Math.PI * id) / Math.max(1, n);
      coordsById.set(id, {
        id,
        x: Math.round((500 + 300 * Math.cos(angle)) * 100) / 100,
        y: Math.round((500 + 300 * Math.sin(angle)) * 100) / 100,
      });
    }
  }

  return Array.from(coordsById.values()).sort((a, b) => a.id - b.id);
}

function computeClassicalMdsFromInp(inpRelPath) {
  const fullPath = path.join(REPO_ROOT, inpRelPath);
  const lines = fs
    .readFileSync(fullPath, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const n = Number.parseInt(lines[0], 10);
  const matrixLines = lines.slice(1 + n);
  const fullMatrix = matrixLines.map((line) =>
    line.split(/\s+/).map((tok) => Number.parseFloat(tok)),
  );
  // Nodes 0..n-1 are depot + real customer stops (node n in Dumas closed .inp is the return sink)
  const m = n;
  const d2 = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (_, j) => {
      if (i === j) return 0;
      const d = 0.5 * ((fullMatrix[i]?.[j] ?? 0) + (fullMatrix[j]?.[i] ?? 0));
      return d * d;
    }),
  );

  const rowMean = d2.map((row) => row.reduce((a, b) => a + b, 0) / m);
  const grandMean = rowMean.reduce((a, b) => a + b, 0) / m;
  const B = Array.from({ length: m }, (_, i) =>
    Array.from(
      { length: m },
      (_, j) => -0.5 * (d2[i][j] - rowMean[i] - rowMean[j] + grandMean),
    ),
  );

  const powerEigen = (mat, seedVec) => {
    let v = [...seedVec];
    const norm = (vec) => Math.hypot(...vec) || 1;
    let nrm = norm(v);
    v = v.map((x) => x / nrm);
    let lambda = 0;
    for (let iter = 0; iter < 120; iter++) {
      const next = Array.from({ length: m }, (_, i) => {
        let sum = 0;
        for (let j = 0; j < m; j++) sum += mat[i][j] * v[j];
        return sum;
      });
      lambda = next.reduce((acc, x, i) => acc + x * v[i], 0);
      nrm = norm(next);
      v = next.map((x) => x / nrm);
    }
    return { lambda: Math.max(0, lambda), vec: v };
  };

  const seed1 = Array.from({ length: m }, (_, i) => Math.cos(i + 1) + 0.5);
  const e1 = powerEigen(B, seed1);
  const B2 = Array.from({ length: m }, (_, i) =>
    Array.from(
      { length: m },
      (_, j) => B[i][j] - e1.lambda * e1.vec[i] * e1.vec[j],
    ),
  );
  const seed2 = Array.from({ length: m }, (_, i) => Math.sin(2 * i + 1) - 0.3);
  const e2 = powerEigen(B2, seed2);

  const s1 = Math.sqrt(e1.lambda);
  const s2 = Math.sqrt(e2.lambda);
  const coords = Array.from({ length: m }, (_, id) => ({
    id,
    x: Math.round(e1.vec[id] * s1 * 100) / 100,
    y: Math.round(e2.vec[id] * s2 * 100) / 100,
  }));
  // Coincident coordinate for closed-route return sink (id = n)
  coords.push({ id: n, x: coords[0].x, y: coords[0].y });
  return coords;
}

function loadFixtureScenario(filename, uiMode = "simple", options = {}) {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, filename), "utf8"),
  );
  const route = raw.snapshots?.[raw.snapshots.length - 1]?.route ?? [];
  const coords =
    options.coords ??
    (Array.isArray(raw.instance.coords) && raw.instance.coords.length > 0
      ? raw.instance.coords
      : generateSyntheticCoords(raw.instance.n, route));

  return {
    instance: {
      ...raw.instance,
      ...(options.coordinateSource ? { coordinateSource: options.coordinateSource } : {}),
      coords,
    },
    snapshots: raw.snapshots,
    summary: raw.summary,
    initEvent: raw.init,
    legTravel: raw.legTravel,
    status: "completed",
    uiMode,
  };
}

function buildFeasibleSyntheticScenario({
  n,
  name,
  suite = "generated",
  isAsymmetric = false,
  coordinateSource = "mds",
  bks = null,
  uiMode = "simple",
  includeTelemetry = false,
}) {
  const customers = [];
  const route = [];
  const legTravel = [];
  const finishTime = [];

  let prevFinish = 0;
  let totalTravel = 0;
  let totalWait = 0;

  for (let k = 0; k < n; k++) {
    const id = k + 1;
    const leg = 15 + ((k * 17 + 7) % 23);
    const service = 5 + ((k * 11) % 10);
    const arrival = prevFinish + leg;
    const wait = k % 13 === 0 ? 6 : 0;
    const e = wait > 0 ? arrival + wait : Math.max(0, arrival - ((k % 5) * 8 + 10));
    const start = Math.max(arrival, e);
    const finish = start + service;
    const headroom = k % 25 === 0 ? 2 : 30 + ((k * 19) % 120);
    const l = finish + headroom;

    customers.push({ id, e, l, s: service });
    route.push(id);
    legTravel.push(leg);
    finishTime.push(finish);

    prevFinish = finish;
    totalTravel += leg;
    totalWait += Math.max(0, e - arrival);
  }

  const coords = generateSyntheticCoords(n, route);

  const initialSnapshot = {
    v: 1,
    type: "best_solution",
    seq: 1,
    iter: 0,
    elapsedMs: 4.5,
    travelCost: totalTravel + Math.round(totalTravel * 0.08),
    completionTime: prevFinish + Math.round(totalTravel * 0.08),
    waitingTime: totalWait + 25,
    feasible: true,
    source: "initial_heuristic_vnd",
    destroyOp: null,
    repairOp: null,
    route,
    finishTime,
  };

  const finalSnapshot = {
    v: 1,
    type: "best_solution",
    seq: 2,
    iter: 420,
    elapsedMs: 185.2,
    travelCost: totalTravel,
    completionTime: prevFinish,
    waitingTime: totalWait,
    feasible: true,
    source: "alns_vnd",
    destroyOp: "Related Removal",
    repairOp: "Two Regret Insertion",
    route,
    finishTime,
  };

  const initEvent = {
    v: 1,
    type: "init",
    solver: "alns",
    n,
    seed: 42,
    timeLimitSec: 3.0,
    telemetryMs: 250,
    destroyOperators: [
      "Random Removal",
      "Segment Removal",
      "Related Removal",
      "Elite Edge Removal",
    ],
    repairOperators: [
      "Greedy Insertion",
      "Two Regret Insertion",
      "Three Regret Insertion",
    ],
    config: {
      useLocalSearch: true,
      useAdaptiveWeights: true,
      useElitePool: true,
      enablePartitionCrossover: true,
    },
  };

  const summary = {
    v: 1,
    type: "summary",
    status: "completed",
    totalIters: 1200,
    totalMs: 3000.0,
    timeToBestMs: 185.2,
    bestIter: 420,
    feasible: true,
    restarts: 3,
    eliteRestarts: 1,
    elitePoolSize: 8,
    destroyStats: [
      { name: "Random Removal", uses: 300, bestFound: 0, totalScore: 310, finalWeight: 0.95 },
      { name: "Segment Removal", uses: 280, bestFound: 0, totalScore: 260, finalWeight: 0.88 },
      { name: "Related Removal", uses: 340, bestFound: 1, totalScore: 420, finalWeight: 1.18 },
      { name: "Elite Edge Removal", uses: 280, bestFound: 0, totalScore: 290, finalWeight: 0.99 },
    ],
    repairStats: [
      { name: "Greedy Insertion", uses: 390, bestFound: 0, totalScore: 380, finalWeight: 0.96 },
      { name: "Two Regret Insertion", uses: 430, bestFound: 1, totalScore: 470, finalWeight: 1.09 },
      { name: "Three Regret Insertion", uses: 380, bestFound: 0, totalScore: 375, finalWeight: 0.95 },
    ],
    bestSolution: null,
  };

  const telemetry = includeTelemetry
    ? Array.from({ length: 25 }, (_, i) => {
        const t = (i + 1) / 25;
        const iter = Math.round(t * 1200);
        const elapsedMs = Math.round(t * 3000);
        const bestCost = Math.round(
          initialSnapshot.travelCost -
            (initialSnapshot.travelCost - totalTravel) * Math.min(1, t * 1.35),
        );
        const currentCost = bestCost + Math.round((1 - t) * 420 * (1 + 0.3 * Math.sin(i)));
        return {
          v: 1,
          type: "telemetry",
          iter,
          elapsedMs,
          currentCost,
          bestCost,
          temp: Math.round((120 * Math.pow(0.18, t) + 1.5) * 100) / 100,
          uninsertedCount: 0,
          elitePoolSize: Math.min(8, Math.floor(i / 3) + 1),
          destroyWeights: [
            Math.round((1.0 - 0.05 * t + 0.03 * Math.sin(i * 0.7)) * 100) / 100,
            Math.round((1.0 - 0.12 * t + 0.02 * Math.cos(i * 0.5)) * 100) / 100,
            Math.round((1.0 + 0.18 * t + 0.04 * Math.sin(i * 0.4)) * 100) / 100,
            Math.round((1.0 - 0.01 * t + 0.03 * Math.cos(i * 0.6)) * 100) / 100,
          ],
          repairWeights: [
            Math.round((1.0 - 0.04 * t + 0.02 * Math.sin(i * 0.8)) * 100) / 100,
            Math.round((1.0 + 0.09 * t + 0.03 * Math.sin(i * 0.5)) * 100) / 100,
            Math.round((1.0 - 0.05 * t + 0.02 * Math.cos(i * 0.7)) * 100) / 100,
          ],
          twpxStats: {
            attempts: Math.round(t * 40),
            improvements: Math.round(t * 7),
          },
        };
      })
    : [];

  return {
    instance: {
      label: `${suite}/${name}`,
      n,
      customers,
      coords,
      coordinateSource,
      presetRef: { suite, name },
      bks,
      isAsymmetric,
    },
    snapshots: [initialSnapshot, finalSnapshot],
    telemetry,
    summary,
    initEvent,
    legTravel,
    status: "completed",
    uiMode,
  };
}

function buildInfeasibleScenario() {
  const customers = [
    { id: 1, e: 0, l: 50, s: 10 },
    { id: 2, e: 60, l: 75, s: 15 },
    { id: 3, e: 100, l: 130, s: 10 },
    { id: 4, e: 180, l: 250, s: 10 },
  ];
  const route = [1, 2, 3, 4];
  const legTravel = [30, 40, 50, 45];
  const finishTime = [40, 95, 155, 210];
  const coords = [
    { id: 0, x: 100, y: 100 },
    { id: 1, x: 220, y: 140 },
    { id: 2, x: 340, y: 260 },
    { id: 3, x: 260, y: 380 },
    { id: 4, x: 140, y: 300 },
  ];

  const snapshot = {
    v: 1,
    type: "best_solution",
    seq: 1,
    iter: 0,
    elapsedMs: 1.2,
    travelCost: 165,
    completionTime: 210,
    waitingTime: 0,
    feasible: false,
    source: "initial_heuristic",
    destroyOp: null,
    repairOp: null,
    route,
    finishTime,
  };

  const initEvent = {
    v: 1,
    type: "init",
    solver: "alns",
    n: 4,
    seed: 42,
    timeLimitSec: 1.0,
    telemetryMs: 200,
    destroyOperators: ["Random Removal", "Segment Removal"],
    repairOperators: ["Greedy Insertion", "Two Regret Insertion"],
    config: {
      useLocalSearch: true,
      useAdaptiveWeights: true,
      useElitePool: false,
      enablePartitionCrossover: false,
    },
  };

  const summary = {
    v: 1,
    type: "summary",
    status: "completed",
    totalIters: 500,
    totalMs: 1000.0,
    timeToBestMs: 1.2,
    bestIter: 0,
    feasible: false,
    restarts: 2,
    eliteRestarts: 0,
    elitePoolSize: 0,
    destroyStats: [
      { name: "Random Removal", uses: 250, bestFound: 0, totalScore: 100, finalWeight: 1.0 },
      { name: "Segment Removal", uses: 250, bestFound: 0, totalScore: 100, finalWeight: 1.0 },
    ],
    repairStats: [
      { name: "Greedy Insertion", uses: 250, bestFound: 0, totalScore: 100, finalWeight: 1.0 },
      { name: "Two Regret Insertion", uses: 250, bestFound: 0, totalScore: 100, finalWeight: 1.0 },
    ],
    bestSolution: null,
  };

  return {
    instance: {
      label: "custom/infeasible_n4_01",
      n: 4,
      customers,
      coords,
      coordinateSource: "explicit",
      presetRef: { suite: "custom", name: "infeasible_n4_01" },
      bks: 120,
      isAsymmetric: false,
    },
    snapshots: [snapshot],
    summary,
    initEvent,
    legTravel,
    status: "completed",
    uiMode: "simple",
  };
}

class AssertionRecorder {
  constructor(scenarioName) {
    this.scenarioName = scenarioName;
    this.checks = [];
  }

  check(label, passed, detail = "") {
    this.checks.push({ label, passed: Boolean(passed), detail });
  }

  equal(label, actual, expected) {
    const passed = actual === expected;
    this.check(
      label,
      passed,
      passed ? `${actual}` : `expected ${expected}, got ${actual}`,
    );
  }

  includes(label, haystack, needle) {
    const normHaystack = normalizeText(haystack);
    const normNeedle = normalizeText(needle);
    const passed = normHaystack.includes(normNeedle);
    this.check(
      label,
      passed,
      passed ? "found" : `missing "${needle}"`,
    );
  }

  notIncludes(label, haystack, needle) {
    const normHaystack = normalizeText(haystack);
    const normNeedle = normalizeText(needle);
    const passed = !normHaystack.includes(normNeedle);
    this.check(
      label,
      passed,
      passed ? "absent" : `unexpectedly found "${needle}"`,
    );
  }

  noAppChrome(text) {
    for (const chrome of APP_CHROME_STRINGS) {
      this.notIncludes(`no app chrome "${chrome}"`, text, chrome);
    }
  }

  editorialClean(text) {
    const forbidden = [
      "Run —",
      "Run ID: —",
      "full vertical budget",
      "DELIVERABLE",
      "sink node",
      "≈ 0%",
    ];
    for (const token of forbidden) {
      this.notIncludes(`editorial clean (no "${token}")`, text, token);
    }
  }

  get allPassed() {
    return this.checks.every((c) => c.passed);
  }
}

async function injectScenario(page, scenario) {
  await page.emulateMedia({ media: "screen" });
  await page.evaluate((payload) => {
    window.__TSPTW_REPORT_LEG_TRAVEL__ = payload.legTravel;
    window.__TSPTW_STORE__.setState({
      instance: payload.instance,
      snapshots: payload.snapshots,
      summary: payload.summary,
      initEvent: payload.initEvent,
      activeJobId: null,
      status: payload.status,
      replayIndex: -1,
      uiMode: payload.uiMode,
      telemetry: payload.telemetry ?? [],
      activeNav: "studio",
      onboardingDismissed: true,
      onboardingBanner: null,
    });
  }, scenario);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function openReportModal(page) {
  const exportBtn = page.locator('button[title="Export solution (E)"]').first();
  await exportBtn.waitFor({ state: "visible", timeout: 10_000 });
  await exportBtn.click();

  const pdfBtn = page.locator('[data-testid="open-pdf-report-btn"]');
  await pdfBtn.waitFor({ state: "visible", timeout: 10_000 });

  const startMs = Date.now();
  await pdfBtn.click();

  const modal = page.locator('[data-testid="export-report-modal"]');
  await modal.waitFor({ state: "visible", timeout: 15_000 });
  await page
    .locator('[data-testid="report-print-cta"]')
    .waitFor({ state: "visible", timeout: 15_000 });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const openRenderMs = Date.now() - startMs;

  return { modal, openRenderMs };
}

async function setToggleState(page, toggleKey, desiredChecked) {
  const toggle = page.locator(`[data-testid="report-toggle-${toggleKey}"]`);
  await toggle.waitFor({ state: "visible", timeout: 10_000 });
  const currentAttr = await toggle.getAttribute("aria-checked");
  const currentChecked =
    currentAttr !== null
      ? currentAttr === "true"
      : await toggle.isChecked().catch(() => false);

  if (currentChecked !== desiredChecked) {
    await toggle.click();
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
  }
}

async function closeModalAndDrawer(page) {
  const modal = page.locator('[data-testid="export-report-modal"]');
  if (await modal.isVisible().catch(() => false)) {
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden", timeout: 5_000 }).catch(() => {});
  }
  const pdfBtn = page.locator('[data-testid="open-pdf-report-btn"]');
  if (await pdfBtn.isVisible().catch(() => false)) {
    await page.keyboard.press("Escape");
    await pdfBtn.waitFor({ state: "hidden", timeout: 5_000 }).catch(() => {});
  }
}

async function printAndCapture(page, scenarioId, inspectBeforePrint) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("beforeprint"));
  });

  await page.waitForSelector("#tsptw-print-root .report-page", {
    timeout: 15_000,
  });

  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

  const documentTitle = await page.title();
  const domMetrics = inspectBeforePrint ? await inspectBeforePrint(page) : null;

  await page.emulateMedia({ media: "print" });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );

  const pageLocators = page.locator("#tsptw-print-root .report-page");
  const domPageCount = await pageLocators.count();
  const screenshots = [];
  for (let i = 0; i < domPageCount; i++) {
    const pngPath = path.join(OUT_DIR, `${scenarioId}_page_${i + 1}.png`);
    await pageLocators.nth(i).screenshot({ path: pngPath });
    screenshots.push(pngPath);
  }

  const pdfPath = path.join(OUT_DIR, `${scenarioId}.pdf`);
  await page.pdf({
    path: pdfPath,
    preferCSSPageSize: true,
    printBackground: true,
  });

  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("afterprint"));
  });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );

  const printRootRemaining = await page.locator("#tsptw-print-root").count();
  const pdfInfo = await extractPdfInfo(pdfPath);

  return {
    pdfPath,
    screenshots,
    documentTitle,
    domPageCount,
    printRootRemaining,
    domMetrics,
    pdfInfo,
  };
}

async function runScenario1(page) {
  const rec = new AssertionRecorder("Scenario 1 — Standard feasible (n200_med_01)");
  const scenario = loadFixtureScenario("n200_med_01.json", "simple");

  await injectScenario(page, scenario);
  await openReportModal(page);

  const res = await printAndCapture(page, "s1_n200_med_01");

  rec.equal("document.title", res.documentTitle, "TSPTW-Report-n200_med_01");
  rec.equal("PDF pageCount", res.pdfInfo.pageCount, 3);
  rec.includes('contains "n200_med_01"', res.pdfInfo.text, "n200_med_01");
  rec.includes('contains "25,370"', res.pdfInfo.text, "25,370");
  rec.includes('contains "30,351"', res.pdfInfo.text, "30,351");
  rec.includes('contains "FEASIBLE"', res.pdfInfo.text, "FEASIBLE");
  rec.includes('Auto picks "ROUTE TIMELINE"', res.pdfInfo.text, "ROUTE TIMELINE");
  rec.includes('contains "TIME-WINDOW CORRIDOR"', res.pdfInfo.text, "TIME-WINDOW CORRIDOR");
  rec.includes('contains "Longest leg"', res.pdfInfo.text, "Longest leg");
  rec.includes('contains "13 tight"', res.pdfInfo.text, "13 tight");
  rec.includes('contains "Baseline"', res.pdfInfo.text, "Baseline");
  rec.includes('contains "Comfortable"', res.pdfInfo.text, "Comfortable");
  rec.includes(
    'Page 3 contains "OPERATORS PORTFOLIO"',
    res.pdfInfo.pages[2] ?? "",
    "OPERATORS PORTFOLIO",
  );
  rec.includes('contains "Page 1 of 3"', res.pdfInfo.text, "Page 1 of 3");
  rec.includes('contains "Page 2 of 3"', res.pdfInfo.text, "Page 2 of 3");
  rec.includes('contains "Page 3 of 3"', res.pdfInfo.text, "Page 3 of 3");
  rec.editorialClean(res.pdfInfo.text);
  rec.noAppChrome(res.pdfInfo.text);
  rec.equal(
    "#tsptw-print-root unmounted after afterprint",
    res.printRootRemaining,
    0,
  );

  await closeModalAndDrawer(page);
  return rec;
}

async function runScenario2(page) {
  const rec = new AssertionRecorder("Scenario 2 — Large (N = 1000, asymmetric)");
  const scenario = buildFeasibleSyntheticScenario({
    n: 1000,
    name: "n1000_asym_01",
    suite: "generated",
    isAsymmetric: true,
    coordinateSource: "mds",
    bks: null,
    uiMode: "simple",
    includeTelemetry: true,
  });

  await injectScenario(page, scenario);
  const { modal, openRenderMs } = await openReportModal(page);

  rec.check(
    "modal open + analytics render < 500ms",
    openRenderMs < 500,
    `${openRenderMs}ms`,
  );

  const appendixToggle = page.locator(
    '[data-testid="report-toggle-appendixSchedule"]',
  );
  const appendixChecked = await appendixToggle.getAttribute("aria-checked");
  rec.equal(
    "appendixSchedule auto-OFF (aria-checked=false)",
    appendixChecked,
    "false",
  );

  const modalText = await modal.innerText();
  rec.includes(
    'shows "Large instance — use the CSV export for the full manifest"',
    modalText,
    "Large instance — use the CSV export for the full manifest",
  );

  const res = await printAndCapture(page, "s2_n1000_asym", async (p) => {
    return p.evaluate(() => {
      const root = document.getElementById("tsptw-print-root");
      if (!root) return { svgPathCount: -1, auditPassCount: 0, auditFailCount: 0 };
      const svgPaths = root.querySelectorAll("svg path");
      const auditBlock = root.querySelector('[data-report-block="audit-and-diagnostics"]');
      const auditText = auditBlock ? auditBlock.innerText || "" : root.innerText || "";
      const profileIdx = auditText.search(/Instance\s*&\s*Solver\s*Profile/i);
      const auditOnlyText = profileIdx > 0 ? auditText.slice(0, profileIdx) : auditText;
      const auditPassCount = (auditOnlyText.match(/✓/g) || []).length;
      const auditFailCount = (auditOnlyText.match(/✕/g) || []).length;
      return {
        svgPathCount: svgPaths.length,
        auditPassCount,
        auditFailCount,
      };
    });
  });

  rec.equal("PDF pageCount", res.pdfInfo.pageCount, 3);
  rec.includes('contains "n1000_asym_01"', res.pdfInfo.text, "n1000_asym_01");
  rec.includes('contains "FEASIBLE"', res.pdfInfo.text, "FEASIBLE");
  rec.includes('Auto picks "ROUTE TIMELINE"', res.pdfInfo.text, "ROUTE TIMELINE");
  rec.includes('contains "Comfortable"', res.pdfInfo.text, "Comfortable");
  rec.includes(
    'Page 3 contains "WEIGHT EVOLUTION"',
    res.pdfInfo.pages[2] ?? "",
    "WEIGHT EVOLUTION",
  );
  rec.includes(
    'Page 3 contains "OPERATORS PORTFOLIO"',
    res.pdfInfo.pages[2] ?? "",
    "OPERATORS PORTFOLIO",
  );
  rec.includes(
    'Page 3 contains "IMPROVEMENT MILESTONES"',
    res.pdfInfo.pages[2] ?? "",
    "IMPROVEMENT MILESTONES",
  );
  rec.includes(
    'Page 3 contains TW-PX stats "7 / 40"',
    res.pdfInfo.pages[2] ?? "",
    "7 / 40",
  );
  rec.includes('contains "Page 1 of 3"', res.pdfInfo.text, "Page 1 of 3");
  rec.includes('contains "Page 2 of 3"', res.pdfInfo.text, "Page 2 of 3");
  rec.includes('contains "Page 3 of 3"', res.pdfInfo.text, "Page 3 of 3");

  const svgPathCount = res.domMetrics?.svgPathCount ?? -1;
  rec.check(
    "timeline SVG batched (< 30 <path> elements)",
    svgPathCount > 0 && svgPathCount < 30,
    `${svgPathCount} <path> elements`,
  );

  const auditPassCount = res.domMetrics?.auditPassCount ?? 0;
  const auditFailCount = res.domMetrics?.auditFailCount ?? 0;
  rec.check(
    "audit checks pass (>= 4 checks, 0 ✕ failures)",
    auditPassCount >= 4 && auditFailCount === 0,
    `${auditPassCount} ✓, ${auditFailCount} ✕`,
  );

  rec.editorialClean(res.pdfInfo.text);
  rec.noAppChrome(res.pdfInfo.text);
  rec.equal(
    "#tsptw-print-root unmounted after afterprint",
    res.printRootRemaining,
    0,
  );

  await closeModalAndDrawer(page);
  return rec;
}

async function runScenario3(page) {
  const rec = new AssertionRecorder("Scenario 3 — Narrow windows (Dumas w20)");
  const dumasCoords = computeClassicalMdsFromInp("data/lit_inp/closed/Dumas/n20w20.001.inp");
  const scenario = loadFixtureScenario("dumas_closed_n20w20_001.json", "advanced", {
    coords: dumasCoords,
    coordinateSource: "explicit",
  });

  await injectScenario(page, scenario);
  const { modal } = await openReportModal(page);

  const res = await printAndCapture(page, "s3_dumas_w20");

  rec.equal("PDF pageCount", res.pdfInfo.pageCount, 3);
  rec.includes('contains "n20w20.001"', res.pdfInfo.text, "n20w20.001");
  rec.includes('contains "Closed-TSPTW"', res.pdfInfo.text, "Closed-TSPTW");
  rec.includes('Auto picks "ROUTE TOPOLOGY" (2D Map)', res.pdfInfo.text, "ROUTE TOPOLOGY");
  rec.includes('contains "Matches BKS"', res.pdfInfo.text, "Matches BKS");
  rec.includes('contains "Comfortable"', res.pdfInfo.text, "Comfortable");
  rec.includes('contains Stop ID "#19"', res.pdfInfo.text, "#19");
  rec.includes('contains Stop ID "#14"', res.pdfInfo.text, "#14");
  rec.includes(
    'Page 3 contains "OPERATORS PORTFOLIO"',
    res.pdfInfo.pages[2] ?? "",
    "OPERATORS PORTFOLIO",
  );
  rec.includes('contains "Page 1 of 3"', res.pdfInfo.text, "Page 1 of 3");
  rec.includes('contains "Page 2 of 3"', res.pdfInfo.text, "Page 2 of 3");
  rec.includes('contains "Page 3 of 3"', res.pdfInfo.text, "Page 3 of 3");

  const timelineBtn = page.locator('[data-testid="report-hero-timeline"]');
  await timelineBtn.waitFor({ state: "visible", timeout: 10_000 });
  await timelineBtn.click();
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const switchedPreviewText = await modal.innerText();
  rec.includes(
    'clicking Timeline switches preview to "ROUTE TIMELINE & BUFFER PROFILE"',
    switchedPreviewText,
    "ROUTE TIMELINE & BUFFER PROFILE",
  );
  const autoBtn = page.locator('[data-testid="report-hero-auto"]');
  await autoBtn.click();
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );

  const normText = normalizeText(res.pdfInfo.text);
  const hasCascadeOrRobust =
    normText.includes("Cascade check") || normText.includes("Robust:");
  rec.check(
    'contains "Cascade check" or "Robust:"',
    hasCascadeOrRobust,
    hasCascadeOrRobust ? "found" : "neither found",
  );

  const critical100Pattern = /Critical[^\n]*100\.0%/i;
  const hasCritical100 = critical100Pattern.test(res.pdfInfo.text);
  rec.check(
    'histogram does NOT show "100.0%" on Critical row',
    !hasCritical100,
    hasCritical100 ? 'found "Critical ... 100.0%"' : "clean",
  );

  rec.editorialClean(res.pdfInfo.text);
  rec.noAppChrome(res.pdfInfo.text);
  rec.equal(
    "#tsptw-print-root unmounted after afterprint",
    res.printRootRemaining,
    0,
  );

  await closeModalAndDrawer(page);
  return rec;
}

async function runScenario4(page) {
  const rec = new AssertionRecorder("Scenario 4 — Infeasible run");
  const scenario = buildInfeasibleScenario();

  await injectScenario(page, scenario);
  await openReportModal(page);

  const res = await printAndCapture(page, "s4_infeasible");

  rec.equal("PDF pageCount", res.pdfInfo.pageCount, 3);
  rec.includes('contains "INFEASIBLE"', res.pdfInfo.text, "INFEASIBLE");
  rec.includes(
    'contains "No feasible solution found — constraint violations"',
    res.pdfInfo.text,
    "No feasible solution found — constraint violations",
  );
  rec.includes(
    'contains non-proof disclaimer',
    res.pdfInfo.text,
    "Lists violations in the returned schedule; this does not prove the instance is infeasible.",
  );
  rec.notIncludes('does NOT contain "vs Baseline"', res.pdfInfo.text, "vs Baseline");
  rec.notIncludes('does NOT contain "vs BKS"', res.pdfInfo.text, "vs BKS");
  rec.notIncludes('does NOT contain "Matches Baseline"', res.pdfInfo.text, "Matches Baseline");
  rec.notIncludes(
    'does NOT contain "Cascade check:"',
    res.pdfInfo.text,
    "Cascade check:",
  );
  rec.editorialClean(res.pdfInfo.text);
  rec.noAppChrome(res.pdfInfo.text);
  rec.equal(
    "#tsptw-print-root unmounted after afterprint",
    res.printRootRemaining,
    0,
  );

  await closeModalAndDrawer(page);
  return rec;
}

async function runScenario5a(page) {
  const rec = new AssertionRecorder("Scenario 5a — Section-toggle reflow");
  const scenario = loadFixtureScenario("n200_med_01.json", "simple");

  await injectScenario(page, scenario);
  await openReportModal(page);

  await setToggleState(page, "routeAndConvergence", false);
  await setToggleState(page, "headroomAndDiagnostics", false);
  await setToggleState(page, "solverAnalytics", false);

  const res = await printAndCapture(page, "s5a_toggle_reflow");
  const count = res.pdfInfo.pageCount;

  rec.equal("PDF pageCount (reflowed to 1 page)", count, 1);
  rec.includes('contains "Page 1 of 1"', res.pdfInfo.text, "Page 1 of 1");
  rec.editorialClean(res.pdfInfo.text);
  rec.noAppChrome(res.pdfInfo.text);
  rec.equal(
    "#tsptw-print-root unmounted after afterprint",
    res.printRootRemaining,
    0,
  );

  await closeModalAndDrawer(page);
  return rec;
}

async function runScenario5b(page) {
  const rec = new AssertionRecorder("Scenario 5b — Appendix pagination (N = 70)");
  const scenario = buildFeasibleSyntheticScenario({
    n: 70,
    name: "n70_appendix_01",
    suite: "generated",
    isAsymmetric: false,
    coordinateSource: "explicit",
    bks: null,
    uiMode: "simple",
  });

  await injectScenario(page, scenario);
  await openReportModal(page);

  await setToggleState(page, "appendixSchedule", true);

  const res = await printAndCapture(page, "s5b_appendix_pagination");
  const count = res.pdfInfo.pageCount;
  const pages = res.pdfInfo.pages;

  rec.check("PDF pageCount >= 5", count >= 5, `${count} pages`);

  const appendixPages = pages.filter((p) =>
    normalizeText(p).includes("Appendix: Dispatch Schedule"),
  );
  rec.check(
    "appendix spans >= 2 pages",
    appendixPages.length >= 2,
    `${appendixPages.length} appendix pages`,
  );

  const nonBodyPages = pages.slice(3);
  const allAppendixHaveTitle =
    nonBodyPages.length > 0 &&
    nonBodyPages.every((p) =>
      normalizeText(p).includes("Appendix: Dispatch Schedule"),
    );
  rec.check(
    '"Appendix: Dispatch Schedule" appears on every appendix page',
    allAppendixHaveTitle,
    `${appendixPages.length}/${nonBodyPages.length} pages`,
  );

  const allAppendixHaveHeaders =
    nonBodyPages.length > 0 &&
    nonBodyPages.every((p) => {
      const norm = normalizeText(p);
      return norm.includes("Seq") && norm.includes("Stop") && norm.includes("Finish");
    });
  rec.check(
    'table headers ("Seq", "Stop", "Finish") repeat on every appendix page',
    allAppendixHaveHeaders,
    allAppendixHaveHeaders ? "all pages" : "missing on one or more appendix pages",
  );

  let allPageNumbersMatch = pages.length === count;
  for (let i = 0; i < pages.length; i++) {
    const expectedFooter = `Page ${i + 1} of ${count}`;
    if (!normalizeText(pages[i]).includes(expectedFooter)) {
      allPageNumbersMatch = false;
      break;
    }
  }
  rec.check(
    '"Page X of Y" matches exact pageCount on every page',
    allPageNumbersMatch,
    `1..${count} of ${count}`,
  );

  const lastPageLines = (pages[pages.length - 1] ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  rec.check(
    "zero sparse trailing appendix page (>= 5 non-empty lines)",
    lastPageLines.length >= 5,
    `${lastPageLines.length} lines on final page`,
  );

  rec.editorialClean(res.pdfInfo.text);
  rec.noAppChrome(res.pdfInfo.text);
  rec.equal(
    "#tsptw-print-root unmounted after afterprint",
    res.printRootRemaining,
    0,
  );

  await closeModalAndDrawer(page);
  return rec;
}

function printSummaryTable(recorders) {
  console.log("\n=== TSPTW PDF Report Verification Summary ===\n");
  let totalChecks = 0;
  let passedChecks = 0;

  for (const rec of recorders) {
    const status = rec.allPassed ? "PASS" : "FAIL";
    console.log(`[${status}] ${rec.scenarioName}`);
    for (const c of rec.checks) {
      totalChecks++;
      if (c.passed) passedChecks++;
      const mark = c.passed ? "  ✓" : "  ✗";
      const suffix = c.detail ? ` (${c.detail})` : "";
      console.log(`${mark} ${c.label}${suffix}`);
    }
    console.log("");
  }

  console.log(
    `Result: ${passedChecks}/${totalChecks} assertions passed across ${recorders.length} scenarios.`,
  );
  console.log(`Artifacts written to: ${OUT_DIR}\n`);

  return passedChecks === totalChecks;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = resolveChromeExecutable();

  console.log(`Using Chromium: ${executablePath}`);
  console.log(`Target URL:     ${TARGET_URL}`);
  console.log(`Output dir:     ${OUT_DIR}`);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    await page.goto(TARGET_URL, { waitUntil: "networkidle", timeout: 30_000 });
    await page.waitForFunction(
      () => Boolean(window.__TSPTW_STORE__),
      { timeout: 20_000 },
    );
    await page
      .waitForFunction(
        () => Boolean(window.__TSPTW_STORE__?.getState().instance),
        { timeout: 5_000 },
      )
      .catch(() => {});

    const recorders = [
      await runScenario1(page),
      await runScenario2(page),
      await runScenario3(page),
      await runScenario4(page),
      await runScenario5a(page),
      await runScenario5b(page),
    ];

    const ok = printSummaryTable(recorders);
    if (!ok) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Verification script failed:", err);
  process.exit(1);
});
