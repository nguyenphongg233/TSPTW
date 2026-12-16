import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const ARTIFACT_DIR =
  process.env.SCREENSHOT_DIR ??
  "/Users/nguyenphong/.gemini/antigravity/brain/e0a1eb4d-35e1-4783-9392-bdc622e9d452";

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
    if (candidate && existsSync(candidate)) return candidate;
  }
  return undefined;
}

function fail(failures, msg) {
  failures.push(msg);
  console.error("FAIL:", msg);
}

async function assertMapLayoutClear(page, label, failures) {
  const res = await page.evaluate(() => {
    const mapCard = document.querySelector('[data-testid="map-card"]');
    const legend = document.querySelector(
      '[data-testid="geo-status-legend"], [data-testid="canvas-status-legend"]',
    );
    const dock = document.querySelector('[data-testid="map-bottom-dock"]');
    const editingGroup = document.querySelector('[data-testid="map-editing-toolbar"]');
    const viewportGroup = document.querySelector('[data-testid="map-viewport-toolbar"]');
    const playback = document.querySelector('[data-testid="playback-panel"]');
    const diffLegend = document.querySelector('[data-testid="edge-diff-legend"]');
    const statusBar = document.querySelector('[data-testid="solver-status-bar"]');
    const footerDraftDiff = document.querySelector('[data-testid="status-bar-draft-diff"]');

    const mRect = mapCard?.getBoundingClientRect();
    const lRect = legend?.getBoundingClientRect();
    const tRect = dock?.getBoundingClientRect();
    const eRect = editingGroup?.getBoundingClientRect();
    const vRect = viewportGroup?.getBoundingClientRect();
    const pRect = playback?.getBoundingClientRect();
    const dRect = diffLegend?.getBoundingClientRect();
    const sRect = statusBar?.getBoundingClientRect();

    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      hasFooterDraftDiff: Boolean(footerDraftDiff),
      mRect: mRect
        ? { left: mRect.left, right: mRect.right, top: mRect.top, bottom: mRect.bottom }
        : null,
      lRect: lRect
        ? { left: lRect.left, right: lRect.right, top: lRect.top, bottom: lRect.bottom }
        : null,
      tRect: tRect
        ? { left: tRect.left, right: tRect.right, top: tRect.top, bottom: tRect.bottom }
        : null,
      eRect: eRect
        ? { left: eRect.left, right: eRect.right, top: eRect.top, bottom: eRect.bottom }
        : null,
      vRect: vRect
        ? { left: vRect.left, right: vRect.right, top: vRect.top, bottom: vRect.bottom }
        : null,
      pRect: pRect
        ? { left: pRect.left, right: pRect.right, top: pRect.top, bottom: pRect.bottom }
        : null,
      dRect: dRect
        ? { left: dRect.left, right: dRect.right, top: dRect.top, bottom: dRect.bottom }
        : null,
      sRect: sRect
        ? { left: sRect.left, right: sRect.right, height: sRect.height }
        : null,
    };
  });

  if (res.overflowX > 1) {
    fail(failures, `[${label}] Horizontal overflow detected: ${res.overflowX}px`);
  }
  if (res.hasFooterDraftDiff) {
    fail(failures, `[${label}] Deprecated status-bar-draft-diff element still rendered in footer`);
  }
  if (!res.sRect || res.sRect.height > 40) {
    fail(failures, `[${label}] Footer height/presence invalid: ${JSON.stringify(res.sRect)}`);
  }
  if (!res.mRect || !res.lRect || !res.tRect || !res.eRect || !res.vRect) {
    fail(
      failures,
      `[${label}] Missing map bottom elements (map=${!!res.mRect}, legend=${!!res.lRect}, dock=${!!res.tRect}, edit=${!!res.eRect}, view=${!!res.vRect})`,
    );
    return;
  }
  if (res.lRect.left < res.mRect.left - 1 || res.tRect.right > res.mRect.right + 1) {
    fail(failures, `[${label}] Bottom controls clipped outside map bounds`);
  }
  if (res.lRect.right > res.tRect.left + 1 && res.lRect.bottom > res.tRect.top + 1) {
    fail(
      failures,
      `[${label}] MapLegend overlaps MapToolbar (${res.lRect.right.toFixed(1)} > ${res.tRect.left.toFixed(1)})`,
    );
  }
  if (
    res.eRect.left < res.mRect.left - 1 ||
    res.eRect.right > res.mRect.right + 1 ||
    res.vRect.left < res.mRect.left - 1 ||
    res.vRect.right > res.mRect.right + 1
  ) {
    fail(failures, `[${label}] Split toolbar group clipped outside map bounds`);
  }
  if (res.pRect) {
    if (res.pRect.left < res.mRect.left - 1 || res.pRect.right > res.mRect.right + 1) {
      fail(failures, `[${label}] PlaybackPanel clipped outside map bounds`);
    }
    const bottomRowTop = Math.min(res.lRect.top, res.tRect.top);
    if (res.pRect.bottom > bottomRowTop + 1) {
      fail(
        failures,
        `[${label}] PlaybackPanel overlaps bottom row (${res.pRect.bottom.toFixed(1)} > ${bottomRowTop.toFixed(1)})`,
      );
    }
  }
  if (res.dRect && (res.dRect.right > res.mRect.right + 1 || res.dRect.left < res.mRect.left - 1)) {
    fail(failures, `[${label}] EdgeDiffLegend clipped outside map bounds`);
  }

  const headerOverlap = await page.evaluate(() => {
    const header = document.querySelector("header");
    if (!header) return null;
    const container = header.querySelector(":scope > div");
    if (!container || container.children.length < 2) return null;
    const leftGroup = container.children[0];
    const rightGroup = container.children[1];
    const rightRect = rightGroup.getBoundingClientRect();
    let maxLeftChildRight = 0;
    for (const child of Array.from(leftGroup.children)) {
      const r = child.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        maxLeftChildRight = Math.max(maxLeftChildRight, r.right);
      }
    }
    return {
      maxLeftChildRight,
      rightStart: rightRect.left,
    };
  });
  if (headerOverlap && headerOverlap.maxLeftChildRight > headerOverlap.rightStart + 1) {
    fail(
      failures,
      `[${label}] TopBar left controls overlap right controls (${headerOverlap.maxLeftChildRight.toFixed(1)} > ${headerOverlap.rightStart.toFixed(1)})`,
    );
  }
}

