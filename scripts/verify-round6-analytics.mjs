#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const APP_URL = process.env.VERIFY_URL ?? "http://localhost:3000";
const ARTIFACTS_DIR =
  process.env.ARTIFACTS_DIR ?? path.join(os.tmpdir(), "tsptw-round6-analytics");
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const VIEWPORTS = [
  { width: 1280, height: 900, label: "1280" },
  { width: 1440, height: 900, label: "1440" },
];
const THEMES = ["light", "dark"];

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    window.localStorage.setItem("tsptw-theme", t);
    document.documentElement.dataset.theme = t;
    const store = window.__TSPTW_STORE__;
    if (store) store.getState().setTheme(t);
  }, theme);
  await page.waitForTimeout(150);
}

async function selectPresetViaUi(page, query, expectedText) {
  const pickerBtn = page.locator('button[aria-haspopup="listbox"]').first();
  await pickerBtn.click();
  const searchInput = page.locator('div[role="dialog"][aria-label="Preset benchmark picker"] input[type="text"]');
  await searchInput.fill(query);
  await page.waitForTimeout(250);
  const itemBtn = page
    .locator('div[role="dialog"][aria-label="Preset benchmark picker"] button')
    .filter({ hasText: expectedText })
    .first();
  await itemBtn.click();
  await page.waitForTimeout(500);
}

async function setConfigViaUi(page, { solver, timeLimitSec, elitePoolSize }) {
  const mapTab = page.locator('button[role="tab"]', { hasText: "Route Map" });
  await mapTab.click();
  await page.waitForTimeout(150);

  const inspectToggle = page.locator('button[aria-label="Toggle inspector"]');
  const asideVisible = await page.locator('aside[aria-label="Instance and solver inspector"]').isVisible();
  if (!asideVisible && (await inspectToggle.isVisible())) {
    await inspectToggle.click();
    await page.waitForTimeout(150);
  }

  const configTab = page.locator('#inspector-tab-config');
  await configTab.click();
  await page.waitForTimeout(150);

  if (solver) {
    const engineLabel = solver === "alns" ? "ALNS v2" : "Heuristic";
    await page
      .locator('[data-param-key="solver"] button[role="radio"]', { hasText: engineLabel })
      .click();
  }
  if (timeLimitSec !== undefined) {
    const tl = page.locator('#param-timeLimitSec');
    await tl.fill(String(timeLimitSec));
    await tl.press("Enter");
  }
  if (elitePoolSize !== undefined) {
    const ep = page.locator('#param-elitePoolSize');
    await ep.fill(String(elitePoolSize));
    await ep.press("Enter");
  }
}

async function runSolveAndOpenAnalytics(page, timeoutMs = 20000) {
  const runBtn = page.getByRole("button", { name: /Run Solver/i });
  await runBtn.click();
  await page.waitForFunction(
    () => {
      const store = window.__TSPTW_STORE__;
      if (!store) return false;
      const st = store.getState().status;
      return st === "completed" || st === "infeasible" || st === "cancelled" || st === "failed" || st === "timed_out";
    },
    null,
    { timeout: timeoutMs },
  );
  await page.waitForTimeout(250);
  await page.locator('button[role="tab"]', { hasText: "Analytics" }).click();
  await page.waitForTimeout(300);
}

