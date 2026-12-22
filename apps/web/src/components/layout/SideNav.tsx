"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Code2,
  Compass,
  CreditCard,
  Database,
  HelpCircle,
  History,
  LogOut,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Sun,
  User,
} from "lucide-react";
import type { AuthUser, PlanInfo, UsageSummary } from "@tsptw/shared";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Tooltip } from "@/components/ui/Tooltip";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import type { AppNavView } from "@/store/workbench-store";

export interface NavItemDescriptor {
  id: AppNavView;
  label: string;
}

export interface SideNavProps {
  activeNav: AppNavView;
  onSelectNav: (nav: AppNavView) => void;
  navItems: readonly NavItemDescriptor[];
  isSolving: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onShowShortcuts: () => void;
  authenticated: boolean;
  authLoading: boolean;
  authUser: AuthUser | null;
  authPlan: PlanInfo;
  authUsage: UsageSummary;
  userInitials: string;
  onOpenAuthModal: (mode: "login" | "register") => void;
  onLogout: () => void;
}

function getNavIcon(id: AppNavView) {
  switch (id) {
    case "studio":
      return Compass;
    case "benchmarks":
      return Database;
    case "history":
      return History;
    case "api":
      return Code2;
    case "pricing":
      return CreditCard;
    case "account":
      return User;
    case "settings":
      return Settings;
    case "admin":
      return Shield;
    default:
      return Compass;
  }
}

const AVATAR_PRESET_STYLES: Record<string, string> = {
  crimson: "border-[#A20D25] bg-[#C8102E] text-white",
  charcoal: "border-[#181818] bg-[#27272A] text-white",
  amber: "border-[#92400E] bg-[#B45309] text-white",
  teal: "border-[#115E59] bg-[#0F766E] text-white",
  indigo: "border-[#3730A3] bg-[#4338CA] text-white",
  rose: "border-[#9F1239] bg-[#BE123C] text-white",
};

