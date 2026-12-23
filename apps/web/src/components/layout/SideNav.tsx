"use client";

import React from "react";
import Link from "next/link";
import {
  Code2,
  Compass,
  CreditCard,
  Database,
  FolderKanban,
  HelpCircle,
  History,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Sun,
  User,
} from "lucide-react";
import type { AuthUser, PlanInfo, UsageSummary } from "@tsptw/shared";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { SidebarBackdrop } from "@/components/brand/SidebarBackdrop";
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
    case "projects":
      return FolderKanban;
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
  rose: "border-[#6B21A8] bg-[#7E22CE] text-white",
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

  const usageLabel = authUsage.periodType === "day" ? "Solves today" : "Solves this month";
  const usageLimitText = authUsage.solvesLimit === null ? "∞" : String(authUsage.solvesLimit);
  const usagePct =
    authUsage.solvesLimit && authUsage.solvesLimit > 0
      ? Math.min(100, Math.round((authUsage.solvesUsed / authUsage.solvesLimit) * 100))
      : 0;

  const renderUsageAndAccountCard = () => (
    <div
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
        {authUsage.solvesLimit === null ? (
          <div className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {language === "vi" ? "Không giới hạn lượt giải" : "Unlimited quota"}
          </div>
        ) : (
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--accent-soft-bg)]">
            <div
              className="h-full rounded-full bg-[var(--accent-solid)] transition-all duration-300"
              style={{ width: `${usagePct}%` }}
            />
          </div>
        )}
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
              {authUser?.role === "admin"
                ? "Admin"
                : authUser?.role === "operator"
                  ? "Operator"
                  : "Active"}
            </span>
          )}
        </div>
      </div>

      <div className="my-3 h-px bg-[var(--border-subtle)]" />

      {/* Account Half */}
      {authenticated ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectNav("account")}
            aria-label={getUiLabel(language, "account")}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg p-0.5 text-left transition-colors hover:bg-[var(--bg-subtle)]"
          >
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
          </button>

          <Tooltip content={language === "vi" ? "Đăng xuất" : "Log out"} placement="right">
            <button
              type="button"
              aria-label="Log out"
              disabled={authLoading}
              onClick={onLogout}
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)] disabled:opacity-50"
            >
              <LogOut strokeWidth={1.5} className="h-4 w-4" />
            </button>
          </Tooltip>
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

          <Link
            href="/login"
            data-button-level="secondary"
            className="flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium leading-[1.4] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
          >
            {getUiLabel(language, "signIn")}
          </Link>

          <p className="text-center text-xs text-[var(--text-secondary)]">
            No account?{" "}
            <Link
              href="/register"
              className="font-medium text-[var(--accent-soft-text)] hover:underline"
            >
              Create one
            </Link>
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
              className="flex h-8 w-10 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              <BrandLogo variant="mark" size="sm" />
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
                        : "border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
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

          <div className="my-1.5 h-px w-6 bg-[var(--border-subtle)]" />

          <div className="flex flex-col items-center gap-1">
            {authenticated && (
              <Tooltip content={getUiLabel(language, "account")} placement="right">
                <button
                  type="button"
                  data-nav-id="account"
                  onClick={() => onSelectNav("account")}
                  aria-label={getUiLabel(language, "account")}
                  aria-current={activeNav === "account" ? "page" : undefined}
                  className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                    activeNav === "account"
                      ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] shadow-[var(--shadow-xs)]"
                      : "border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <User strokeWidth={1.5} className="h-[18px] w-[18px]" />
                </button>
              </Tooltip>
            )}

            <Tooltip content={getUiLabel(language, "settings")} placement="right">
              <button
                type="button"
                data-nav-id="settings"
                onClick={() => onSelectNav("settings")}
                aria-label={getUiLabel(language, "settings")}
                aria-current={activeNav === "settings" ? "page" : undefined}
                className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                  activeNav === "settings"
                    ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] shadow-[var(--shadow-xs)]"
                    : "border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Settings strokeWidth={1.5} className="h-[18px] w-[18px]" />
              </button>
            </Tooltip>

            <Tooltip content={theme === "dark" ? "Light mode" : "Dark mode"} placement="right">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === "dark" ? "Light mode" : "Dark mode"}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-transparent bg-transparent text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
              >
                {theme === "dark" ? (
                  <Sun strokeWidth={1.5} className="h-[18px] w-[18px]" />
                ) : (
                  <Moon strokeWidth={1.5} className="h-[18px] w-[18px]" />
                )}
              </button>
            </Tooltip>

            <Tooltip content="Help & shortcuts" placement="right">
              <button
                type="button"
                onClick={onShowShortcuts}
                aria-label="Help & shortcuts"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-transparent bg-transparent text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
              >
                <HelpCircle strokeWidth={1.5} className="h-[18px] w-[18px]" />
              </button>
            </Tooltip>
          </div>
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
      className="relative z-10 flex h-full w-[240px] shrink-0 flex-col justify-between overflow-hidden pl-4 pr-2.5 py-3 select-none transition-[width] duration-150"
    >
      <SidebarBackdrop />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-1.5 pb-3 pt-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectNav("studio")}
              aria-label="TSPTW Studio home"
              className="flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              <BrandLogo variant="mark" size="sm" />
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
                    : "border-transparent bg-transparent font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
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

        <div className="mt-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="pb-1.5 text-xs font-medium uppercase tracking-[0.06em] leading-[1.4] text-[var(--text-secondary)]">
            {language === "vi" ? "Tài khoản & Tiện ích" : "Account & Tools"}
          </div>
          <div className="flex flex-col gap-1">
            {authenticated && (
              <button
                type="button"
                data-nav-id="account"
                onClick={() => onSelectNav("account")}
                aria-current={activeNav === "account" ? "page" : undefined}
                className={`group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 text-[13px] leading-[1.4] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                  activeNav === "account"
                    ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                    : "border-transparent bg-transparent font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <User
                  strokeWidth={1.5}
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    activeNav === "account"
                      ? "text-[var(--accent)]"
                      : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                  }`}
                />
                <span className="truncate">{getUiLabel(language, "account")}</span>
              </button>
            )}

            <button
              type="button"
              data-nav-id="settings"
              onClick={() => onSelectNav("settings")}
              aria-current={activeNav === "settings" ? "page" : undefined}
              className={`group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 text-[13px] leading-[1.4] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
                activeNav === "settings"
                  ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                  : "border-transparent bg-transparent font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Settings
                strokeWidth={1.5}
                className={`h-4 w-4 shrink-0 transition-colors ${
                  activeNav === "settings"
                    ? "text-[var(--accent)]"
                    : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                }`}
              />
              <span className="truncate">{getUiLabel(language, "settings")}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-transparent bg-transparent px-2.5 text-[13px] font-normal leading-[1.4] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              {theme === "dark" ? (
                <Sun strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]" />
              ) : (
                <Moon strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]" />
              )}
              <span className="truncate">
                {theme === "dark"
                  ? language === "vi"
                    ? "Giao diện sáng"
                    : "Light mode"
                  : language === "vi"
                    ? "Giao diện tối"
                    : "Dark mode"}
              </span>
            </button>

            <button
              type="button"
              onClick={onShowShortcuts}
              className="group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-transparent bg-transparent px-2.5 text-[13px] font-normal leading-[1.4] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40"
            >
              <HelpCircle strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]" />
              <span className="truncate">
                {language === "vi" ? "Trợ giúp & phím tắt" : "Help & shortcuts"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Merged SidebarFooter */}
      <div className="relative z-10 mt-3 shrink-0">
        {renderUsageAndAccountCard()}
      </div>
    </aside>
  );
}
