import React from "react";
import type { WindowFitBarProps } from "./reportTokens";

export function WindowFitBar({ fit, className }: WindowFitBarProps) {
  const clampedPos = Number.isFinite(fit.clampedPos)
    ? Math.min(1, Math.max(0, fit.clampedPos))
    : 0;
  const mx = fit.status === "violated" ? 60 : 4 + clampedPos * 56;

  return (
    <svg
      width={64}
      height={14}
      viewBox="0 0 64 14"
      aria-hidden="true"
      className={className}
      style={{ display: "inline-block", verticalAlign: "middle" }}
    >
      <rect
        x={4}
        y={4}
        width={56}
        height={6}
        rx={3}
        fill="var(--rpt-track)"
        stroke="var(--rpt-border-strong)"
        strokeWidth={0.75}
      />

      {fit.waits && (
        <line
          x1={4}
          y1={1.5}
          x2={4}
          y2={12.5}
          stroke="var(--rpt-ink-muted)"
          strokeWidth={1.4}
          strokeLinecap="round"
        />
      )}

      {fit.status === "feasible" && (
        <circle
          cx={mx}
          cy={7}
          r={3.3}
          fill="var(--rpt-status-healthy)"
          stroke="var(--rpt-paper, #FFFFFF)"
          strokeWidth={1.1}
        />
      )}

      {fit.status === "tight" && (
        <polygon
          points={`${mx},3.2 ${mx + 3.6},10.2 ${mx - 3.6},10.2`}
          fill="var(--rpt-status-tight)"
          stroke="var(--rpt-paper, #FFFFFF)"
          strokeWidth={1.6}
          strokeLinejoin="round"
          paintOrder="stroke fill"
        />
      )}

      {fit.status === "violated" && (
        <g>
          <path
            d="M 57.2 4.2 L 62.8 9.8 M 62.8 4.2 L 57.2 9.8"
            fill="none"
            stroke="var(--rpt-paper, #FFFFFF)"
            strokeWidth={3}
            strokeLinecap="round"
          />
          <path
            d="M 57.2 4.2 L 62.8 9.8 M 62.8 4.2 L 57.2 9.8"
            fill="none"
            stroke="var(--rpt-status-violated)"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  );
}
