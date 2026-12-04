import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CSS_PATH = path.resolve(__dirname, "../src/app/globals.css");

function parseColor(raw) {
  const str = raw.trim();
  if (str.startsWith("#")) {
    const hex = str.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split("")
            .map((c) => c + c)
            .join("")
        : hex;
    return [
      parseInt(full.slice(0, 2), 16),
      parseInt(full.slice(2, 4), 16),
      parseInt(full.slice(4, 6), 16),
      1,
    ];
  }
  const match = str.match(/rgba?\(([^)]+)\)/);
  if (match) {
    const parts = match[1].split(",").map((x) => Number(x.trim()));
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  throw new Error(`Unsupported color syntax: ${raw}`);
}

function compositeOver(fg, bg) {
  const a = fg[3];
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
    1,
  ];
}

function luminance([r, g, b]) {
  const norm = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * norm(r) + 0.7152 * norm(g) + 0.0722 * norm(b);
}

function contrastRatio(fgRaw, bgRaw, baseBackdrop = "#FFFFFF") {
  let bg = parseColor(bgRaw);
  if (bg[3] < 1) {
    bg = compositeOver(bg, parseColor(baseBackdrop));
  }
  let fg = parseColor(fgRaw);
  if (fg[3] < 1) {
    fg = compositeOver(fg, bg);
  }
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractThemeBlocks(css) {
  const lightMatch = css.match(/:root,\s*\n?\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
  const darkMatch = css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);
  if (!lightMatch || !darkMatch) {
    throw new Error("Could not locate light and dark theme token blocks in globals.css");
  }
  const parseVars = (block) => {
    const vars = {};
    const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
    let m;
    while ((m = re.exec(block)) !== null) {
      vars[m[1]] = m[2].trim();
    }
    return vars;
  };
  return {
    light: parseVars(lightMatch[1]),
    dark: parseVars(darkMatch[1]),
  };
}

function isPureHex(val, targetHex) {
  const s = val.trim().toUpperCase();
  if (s === targetHex) return true;
  if (targetHex === "#000000" && s === "#000") return true;
  if (targetHex === "#FFFFFF" && s === "#FFF") return true;
  return false;
}

export function runContrastAudit(cssPath = DEFAULT_CSS_PATH) {
  const css = fs.readFileSync(cssPath, "utf8");
  const themes = extractThemeBlocks(css);
  const rows = [];

  const checkPair = (themeName, token, pairLabel, fgRaw, bgRaw, tier, minRatio, maxRatio, backdrop) => {
    const ratio = contrastRatio(fgRaw, bgRaw, backdrop);
    let pass = true;
    let note = "PASS";
    if (minRatio !== null && ratio < minRatio) {
      pass = false;
      note = `FAIL (< ${minRatio}:1)`;
    }
    if (maxRatio !== null && ratio > maxRatio) {
      pass = false;
      note = `FAIL (too heavy > ${maxRatio}:1)`;
    }
    rows.push({
      theme: themeName,
      token,
      pair: pairLabel,
      ratio: Number(ratio.toFixed(2)),
      tier,
      pass,
      note,
    });
  };

  for (const themeName of ["light", "dark"]) {
    const t = themes[themeName];
    const backdrop = t["--bg-surface"];
    const positronLand = "#FAFAF8";

    // T1 Primary Text (>= 7:1)
    checkPair(themeName, "--text-primary", "on --bg-surface", t["--text-primary"], t["--bg-surface"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--text-primary", "on --bg-app", t["--text-primary"], t["--bg-app"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--text-primary", "on --bg-subtle", t["--text-primary"], t["--bg-subtle"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--pin-digit", "on --pin-fill", t["--pin-digit"], t["--pin-fill"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--pin-digit", "on --pin-fill-warn", t["--pin-digit"], t["--pin-fill-warn"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--pin-digit", "on --pin-fill-bad", t["--pin-digit"], t["--pin-fill-bad"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--pin-digit-neutral", "on --pin-fill", t["--pin-digit-neutral"], t["--pin-fill"], "T1", 7.0, null, backdrop);
    checkPair(themeName, "--tooltip-text", "on --tooltip-bg", t["--tooltip-text"], t["--tooltip-bg"], "T1", 7.0, null, backdrop);

    // T1 Graphics (>= 3:1; route >= 4.5:1)
    checkPair(themeName, "--node-ok", "on --bg-canvas", t["--node-ok"], t["--bg-canvas"], "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--route", "on --bg-canvas", t["--route"], t["--bg-canvas"], "T1-G", 4.5, null, backdrop);
    checkPair(themeName, "--route-solid", "on --route-casing", t["--route-solid"], t["--route-casing"], "T1-G", 4.5, null, backdrop);
    checkPair(themeName, "--route-solid", "on Positron land", t["--route-solid"], positronLand, "T1-G", 4.5, null, backdrop);
    checkPair(themeName, "--pin-ring-neutral", "on --pin-fill", t["--pin-ring-neutral"], t["--pin-fill"], "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-neutral", "on Positron land", t["--pin-ring-neutral"], positronLand, "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-ok", "on --pin-fill", t["--pin-ring-ok"], t["--pin-fill"], "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-ok", "on Positron land", t["--pin-ring-ok"], positronLand, "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-warn", "on --pin-fill-warn", t["--pin-ring-warn"], t["--pin-fill-warn"], "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-warn", "on Positron land", t["--pin-ring-warn"], positronLand, "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-bad", "on --pin-fill-bad", t["--pin-ring-bad"], t["--pin-fill-bad"], "T1-G", 3.0, null, backdrop);
    checkPair(themeName, "--pin-ring-bad", "on Positron land", t["--pin-ring-bad"], positronLand, "T1-G", 3.0, null, backdrop);

    // T2 Secondary Text & Semantic Chips (>= 4.5:1)
    checkPair(themeName, "--text-secondary", "on --bg-surface", t["--text-secondary"], t["--bg-surface"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--text-secondary", "on --bg-app", t["--text-secondary"], t["--bg-app"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--text-secondary-on-subtle", "on --bg-subtle", t["--text-secondary-on-subtle"], t["--bg-subtle"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--code-muted", "on --code-bg", t["--code-muted"], t["--code-bg"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--cta-primary-text", "on --accent-solid", t["--cta-primary-text"], t["--accent-solid"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--accent-soft-text", "on --accent-soft-bg", t["--accent-soft-text"], t["--accent-soft-bg"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--success-soft-text", "on --success-soft-bg", t["--success-soft-text"], t["--success-soft-bg"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--warning-soft-text", "on --warning-soft-bg", t["--warning-soft-text"], t["--warning-soft-bg"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--danger-soft-text", "on --danger-soft-bg", t["--danger-soft-text"], t["--danger-soft-bg"], "T2", 4.5, null, backdrop);
    checkPair(themeName, "--info-soft-text", "on --info-soft-bg", t["--info-soft-text"], t["--info-soft-bg"], "T2", 4.5, null, backdrop);

    // T3 Control Boundaries (>= 3:1)
    checkPair(themeName, "--border-control", "on --bg-surface", t["--border-control"], t["--bg-surface"], "T3", 3.0, null, backdrop);
    checkPair(themeName, "--border-control", "on --bg-app", t["--border-control"], t["--bg-app"], "T3", 3.0, null, backdrop);
    checkPair(themeName, "--border-control", "on --bg-subtle", t["--border-control"], t["--bg-subtle"], "T3", 3.0, null, backdrop);

    // T4 Structural Borders, Dividers & Grids (<= 1.6:1)
    checkPair(themeName, "--border-subtle", "on --bg-surface", t["--border-subtle"], t["--bg-surface"], "T4", null, 1.6, backdrop);
    checkPair(themeName, "--border-strong", "on --bg-surface", t["--border-strong"], t["--bg-surface"], "T4", null, 1.6, backdrop);
    checkPair(themeName, "--border-row", "on --bg-surface", t["--border-row"], t["--bg-surface"], "T4", null, 1.6, backdrop);
    checkPair(themeName, "--chart-grid", "on --bg-surface", t["--chart-grid"], t["--bg-surface"], "T4", null, 1.6, backdrop);

    // Pure #000000 / #FFFFFF ban check (allow --cta-primary-text on accent-solid, --depot-ring/--route-casing halos, and Light --bg-surface/--bg-workbench card surface)
    const allowedWhite = new Set([
      "--cta-primary-text",
      "--depot-ring",
      "--geo-depot-ring",
      "--route-casing",
      "--bg-surface",
      "--bg-workbench",
    ]);
    for (const [key, val] of Object.entries(t)) {
      if (isPureHex(val, "#000000")) {
        rows.push({
          theme: themeName,
          token: key,
          pair: "pure #000000 ban",
          ratio: 0,
          tier: "RULE-1",
          pass: false,
          note: "FAIL (pure #000000 forbidden)",
        });
      }
      if (
        isPureHex(val, "#FFFFFF") &&
        !(
          allowedWhite.has(key) &&
          (themeName === "light" ||
            key === "--cta-primary-text" ||
            key === "--geo-depot-ring" ||
            key === "--route-casing")
        )
      ) {
        rows.push({
          theme: themeName,
          token: key,
          pair: "pure #FFFFFF ban",
          ratio: 0,
          tier: "RULE-1",
          pass: false,
          note: "FAIL (pure #FFFFFF forbidden)",
        });
      }
    }
  }

  const failures = rows.filter((r) => !r.pass);
  return { rows, failures, passed: failures.length === 0 };
}

function formatTable(rows) {
  const header = `${"Theme".padEnd(6)} | ${"Token".padEnd(28)} | ${"Pair".padEnd(24)} | ${"Ratio".padStart(6)} | ${"Tier".padEnd(6)} | Result`;
  const sep = "-".repeat(header.length);
  const lines = [header, sep];
  for (const r of rows) {
    lines.push(
      `${r.theme.padEnd(6)} | ${r.token.padEnd(28)} | ${r.pair.padEnd(24)} | ${r.ratio.toFixed(2).padStart(6)} | ${r.tier.padEnd(6)} | ${r.note}`,
    );
  }
  return lines.join("\n");
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const { rows, failures, passed } = runContrastAudit();
  console.log(formatTable(rows));
  console.log(`\nChecked ${rows.length} token pairs — ${failures.length} failures.`);
  if (!passed) process.exit(1);
}
