"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectListboxProps {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  placeholder?: string;
}

export function SelectListbox({
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
  placeholder = "Select...",
}: SelectListboxProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const active = options.find((opt) => opt.value === value);

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--accent)]"
      >
        <span className="truncate">{active ? active.label : placeholder}</span>
        <ChevronDown
          strokeWidth={1.5}
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 top-full z-50 mt-1 max-h-64 min-w-full overflow-y-auto rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-float)]"
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                  selected
                    ? "bg-[var(--accent-soft-bg)] font-medium text-[var(--accent-soft-text)]"
                    : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && <Check strokeWidth={2} className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
}

export function Checkbox({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  title,
}: CheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${
        checked
          ? "border-[var(--accent)] bg-[var(--accent)] text-white"
          : "border-[var(--border-control)] bg-[var(--bg-surface)] text-transparent hover:border-[var(--accent)]"
      }`}
    >
      <Check strokeWidth={2.5} className="h-3 w-3" />
    </button>
  );
}

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  id?: string;
  tone?: "accent" | "neutral";
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  ariaDescribedBy,
  id,
  tone = "accent",
}: ToggleSwitchProps) {
  const checkedTrackClass =
    tone === "neutral"
      ? "cursor-pointer border-[var(--text-primary)] bg-[var(--text-primary)]"
      : "cursor-pointer border-[var(--accent)] bg-[var(--accent)]";
  const focusClass =
    tone === "neutral"
      ? "focus-visible:ring-[var(--border-strong)]"
      : "focus-visible:ring-[#C8102E]/40";
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      aria-describedby={ariaDescribedBy}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 ${focusClass} ${
        disabled
          ? "cursor-not-allowed border-[var(--border-strong)] bg-[var(--bg-subtle)]"
          : checked
            ? checkedTrackClass
            : "cursor-pointer border-[var(--border-control)] bg-[var(--border-control)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
          disabled
            ? "bg-[var(--text-tertiary)] shadow-none"
            : tone === "neutral"
              ? "bg-[var(--bg-surface)] shadow-xs"
              : "bg-white shadow-xs"
        } ${checked ? "translate-x-[17px]" : "translate-x-[2px]"}`}
      />
    </button>
  );
}

export interface PageShellProps {
  children: React.ReactNode;
  className?: string;
  maxWidthClassName?: string;
}

export function PageShell({
  children,
  className = "",
}: PageShellProps) {
  return (
    <div className={`h-full w-full overflow-y-auto bg-[var(--bg-surface)] text-[var(--text-primary)] ${className}`}>
      <PageContainer className="space-y-4 py-4 pb-10">
        {children}
      </PageContainer>
    </div>
  );
}

export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1
          data-testid="page-title"
          className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]"
        >
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-[13px] leading-[20px] text-[var(--text-secondary)]">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "danger-outline";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--cta-primary)] text-[var(--cta-primary-text)] shadow-[var(--shadow-xs)] hover:bg-[var(--cta-primary-hover)]",
  secondary:
    "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]",
  tertiary:
    "border border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
  "danger-outline":
    "border border-[var(--border-accent)] bg-[var(--bg-surface)] text-[var(--accent-soft-text)] hover:bg-[var(--accent-soft-bg)]",
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-[12px]",
  md: "h-8 px-3 text-[12px]",
};

/**
 * Shared action button enforcing uniform height, focus rings, and 4-level button hierarchy.
 */
export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      data-button-level={variant === "primary" ? "primary" : variant === "tertiary" ? "tertiary" : "secondary"}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg font-medium leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${BUTTON_VARIANT_CLASSES[variant]} ${BUTTON_SIZE_CLASSES[size]} ${className}`}
      {...rest}
    />
  );
}

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: ButtonSize;
  active?: boolean;
}

/**
 * Shared square icon button with consistent focus ring and neutral hover semantics.
 */
export function IconButton({
  label,
  size = "md",
  active = false,
  className = "",
  type = "button",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      data-button-level="secondary"
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
        size === "sm" ? "h-7 w-7" : "h-8 w-8"
      } ${
        active
          ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface SegmentedOption<T extends string = string> {
  id: T;
  label: string;
  description?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T | null;
  onChange: (next: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  fullWidth?: boolean;
  className?: string;
}

/**
 * Shared accessible radiogroup segmented control used in Config and Map settings.
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  fullWidth = false,
  className = "",
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-grid items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 ${
        fullWidth ? "w-full" : ""
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            title={opt.description}
            onClick={() => onChange(opt.id)}
            className={`cursor-pointer truncate rounded-md px-2 py-1 text-[12px] leading-[1.4] transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8102E]/40 ${
              active
                ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                : "font-normal text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

/**
 * Shared centered empty-state placeholder for canvas, schedule, and analytics views.
 */
export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-6 py-8 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
        {icon}
      </div>
      <p className="text-[14px] font-semibold leading-[1.4] text-[var(--text-primary)]">{title}</p>
      <p className="max-w-sm text-[12px] leading-[1.4] text-[var(--text-secondary)]">{description}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
