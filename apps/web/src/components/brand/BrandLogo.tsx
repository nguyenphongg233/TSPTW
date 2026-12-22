import React, { useId } from "react";

export type BrandLogoVariant = "mark" | "lockup" | "mono";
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
  { px: number; wordmarkClass: string; subtitleClass: string; gapClass: string }
> = {
  sm: {
    px: 24,
    wordmarkClass: "text-sm font-semibold leading-tight tracking-[-0.02em]",
    subtitleClass: "text-xs leading-tight",
    gapClass: "gap-2",
  },
  md: {
    px: 32,
    wordmarkClass: "text-[15px] font-semibold leading-tight tracking-[-0.02em]",
    subtitleClass: "text-xs leading-tight",
    gapClass: "gap-2.5",
  },
  lg: {
    px: 44,
    wordmarkClass: "text-xl font-semibold leading-tight tracking-[-0.025em]",
    subtitleClass: "text-xs leading-snug",
    gapClass: "gap-3",
  },
};

function BrandMarkSvg({
  sizePx,
  mono,
}: {
  sizePx: number;
  mono: boolean;
}) {
  const reactId = useId();
  const maskId = `tsptw-brand-mask-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  if (mono) {
    return (
      <svg
        width={sizePx}
        height={sizePx}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <mask id={maskId}>
            <rect width="32" height="32" rx="8" fill="#FFFFFF" />
            <path
              d="M9 9V23"
              stroke="#000000"
              strokeOpacity="0.5"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="2 2.2"
            />
            <path
              d="M9 9H23L9 23H23"
              stroke="#000000"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M15.2 6.9L17.4 9L15.2 11.1"
              stroke="#000000"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect
              x="6.4"
              y="6.4"
              width="5.2"
              height="5.2"
              rx="0.8"
              transform="rotate(45 9 9)"
              fill="#000000"
            />
            <circle cx="23" cy="9" r="2.6" fill="#000000" />
            <circle cx="9" cy="23" r="2.6" fill="#000000" />
            <circle cx="23" cy="23" r="2.8" fill="#000000" />
          </mask>
        </defs>
        <rect width="32" height="32" rx="8" fill="currentColor" mask={`url(#${maskId})`} />
      </svg>
    );
  }

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#C8102E" />
      <path
        d="M9 9V23"
        stroke="#FCE8EC"
        strokeOpacity="0.48"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="2 2.2"
      />
      <path
        d="M9 9H23L9 23H23"
        stroke="#FFFFFF"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.2 6.9L17.4 9L15.2 11.1"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="6.4"
        y="6.4"
        width="5.2"
        height="5.2"
        rx="0.8"
        transform="rotate(45 9 9)"
        fill="#FFFFFF"
      />
      <circle cx="23" cy="9" r="2.6" fill="#FFFFFF" />
      <circle cx="9" cy="23" r="2.6" fill="#FCE8EC" />
      <circle cx="23" cy="23" r="2.8" fill="#FDE68A" />
    </svg>
  );
}

export function BrandLogo({
  variant = "lockup",
  size = "md",
  subtitle,
  className = "",
  inverted = false,
}: BrandLogoProps) {
  const dims = SIZE_MAP[size];
  const isMono = variant === "mono";

  if (variant === "mark") {
    return (
      <span className={`inline-flex shrink-0 items-center ${className}`}>
        <BrandMarkSvg sizePx={dims.px} mono={false} />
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
      <BrandMarkSvg sizePx={dims.px} mono={isMono} />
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
