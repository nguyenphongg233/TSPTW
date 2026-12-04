import React, { useId } from "react";
import { fmtInt, fmtPct } from "@/lib/report/reportFormat";
import type {
  OperatorAttributionMiniBarProps,
  WaitShareMiniBarProps,
} from "./reportTokens";

const OPERATOR_BAR_WIDTH = 72;
const OPERATOR_BAR_HEIGHT = 6;

export function OperatorAttributionMiniBar({
  operator,
  maxSaved,
}: OperatorAttributionMiniBarProps) {
  const safeSaved = Number.isFinite(operator.totalSaved)
    ? Math.max(0, operator.totalSaved)
    : 0;
  const ratio = Math.min(1, Math.max(0, safeSaved / Math.max(1, maxSaved)));
  const barWidth = safeSaved > 0 ? Math.max(2, ratio * OPERATOR_BAR_WIDTH) : 0;
  const badgeLetter = operator.kind === "destroy" ? "D" : "R";

  return (
    <div
      className="flex items-center gap-2 py-0.5"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <span
        aria-label={operator.kind === "destroy" ? "Destroy operator" : "Repair operator"}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] text-[10px] font-semibold leading-none"
        style={{
          backgroundColor: "var(--rpt-subtle)",
          border: "1px solid var(--rpt-border-strong)",
          color: "var(--rpt-ink-muted)",
        }}
      >
        {badgeLetter}
      </span>

      <span
        className="min-w-0 flex-1 truncate text-[11px] font-medium leading-tight"
        style={{ color: "var(--rpt-ink-body)" }}
      >
        {operator.name}
      </span>

      <svg
        width={OPERATOR_BAR_WIDTH}
        height={OPERATOR_BAR_HEIGHT}
        viewBox={`0 0 ${OPERATOR_BAR_WIDTH} ${OPERATOR_BAR_HEIGHT}`}
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x={0}
          y={0}
          width={OPERATOR_BAR_WIDTH}
          height={OPERATOR_BAR_HEIGHT}
          rx={3}
          fill="var(--rpt-track)"
        />
        {barWidth > 0 && (
          <rect
            x={0}
            y={0}
            width={barWidth}
            height={OPERATOR_BAR_HEIGHT}
            rx={Math.min(3, barWidth / 2)}
            fill="var(--rpt-util-driving)"
          />
        )}
      </svg>

      <span
        className="shrink-0 whitespace-nowrap text-right text-[11px] font-semibold leading-tight"
        style={{ color: "var(--rpt-ink)" }}
      >
        {`−${fmtInt(safeSaved)} (${fmtInt(operator.hitCount)}×)`}
      </span>
    </div>
  );
}

const WAIT_BAR_WIDTH = 48;
const WAIT_BAR_HEIGHT = 6;

export function WaitShareMiniBar({ pct }: WaitShareMiniBarProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const patId = `rpt-wait-share-${uid}`;
  const clampedPct = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  const barWidth = clampedPct > 0 ? Math.max(2, (clampedPct / 100) * WAIT_BAR_WIDTH) : 0;

  return (
    <span
      className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <svg
        width={WAIT_BAR_WIDTH}
        height={WAIT_BAR_HEIGHT}
        viewBox={`0 0 ${WAIT_BAR_WIDTH} ${WAIT_BAR_HEIGHT}`}
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <pattern
            id={patId}
            width={5}
            height={5}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-45)"
          >
            <rect width={5} height={5} fill="var(--rpt-util-waiting)" />
            <line
              x1={0}
              y1={0}
              x2={0}
              y2={5}
              stroke="var(--rpt-util-waiting-stroke)"
              strokeWidth={1.4}
            />
          </pattern>
        </defs>

        <rect
          x={0}
          y={0}
          width={WAIT_BAR_WIDTH}
          height={WAIT_BAR_HEIGHT}
          rx={3}
          fill="var(--rpt-track)"
          stroke="var(--rpt-hairline)"
          strokeWidth={0.6}
        />

        {barWidth > 0 && (
          <rect
            x={0}
            y={0}
            width={barWidth}
            height={WAIT_BAR_HEIGHT}
            rx={Math.min(3, barWidth / 2)}
            fill={`url(#${patId})`}
            stroke="var(--rpt-util-waiting-stroke)"
            strokeWidth={0.75}
          />
        )}
      </svg>

      <span
        className="min-w-[40px] text-right text-[11px] font-medium leading-none"
        style={{ color: "var(--rpt-ink-body)" }}
      >
        {fmtPct(pct, 1)}
      </span>
    </span>
  );
}
