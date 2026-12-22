"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Cpu,
  Download,
  FilePlus2,
  MapPin,
  PanelLeft,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Square,
} from "lucide-react";
import type { SolverConfig } from "@tsptw/shared";
import { PresetPicker } from "@/components/controls/PresetPicker";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button, IconButton } from "@/components/ui/primitives";
import { Tooltip } from "@/components/ui/Tooltip";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import type { AppNavView, ConnectionState } from "@/store/workbench-store";

export interface TopBarProps {
  activeNav: AppNavView;
  pageTitle: string;
  isSolving: boolean;
  canSolve: boolean;
  hasActiveSnapshot: boolean;
  connectionState: ConnectionState;
  solver: SolverConfig["solver"];
  onSolverChange: (solver: SolverConfig["solver"]) => void;
  firstConfigError: string | null;
  hasValidationErrors: boolean;
  stopCount: number;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  showSearchInput: boolean;
  onActivateSearch: () => void;
  onToggleSidebar: () => void;
  onSelectPreset: (suite: string, name: string) => Promise<void>;
  onSelectGeoPreset?: (name: string) => Promise<void>;
  onCreateCustom2D: () => void;
  onCreateCustomGeo: () => void;
  onOpenGenerator: () => void;
  onOpenCommandPalette: () => void;
  onQuickSaveProject: () => void;
  isSavingProject?: boolean;
  hasInstance?: boolean;
  isDirty?: boolean;
  onOpenExport: () => void;
  onSolve: () => Promise<void>;
  onCancel: () => Promise<void>;
}

/**
 * 56px Workspace header separating Left Workspace Context (dataset, new canvas, stop search)
 * from Right Execution Controls (solver engine, export, and the dominant Run Solver primary CTA).
 */
