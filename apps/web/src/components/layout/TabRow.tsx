"use client";

import React, { useMemo } from "react";
import {
  BarChart3,
  Compass,
  GanttChartSquare,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Share2,
} from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { StatPill, type StatPillProps } from "@/components/layout/StatPill";
import { IconButton } from "@/components/ui/primitives";
import { Tooltip } from "@/components/ui/Tooltip";
import { UnderlineTabs, type UnderlineTabItem } from "@/components/ui/UnderlineTabs";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import type { WorkspaceTab } from "@/store/workbench-store";

export interface TabRowProps {
  workspaceTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  hasSolvedResult: boolean;
  isSolving: boolean;
  hasTelemetry: boolean;
  hasViolation: boolean;
  hasProblem: boolean;
  ignoreTimeWindows: boolean;
  timeLimitSec: number;
  maxTimeLimitSec: number;
  onTimeLimitChange: (sec: number) => void;
  onOpenConfigParam: (paramKey: string) => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  isHistoricalSnapshot: boolean;
  snapshotSeq?: number;
  snapshotCount?: number;
  onReturnToLiveOrBest: () => void;
  isPinned?: boolean;
  pinnedDeltaCost?: number | null;
  onTogglePinBaseline?: () => void;
  canShare?: boolean;
  isSharing?: boolean;
  onQuickShare?: () => void;
  statPillProps: StatPillProps;
}

/**
 * 42px secondary navigation row combining Route Map / Schedule / Analytics tabs
 * with explicit execution/feasibility summary, quick time-budget presets, and inspector toggle.
 */