function renderUserAvatar(
  avatarUrl: string | null | undefined,
  initials: string,
  sizeClass: "h-8 w-8" | "h-9 w-9",
) {
  if (avatarUrl) {
    if (/^https?:\/\//i.test(avatarUrl) || /^data:image\//i.test(avatarUrl)) {
      return (
        <img
          src={avatarUrl}
          alt=""
          className={`${sizeClass} shrink-0 rounded-full object-cover border border-[var(--border-subtle)]`}
        />
      );
    }
    if (avatarUrl.startsWith("preset:")) {
      const color = avatarUrl.slice("preset:".length).toLowerCase();
      const presetClass = AVATAR_PRESET_STYLES[color];
      if (presetClass) {
        return (
          <span
            className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${presetClass}`}
          >
            {initials}
          </span>
        );
      }
    }
  }
  return (
    <span
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-xs font-semibold text-[var(--accent-soft-text)]`}
    >
      {initials}
    </span>
  );
}

/**
 * Single workspace sidebar sitting directly on the AdFlux gradient stage.
 * Toggles cleanly in-place between 56px icon-only and 240px expanded on button click (no hover popup).
 */
export function SideNav({
  activeNav,
  onSelectNav,
  navItems,
  isSolving,
  collapsed,
  onToggleCollapse,
  theme,
  onToggleTheme,
  onShowShortcuts,
  authenticated,
  authLoading,
  authUser,
  authPlan,
  authUsage,
  userInitials,
  onOpenAuthModal,
  onLogout,
}: SideNavProps) {
  const language = usePreferencesStore((s) => s.prefs.language);
  const [menuOpen, setMenuOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const usageLabel = authUsage.periodType === "day" ? "Solves today" : "Solves this month";
  const usageLimitText = authUsage.solvesLimit === null ? "∞" : String(authUsage.solvesLimit);
  const usagePct =
    authUsage.solvesLimit && authUsage.solvesLimit > 0
      ? Math.min(100, Math.round((authUsage.solvesUsed / authUsage.solvesLimit) * 100))
      : 0;

  const renderUsageAndAccountCard = () => (
    <div
      ref={menuRef}
      data-testid="sidebar-account-card"
      className="relative rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-xs)]"
    >
      {/* Usage Half */}
      <div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">{usageLabel}</span>
          <span className="tabular-nums font-semibold text-[var(--text-primary)]">
            {authUsage.solvesUsed} / {usageLimitText}
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--accent-soft-bg)]">
          <div
            className="h-full rounded-full bg-[var(--accent-solid)] transition-all duration-300"
            style={{ width: `${usagePct}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--text-primary)]">{authPlan.name}</span>
          {authPlan.id !== "pro" && authPlan.id !== "enterprise" ? (
            <Link
              href={authenticated ? "/#pricing" : "/register"}
              onClick={(e) => {
                e.preventDefault();
                if (!authenticated) {
                  onOpenAuthModal("register");
                } else {
                  onSelectNav("pricing");
                }
              }}
              className="font-medium text-[var(--accent-soft-text)] hover:underline"
            >
              {getUiLabel(language, "upgrade")}
            </Link>
          ) : (
            <span className="rounded-full border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--accent-soft-text)]">
              {authUser?.role === "admin" ? "Admin" : "Active"}
            </span>
          )}
        </div>
      </div>

      <div className="my-3 h-px bg-[var(--border-subtle)]" />

      {/* Account Half */}
      {authenticated ? (
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {renderUserAvatar(authUser?.avatarUrl, userInitials, "h-8 w-8")}
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                {authUser?.displayName ?? "Signed in"}
              </div>
              {authUser?.email && (
                <div className="truncate text-xs text-[var(--text-secondary)]">
                  {authUser.email}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            aria-label="Account menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <MoreHorizontal strokeWidth={1.5} className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Account actions"
              className="absolute bottom-full right-0 z-30 mb-2 w-52 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-xs shadow-[var(--shadow-float)]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onSelectNav("account");
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <User strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>{getUiLabel(language, "account")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onSelectNav("settings");
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Settings strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>{getUiLabel(language, "settings")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onSelectNav("pricing");
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <CreditCard strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Plans &amp; Billing</span>
              </button>
              {authUser?.role === "admin" && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSelectNav("admin");
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <Shield strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  <span>Admin Dashboard</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleTheme();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                {theme === "dark" ? (
                  <Sun strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                ) : (
                  <Moon strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                )}
                <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onShowShortcuts();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <HelpCircle strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Help &amp; shortcuts</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                role="menuitem"
                disabled={authLoading}
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-[var(--accent-soft-text)] hover:bg-[var(--accent-soft-bg)] disabled:opacity-50"
              >
                <LogOut strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Log out</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <User strokeWidth={1.5} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                Guest
              </div>
              <div className="truncate text-xs text-[var(--text-secondary)]">
                Sign in to save your solves
              </div>
            </div>
          </div>

          <button
            type="button"
            data-button-level="secondary"
            onClick={() => {
              onOpenAuthModal("login");
            }}
            className="flex h-8 w-full cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium leading-[1.4] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
          >
            {getUiLabel(language, "signIn")}
          </button>

          <p className="text-center text-xs text-[var(--text-secondary)]">
            No account?{" "}
            <button
              type="button"
              onClick={() => {
                onOpenAuthModal("register");
              }}
              className="cursor-pointer font-medium text-[var(--accent-soft-text)] hover:underline"
            >
              Create one
            </button>
          </p>
        </div>
      )}
    </div>
  );

  if (collapsed) {
    return (
      <aside
        aria-label="Primary navigation"
        data-testid="sidebar"
        className="relative z-30 flex h-full w-[56px] shrink-0 flex-col items-center justify-between px-1.5 py-3 select-none"
      >
        <div className="flex flex-col items-center gap-2">
          <Tooltip content="TSPTW Studio · HUST" placement="right">
            <button
              type="button"
              onClick={() => onSelectNav("studio")}
              aria-label="TSPTW Studio home"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              <BrandLogo variant="mark" size="md" />
            </button>
          </Tooltip>

          <Tooltip content="Expand sidebar" placement="right">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]/80 hover:text-[var(--text-primary)]"
            >
              <PanelLeftOpen strokeWidth={1.5} className="h-4 w-4" />
            </button>
          </Tooltip>

          <nav
            aria-label="Workspace modules"
            className="mt-1 flex flex-col items-center gap-1"
          >
            {navItems.map((item) => {
              const Icon = getNavIcon(item.id);
              const active = activeNav === item.id;
              const showDot = item.id === "studio" && isSolving;
              return (
                <Tooltip key={item.id} content={item.label} placement="right">
                  <button
                    type="button"
                    data-nav-id={item.id}
                    onClick={() => onSelectNav(item.id)}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    className={`relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                      active
                        ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] shadow-[var(--shadow-xs)]"
                        : "border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                    }`}
                  >
                    <Icon strokeWidth={1.5} className="h-[18px] w-[18px]" />
                    {showDot && (
                      <span
                        aria-label="Solver running"
                        className="absolute right-1.5 top-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]"
                      />
                    )}
                  </button>
                </Tooltip>
              );
            })}
          </nav>
        </div>

        {/* Collapsed footer: avatar expands sidebar in-place (zero map/footer overlay occlusion) */}
        <div className="relative flex flex-col items-center">
          <Tooltip
            content={
              authenticated
                ? `${authUser?.displayName ?? "Account"} — expand sidebar`
                : "Account & usage — expand sidebar"
            }
            placement="right"
          >
            <button
              type="button"
              aria-label="Expand sidebar for account and settings"
              onClick={onToggleCollapse}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              {authenticated ? (
                renderUserAvatar(authUser?.avatarUrl, userInitials, "h-9 w-9")
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]">
                  <User strokeWidth={1.5} className="h-4 w-4" />
                </span>
              )}
            </button>
          </Tooltip>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Primary navigation"
      data-testid="sidebar"
      className="relative z-10 flex h-full w-[240px] shrink-0 flex-col justify-between pl-4 pr-2.5 py-3 select-none transition-[width] duration-150"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-1.5 pb-3 pt-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectNav("studio")}
              aria-label="TSPTW Studio home"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              <BrandLogo variant="mark" size="md" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                TSPTW Studio
              </div>
              <div className="whitespace-nowrap text-xs tracking-[-0.02em] text-[var(--text-secondary)]">
                HUST · Route Optimizer
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]/80 hover:text-[var(--text-primary)]"
          >
            <PanelLeftClose strokeWidth={1.5} className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 pb-1.5 text-xs font-medium uppercase tracking-[0.06em] leading-[1.4] text-[var(--text-secondary)]">
          Platform
        </div>

        <nav aria-label="Workspace modules" className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = getNavIcon(item.id);
            const active = activeNav === item.id;
            const showDot = item.id === "studio" && isSolving;
            return (
              <button
                key={item.id}
                type="button"
                data-nav-id={item.id}
                onClick={() => onSelectNav(item.id)}
                aria-current={active ? "page" : undefined}
                className={`group flex h-9 w-full cursor-pointer items-center justify-between rounded-xl border px-2.5 text-[13px] leading-[1.4] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                  active
                    ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                    : "border-transparent bg-transparent font-normal text-[var(--text-secondary)] hover:bg-black/[0.04] hover:text-[var(--text-primary)] dark:hover:bg-white/[0.06]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    strokeWidth={1.5}
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active
                        ? "text-[var(--accent)]"
                        : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {showDot && (
                  <span
                    aria-label="Solver running"
                    className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Merged SidebarFooter */}
      <div className="mt-3 shrink-0">
        {renderUsageAndAccountCard()}

        {!authenticated && (
          <div className="mt-2 flex items-center justify-between gap-1 px-1">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]"
            >
              {theme === "dark" ? (
                <Sun strokeWidth={1.5} className="h-3.5 w-3.5" />
              ) : (
                <Moon strokeWidth={1.5} className="h-3.5 w-3.5" />
              )}
              <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
            </button>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onSelectNav("settings")}
                aria-label={getUiLabel(language, "settings")}
                title={getUiLabel(language, "settings")}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]"
              >
                <Settings strokeWidth={1.5} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onShowShortcuts}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]"
              >
                <HelpCircle strokeWidth={1.5} className="h-3.5 w-3.5" />
                <span>Help</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
