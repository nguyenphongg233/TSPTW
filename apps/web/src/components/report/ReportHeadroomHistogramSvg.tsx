import React, { useId } from "react";
import type { HeadroomBucket, HeadroomBucketId } from "@/lib/report/reportAnalytics";
import { fmtInt, fmtPct } from "@/lib/report/reportFormat";
import type { ReportHeadroomHistogramSvgProps } from "./reportTokens";

interface BucketVisualConfig {
  defaultLabel: string;
  rangeHint: string;
  strokeVar: string;
}

const BUCKET_ORDER: readonly HeadroomBucketId[] = [
  "violated",
  "critical",
  "tight",
  "moderate",
  "healthy",
];

const BUCKET_VISUALS: Record<HeadroomBucketId, BucketVisualConfig> = {
  violated: {
    defaultLabel: "Violated",
    rangeHint: "< 0%",
    strokeVar: "var(--rpt-status-violated)",
  },
  critical: {
    defaultLabel: "Critical",
    rangeHint: "0–5%",
    strokeVar: "var(--rpt-status-critical)",
  },
  tight: {
    defaultLabel: "Tight",
    rangeHint: "5–15%",
    strokeVar: "var(--rpt-status-tight)",
  },
  moderate: {
    defaultLabel: "Moderate",
    rangeHint: "15–50%",
    strokeVar: "var(--rpt-status-moderate)",
  },
  healthy: {
    defaultLabel: "Comfortable",
    rangeHint: "> 50%",
    strokeVar: "var(--rpt-status-healthy-ink)",
  },
};

const TRACK_X = 156;
const TRACK_WIDTH = 412;
const TRACK_HEIGHT = 10;
const TRACK_RX = 3;
const RIGHT_COL_X = 676;

