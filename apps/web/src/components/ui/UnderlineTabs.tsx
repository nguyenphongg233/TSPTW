"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";

export interface UnderlineTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
  tooltip?: string;
  indicator?: React.ReactNode;
  domId?: string;
  panelId?: string;
  dataTestId?: string;
}

export interface UnderlineTabsProps<T extends string = string> {
  items: ReadonlyArray<UnderlineTabItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  heightClassName?: string;
  className?: string;
  tone?: "accent" | "neutral";
}

/**
 * Shared underline tab bar used by both the main Workspace views and the right inspector panel
 * so all tab sets share identical styling (13px active bold + 2px HUST red or neutral underline).
 */
export function UnderlineTabs<T extends string = string>({
  items,
  activeId,
  onSelect,
  ariaLabel,
  heightClassName = "h-10",
  className = "",
  tone = "accent",
}: UnderlineTabsProps<T>) {
  const activeTextClass =
    tone === "neutral"
      ? "font-semibold text-[var(--text-primary)]"
      : "font-semibold text-[var(--accent-soft-text)]";
  const activeBarClass =
    tone === "neutral" ? "bg-[var(--text-primary)]" : "bg-[var(--accent-solid)]";
  const focusRingClass =
    tone === "neutral"
      ? "focus-visible:ring-[var(--border-strong)]"
      : "focus-visible:ring-[#C8102E]/40";
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex ${heightClassName} shrink-0 items-center gap-5 ${className}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeId === item.id;
        const buttonEl = (
          <button
            key={item.tooltip ? undefined : item.id}
            type="button"
            role="tab"
            id={item.domId}
            data-testid={item.dataTestId}
            aria-selected={active}
            aria-controls={item.panelId}
            disabled={item.disabled}
            onClick={() => onSelect(item.id)}
            className={`tsptw-underline-tab group relative inline-flex h-full cursor-pointer items-center gap-1.5 px-0 text-[13px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] focus-visible:outline-none focus-visible:ring-2 ${focusRingClass} focus-visible:ring-offset-1 ${
              active
                ? activeTextClass
                : "font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {Icon && <Icon strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0" />}
            <span>{item.label}</span>
            {item.indicator}
            {active && (
              <span
                aria-hidden="true"
                className={`tsptw-underline-bar absolute inset-x-0 bottom-0 h-[2px] rounded-full ${activeBarClass}`}
              />
            )}
          </button>
        );

        if (!item.tooltip) {
          return buttonEl;
        }

        return (
          <Tooltip
            key={item.id}
            content={item.tooltip}
            placement="bottom"
            wrapTrigger={Boolean(item.disabled)}
            wrapperClassName="inline-flex h-full items-center"
          >
            {buttonEl}
          </Tooltip>
        );
      })}
    </div>
  );
}
