import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const SCREENSHOT_DIR =
  process.env.SCREENSHOT_DIR ?? path.join(os.tmpdir(), "tsptw-section13");
const AFTER_STOPS_PNG = path.join(SCREENSHOT_DIR, "section13_after_stops.png");
const AFTER_CONFIG_PNG = path.join(SCREENSHOT_DIR, "section13_after_config.png");

const EXECUTABLE_CANDIDATES = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

function findExecutable() {
  for (const candidate of EXECUTABLE_CANDIDATES) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function isRedTextRgb(rgb) {
  if (!rgb) return false;
  const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return false;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  // Matches HUST red hues (#C8102E, #A30D25, #881337, etc.): strong red channel dominant over G/B
  return r >= 130 && r - g >= 90 && r - b >= 65;
}

async function run() {
  const executablePath = findExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox"],
  });

  const failures = [];
  const summary = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1789, height: 929 } });
    const page = await context.newPage();

    await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForSelector('[data-testid="map-card"]', { timeout: 15000 });
    await page.waitForSelector('[data-stop-row="true"]', { timeout: 15000 });
    await page.waitForTimeout(800);

    // Save AFTER screenshot on default Workspace -> Stops view
    await page.screenshot({ path: AFTER_STOPS_PNG, fullPage: false });
    summary.push(`Saved after Stops screenshot -> ${AFTER_STOPS_PNG}`);

    // [#23, #24] Grid alignment checks (±1px)
    const alignAudit = await page.evaluate(() => {
      const toggle = document.querySelector('[data-testid="panel-toggle"]')?.getBoundingClientRect();
      const panelCard = document.querySelector('[data-testid="instance-card"]')?.getBoundingClientRect();
      const mapCard = document.querySelector('[data-testid="map-card"]')?.getBoundingClientRect();
      const runBtn = document.querySelector('[data-testid="run-solver-btn"]')?.getBoundingClientRect();
      return { toggle, panelCard, mapCard, runBtn };
    });
    const approx = (a, b, label) => {
      if (!a || !b) {
        failures.push(`[#23-#24] Missing element for ${label}`);
        return;
      }
      if (Math.abs(a - b) > 1.0) {
        failures.push(`[#23-#24] ${label}: ${a.toFixed(2)} vs ${b.toFixed(2)} (diff > 1px)`);
      }
    };
    approx(alignAudit.toggle?.right, alignAudit.panelCard?.right, "panel-toggle.right == panel-card.right");
    approx(alignAudit.panelCard?.right, alignAudit.runBtn?.right, "panel-card.right == Run Solver.right");
    approx(alignAudit.mapCard?.top, alignAudit.panelCard?.top, "map.top == panel.top");
    approx(alignAudit.mapCard?.bottom, alignAudit.panelCard?.bottom, "map.bottom == panel.bottom");
    summary.push("[#23-#24] TopBar/TabRow/MapCard/PanelCard edge alignment <= 1px");

    // [#2] Single primary button + no "Apply & Re-solve"
    const primaryAudit = await page.evaluate(() => {
      const primaryBtns = Array.from(document.querySelectorAll('[data-button-level="primary"]')).filter(
        (el) => el.getBoundingClientRect().width > 0,
      );
      const hasApplyResolve = (document.body.innerText || "").includes("Apply & Re-solve");
      return { primaryCount: primaryBtns.length, hasApplyResolve };
    });
    if (primaryAudit.primaryCount !== 1) {
      failures.push(`[#2] Expected 1 primary button, found ${primaryAudit.primaryCount}`);
    }
    if (primaryAudit.hasApplyResolve) {
      failures.push('[#2] Found forbidden "Apply & Re-solve" text in DOM');
    }
    summary.push("[#2] Exactly 1 Primary CTA button and zero Apply & Re-solve buttons");

    // [#25] Both tab sets share .tsptw-underline-tab
    const tabAudit = await page.evaluate(() => {
      const mainTab = document.querySelector('[data-testid="first-tab"]');
      const inspectorTab = document.querySelector("#inspector-tab-stops");
      return {
        mainHasClass: mainTab?.classList.contains("tsptw-underline-tab") ?? false,
        inspectorHasClass: inspectorTab?.classList.contains("tsptw-underline-tab") ?? false,
      };
    });
    if (!tabAudit.mainHasClass || !tabAudit.inspectorHasClass) {
      failures.push(`[#25] Tab classes mismatch: ${JSON.stringify(tabAudit)}`);
    }
    summary.push("[#25] Main Workspace tabs and right Inspector tabs share .tsptw-underline-tab");

    // [#26] Red text element count <= 8 & no secondary buttons with red text
    const colorAudit = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      const redEls = [];
      const badSecondary = [];
      let cur = walker.nextNode();
      while (cur) {
        const el = cur;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const cs = getComputedStyle(el);
          // Only count leaf-ish visible text holders (has direct non-empty text node)
          const hasOwnText = Array.from(el.childNodes).some(
            (n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0,
          );
          if (hasOwnText) {
            const c = cs.color;
            const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (m && Number(m[1]) >= 130 && Number(m[1]) - Number(m[2]) >= 90 && Number(m[1]) - Number(m[3]) >= 65) {
              // Ignore SVG pins/canvas overlays if any, focus UI elements
              if (!el.closest('[data-pin-id]')) {
                redEls.push(`${el.tagName}.${(el.textContent || "").trim().slice(0, 24)} (${c})`);
              }
            }
          }
          if (el.getAttribute("data-button-level") === "secondary") {
            const c = cs.color;
            const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (m && Number(m[1]) >= 130 && Number(m[1]) - Number(m[2]) >= 90 && Number(m[1]) - Number(m[3]) >= 65) {
              badSecondary.push((el.textContent || "").trim());
            }
          }
        }
        cur = walker.nextNode();
      }
      return { redCount: redEls.length, redEls, badSecondary };
    });
    if (colorAudit.redCount > 8) {
      failures.push(`[#26] Red text elements count = ${colorAudit.redCount} (> 8): ${colorAudit.redEls.join(", ")}`);
    }
    if (colorAudit.badSecondary.length > 0) {
      failures.push(`[#26] Secondary buttons with red text: ${colorAudit.badSecondary.join(", ")}`);
    }
    summary.push(`[#26] Red text UI elements = ${colorAudit.redCount} (<= 8), 0 red secondary buttons`);

    // [#27] Custom scrollbar rules present (thumb width 6px)
    const scrollbarAudit = await page.evaluate(() => {
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            if (
              rule instanceof CSSStyleRule &&
              rule.selectorText.includes("::-webkit-scrollbar") &&
              !rule.selectorText.includes("thumb") &&
              !rule.selectorText.includes("track") &&
              rule.style.width === "6px"
            ) {
              return true;
            }
          }
        } catch {
          // Cross-origin CSS
        }
      }
      return false;
    });
    if (!scrollbarAudit) {
      failures.push("[#27] Missing ::-webkit-scrollbar rule with width: 6px");
    }
    summary.push("[#27] Global 6px thin custom scrollbar CSS rule verified");

    // [#28] Computed font sizes subset of {11, 12, 13, 14, 16, 20}
    const fontAudit = await page.evaluate(() => {
      const allowed = new Set([11, 12, 13, 14, 16, 20]);
      const unexpected = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      let cur = walker.nextNode();
      while (cur) {
        const el = cur;
        if (!el.closest(".maplibregl-canvas-container")) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            const hasOwnText = Array.from(el.childNodes).some(
              (n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0,
            );
            if (hasOwnText) {
              const fs = Math.round(parseFloat(getComputedStyle(el).fontSize));
              if (!allowed.has(fs)) {
                unexpected.push(`${fs}px ("${(el.textContent || "").trim().slice(0, 24)}")`);
              }
            }
          }
        }
        cur = walker.nextNode();
      }
      return unexpected;
    });
    if (fontAudit.length > 0) {
      failures.push(`[#28] Font sizes outside {11,12,13,14,16,20}: ${fontAudit.join("; ")}`);
    }
    summary.push("[#28] All Workspace UI font sizes within {11, 12, 13, 14, 16, 20}");

    // Trigger live solve (fast 2s preset via TabRow) to test post-solve [#5, #16-#18, #20]
    await page.locator('[data-testid="time-limit-presets"] button', { hasText: "2s" }).click();
    await page.locator('[data-testid="run-solver-btn"]').click();
    await page.waitForSelector('[data-testid="stat-violations"]', { timeout: 25000 });
    await page.waitForTimeout(800);

    // [#5, #20] Violations label & zero bare "1ms" text nodes
    const postSolveAudit = await page.evaluate(() => {
      const violText = document.querySelector('[data-testid="stat-violations"]')?.textContent?.trim() ?? "";
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const bareDots = [];
      const bareMs = [];
      let n = walker.nextNode();
      while (n) {
        const txt = (n.textContent ?? "").trim();
        if (/^·\s*\d+$/.test(txt)) bareDots.push(txt);
        if (/^\d+\s*ms$/i.test(txt)) bareMs.push(txt);
        n = walker.nextNode();
      }
      return { violText, bareDots, bareMs };
    });
    if (!/^\d+\s+violations?$/.test(postSolveAudit.violText)) {
      failures.push(`[#5] Unexpected violation text "${postSolveAudit.violText}"`);
    }
    if (postSolveAudit.bareDots.length > 0) {
      failures.push(`[#5] Found bare dot number text: ${postSolveAudit.bareDots.join(", ")}`);
    }
    if (postSolveAudit.bareMs.length > 0) {
      failures.push(`[#20] Found bare ms text without context: ${postSolveAudit.bareMs.join(", ")}`);
    }
    summary.push(`[#5, #20] Post-solve status reads "${postSolveAudit.violText}", 0 bare ms nodes`);

    // [#16-#18] Single bottom dock, no overlap with (i), zero overlapping marker number labels, depot on top
    const mapAudit = await page.evaluate(() => {
      const docks = document.querySelectorAll('[data-testid="map-bottom-dock"]');
      const dock = docks[0]?.getBoundingClientRect();
      const attrBtn = document.querySelector('[data-testid="map-attribution-btn"]')?.getBoundingClientRect();
      const mapCard = document.querySelector('[data-testid="map-card"]')?.getBoundingClientRect();

      let intersectsAttr = false;
      if (dock && attrBtn) {
        intersectsAttr = !(
          dock.right <= attrBtn.left ||
          dock.left >= attrBtn.right ||
          dock.bottom <= attrBtn.top ||
          dock.top >= attrBtn.bottom
        );
      }

      const visiblePins = Array.from(document.querySelectorAll('[data-pin-id][data-label-visible="true"]')).map(
        (el) => ({
          id: el.getAttribute("data-pin-id"),
          z: Number(getComputedStyle(el).zIndex) || 0,
          r: el.getBoundingClientRect(),
        }),
      );

      const overlaps = [];
      for (let i = 0; i < visiblePins.length; i++) {
        for (let k = i + 1; k < visiblePins.length; k++) {
          const a = visiblePins[i].r;
          const b = visiblePins[k].r;
          const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          if (ix * iy > 0) {
            overlaps.push(`#${visiblePins[i].id} x #${visiblePins[k].id} (${(ix * iy).toFixed(1)}px^2)`);
          }
        }
      }

      const depot = visiblePins.find((p) => p.id === "0");
      const maxOtherZ = Math.max(0, ...visiblePins.filter((p) => p.id !== "0").map((p) => p.z));

      return {
        dockCount: docks.length,
        dockHeight: dock?.height ?? 0,
        intersectsAttr,
        attrInsideCorner:
          Boolean(attrBtn && mapCard) &&
          mapCard.right - attrBtn.right >= 10 &&
          mapCard.bottom - attrBtn.bottom >= 10,
        visibleCount: visiblePins.length,
        overlaps,
        depotZ: depot?.z ?? 0,
        maxOtherZ,
      };
    });

    if (mapAudit.dockCount !== 1 || Math.abs(mapAudit.dockHeight - 40) > 2) {
      failures.push(`[#16] Expected 1 bottom dock ~40px tall, got count=${mapAudit.dockCount}, h=${mapAudit.dockHeight}`);
    }
    if (mapAudit.intersectsAttr || !mapAudit.attrInsideCorner) {
      failures.push(`[#16, #21] Dock/attribution layout issue: ${JSON.stringify(mapAudit)}`);
    }
    if (mapAudit.overlaps.length > 0) {
      failures.push(`[#18] Visible pin label overlaps: ${mapAudit.overlaps.join("; ")}`);
    }
    if (mapAudit.depotZ <= mapAudit.maxOtherZ) {
      failures.push(`[#18] Depot zIndex (${mapAudit.depotZ}) should exceed all others (${mapAudit.maxOtherZ})`);
    }
    summary.push(
      `[#16-#18, #21] Single 40px dock (no (i) intersection), ${mapAudit.visibleCount} visible labels with 0 overlaps, depot z=${mapAudit.depotZ}`,
    );

    // Switch to Config tab for [#1, #7-#15] checks across widths 360 / 420 / 560
    await page.locator("#inspector-tab-config").click();
    await page.waitForSelector('[data-testid="config-footer"]', { timeout: 10000 });
    await page.waitForTimeout(250);

    // First reset all to clean Balanced state, verify [#12], then test widths & modifications
    await page.evaluate(() => {
      window.__TSPTW_STORE__?.getState().resetConfig();
    });
    await page.waitForTimeout(100);

    // Save AFTER Config screenshot before mutating widths
    await page.screenshot({ path: AFTER_CONFIG_PNG, fullPage: false });
    summary.push(`Saved after Config screenshot -> ${AFTER_CONFIG_PNG}`);

    // [#1] TopBar engine change updates Config group 3 header; TabRow <-> Config timeLimit sync
    await page.selectOption('[data-testid="header-solver-select"]', "ortools_cpsat");
    await page.waitForTimeout(100);
    const engineGroupTitle = await page.locator('[data-testid="config-group-title-engine"]').textContent();
    if (!engineGroupTitle?.includes("OR-Tools CP-SAT")) {
      failures.push(`[#1] Expected Config group title to update to OR-Tools CP-SAT parameters, got "${engineGroupTitle}"`);
    }
    await page.selectOption('[data-testid="header-solver-select"]', "alns");
    await page.evaluate(() => {
      window.__TSPTW_STORE__?.getState().resetConfig();
    });

    // Check single editable control counts
    const singleSourceCounts = await page.evaluate(() => ({
      engineSelects: document.querySelectorAll('[data-testid="header-solver-select"], select[aria-label*="Engine"], [data-config-field="solver"]').length,
      distanceEditors: document.querySelectorAll('[data-config-field="distanceMetric"] [role="radio"]').length > 0
        ? document.querySelectorAll('[role="radiogroup"][aria-label*="Distance mode"]').length
        : 0,
      timeInputs: document.querySelectorAll("#param-timeLimitSec").length,
    }));
    if (singleSourceCounts.engineSelects !== 1 || singleSourceCounts.distanceEditors !== 1 || singleSourceCounts.timeInputs !== 1) {
      failures.push(`[#1] Duplicate editable controls detected: ${JSON.stringify(singleSourceCounts)}`);
    }

    // [#12] Test Fast preset -> Toast Undo -> Custom chip when manually edited
    await page.locator('[data-testid="config-presets"] button', { hasText: "Fast" }).click();
    await page.waitForTimeout(100);
    const undoBtn = page.locator("button", { hasText: "Undo" });
    if ((await undoBtn.count()) > 0) {
      await undoBtn.first().click();
      await page.waitForTimeout(100);
    } else {
      failures.push("[#12] Expected Undo toast after applying Fast preset");
    }

    // Set timeLimitSec = 7 -> Custom 7s chip appears in TabRow AND Custom chip appears in Presets + left accent bar (#10)
    await page.fill("#param-timeLimitSec", "7");
    await page.locator("#param-timeLimitSec").press("Enter");
    await page.waitForTimeout(120);

    const modAndCustomAudit = await page.evaluate(() => ({
      customTabChip: document.querySelector('[data-testid="time-limit-custom-chip"]')?.textContent?.trim() ?? null,
      customPresetChip: document.querySelector('[data-testid="preset-custom-chip"]')?.textContent?.trim() ?? null,
      activePresets: Array.from(document.querySelectorAll('[data-testid="config-presets"] button[aria-pressed="true"]')).length,
      modifiedBars: document.querySelectorAll('#inspector-panel-config [data-modified-bar="true"]').length,
    }));
    if (modAndCustomAudit.customTabChip !== "Custom 7s") {
      failures.push(`[#1] Expected TabRow "Custom 7s" chip, got "${modAndCustomAudit.customTabChip}"`);
    }
    if (!modAndCustomAudit.customPresetChip || modAndCustomAudit.activePresets !== 0) {
      failures.push(`[#12] Expected Custom preset chip + 0 active presets, got ${JSON.stringify(modAndCustomAudit)}`);
    }
    if (modAndCustomAudit.modifiedBars < 1) {
      failures.push("[#10] Expected left accent bar on modified Config row");
    }
    summary.push("[#1, #10, #12] One Source of Truth sync, Preset Undo toast, Custom chip, and left modified bar verified");

    // Expand Engine group to verify footer top shadow (#15) and test panel widths 360 / 420 / 560 (#7-#9)
    const closedEngineBtn = page.locator('[data-param-group="engine"] button[aria-expanded="false"]');
    if ((await closedEngineBtn.count()) > 0) {
      await closedEngineBtn.click();
      await page.waitForTimeout(120);
    }

    for (const widthPx of [360, 420, 560]) {
      await page.evaluate((w) => {
        const current = JSON.parse(window.localStorage.getItem("tsptw_panel_widths") || "{}");
        current.config = w;
        window.localStorage.setItem("tsptw_panel_widths", JSON.stringify(current));
        const grid = document.querySelector('[data-testid="instance-panel"]')?.parentElement;
        if (grid) grid.style.setProperty("--panel-w", `${w}px`);
      }, widthPx);
      await page.waitForTimeout(120);

      const widthAudit = await page.evaluate((w) => {
        const rows = Array.from(document.querySelectorAll("#inspector-panel-config [data-config-field]"));
        const labelsWithEllipsis = [];
        const horizontalOverflows = [];
        const boxedRows = [];
        const tallToggleRows = [];

        for (const row of rows) {
          const key = row.getAttribute("data-config-field") ?? "?";
          const lbl = row.querySelector("label, span");
          if (lbl) {
            const text = (lbl.textContent ?? "").trim();
            if (text.endsWith("…") || text.endsWith("...")) {
              labelsWithEllipsis.push(`${key}:${text}`);
            }
          }
          if (row.scrollWidth > row.clientWidth + 1) {
            horizontalOverflows.push(`${key} (${row.scrollWidth} > ${row.clientWidth})`);
          }
          const cs = getComputedStyle(row);
          const hasAllFourBorders =
            parseFloat(cs.borderTopWidth) > 0 &&
            parseFloat(cs.borderRightWidth) > 0 &&
            parseFloat(cs.borderBottomWidth) > 0 &&
            parseFloat(cs.borderLeftWidth) > 0;
          if (hasAllFourBorders) boxedRows.push(key);

          if (row.querySelector('[role="switch"]')) {
            const h = row.getBoundingClientRect().height;
            if (h > 56) tallToggleRows.push(`${key} (${h.toFixed(1)}px)`);
          }
        }

        const scrollEl = document.querySelector('#inspector-panel-config [data-config-scroll="true"]');
        const isScrollable = scrollEl ? scrollEl.scrollHeight > scrollEl.clientHeight + 2 : false;
        const footerShadow = getComputedStyle(document.querySelector('[data-testid="config-footer"]')).boxShadow;

        return {
          width: w,
          rowCount: rows.length,
          labelsWithEllipsis,
          horizontalOverflows,
          boxedRows,
          tallToggleRows,
          isScrollable,
          footerShadow,
        };
      }, widthPx);

      if (widthAudit.labelsWithEllipsis.length > 0) {
        failures.push(`[#8 @ ${widthPx}px] Truncated labels: ${widthAudit.labelsWithEllipsis.join(", ")}`);
      }
      if (widthAudit.horizontalOverflows.length > 0) {
        failures.push(`[#7 @ ${widthPx}px] Row overflow: ${widthAudit.horizontalOverflows.join(", ")}`);
      }
      if (widthAudit.boxedRows.length > 0) {
        failures.push(`[#7 @ ${widthPx}px] Rows with 4-side borders: ${widthAudit.boxedRows.join(", ")}`);
      }
      if (widthAudit.tallToggleRows.length > 0) {
        failures.push(`[#9 @ ${widthPx}px] Stretched toggle rows (>56px): ${widthAudit.tallToggleRows.join(", ")}`);
      }
      if (widthAudit.isScrollable && widthAudit.footerShadow === "none") {
        failures.push(`[#15 @ ${widthPx}px] Scrollable Config missing sticky footer top shadow`);
      }
      summary.push(
        `[#7-#9, #15 @ ${widthPx}px] ${widthAudit.rowCount} single-col rows checked (0 truncated, 0 overflow, 0 boxed, 0 tall toggles, footerShadow=${widthAudit.footerShadow !== "none"})`,
      );
    }

    // Reset localStorage width back cleanly
    await page.evaluate(() => {
      window.localStorage.removeItem("tsptw_panel_widths");
    });
  } finally {
    await browser.close();
  }

  for (const line of summary) {
    console.log(`PASS: ${line}`);
  }
  if (failures.length > 0) {
    console.error("\nSection 13.9 failures:");
    for (const f of failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }
  console.log("\nAll Section 13.9 Playwright acceptance checks passed!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