export function TabRow({
  workspaceTab,
  onSelectTab,
  hasSolvedResult,
  isSolving,
  hasTelemetry,
  hasViolation,
  hasProblem,
  ignoreTimeWindows,
  timeLimitSec,
  maxTimeLimitSec,
  onTimeLimitChange,
  onOpenConfigParam,
  inspectorOpen,
  onToggleInspector,
  isHistoricalSnapshot,
  snapshotSeq,
  snapshotCount,
  onReturnToLiveOrBest,
  isPinned = false,
  pinnedDeltaCost = null,
  onTogglePinBaseline,
  canShare = false,
  isSharing = false,
  onQuickShare,
  statPillProps,
}: TabRowProps) {
  const language = usePreferencesStore((s) => s.prefs.language);
  const t = (key: Parameters<typeof getUiLabel>[1]) => getUiLabel(language, key);
  const timeOptions = useMemo(
    () =>
      Array.from(
        new Set(
          maxTimeLimitSec >= 60
            ? [2, 5, 15, 60]
            : maxTimeLimitSec >= 15
              ? [2, 5, Math.min(15, Math.floor(maxTimeLimitSec))]
              : maxTimeLimitSec >= 10
                ? [2, 5, 10]
                : [2, Math.max(2, Math.floor(maxTimeLimitSec))],
        ),
      ),
    [maxTimeLimitSec],
  );

  const isCustomTimeLimit = !timeOptions.includes(timeLimitSec);

  const tabItems = useMemo<ReadonlyArray<UnderlineTabItem<WorkspaceTab>>>(
    () => [
      {
        id: "map",
        label: t("routeMap"),
        icon: Compass,
        dataTestId: "first-tab",
      },
      {
        id: "schedule",
        label: t("schedule"),
        icon: GanttChartSquare,
        disabled: !hasSolvedResult && !isSolving,
        tooltip:
          hasSolvedResult || isSolving
            ? "Inspect arrival, waiting, and slack per stop"
            : "Run the solver to unlock",
        indicator: hasViolation ? (
          <span
            aria-label="Schedule violation"
            className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]"
          />
        ) : undefined,
      },
      {
        id: "analytics",
        label: t("analytics"),
        icon: BarChart3,
        disabled: !hasSolvedResult && !isSolving && !hasTelemetry,
        tooltip:
          hasSolvedResult || isSolving || hasTelemetry
            ? "Inspect convergence curve and ALNS operator weights"
            : "Run the solver to unlock",
      },
    ],
    [hasSolvedResult, isSolving, hasTelemetry, hasViolation, language],
  );

  return (
    <nav
      aria-label="Workspace secondary navigation"
      className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <PageContainer className="flex h-[42px] items-center justify-between gap-6">
        <UnderlineTabs
          items={tabItems}
          activeId={workspaceTab}
          onSelect={onSelectTab}
          ariaLabel="Workspace views"
          heightClassName="h-full"
        />

        <div
          data-testid="solver-controls"
          className="flex min-w-0 items-center justify-end"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {isHistoricalSnapshot &&
              snapshotSeq !== undefined &&
              snapshotCount !== undefined && (
                <div className="hidden items-center gap-1.5 rounded-full bg-[var(--warning-soft-bg)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--warning-soft-text)] lg:inline-flex">
                  <span className="tabular-nums">
                    #{snapshotSeq}/{snapshotCount}
                  </span>
                  <button
                    type="button"
                    onClick={onReturnToLiveOrBest}
                    className="cursor-pointer underline decoration-current underline-offset-2"
                  >
                    {isSolving ? "Live" : "Best"}
                  </button>
                </div>
              )}

            {ignoreTimeWindows && (
              <Tooltip content="Pure TSP active — click to edit in Config > Routing" placement="bottom">
                <button
                  type="button"
                  data-testid="tabrow-pure-tsp-chip"
                  onClick={() => onOpenConfigParam("ignoreTimeWindows")}
                  className="hidden cursor-pointer items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--text-secondary-on-subtle)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] lg:inline-flex"
                >
                  Pure TSP
                </button>
              </Tooltip>
            )}

            <StatPill {...statPillProps} />

            {hasSolvedResult && isPinned && pinnedDeltaCost !== null && Math.abs(pinnedDeltaCost) > 0.001 && (
              <span
                data-testid="tabrow-pinned-delta"
                className={`hidden items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums lg:inline-flex ${
                  pinnedDeltaCost < 0
                    ? "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                    : "bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]"
                }`}
              >
                Δ {pinnedDeltaCost > 0 ? `+${Math.round(pinnedDeltaCost).toLocaleString()}` : Math.round(pinnedDeltaCost).toLocaleString()}
              </span>
            )}

            {hasSolvedResult && onTogglePinBaseline && (
              <Tooltip
                content={isPinned ? t("unpinBaseline") : t("pinBaseline")}
                placement="bottom"
              >
                <button
                  type="button"
                  data-testid="tabrow-pin-btn"
                  aria-pressed={isPinned}
                  onClick={onTogglePinBaseline}
                  className={`hidden h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors lg:inline-flex ${
                    isPinned
                      ? "border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary-on-subtle)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Pin strokeWidth={1.75} className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">
                    {isPinned ? t("unpinBaseline") : t("pinBaseline")}
                  </span>
                </button>
              </Tooltip>
            )}

            {hasSolvedResult && canShare && onQuickShare && (
              <Tooltip content="Copy driver share link (7 days)" placement="bottom">
                <button
                  type="button"
                  data-testid="tabrow-share-btn"
                  disabled={isSharing}
                  onClick={onQuickShare}
                  className="hidden h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-secondary-on-subtle)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50 lg:inline-flex"
                >
                  <Share2 strokeWidth={1.75} className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">{t("share")}</span>
                </button>
              </Tooltip>
            )}
          </div>

          {(hasProblem || workspaceTab === "map") && (
            <span
              aria-hidden="true"
              className="mx-3 hidden h-4 w-px shrink-0 bg-[var(--border-subtle)] md:inline-block"
            />
          )}

          <div className="flex shrink-0 items-center gap-2">
            {hasProblem && (
              <div
                role="group"
                aria-label="Quick time limit presets"
                data-testid="time-limit-presets"
                className="hidden h-8 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 md:inline-flex"
              >
                {timeOptions.map((sec) => {
                  const active = timeLimitSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={isSolving}
                      aria-pressed={active}
                      onClick={() => onTimeLimitChange(sec)}
                      className={`tabular-nums cursor-pointer rounded-md px-2 py-0.5 text-[12px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        active
                          ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                          : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {sec}s
                    </button>
                  );
                })}
                {isCustomTimeLimit && (
                  <Tooltip content="Custom time limit — click to edit in Config > Search" placement="bottom">
                    <button
                      type="button"
                      data-testid="time-limit-custom-chip"
                      onClick={() => onOpenConfigParam("timeLimitSec")}
                      className="tabular-nums cursor-pointer rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[12px] font-semibold leading-[1.4] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                    >
                      Custom {timeLimitSec}s
                    </button>
                  </Tooltip>
                )}
              </div>
            )}

            {workspaceTab === "map" && (
              <Tooltip
                content={inspectorOpen ? "Hide panel (\\)" : "Show panel (\\)"}
                placement="bottom"
              >
                <IconButton
                  label={inspectorOpen ? "Hide panel" : "Show panel"}
                  data-testid="panel-toggle"
                  aria-expanded={inspectorOpen}
                  onClick={onToggleInspector}
                >
                  {inspectorOpen ? (
                    <PanelRightClose strokeWidth={1.5} className="h-4 w-4" />
                  ) : (
                    <PanelRightOpen strokeWidth={1.5} className="h-4 w-4" />
                  )}
                </IconButton>
              </Tooltip>
            )}
          </div>
        </div>
      </PageContainer>
    </nav>
  );
}
