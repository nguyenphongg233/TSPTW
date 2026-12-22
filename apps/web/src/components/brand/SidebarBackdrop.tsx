"use client";

import React from "react";

/**
 * Seamless, full-bleed multi-band Vietnamese thổ cẩm (brocade) tapestry pattern
 * spanning the entire sidebar from top to bottom. Five alternating geometric weave
 * bands (stepped lozenge & 8-point star, mountain sawtooth, butterfly & key fret,
 * double herringbone chevron, and 12-ray sunburst medallion) sit over a micro
 * woven crosshatch using muted neutral ink and subtle HUST Crimson thread accents
 * so navigation labels stay crisp in both Light and Dark modes.
 */
export function SidebarBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden opacity-80"
    >
      <svg
        width="100%"
        height="100%"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full text-[var(--text-primary)]"
      >
        <defs>
          <pattern
            id="tsptw-brocade-rich"
            width="64"
            height="128"
            patternUnits="userSpaceOnUse"
          >
            {/* Micro woven textile crosshatch */}
            <path
              d="M0 8 H64 M0 16 H64 M0 24 H64 M0 32 H64 M0 40 H64 M0 48 H64 M0 56 H64 M0 64 H64 M0 72 H64 M0 80 H64 M0 88 H64 M0 96 H64 M0 104 H64 M0 112 H64 M0 120 H64 M8 0 V128 M16 0 V128 M24 0 V128 M32 0 V128 M40 0 V128 M48 0 V128 M56 0 V128"
              stroke="currentColor"
              strokeWidth="0.35"
              opacity="0.028"
            />

            {/* === Band 1 (y=0..32): Stepped Double-Lozenge & 8-Point Star === */}
            <path
              d="M32 2 L38 8 L42 8 L44 12 L50 16 L44 20 L42 24 L38 24 L32 30 L26 24 L22 24 L20 20 L14 16 L20 12 L22 8 L26 8 Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.65"
              opacity="0.068"
            />
            <path
              d="M32 7 L43 16 L32 25 L21 16 Z"
              fill="none"
              stroke="var(--accent-brand)"
              strokeWidth="0.65"
              opacity="0.09"
            />
            <path
              d="M32 11 V21 M27 16 H37 M28.5 12.5 L35.5 19.5 M35.5 12.5 L28.5 19.5"
              stroke="var(--accent-brand)"
              strokeWidth="0.65"
              strokeLinecap="round"
              opacity="0.10"
            />
            <circle cx="32" cy="16" r="1.4" fill="var(--accent-brand)" opacity="0.11" />
            {/* Side half-lozenges & cross stitches linking horizontally */}
            <path
              d="M0 7 L11 16 L0 25 M64 7 L53 16 L64 25"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.6"
              opacity="0.06"
            />
            <path
              d="M4 16 H9 M55 16 H60 M0 16 M6 4 l2 2 m0 -2 l-2 2 M56 4 l2 2 m0 -2 l-2 2 M6 26 l2 2 m0 -2 l-2 2 M56 26 l2 2 m0 -2 l-2 2"
              stroke="var(--accent-brand)"
              strokeWidth="0.55"
              strokeLinecap="round"
              opacity="0.075"
            />

            {/* Divider line */}
            <line x1="0" y1="32" x2="64" y2="32" stroke="currentColor" strokeWidth="0.5" opacity="0.06" />

            {/* === Band 2 (y=32..48): Mountain Sawtooth Wave & Stitch Dashes === */}
            <path
              d="M0 44 L8 35 L16 44 L24 35 L32 44 L40 35 L48 44 L56 35 L64 44"
              fill="none"
              stroke="var(--accent-brand)"
              strokeWidth="0.7"
              strokeLinejoin="miter"
              opacity="0.09"
            />
            <path
              d="M0 40 L8 46 L16 40 L24 46 L32 40 L40 46 L48 40 L56 46 L64 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.55"
              strokeLinejoin="miter"
              opacity="0.06"
            />
            <path
              d="M8 39 v2 M24 39 v2 M40 39 v2 M56 39 v2"
              stroke="var(--accent-brand)"
              strokeWidth="0.7"
              opacity="0.085"
            />
            {[4, 12, 20, 28, 36, 44, 52, 60].map((cx) => (
              <circle
                key={`b2-${cx}`}
                cx={cx}
                cy="34.5"
                r="0.75"
                fill="currentColor"
                opacity="0.065"
              />
            ))}

            {/* Divider line */}
            <line x1="0" y1="48" x2="64" y2="48" stroke="currentColor" strokeWidth="0.5" opacity="0.06" />

            {/* === Band 3 (y=48..80): Alternating Butterfly (Hourglass) & Key Fret (Hồi văn) === */}
            {/* Left block: Hourglass / Butterfly motif (x=0..32) */}
            <path
              d="M4 53 L28 53 L19 64 L28 75 L4 75 L13 64 Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.65"
              strokeLinejoin="miter"
              opacity="0.068"
            />
            <path
              d="M9 56 L23 56 L16 63 L9 56 Z M9 72 L23 72 L16 65 L9 72 Z"
              fill="var(--accent-brand)"
              opacity="0.075"
            />
            <circle cx="16" cy="64" r="1.5" fill="currentColor" opacity="0.07" />
            <circle cx="5" cy="64" r="1" fill="var(--accent-brand)" opacity="0.085" />
            <circle cx="27" cy="64" r="1" fill="var(--accent-brand)" opacity="0.085" />

            {/* Right block: Meandering Key Fret / Hồi văn (x=32..64) */}
            <path
              d="M36 74 V54 H60 V74 H40 V58 H56 V70 H44 V62 H52 V66 H48"
              fill="none"
              stroke="var(--accent-brand)"
              strokeWidth="0.65"
              strokeLinejoin="miter"
              opacity="0.09"
            />
            <path
              d="M32 51 V77"
              stroke="currentColor"
              strokeWidth="0.5"
              strokeDasharray="2 3"
              opacity="0.06"
            />
            <circle cx="48" cy="64" r="1.1" fill="var(--accent-brand)" opacity="0.10" />

            {/* Divider line */}
            <line x1="0" y1="80" x2="64" y2="80" stroke="currentColor" strokeWidth="0.5" opacity="0.06" />

            {/* === Band 4 (y=80..96): Double-Chevron Herringbone & Beaded Borders === */}
            <path
              d="M0 82.5 H64 M0 93.5 H64"
              stroke="currentColor"
              strokeWidth="0.5"
              strokeDasharray="1.5 2.5"
              opacity="0.07"
            />
            <path
              d="M0 88 L6 83.5 L12 88 L18 83.5 L24 88 L30 83.5 L36 88 L42 83.5 L48 88 L54 83.5 L60 88 L64 85"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.65"
              strokeLinejoin="miter"
              opacity="0.065"
            />
            <path
              d="M0 92 L6 87.5 L12 92 L18 87.5 L24 92 L30 87.5 L36 92 L42 87.5 L48 92 L54 87.5 L60 92 L64 89"
              fill="none"
              stroke="var(--accent-brand)"
              strokeWidth="0.65"
              strokeLinejoin="miter"
              opacity="0.085"
            />

            {/* Divider line */}
            <line x1="0" y1="96" x2="64" y2="96" stroke="currentColor" strokeWidth="0.5" opacity="0.06" />

            {/* === Band 5 (y=96..128): Staggered 12-Ray Sunburst Medallion & Nested Triangles === */}
            {/* Nested triangles at top/bottom corners (x=0 and x=64 seam) */}
            <path
              d="M0 98 L14 112 L0 126 M0 103 L9 112 L0 121 M64 98 L50 112 L64 126 M64 103 L55 112 L64 121"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.6"
              opacity="0.062"
            />
            {/* Sunburst medallion centered at (32, 112) */}
            <circle
              cx="32"
              cy="112"
              r="11.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.6"
              strokeDasharray="1.5 2.5"
              opacity="0.068"
            />
            <circle
              cx="32"
              cy="112"
              r="5.5"
              fill="none"
              stroke="var(--accent-brand)"
              strokeWidth="0.65"
              opacity="0.09"
            />
            <g stroke="var(--accent-brand)" strokeWidth="0.65" strokeLinecap="round" opacity="0.095">
              <line x1="32" y1="100.5" x2="32" y2="105" />
              <line x1="32" y1="119" x2="32" y2="123.5" />
              <line x1="20.5" y1="112" x2="25" y2="112" />
              <line x1="39" y1="112" x2="43.5" y2="112" />
              <line x1="22.1" y1="106.2" x2="25.9" y2="108.4" />
              <line x1="38.1" y1="115.6" x2="41.9" y2="117.8" />
              <line x1="26.2" y1="102.1" x2="28.4" y2="105.9" />
              <line x1="35.6" y1="118.1" x2="37.8" y2="121.9" />
              <line x1="37.8" y1="102.1" x2="35.6" y2="105.9" />
              <line x1="28.4" y1="118.1" x2="26.2" y2="121.9" />
              <line x1="41.9" y1="106.2" x2="38.1" y2="108.4" />
              <line x1="25.9" y1="115.6" x2="22.1" y2="117.8" />
            </g>
            <circle cx="32" cy="112" r="1.8" fill="var(--accent-brand)" opacity="0.11" />
            {/* Tiny diamond dots flanking sunburst */}
            <path
              d="M16 101 l2 2 l-2 2 l-2 -2 Z M48 101 l2 2 l-2 2 l-2 -2 Z M16 119 l2 2 l-2 2 l-2 -2 Z M48 119 l2 2 l-2 2 l-2 -2 Z"
              fill="var(--accent-brand)"
              opacity="0.075"
            />
            <line x1="0" y1="128" x2="64" y2="128" stroke="currentColor" strokeWidth="0.5" opacity="0.06" />
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill="url(#tsptw-brocade-rich)" />
      </svg>
    </div>
  );
}