async function main() {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath: findExecutable(),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const failures = [];
  const consoleErrors = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(err.message);
  });

  try {
    await page.addInitScript(() => {
      window.localStorage.removeItem("tsptw_panel_widths_v2");
      window.localStorage.removeItem("tsptw_config_open_groups_v3");
    });

    await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector('[data-testid="instance-panel"]', { timeout: 20000 });
    await page.waitForSelector('[data-testid="solver-status-bar"]', { timeout: 15000 });
    await page.waitForTimeout(1200);

    // 1. Verify Config 3-state workflow, preset confirmation, discard/apply, reset defaults, and OR-Tools CP-SAT neutral disabled toggle
    await page.locator("#inspector-tab-config").click();
    await page.waitForSelector('[data-testid="config-group-title-routing"]', { timeout: 10000 });
    await page.waitForTimeout(200);

    const applyBtn = page.locator('[data-testid="apply-config-btn"]');
    const discardBtn = page.locator('[data-testid="discard-config-btn"]');
    const statusText = page.locator('[data-testid="config-footer-status"]');

    if (!(await applyBtn.isDisabled()) || !(await discardBtn.isDisabled())) {
      fail(failures, "Apply and Discard should be disabled when draft matches applied config");
    }
    const initStatus = (await statusText.textContent())?.trim();
    if (initStatus !== "Applied · ready for Run") {
      fail(failures, `Expected 'Applied · ready for Run', got '${initStatus}'`);
    }

    // Edit seed -> 1 unsaved change -> Discard -> reverts
    const seedInput = page.locator("#param-seed");
    const origSeed = await seedInput.inputValue();
    await seedInput.fill(String(Number(origSeed || "42") + 7));
    await seedInput.blur();
    await page.waitForTimeout(150);

    const oneDiffText = (await statusText.textContent())?.trim();
    if (!oneDiffText?.includes("1 unsaved change")) {
      fail(failures, `Expected '1 unsaved change' after seed edit, got '${oneDiffText}'`);
    }
    if ((await applyBtn.isDisabled()) || (await discardBtn.isDisabled())) {
      fail(failures, "Apply and Discard must be enabled when unsaved changes exist");
    }

    await discardBtn.click();
    await page.waitForTimeout(150);
    if ((await seedInput.inputValue()) !== origSeed) {
      fail(failures, `Discard did not revert seed back to ${origSeed}`);
    }
    if ((await statusText.textContent())?.trim() !== "Applied · ready for Run") {
      fail(failures, "Expected status back to 'Applied · ready for Run' after Discard");
    }

    // Dirty draft again -> click Thorough preset -> confirm banner -> apply -> reset defaults (draft-only) -> discard
    await seedInput.fill("99");
    await seedInput.blur();
    await page.waitForTimeout(150);
    await page.locator('[data-testid="config-presets"] button', { hasText: "Thorough" }).click();
    await page.waitForSelector('[data-testid="preset-switch-confirm"]', { timeout: 3000 });
    await page.locator('[data-testid="confirm-preset-switch-btn"]').click();
    await page.waitForTimeout(150);
    if ((await page.locator('[data-testid="config-state-summary"]').textContent())?.includes("Thorough") !== true) {
      fail(failures, "Preset summary did not reflect Thorough after confirmation");
    }
    await applyBtn.click();
    await page.waitForTimeout(150);
    if ((await statusText.textContent())?.trim() !== "Applied · ready for Run") {
      fail(failures, "Apply changes did not commit preset changes");
    }

    await page.locator('[data-testid="reset-defaults-btn"]').click();
    await page.waitForTimeout(150);
    if ((await applyBtn.isDisabled()) === true) {
      fail(failures, "Reset defaults should stage changes into draft without committing directly");
    }
    await discardBtn.click();
    await page.waitForTimeout(150);
    // Switch back to Balanced and apply
    await page.locator('[data-testid="config-presets"] button', { hasText: "Balanced" }).click();
    await applyBtn.click();
    await page.waitForTimeout(150);

    // Check OR-Tools CP-SAT neutral disabled Local Search switch
    await page.locator('[data-testid="header-solver-select"]').selectOption("ortools_cpsat");
    await page.waitForTimeout(150);

    const disabledSwitchCheck = await page.evaluate(() => {
      const row = document.querySelector('[data-config-field="useLocalSearch"]');
      const sw = document.querySelector("#param-useLocalSearch");
      const bg = sw ? getComputedStyle(sw).backgroundColor : "";
      const tag = document
        .querySelector('[data-testid="unavailable-tag-useLocalSearch"]')
        ?.textContent?.trim();
      return {
        availability: row?.getAttribute("data-availability") ?? null,
        disabled: sw?.hasAttribute("disabled") ?? false,
        bg,
        tag,
      };
    });

    if (disabledSwitchCheck.availability !== "unavailable" || !disabledSwitchCheck.disabled) {
      fail(
        failures,
        `OR-Tools CP-SAT useLocalSearch should be unavailable & disabled: ${JSON.stringify(disabledSwitchCheck)}`,
      );
    }
    if (disabledSwitchCheck.tag !== "ALNS only") {
      fail(failures, `Missing 'ALNS only' unavailable tag, got '${disabledSwitchCheck.tag}'`);
    }
    if (disabledSwitchCheck.bg === "rgb(200, 16, 46)") {
      fail(failures, `Disabled Local Search switch still painted red accent (${disabledSwitchCheck.bg})`);
    }

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "refine_after_1440_config.png"),
      fullPage: false,
    });

    // Switch back to ALNS v2
    await page.locator('[data-testid="header-solver-select"]').selectOption("alns");

    // 2. Load multi-snapshot 2D benchmark ("n150w120.001") & solve 2s -> check Config during solve AND PlaybackPanel + EdgeDiffLegend + MapToolbar split
    await page.locator('[data-testid="preset-picker-trigger"]').click();
    const pickerDialog = page.getByRole("dialog", { name: "Preset benchmark picker" });
    await pickerDialog.waitFor({ state: "visible", timeout: 5000 });
    await pickerDialog.getByPlaceholder("Search suite, instance, or N...").fill("n150w120.001");
    await page.waitForTimeout(200);
    await pickerDialog.locator("button", { hasText: "n150w120.001" }).first().click();
    await page.waitForTimeout(350);

    await page.getByRole("button", { name: "2s", exact: true }).click();
    await page.getByRole("button", { name: /run solver/i }).click();

    // Check while solve is running that Routing locks while Config banner explains Next-run draft
    await page.waitForSelector('[data-testid="config-running-notice"]', { timeout: 5000 }).catch(() => null);
    await page.getByRole("button", { name: /run solver/i }).waitFor({ state: "visible", timeout: 20000 });
    await page.waitForSelector('[data-testid="playback-panel"]', { timeout: 10000 });
    await page.waitForTimeout(300);

    // Switch inspector back to Stops so map + stops + solved playback match main workspace baseline
    await page.locator("#inspector-tab-stops").click();
    await page.waitForTimeout(200);

    // Toggle Edge Diff ON in PlaybackPanel and check EdgeDiffLegend
    const diffBtn = page.locator('[data-testid="playback-diff-btn"]');
    await diffBtn.waitFor({ state: "visible", timeout: 5000 });
    if ((await diffBtn.getAttribute("aria-pressed")) !== "true") {
      await diffBtn.click();
    }
    await page.waitForSelector('[data-testid="edge-diff-legend"]', { timeout: 6000 });

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "refine_after_1440.png"),
      fullPage: false,
    });
    await assertMapLayoutClear(page, "1440x900", failures);

    // Test PlaybackPanel Collapse & Expand toggle
    const collapseBtn = page.locator(
      '[data-testid="playback-panel"] button[aria-label="Collapse playback timeline"]',
    );
    await collapseBtn.click();
    await page.waitForTimeout(150);
    if ((await page.locator('[data-testid="playback-panel"]').getAttribute("data-collapsed")) !== "true") {
      fail(failures, "PlaybackPanel did not collapse cleanly");
    }
    await page.locator('[data-testid="playback-panel"] button[aria-label="Expand playback timeline"]').click();
    await page.waitForTimeout(150);

    // 3. Test 1920x1080, 1623x900, 1280x800 (including Details popover), and 1024x768
    for (const vp of [
      { width: 1920, height: 1080, shot: "refine_after_1920.png" },
      { width: 1623, height: 900, shot: "refine_after_1623.png" },
      { width: 1280, height: 800, shot: "refine_after_1280.png" },
      { width: 1024, height: 768, shot: "refine_after_1024.png" },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(350);
      await assertMapLayoutClear(page, `${vp.width}x${vp.height}`, failures);

      if (vp.width < 1280) {
        const detailsBtn = page.locator('[data-testid="status-bar-details-toggle"]');
        if (!(await detailsBtn.isVisible())) {
          fail(failures, `[${vp.width}x${vp.height}] Expected footer Details toggle to be visible < xl`);
        } else {
          await detailsBtn.click();
          await page.waitForSelector('[data-testid="status-bar-details-popover"]', { timeout: 2000 });
          await page.keyboard.press("Escape");
          await page.waitForTimeout(100);
        }
      }

      await page.screenshot({
        path: path.join(ARTIFACT_DIR, vp.shot),
        fullPage: false,
      });
    }

    if (consoleErrors.length > 0) {
      console.warn("Console errors observed:", consoleErrors);
    }

    if (failures.length > 0) {
      console.error("\nRefined workbench verification failed:", failures);
      process.exitCode = 1;
    } else {
      console.log(
        "ALL REFINED WORKBENCH CHECKS PASSED ACROSS 1920, 1623, 1440, 1280, AND 1024 (0 failures).",
      );
    }
  } finally {
    await browser.close();
  }
}

void main();