export function TopBar({
  activeNav,
  pageTitle,
  isSolving,
  canSolve,
  hasActiveSnapshot,
  connectionState,
  solver,
  onSolverChange,
  firstConfigError,
  hasValidationErrors,
  stopCount,
  searchQuery,
  onSearchQueryChange,
  showSearchInput,
  onActivateSearch,
  onToggleSidebar,
  onSelectPreset,
  onSelectGeoPreset,
  onCreateCustom2D,
  onCreateCustomGeo,
  onOpenGenerator,
  onOpenCommandPalette,
  onQuickSaveProject,
  isSavingProject = false,
  hasInstance = false,
  isDirty = false,
  onOpenExport,
  onSolve,
  onCancel,
}: TopBarProps) {
  const language = usePreferencesStore((s) => s.prefs.language);
  const t = (key: Parameters<typeof getUiLabel>[1]) => getUiLabel(language, key);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const newMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!newMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNewMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [newMenuOpen]);

  return (
    <header className="relative z-30 flex h-[56px] shrink-0 items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <PageContainer className="flex items-center justify-between gap-3">
        {/* LEFT: Workspace Context */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Tooltip content="Toggle navigation sidebar" placement="bottom">
            <IconButton label="Toggle sidebar" onClick={onToggleSidebar}>
              <PanelLeft strokeWidth={1.5} className="h-4 w-4" />
            </IconButton>
          </Tooltip>

          {(activeNav === "studio" || activeNav === "api") && (
            <PresetPicker
              onSelectPreset={onSelectPreset}
              onSelectGeoPreset={onSelectGeoPreset}
            />
          )}

          {activeNav === "studio" && (
            <>
              <span
                aria-hidden="true"
                className="hidden h-5 w-px shrink-0 bg-[var(--border-subtle)] sm:inline-block"
              />

              <div ref={newMenuRef} className="relative shrink-0">
                <Button
                  variant="secondary"
                  size="md"
                  disabled={isSolving}
                  aria-haspopup="menu"
                  aria-expanded={newMenuOpen}
                  data-testid="topbar-new-menu-btn"
                  onClick={() => setNewMenuOpen((v) => !v)}
                >
                  <Plus strokeWidth={1.75} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  <span>{language === "vi" ? "Tạo mới" : "New"}</span>
                  <ChevronDown strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                </Button>

                {newMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Create new workspace"
                    className="absolute left-0 top-full z-50 mt-1.5 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-xs shadow-[var(--shadow-float)]"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onCreateCustomGeo();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <MapPin strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>{t("newMap")}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onCreateCustom2D();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <FilePlus2 strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>{t("new2d")}</span>
                    </button>
                    <div className="my-1 h-px bg-[var(--border-subtle)]" />
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="topbar-generate-btn"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onOpenGenerator();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-[var(--accent-soft-text)] hover:bg-[var(--accent-soft-bg)]"
                    >
                      <Sparkles strokeWidth={1.5} className="h-3.5 w-3.5" />
                      <span>{t("quickGenerate")}</span>
                    </button>
                  </div>
                )}
              </div>

              {showSearchInput ? (
                <>
                  <div className="relative hidden xl:block">
                    <Search
                      strokeWidth={1.5}
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]"
                    />
                    <input
                      type="text"
                      data-shortcut-search="true"
                      value={searchQuery}
                      onChange={(e) => onSearchQueryChange(e.target.value)}
                      placeholder={t("searchStops")}
                      aria-label="Search stops by id or name"
                      className="h-8 w-36 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-[13px] leading-[1.4] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none 2xl:w-44"
                    />
                  </div>
                  <Tooltip content="Search stops (/)" placement="bottom">
                    <IconButton
                      label="Search stops"
                      data-testid="topbar-search-trigger"
                      onClick={onActivateSearch}
                      className="hidden md:inline-flex xl:hidden"
                    >
                      <Search strokeWidth={1.5} className="h-3.5 w-3.5" />
                    </IconButton>
                  </Tooltip>
                </>
              ) : (
                <Tooltip content="Search stops (/)" placement="bottom">
                  <IconButton
                    label="Search stops"
                    data-testid="topbar-search-trigger"
                    onClick={onActivateSearch}
                    className="hidden md:inline-flex"
                  >
                    <Search strokeWidth={1.5} className="h-3.5 w-3.5" />
                  </IconButton>
                </Tooltip>
              )}

              <Tooltip content={`${t("commandPalette")} (Cmd/Ctrl+K)`} placement="bottom">
                <button
                  type="button"
                  data-testid="topbar-cmdk-btn"
                  onClick={onOpenCommandPalette}
                  aria-label="Open command palette"
                  className="hidden h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 text-xs font-medium text-[var(--text-secondary-on-subtle)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] md:inline-flex"
                >
                  <kbd className="font-mono-tabular text-xs">⌘K</kbd>
                </button>
              </Tooltip>
            </>
          )}

          {activeNav !== "studio" && activeNav !== "api" && (
            <span className="truncate text-[15px] font-semibold leading-[1.4] text-[var(--text-primary)]">
              {pageTitle}
            </span>
          )}
        </div>

        {/* RIGHT: Execution Controls */}
        <div className="flex shrink-0 items-center gap-2">
          {connectionState === "reconnecting" && (
            <span className="rounded-full border border-[var(--warning-soft-text)]/25 bg-[var(--warning-soft-bg)] px-2.5 py-0.5 text-[12px] font-medium leading-[1.4] text-[var(--warning-soft-text)]">
              Reconnecting…
            </span>
          )}

          {activeNav === "studio" && (
            <Tooltip content="Select solver engine" placement="bottom" wrapTrigger={isSolving}>
              <div className="relative inline-flex items-center">
                <Cpu
                  strokeWidth={1.5}
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]"
                />
                <ChevronDown
                  strokeWidth={1.5}
                  className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]"
                />
                <select
                  aria-label="Solver engine"
                  data-testid="header-solver-select"
                  disabled={isSolving}
                  value={solver}
                  onChange={(e) => onSolverChange(e.target.value as SolverConfig["solver"])}
                  className="h-8 cursor-pointer appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-8 text-[12px] font-medium leading-[1.4] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
                >
                  <option value="alns">ALNS v2</option>
                  <option value="heuristic">Heuristic</option>
                  <option value="ortools_gls">OR-Tools GLS</option>
                  <option value="ortools_cpsat">OR-Tools CP-SAT</option>
                </select>
              </div>
            </Tooltip>
          )}

          {activeNav === "studio" && (
            <Tooltip
              content={isDirty ? `${t("saveProject")} (${t("unsaved")})` : t("saveProject")}
              placement="bottom"
              wrapTrigger={!hasInstance || isSavingProject}
            >
              <Button
                variant="secondary"
                size="md"
                disabled={!hasInstance || isSavingProject}
                onClick={onQuickSaveProject}
                aria-label="Save project"
                data-testid="topbar-save-project-btn"
                className="relative"
              >
                <Save strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span className="hidden lg:inline">{t("save")}</span>
                {isDirty && (
                  <span
                    aria-label={t("unsaved")}
                    className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                  />
                )}
              </Button>
            </Tooltip>
          )}

          {(activeNav === "studio" || hasActiveSnapshot) && (
            <Tooltip content="Export solution & report (E)" placement="bottom">
              <Button variant="secondary" size="md" onClick={onOpenExport} aria-label="Export">
                <Download strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span className="hidden sm:inline">{t("export")}</span>
              </Button>
            </Tooltip>
          )}

          {activeNav === "studio" && (
            <>
              <span
                aria-hidden="true"
                className="hidden h-5 w-px shrink-0 bg-[var(--border-subtle)] sm:inline-block"
              />
              {isSolving ? (
                <Button
                  variant="danger-outline"
                  size="md"
                  data-testid="run-solver-btn"
                  onClick={() => void onCancel()}
                  className="px-3.5 font-semibold"
                >
                  <Square strokeWidth={1.5} className="h-3.5 w-3.5" />
                  <span>{t("stop")}</span>
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  data-testid="run-solver-btn"
                  disabled={!canSolve}
                  onClick={() => void onSolve()}
                  title={
                    firstConfigError
                      ? firstConfigError
                      : hasValidationErrors
                        ? "Fix invalid customer time windows before solving"
                        : stopCount < 1
                          ? "Load a preset or add at least 1 customer stop"
                          : "Run TSPTW solver (Cmd/Ctrl+Enter)"
                  }
                  className="px-3.5 font-semibold"
                >
                  <Play strokeWidth={1.5} className="h-3.5 w-3.5 fill-current" />
                  <span>{t("runSolver")}</span>
                </Button>
              )}
            </>
          )}
        </div>
      </PageContainer>
    </header>
  );
}
