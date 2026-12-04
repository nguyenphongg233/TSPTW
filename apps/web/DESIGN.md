# TSPTW Studio — UI Design & Layout Engineering Rulebook (`DESIGN.md`)

This document is the single source of truth for visual design, layout containment, eye-comfort ergonomics, and automated UI quality checks in `apps/web`. Every UI component and change MUST follow these rules.

---

## 1. Color System & Eye-Comfort Palette

- **Light Mode (Default — Low-Glare Paper Gray + Deep Forest):**
  - Canvas surface: `#F1F2F4` (`--bg-canvas`) — soft neutral paper gray to prevent white-screen glare and avoid beige/cream AI defaults.
  - Primary panels / sheets: `#FFFFFF` (`--bg-workbench`).
  - Recessed chrome / sidebar: `#ECEEF0` (`--bg-elevated`), hover `#E3E6EA` (`--bg-hover`).
  - Hairline borders: `#E2E5E9` (`--border-subtle`), strong `#CBD0D7` (`--border-strong`).
  - Ink: `#1C1917` primary, `#44403C` secondary, `#57534E` muted.
  - Brand & primary CTA: Deep Forest Emerald `#047857` (hover `#065F46`, text `#FFFFFF`).
- **Dark Mode (Warm Charcoal + Luminous Emerald):**
  - Canvas `#141413`, sheets `#1B1A19`, elevated `#222120`, borders `#2E2D2B` / `#44403C`.
  - Ink `#FAFAF9` / `#D6D3D1` / `#A8A29E`, brand `#34D399`, primary CTA `#10B981` with `#052E24` text.
- **Semantic WCAG AA Token Pairs (`>= 4.5:1` contrast required):**
  - Always use solid semantic background/text pairs (`--status-feasible-bg`/`--status-feasible`, `--status-tight-bg`/`--status-tight`, `--status-violated-bg`/`--status-violated`, `--accent-soft-bg`/`--accent-soft-text`).
  - **Never** use raw `/10` or `/15` pastel-on-pastel opacity tints for badges or status text.
  - **Never** use cyan/violet CSS `linear-gradient` fills as decorative bars; use discrete color swatches.

---

## 2. Typography & Numeric Precision

- **UI & Headings:** `Plus Jakarta Sans` (`-0.02em` tracking on headings).
- **Data, Metrics & Code:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` (`.font-mono-tabular`).
- **Minimum Font Size Floor:** Functional UI text MUST be **`>= 12px` (`text-xs`)**. Zero `text-[9px]` or `text-[10px]` anywhere in `apps/web/src`. Only compact `<kbd>` keycap hints may use `11px`.
- **Clean Numeric Formatting:**
  - Never display signed zero (`-0.0%` or `+0.0%`). Normalize values with `Math.abs(v) < 0.05` or omit redundant zero deltas.
  - Use plain, user-centered labels (`Earliest`, `Latest`, `Service`, `Slack`, `Time to Best`, `Auto 2D Layout`) instead of terse internal abbreviations (`E`, `L`, `SVC`, `TTB`).

---

## 3. Layout Containment & Anti-Clipping Rules (CRITICAL)

1. **No Floating `absolute` Popovers Inside Narrow `overflow-hidden` Panels:**
   - Inside right/left sidebars or inspectors (`width <= 360px`), **never** render an `absolute` floating popover that can be sliced by `overflow-hidden` ancestors.
   - Use an **inline collapsible drawer** spanning the full width of the panel instead.
2. **Viewport-Clamped Header Dropdowns:**
   - Top-bar dropdowns (e.g., `PresetPicker`) MUST clamp their width to `w-[min(380px,calc(100vw-2rem))]` so they never overflow narrow viewports.
3. **Toolbar Density Budget (`<= 340px` panels):**
   - Never cram a search input AND multiple text buttons onto a single narrow row.
   - Give search inputs their own full-width row (`w-full`), and place secondary action buttons on a dedicated balanced row (`grid-cols-2 gap-1.5`) below.
4. **Single Contextual Banner Rule:**
   - Display at most **one** contextual banner (Historical Snapshot OR Solved Summary OR Error) above the workspace at any time. Never stack multiple full-width banners vertically.
5. **Replay Scrubber Height Budget:**
   - The bottom Time Machine scrubber MUST remain strictly **2 rows** (Row 1: single-line attribution + Edge Diff toggle; Row 2: transport + timeline + speed). Never let badges wrap into 3–4 stacked rows.
6. **Progressive Workspace Disclosure:**
   - Keep the left rail focused on 4 top-level destinations (`Workspace`, `Benchmarks`, `History`, `Developer API`).
   - Inside `Workspace`, display the 3-stage flow (`1. Setup → 2. Solve → 3. Inspect [Route Map | Schedule | Analytics]`).
   - Hide empty post-solve chrome (`ReplayScrubber`, `Export`, empty KPI dashes) until a solve is running or completed; show an actionable Pre-Solve Setup Bar with quick time budget (`2s` / `5s` / `15s`) and `Run Solver` CTA instead.

---

## 4. Dense Canvas Visualization & Edge Diff Ergonomics

- **Dense Graph Comfort (`N > 150`):**
  - Reduce normal feasible stop saturation (`#3B7A65` at `72%` opacity in light mode) and node radius (`2.3px` for `N > 300`, `3.6px` for `N > 100`), and soften default edge opacity (`0.34` at `N > 300`) to prevent optical "confetti" eye fatigue.
  - Keep `Depot`, `Tight`, `Violated`, and `Hovered/Selected` stops high-contrast.
- **Spotlight Edge Diff Mode:**
  - **Added edges:** Cobalt Blue (`#2563EB` light / `#38BDF8` dark), solid `2.8px` + soft halo + directional chevrons.
  - **Removed edges:** Vermilion Red (`#DC2626` light / `#FB7185` dark), dashed `[7, 4]`, `2.4px` + soft halo, drawn **above** unchanged edges.
  - **Focus-Dimming:** When Edge Diff is active, fade unchanged edges to `13%` opacity and unchanged stops to `22%` neutral gray, while highlighting changed-edge endpoints with a crisp ring.
  - Active `Edge Diff` toggle uses a solid filled blue pill so its state is unmistakable.
- **Robust 2D Projection (`mds-projector.ts`):**
  - Always filter one-way Big-M sentinel distances (`> 15 × median`) before squaring distances in Classical MDS so Closed-TSPTW dummy return depots never collapse real customers into a single point.

---

## 5. Accessibility & Pre-Ship Verification Gate

- Respect `@media (prefers-reduced-motion: reduce)`.
- Before committing any UI change, ALL checks below must pass:
  1. `pnpm typecheck` — 0 TypeScript errors.
  2. `pnpm test` — 100% Vitest pass across `shared`, `api`, and `web`.
  3. `impeccable detect --json http://localhost:3000` and `http://localhost:3000/history` — **0 anti-patterns (`[]`)**.
  4. Zero `text-[9px]` / `text-[10px]` matches in `apps/web/src`.
  5. Visual verification of every expandable drawer/popover inside sidebars (zero clipping).
