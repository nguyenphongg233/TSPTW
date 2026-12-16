import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const TOLERANCE_PX = 0.5;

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

function assertClose(actual, expected, label, failures, tolerance = TOLERANCE_PX) {
  if (actual === null || actual === undefined) {
    failures.push(`MISSING: ${label} not found in DOM`);
    return;
  }
  const diff = Math.abs(actual - expected);
  if (diff > tolerance) {
    failures.push(
      `MISALIGNED: ${label} = ${actual.toFixed(2)}px (expected ${expected.toFixed(2)}px, diff ${diff.toFixed(2)}px > ${tolerance}px)`,
    );
  }
}

async function measureEdges(page, selectors) {
  return page.evaluate((sels) => {
    const panel = document.querySelector('[data-testid="content-panel"]');
    if (!panel) return { error: "Missing [data-testid='content-panel']" };
    const panelRect = panel.getBoundingClientRect();
    const gutterRaw = getComputedStyle(document.documentElement)
      .getPropertyValue("--page-gutter")
      .trim();
    const gutter = Number.parseFloat(gutterRaw) || 0;

    const results = {};
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) {
        results[sel] = null;
        continue;
      }
      const r = el.getBoundingClientRect();
      results[sel] = {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    }
    return {
      panelRect: {
        left: panelRect.left,
        right: panelRect.right,
        top: panelRect.top,
        bottom: panelRect.bottom,
      },
      gutter,
      results,
    };
  }, selectors);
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
    const context = await browser.newContext({ viewport: { width: 1788, height: 930 } });
    const page = await context.newPage();

    await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForSelector('[data-testid="map-card"]', { timeout: 15000 });
    await page.waitForSelector('[data-stop-row="true"]', { timeout: 15000 });

    const desktopSelectors = [
      '[data-testid="sidebar"]',
      '[data-testid="first-tab"]',
      '[data-testid="map-card"]',
      '[data-testid="stat-pill"]',
      '[data-testid="solver-controls"]',
      '[data-testid="instance-panel"]',
    ];

    const desktop = await measureEdges(page, desktopSelectors);
    if (desktop.error) throw new Error(desktop.error);
    if (desktop.gutter !== 16) {
      failures.push(`GUTTER: expected 16px at 1788px viewport, got ${desktop.gutter}px`);
    }

    const sidebarWidth = desktop.results['[data-testid="sidebar"]']?.width ?? 0;
    assertClose(sidebarWidth, 56, "Workspace auto-collapsed sidebar width", failures, 1.0);

    const expectedLeft = desktop.panelRect.left + desktop.gutter;
    const expectedRight = desktop.panelRect.right - desktop.gutter;

    for (const sel of ['[data-testid="first-tab"]', '[data-testid="map-card"]']) {
      assertClose(desktop.results[sel]?.left, expectedLeft, `Desktop Workspace left ${sel}`, failures);
    }
    for (const sel of ['[data-testid="solver-controls"]', '[data-testid="instance-panel"]']) {
      assertClose(desktop.results[sel]?.right, expectedRight, `Desktop Workspace right ${sel}`, failures);
    }

    const mapRect = desktop.results['[data-testid="map-card"]'];
    const panelRect = desktop.results['[data-testid="instance-panel"]'];
    if (!mapRect || mapRect.height < 750) {
      failures.push(`SECTION 11.7: MapCard height = ${mapRect?.height.toFixed(1)}px (< 750px)`);
    }
    if (!mapRect || mapRect.width < 1300) {
      failures.push(`SECTION 11.7: MapCard width = ${mapRect?.width.toFixed(1)}px (< 1300px)`);
    }
    if (mapRect && panelRect) {
      assertClose(panelRect.left - mapRect.right, 8, "Map-to-panel gap", failures);
    }

    // Shell inset & opaque panel & single-sidebar checks
    const workspaceChecks = await page.evaluate(() => {
      const sidebars = document.querySelectorAll('aside[data-testid="sidebar"]');
      const navButtons = Array.from(document.querySelectorAll('aside[data-testid="sidebar"] nav button[data-nav-id]'));
      const panel = document.querySelector('[data-testid="content-panel"]');
      const breadcrumb = document.querySelector('[data-testid="breadcrumb"]');
      const pageTitle = document.querySelector('[data-testid="page-title"]');
      const playbackBar = document.querySelector('[data-testid="playback-bar"]');

      // Count stop rows whose top/bottom fall inside their scroll container
      const scrollParent = document.querySelector('#inspector-panel-stops .overflow-y-auto');
      const scrollRect = scrollParent?.getBoundingClientRect();
      const rows = Array.from(document.querySelectorAll('[data-stop-row="true"]'));
      const visibleStopRows = scrollRect
        ? rows.filter((row) => {
            const r = row.getBoundingClientRect();
            return r.bottom > scrollRect.top + 1 && r.top < scrollRect.bottom - 1;
          }).length
        : rows.length;

      return {
        sidebarCount: sidebars.length,
        navCount: navButtons.length,
        hasBreadcrumb: Boolean(breadcrumb),
        hasPageTitle: Boolean(pageTitle),
        hasPlaybackBar: Boolean(playbackBar),
        visibleStopRows,
        panelBg: panel ? getComputedStyle(panel).backgroundColor : null,
      };
    });

    if (workspaceChecks.sidebarCount !== 1) {
      failures.push(`SHELL: expected 1 sidebar, found ${workspaceChecks.sidebarCount}`);
    }
    if (workspaceChecks.navCount !== 4) {
      failures.push(`SHELL: expected 4 nav buttons, found ${workspaceChecks.navCount}`);
    }
    if (workspaceChecks.hasBreadcrumb || workspaceChecks.hasPageTitle) {
      failures.push("SECTION 11.7: breadcrumb or page-title still present in Workspace header");
    }
    if (workspaceChecks.hasPlaybackBar) {
      failures.push("SECTION 11.7: playback bar should be hidden when snapshots <= 1");
    }
    if (workspaceChecks.visibleStopRows < 16) {
      failures.push(`SECTION 11.7: expected >= 16 visible stop rows, got ${workspaceChecks.visibleStopRows}`);
    }
    if (workspaceChecks.panelBg !== "rgb(255, 255, 255)") {
      failures.push(`OPAQUE: content-panel background is ${workspaceChecks.panelBg}, expected rgb(255, 255, 255)`);
    }

    assertClose(desktop.panelRect.top, 8, "Desktop top shell inset", failures);
    assertClose(1788 - desktop.panelRect.right, 8, "Desktop right shell inset", failures);
    assertClose(930 - desktop.panelRect.bottom, 8, "Desktop bottom shell inset", failures);
    assertClose(
      desktop.panelRect.left - (desktop.results['[data-testid="sidebar"]']?.right ?? 0),
      8,
      "Desktop sidebar-to-panel gap",
      failures,
    );

    summary.push(
      `Desktop 1788x930 Workspace: sidebar=${sidebarWidth.toFixed(0)}px, map=${mapRect?.width.toFixed(0)}x${mapRect?.height.toFixed(0)}px, visibleStopRows=${workspaceChecks.visibleStopRows}, playbackHidden=${!workspaceChecks.hasPlaybackBar}`,
    );

    // Switch to Config tab and verify 368px inspector panel width, >=8 visible fields, and sticky footer
    await page.locator("#inspector-tab-config").click();
    await page.waitForSelector('[data-testid="config-footer"]', { timeout: 10000 });
    await page.waitForTimeout(220);

    const configChecks = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="instance-panel"]');
      const footer = document.querySelector('[data-testid="config-footer"]');
      const scrollArea = document.querySelector('#inspector-panel-config .overflow-y-auto');
      const scrollRect = scrollArea?.getBoundingClientRect();
      const fields = Array.from(document.querySelectorAll('[data-config-field]'));
      const visibleFields = scrollRect
        ? fields.filter((f) => {
            const r = f.getBoundingClientRect();
            return r.top >= scrollRect.top - 1 && r.bottom <= scrollRect.bottom + 1;
          }).length
        : fields.length;

      const footerRect = footer?.getBoundingClientRect();
      const panelRect = panel?.getBoundingClientRect();
      const footerInsidePanel =
        Boolean(footerRect && panelRect) &&
        footerRect.bottom <= panelRect.bottom + 0.5 &&
        footerRect.top >= panelRect.top;

      return {
        panelWidth: panelRect?.width ?? 0,
        visibleFields,
        totalFields: fields.length,
        footerInsidePanel,
      };
    });

    assertClose(configChecks.panelWidth, 368, "Config tab panel width", failures, 1.0);
    if (configChecks.visibleFields < 8) {
      failures.push(
        `SECTION 13: expected >= 8 visible single-column Config fields without scrolling, got ${configChecks.visibleFields}`,
      );
    }
    if (!configChecks.footerInsidePanel) {
      failures.push("SECTION 11.7: sticky Config footer not fully visible inside panel");
    }

    summary.push(
      `Desktop 1788x930 Config: panelWidth=${configChecks.panelWidth.toFixed(0)}px, visibleFields=${configChecks.visibleFields}, footerVisible=${configChecks.footerInsidePanel}`,
    );

    // Expand all Config accordion groups and assert zero horizontal overflow in every field
    const groupButtons = page.locator('[data-param-group] button[aria-expanded="false"]');
    while ((await groupButtons.count()) > 0) {
      await groupButtons.first().click();
    }
    await page.waitForTimeout(100);

    const overflowCheck = await page.evaluate(() => {
      const issues = [];
      const configScroll = document.querySelector("#inspector-panel-config .overflow-y-auto");
      if (configScroll && configScroll.scrollWidth > configScroll.clientWidth + 1) {
        issues.push(
          `Config scroll container horizontal overflow: scrollWidth=${configScroll.scrollWidth} > clientWidth=${configScroll.clientWidth}`,
        );
      }

      const fields = Array.from(document.querySelectorAll("[data-config-field]"));
      for (const field of fields) {
        const key = field.getAttribute("data-config-field") ?? "unknown";
        const fr = field.getBoundingClientRect();
        if (field.scrollWidth > field.clientWidth + 1) {
          issues.push(`Config field "${key}" horizontal overflow: scrollWidth=${field.scrollWidth} > clientWidth=${field.clientWidth}`);
        }
        for (const child of Array.from(field.querySelectorAll("input, button"))) {
          const cr = child.getBoundingClientRect();
          if (cr.width === 0 || cr.height === 0) continue;
          if (cr.right > fr.right + 0.5 || cr.left < fr.left - 0.5) {
            issues.push(
              `Config field "${key}" child clipped outside card bounds: child=[${cr.left.toFixed(1)}, ${cr.right.toFixed(1)}], card=[${fr.left.toFixed(1)}, ${fr.right.toFixed(1)}]`,
            );
          }
        }
      }

      const header = document.querySelector("header");
      if (header && header.scrollWidth > header.clientWidth + 1) {
        issues.push(`TopBar overflow: scrollWidth=${header.scrollWidth} > clientWidth=${header.clientWidth}`);
      }

      return { fieldCount: fields.length, issues };
    });

    for (const issue of overflowCheck.issues) {
      failures.push(`OVERFLOW: ${issue}`);
    }
    summary.push(
      `Zero-overflow audit across ${overflowCheck.fieldCount} Config fields & TopBar: ${overflowCheck.issues.length} issues`,
    );

    // Verify PresetPicker dropdown is not clipped by TopBar
    await page.locator('[data-testid="preset-picker-trigger"]').click();
    const pickerDialog = page.locator('[aria-label="Preset benchmark picker"]');
    await pickerDialog.waitFor({ state: "visible", timeout: 5000 });
    const pickerBox = await pickerDialog.boundingBox();
    if (!pickerBox || pickerBox.height < 200) {
      failures.push(`PICKER: PresetPicker dropdown clipped or collapsed (height=${pickerBox?.height ?? 0}px)`);
    }
    await page.keyboard.press("Escape");

    // Check Benchmarks, History, Developer API pages (should have expanded 240px sidebar + 24px gutter)
    for (const nav of [
      { id: "benchmarks", label: "Benchmarks" },
      { id: "history", label: "History" },
      { id: "api", label: "Developer API" },
    ]) {
      await page.locator(`[data-nav-id="${nav.id}"]`).first().click();
      await page.waitForSelector('[data-testid="page-title"]', { timeout: 10000 });
      await page.waitForTimeout(200);
      const viewSelectors =
        nav.id === "benchmarks"
          ? ['[data-testid="sidebar"]', '[data-testid="page-title"]', '[data-testid="first-tab"]']
          : ['[data-testid="sidebar"]', '[data-testid="page-title"]'];
      const view = await measureEdges(page, viewSelectors);
      if (view.error) throw new Error(view.error);
      assertClose(
        view.results['[data-testid="sidebar"]']?.width,
        240,
        `${nav.label} expanded sidebar width`,
        failures,
        1.0,
      );
      const viewLeft = view.panelRect.left + view.gutter;
      for (const sel of viewSelectors.filter((s) => s !== '[data-testid="sidebar"]')) {
        assertClose(view.results[sel]?.left, viewLeft, `Desktop ${nav.label} left ${sel}`, failures);
      }
      summary.push(
        `Desktop ${nav.label}: sidebar=${view.results['[data-testid="sidebar"]']?.width.toFixed(0)}px, expectedLeft=${viewLeft.toFixed(1)}, titleLeft=${view.results['[data-testid="page-title"]']?.left.toFixed(1)}`,
      );
    }
  } finally {
    await browser.close();
  }

  for (const line of summary) {
    console.log(`PASS: ${line}`);
  }

  if (failures.length > 0) {
    console.error("\nSection 11 acceptance failures:");
    for (const f of failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }
  console.log("\nAll Section 9 + 10 + 11.7 acceptance checks passed.");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