async function auditAnalyticsDom(page, { expectDuration, expectSingleImp, expectBks }) {
  return await page.evaluate(
    ({ expectDuration, expectSingleImp, expectBks }) => {
      const failures = [];

      const root = document.querySelector("[data-analytics-root]");
      if (!root) {
        return { ok: false, failures: ["Missing [data-analytics-root]"] };
      }

      // 1. Nesting check: no bordered/shadowed element inside a card unless control/chip/input
      const cards = Array.from(document.querySelectorAll("[data-analytics-card]"));
      for (const card of cards) {
        const descendants = Array.from(card.querySelectorAll("*"));
        for (const el of descendants) {
          if (el === card) continue;
          const s = getComputedStyle(el);
          const hasBoxShadow = s.boxShadow && s.boxShadow !== "none";
          const hasAllBorders =
            parseFloat(s.borderTopWidth) > 0 &&
            parseFloat(s.borderRightWidth) > 0 &&
            parseFloat(s.borderBottomWidth) > 0 &&
            parseFloat(s.borderLeftWidth) > 0;
          if (!hasBoxShadow && !hasAllBorders) continue;
          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute("role");
          const isControl =
            tag === "input" ||
            tag === "button" ||
            role === "radiogroup" ||
            role === "switch" ||
            role === "dialog" ||
            el.className.toString().includes("rounded-full") ||
            el.className.toString().includes("rounded");
          const isAllowedSmall =
            role === "radiogroup" ||
            tag === "input" ||
            tag === "button" ||
            role === "switch" ||
            (el.className.toString().includes("rounded-full") && el.getBoundingClientRect().height <= 28) ||
            (el.className.toString().includes("rounded-md") && el.getBoundingClientRect().height <= 36) ||
            (el.className.toString().includes("rounded-lg") && el.getBoundingClientRect().height <= 36);
          if (!isControl || !isAllowedSmall) {
            failures.push(
              `Nested bordered/shadowed box inside ${card.getAttribute("data-analytics-card")}: <${tag} class="${String(el.className).slice(0, 60)}">`,
            );
          }
        }
      }

      // 2. Scroll container count on workspace main view (strictly 1 vertical scroller)
      const mainEl = document.querySelector("main");
      let scrollableCount = 0;
      if (mainEl) {
        const allMain = [mainEl, ...Array.from(mainEl.querySelectorAll("*"))];
        for (const el of allMain) {
          const s = getComputedStyle(el);
          if (s.overflowY === "auto" || s.overflowY === "scroll") {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              scrollableCount++;
            }
          }
        }
      }
      if (scrollableCount !== 1) {
        failures.push(`Expected 1 vertical scroller inside <main>, found ${scrollableCount}`);
      }

      // 3. Equal card heights per row (+/- 1px)
      const convCard = document.querySelector('[data-analytics-card="convergence"]');
      const weightsCard = document.querySelector('[data-analytics-card="weights"]');
      if (convCard && weightsCard) {
        const hc = convCard.getBoundingClientRect().height;
        const hw = weightsCard.getBoundingClientRect().height;
        if (Math.abs(hc - hw) > 1.5) {
          failures.push(`Charts row height mismatch: convergence=${hc.toFixed(1)} weights=${hw.toFixed(1)}`);
        }
      }
      const impCard = document.querySelector('[data-analytics-card="improvements"]');
      const opsCard = document.querySelector('[data-analytics-card="operators"]');
      if (impCard && opsCard) {
        const hi = impCard.getBoundingClientRect().height;
        const ho = opsCard.getBoundingClientRect().height;
        if (Math.abs(hi - ho) > 1.5) {
          failures.push(`Tables row height mismatch: improvements=${hi.toFixed(1)} operators=${ho.toFixed(1)}`);
        }
      }

      // 4. Truncation check: any element with scrollWidth > clientWidth + 1 must have title/aria-label
      const textEls = Array.from(root.querySelectorAll("div, span, td, th, button, p"));
      for (const el of textEls) {
        const s = getComputedStyle(el);
        if (s.overflowX === "hidden" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
          const hasTooltip = el.hasAttribute("title") || el.hasAttribute("aria-label") || el.closest("[title]") !== null;
          if (!hasTooltip) {
            failures.push(`Truncated element missing tooltip: "${el.textContent?.trim().slice(0, 40)}"`);
          }
        }
      }

      // 5. Chart SVG axis unique tick labels & inside bounds
      const svgs = Array.from(root.querySelectorAll("svg"));
      for (const svg of svgs) {
        const svgRect = svg.getBoundingClientRect();
        if (svgRect.width < 100) continue;
        for (const axis of ["x", "y"]) {
          const ticks = Array.from(svg.querySelectorAll(`text[data-axis="${axis}"]`));
          const labels = ticks.map((t) => t.textContent?.trim() ?? "");
          if (new Set(labels).size !== labels.length) {
            failures.push(`Duplicate ${axis}-axis labels: ${JSON.stringify(labels)}`);
          }
          for (const t of ticks) {
            const tr = t.getBoundingClientRect();
            if (
              tr.left < svgRect.left - 2 ||
              tr.right > svgRect.right + 2 ||
              tr.top < svgRect.top - 2 ||
              tr.bottom > svgRect.bottom + 2
            ) {
              failures.push(
                `Axis label "${t.textContent}" outside SVG bounds (label=[${tr.left.toFixed(0)}..${tr.right.toFixed(0)}, ${tr.top.toFixed(0)}..${tr.bottom.toFixed(0)}], svg=[${svgRect.left.toFixed(0)}..${svgRect.right.toFixed(0)}, ${svgRect.top.toFixed(0)}..${svgRect.bottom.toFixed(0)}])`,
              );
            }
          }
        }
      }

      // 6. Summary cells single-line & Score column fully visible
      const cells = Array.from(document.querySelectorAll("[data-summary-cell]"));
      for (const cell of cells) {
        const cr = cell.getBoundingClientRect();
        if (cr.height > 82) {
          failures.push(`Summary cell ${cell.getAttribute("data-summary-cell")} taller than expected: ${cr.height}`);
        }
      }
      if (opsCard) {
        const opsRect = opsCard.getBoundingClientRect();
        const ths = Array.from(opsCard.querySelectorAll("th, td"));
        for (const el of ths) {
          const r = el.getBoundingClientRect();
          if (r.right > opsRect.right + 1) {
            failures.push(`Operators table cell clipped on right: ${r.right.toFixed(1)} > ${opsRect.right.toFixed(1)}`);
          }
        }
      }

      // 7. Unit format consistency & baseline chip visibility
      const headerObj = document.querySelector("[data-header-objective]");
      if (headerObj && impCard) {
        const headerText = headerObj.textContent?.trim() ?? "";
        const firstCostCell = impCard.querySelector("tbody tr td:nth-child(5)");
        const tableText = firstCostCell?.textContent?.trim() ?? "";
        if (expectDuration) {
          if (!/[hms]/.test(headerText) || !/[hms]/.test(tableText)) {
            failures.push(`Duration format mismatch: header="${headerText}", table="${tableText}"`);
          }
        }
      }
      const vsChip = Array.from(document.querySelectorAll("span")).find((el) =>
        (el.textContent ?? "").includes("vs "),
      );
      if (expectBks === false && vsChip) {
        failures.push(`Unexpected baseline/BKS chip on instance without reference: "${vsChip.textContent}"`);
      }

      // 8. Left-edge alignment between Route Map tab and Summary strip card
      const firstTab = document.querySelector('button[role="tab"]');
      const summaryCard = document.querySelector('[data-analytics-card="summary"]');
      if (firstTab && summaryCard) {
        const tl = firstTab.getBoundingClientRect().left;
        const cl = summaryCard.getBoundingClientRect().left;
        if (Math.abs(tl - cl) > 1.5) {
          failures.push(`Left-edge mismatch: tab=${tl.toFixed(1)}, summaryCard=${cl.toFixed(1)}`);
        }
      }

      // 9. Sparse convergence check when <=3 improvements
      if (expectSingleImp) {
        const sparseBox = document.querySelector('[data-testid="sparse-convergence-summary"]');
        if (!sparseBox) {
          failures.push("Expected sparse convergence Run Summary fallback for <=3 improvements");
        }
      }

      return { ok: failures.length === 0, failures };
    },
    { expectDuration, expectSingleImp, expectBks },
  );
}

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
  });

  const results = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await page.goto(APP_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);

    // Scenario 1: rbg233.2 (rich improvements) + also test elitePoolSize editing + validation
    await selectPresetViaUi(page, "rbg233.2", "rbg233.2");
    await setConfigViaUi(page, { solver: "alns", timeLimitSec: 3, elitePoolSize: 999 });
    const disabledWhileInvalid = await page.getByRole("button", { name: /Run Solver/i }).isDisabled();
    if (!disabledWhileInvalid) {
      results.push({ scenario: "config-validation", viewport: "1440", theme: "light", ok: false, note: "Run Solver was enabled on invalid elitePoolSize=999" });
    } else {
      results.push({ scenario: "config-validation", viewport: "1440", theme: "light", ok: true, note: "Invalid elitePoolSize=999 blocked Run Solver" });
    }
    await setConfigViaUi(page, { solver: "alns", timeLimitSec: 3, elitePoolSize: 12 });
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, "round6_after_config_1440_light.png") });
    await runSolveAndOpenAnalytics(page, 20000);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const theme of THEMES) {
        await setTheme(page, theme);
        const audit = await auditAnalyticsDom(page, {
          expectDuration: false,
          expectSingleImp: false,
          expectBks: true,
        });
        results.push({ scenario: "rbg233.2", viewport: vp.label, theme, ...audit });
        if (vp.label === "1440") {
          await page.screenshot({
            path: path.join(ARTIFACTS_DIR, `round6_after_rbg233_${vp.label}_${theme}.png`),
            fullPage: true,
          });
        }
      }
    }
    await setTheme(page, "light");

    // Check Run configuration strip shows elitePoolSize = 12
    const hasEliteChip = await page.locator('[data-analytics-card="run-config"]', { hasText: "elitePoolSize = 12" }).isVisible();
    results.push({ scenario: "run-config-chip", viewport: "1440", theme: "light", ok: hasEliteChip, failures: hasEliteChip ? [] : ["Missing elitePoolSize = 12 chip"] });

    // Check Weight Evolution legend wraps into <= 2 rows at 1440px
    const legendRows = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("[data-weights-legend] button"));
      const ys = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
      return ys.size;
    });
    results.push({ scenario: "legend-max-2-rows", viewport: "1440", theme: "light", ok: legendRows <= 2, failures: legendRows <= 2 ? [] : [`Expected <=2 legend rows at 1440px, got ${legendRows}`] });

    // Check Summary Strip Edit link focuses #param-elitePoolSize in Config tab
    await page.locator('[data-summary-cell="elite"] button', { hasText: "Edit" }).click();
    await page.waitForTimeout(350);
    const configOpenAfterEdit = await page.locator('#param-elitePoolSize').isVisible();
    results.push({ scenario: "summary-edit-focus", viewport: "1440", theme: "light", ok: configOpenAfterEdit, failures: configOpenAfterEdit ? [] : ["Edit link did not reveal #param-elitePoolSize"] });

    // Check History displays modified elitePoolSize=12 chip
    await page.locator('aside button', { hasText: /Runs|History/i }).first().click();
    await page.waitForTimeout(600);
    const historyChipVisible = await page.locator("main", { hasText: "elitePoolSize=12 routes" }).isVisible();
    results.push({ scenario: "history-config-chip", viewport: "1440", theme: "light", ok: historyChipVisible, failures: historyChipVisible ? [] : ["History view missing elitePoolSize=12 chip"] });

    // Check Developer API snippet includes elitePoolSize: 12
    await page.locator('aside button', { hasText: "Developer API" }).click();
    await page.waitForTimeout(300);
    const devText = await page.locator("main").innerText();
    const apiSynced = devText.includes('"elitePoolSize": 12');
    results.push({ scenario: "dev-api-sync", viewport: "1440", theme: "light", ok: apiSynced, failures: apiSynced ? [] : ["Developer API missing elitePoolSize: 12"] });

    // Switch back to Workspace
    await page.locator('aside button', { hasText: "Workspace" }).click();
    await page.waitForTimeout(300);

    // Scenario 2: N=20 real-map instance (vn_02_ha_tay_son_tay, duration objective)
    await selectPresetViaUi(page, "Son Tay", "Hà Tây (Sơn Tây)");
    await setConfigViaUi(page, { solver: "alns", timeLimitSec: 3, elitePoolSize: 20 });
    await runSolveAndOpenAnalytics(page, 25000);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const theme of THEMES) {
        await setTheme(page, theme);
        const audit = await auditAnalyticsDom(page, {
          expectDuration: true,
          expectSingleImp: false,
          expectBks: false,
        });
        results.push({ scenario: "geo_sontay_n20", viewport: vp.label, theme, ...audit });
        if (vp.label === "1280" && theme === "light") {
          await page.screenshot({
            path: path.join(ARTIFACTS_DIR, "round6_after_geo_1280_light.png"),
            fullPage: true,
          });
        }
      }
    }
    await setTheme(page, "light");

    // Scenario 3: Single improvement (heuristic mode on n200_med_01)
    await selectPresetViaUi(page, "n200_med_01", "n200_med_01");
    await setConfigViaUi(page, { solver: "heuristic", timeLimitSec: 2 });
    await runSolveAndOpenAnalytics(page, 15000);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const theme of THEMES) {
        await setTheme(page, theme);
        const audit = await auditAnalyticsDom(page, {
          expectDuration: false,
          expectSingleImp: true,
          expectBks: true,
        });
        results.push({ scenario: "single_improvement", viewport: vp.label, theme, ...audit });
        if (vp.label === "1440" && theme === "light") {
          await page.screenshot({
            path: path.join(ARTIFACTS_DIR, "round6_after_single_1440_light.png"),
            fullPage: true,
          });
        }
      }
    }
    await setTheme(page, "light");

    // Scenario 4: N=1000 (generated/n1000_med_01)
    await selectPresetViaUi(page, "n1000_med_01", "n1000_med_01");
    await setConfigViaUi(page, { solver: "alns", timeLimitSec: 3 });
    await runSolveAndOpenAnalytics(page, 20000);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const theme of THEMES) {
        await setTheme(page, theme);
        const audit = await auditAnalyticsDom(page, {
          expectDuration: false,
          expectSingleImp: false,
          expectBks: true,
        });
        results.push({ scenario: "n1000_med_01", viewport: vp.label, theme, ...audit });
      }
    }
  } finally {
    await browser.close();
  }

  console.log("\n=== ROUND 6 PLAYWRIGHT AUDIT RESULTS ===");
  let allPass = true;
  for (const r of results) {
    const status = r.ok ? "PASS" : "FAIL";
    if (!r.ok) allPass = false;
    const detail = r.failures && r.failures.length > 0 ? ` -> ${r.failures.join(" | ")}` : r.note ? ` -> ${r.note}` : "";
    console.log(`[${status}] ${r.scenario.padEnd(20)} | ${r.viewport}px | ${r.theme.padEnd(5)}${detail}`);
  }
  fs.writeFileSync(
    path.join(ARTIFACTS_DIR, "round6_audit_results.json"),
    JSON.stringify(results, null, 2),
  );
  if (!allPass) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
