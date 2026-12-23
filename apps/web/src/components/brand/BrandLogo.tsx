import React from "react";

export type BrandLogoVariant = "mark" | "lockup" | "full" | "mono";
export type BrandLogoSize = "sm" | "md" | "lg";

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  size?: BrandLogoSize;
  subtitle?: string;
  className?: string;
  inverted?: boolean;
}

const SIZE_MAP: Record<
  BrandLogoSize,
  {
    markClass: string;
    fullClass: string;
    wordmarkClass: string;
    subtitleClass: string;
    gapClass: string;
  }
> = {
  sm: {
    markClass: "h-7 w-auto",
    fullClass: "h-14 w-auto",
    wordmarkClass: "text-sm font-semibold leading-tight tracking-[-0.02em]",
    subtitleClass: "text-xs leading-tight",
    gapClass: "gap-2",
  },
  md: {
    markClass: "h-9 w-auto",
    fullClass: "h-20 w-auto",
    wordmarkClass: "text-[15px] font-semibold leading-tight tracking-[-0.02em]",
    subtitleClass: "text-xs leading-tight",
    gapClass: "gap-2.5",
  },
  lg: {
    markClass: "h-12 w-auto",
    fullClass: "h-24 w-auto",
    wordmarkClass: "text-xl font-semibold leading-tight tracking-[-0.025em]",
    subtitleClass: "text-xs leading-snug",
    gapClass: "gap-3",
  },
};

export function BrandLogo({
  variant = "lockup",
  size = "md",
  subtitle,
  className = "",
  inverted = false,
}: BrandLogoProps) {
  const dims = SIZE_MAP[size];
  const isMono = variant === "mono";

  if (variant === "full") {
    return (
      <span className={`inline-flex shrink-0 items-center ${className}`}>
        <img
          src="/images/brand-logo-full.png"
          alt="TSPTW Studio — TSP with Time Windows"
          className={`${dims.fullClass} shrink-0 select-none object-contain dark:brightness-110`}
          draggable={false}
        />
      </span>
    );
  }

  if (variant === "mark") {
    return (
      <span className={`inline-flex shrink-0 items-center ${className}`}>
        <img
          src="/images/brand-logo-mark.png"
          alt="TSPTW Studio"
          className={`${dims.markClass} shrink-0 select-none object-contain dark:brightness-110`}
          draggable={false}
        />
      </span>
    );
  }

  const wordmarkColorClass = isMono
    ? "text-current"
    : inverted
      ? "text-[#F7EDF0]"
      : "text-[var(--text-primary)]";

  const subtitleColorClass = isMono
    ? "text-current opacity-75"
    : inverted
      ? "text-[#C6B1B6]"
      : "text-[var(--text-secondary)]";

  return (
    <span className={`inline-flex items-center ${dims.gapClass} ${className}`}>
      <img
        src="/images/brand-logo-mark.png"
        alt="TSPTW Studio"
        className={`${dims.markClass} shrink-0 select-none object-contain ${
          isMono ? "grayscale contrast-125" : "dark:brightness-110"
        }`}
        draggable={false}
      />
      <span className="flex flex-col">
        <span className={`${dims.wordmarkClass} ${wordmarkColorClass}`}>
          TSPTW Studio
        </span>
        {subtitle && (
          <span className={`${dims.subtitleClass} ${subtitleColorClass}`}>
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