function renderBucketGlyph(id: HeadroomBucketId, cy: number): React.ReactNode {
  const cx = 9;
  switch (id) {
    case "violated":
      return (
        <path
          d={`M ${cx - 3.4} ${cy - 3.4} L ${cx + 3.4} ${cy + 3.4} M ${cx + 3.4} ${cy - 3.4} L ${cx - 3.4} ${cy + 3.4}`}
          fill="none"
          stroke="var(--rpt-status-violated)"
          strokeWidth={1.75}
          strokeLinecap="round"
        />
      );
    case "critical":
      return (
        <g>
          <polygon
            points={`${cx},${cy - 4.1} ${cx + 4.2},${cy + 3.3} ${cx - 4.2},${cy + 3.3}`}
            fill="var(--rpt-status-critical-bg)"
            stroke="var(--rpt-status-critical)"
            strokeWidth={1.45}
            strokeLinejoin="round"
          />
          <line
            x1={cx - 2.6}
            y1={cy + 1.4}
            x2={cx + 2.6}
            y2={cy + 1.4}
            stroke="var(--rpt-status-critical)"
            strokeWidth={1.1}
          />
        </g>
      );
    case "tight":
      return (
        <polygon
          points={`${cx},${cy - 4.0} ${cx + 4.1},${cy + 3.3} ${cx - 4.1},${cy + 3.3}`}
          fill="var(--rpt-status-tight)"
          stroke="var(--rpt-status-tight-ink)"
          strokeWidth={0.8}
          strokeLinejoin="round"
        />
      );
    case "moderate":
      return (
        <circle
          cx={cx}
          cy={cy}
          r={3.5}
          fill="var(--rpt-status-moderate-bg)"
          stroke="var(--rpt-status-moderate)"
          strokeWidth={1.6}
        />
      );
    case "healthy":
      return (
        <path
          d={`M ${cx - 3.8} ${cy + 0.2} L ${cx - 1.0} ${cy + 3.0} L ${cx + 4.0} ${cy - 3.0}`}
          fill="none"
          stroke="var(--rpt-status-healthy)"
          strokeWidth={1.85}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
  }
}

export function ReportHeadroomHistogramSvg({
  buckets,
  totalStops,
  className,
}: ReportHeadroomHistogramSvgProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const safeTotal = Math.max(1, totalStops);

  const byId = new Map<HeadroomBucketId, HeadroomBucket>();
  for (const b of buckets) {
    byId.set(b.id, b);
  }

  const orderedRows = BUCKET_ORDER.map((id) => {
    const found = byId.get(id);
    const count = found ? Math.max(0, found.count) : 0;
    const pct =
      totalStops > 0
        ? (count / safeTotal) * 100
        : found && Number.isFinite(found.pct)
          ? Math.max(0, found.pct)
          : 0;
    return {
      id,
      label: found?.label ?? BUCKET_VISUALS[id].defaultLabel,
      count,
      pct,
    };
  });

  const patViolated = `rpt-hh-violated-${uid}`;
  const patCritical = `rpt-hh-critical-${uid}`;
  const patTight = `rpt-hh-tight-${uid}`;
  const patModerate = `rpt-hh-moderate-${uid}`;

  const fillForBucket = (id: HeadroomBucketId): string => {
    switch (id) {
      case "violated":
        return `url(#${patViolated})`;
      case "critical":
        return `url(#${patCritical})`;
      case "tight":
        return `url(#${patTight})`;
      case "moderate":
        return `url(#${patModerate})`;
      case "healthy":
        return "var(--rpt-status-healthy)";
    }
  };

  return (
    <svg
      viewBox="0 0 680 116"
      width="100%"
      role="img"
      aria-label="Time-window headroom distribution across five buffer buckets"
      className={className}
      style={{ fontVariantNumeric: "tabular-nums", display: "block" }}
    >
      <defs>
        <pattern id={patViolated} width={6} height={6} patternUnits="userSpaceOnUse">
          <rect width={6} height={6} fill="var(--rpt-status-violated-bg)" />
          <path
            d="M 0 0 L 6 6 M 6 0 L 0 6"
            stroke="var(--rpt-status-violated)"
            strokeWidth={1.15}
          />
        </pattern>

        <pattern
          id={patCritical}
          width={5}
          height={5}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={5} height={5} fill="var(--rpt-status-critical-bg)" />
          <line
            x1={0}
            y1={0}
            x2={0}
            y2={5}
            stroke="var(--rpt-status-critical)"
            strokeWidth={1.75}
          />
        </pattern>

        <pattern
          id={patTight}
          width={7}
          height={7}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <rect width={7} height={7} fill="var(--rpt-status-tight-bg)" />
          <line
            x1={0}
            y1={0}
            x2={0}
            y2={7}
            stroke="var(--rpt-status-tight)"
            strokeWidth={1.5}
          />
        </pattern>

        <pattern id={patModerate} width={5} height={5} patternUnits="userSpaceOnUse">
          <rect width={5} height={5} fill="var(--rpt-status-moderate-bg)" />
          <circle cx={2.5} cy={2.5} r={0.85} fill="var(--rpt-status-moderate)" />
        </pattern>
      </defs>

      {orderedRows.map((row, idx) => {
        const cy = 14 + idx * 22;
        const trackY = cy - TRACK_HEIGHT / 2;
        const ratio = Math.min(1, Math.max(0, row.pct / 100));
        const barWidth = row.count > 0 ? Math.max(2, ratio * TRACK_WIDTH) : 0;
        const barRx = Math.min(TRACK_RX, barWidth / 2);
        const visual = BUCKET_VISUALS[row.id];

        return (
          <g key={row.id}>
            {renderBucketGlyph(row.id, cy)}

            <text
              x={20}
              y={cy}
              dy="0.35em"
              fontSize={11}
              fontWeight={600}
              fill="var(--rpt-ink-body)"
            >
              {row.label}
            </text>

            <text
              x={146}
              y={cy}
              dy="0.35em"
              textAnchor="end"
              fontSize={10}
              fontWeight={500}
              fill="var(--rpt-label)"
            >
              {visual.rangeHint}
            </text>

            <rect
              x={TRACK_X}
              y={trackY}
              width={TRACK_WIDTH}
              height={TRACK_HEIGHT}
              rx={TRACK_RX}
              fill="var(--rpt-track)"
              stroke="var(--rpt-hairline)"
              strokeWidth={0.75}
            />

            {barWidth > 0 && (
              <rect
                x={TRACK_X}
                y={trackY}
                width={barWidth}
                height={TRACK_HEIGHT}
                rx={barRx}
                fill={fillForBucket(row.id)}
                stroke={visual.strokeVar}
                strokeWidth={1}
              />
            )}

            <text
              x={RIGHT_COL_X}
              y={cy}
              dy="0.35em"
              textAnchor="end"
              fontSize={11}
              fontWeight={row.count > 0 ? 600 : 400}
              fill={row.count > 0 ? "var(--rpt-ink)" : "var(--rpt-label)"}
            >
              {`${fmtInt(row.count)} (${fmtPct(row.pct, 1)})`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
