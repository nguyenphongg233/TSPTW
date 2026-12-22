"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";

export interface AuthPageShellProps {
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
}

const ROUTE_STOPS = [
  { x: 262, y: 205, n: "1", ring: "var(--pin-ring-ok)" },
  { x: 382, y: 186, n: "2", ring: "var(--pin-ring-ok)" },
  { x: 472, y: 274, n: "3", ring: "var(--pin-ring-warn)" },
  { x: 406, y: 392, n: "4", ring: "var(--pin-ring-ok)" },
  { x: 254, y: 416, n: "5", ring: "var(--pin-ring-ok)" },
  { x: 184, y: 326, n: "6", ring: "var(--pin-ring-ok)" },
] as const;

export function AuthPageShell({
  children,
  backHref = "/",
  backLabel = "Back to Studio",
}: AuthPageShellProps) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-surface)] text-[var(--text-primary)] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-[var(--border-subtle)] bg-[#F4F2EE] p-8 dark:bg-[#180E11] lg:flex">
        <svg
          aria-hidden="true"
          viewBox="0 0 720 680"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {/* Subtle Positron-style land parcels and water */}
          <path
            d="M-20 40 C 120 100, 175 180, 200 280 C 228 392, 162 490, 240 700 L 140 700 C 80 510, 146 410, 118 292 C 92 184, 30 120, -20 90 Z"
            fill="currentColor"
            className="text-[#DDE7F0] dark:text-[#231920]"
          />
          <path
            d="M540 -20 C 575 110, 520 205, 595 315 C 655 405, 635 535, 725 655 L 745 645 L 745 -20 Z"
            fill="currentColor"
            className="text-[#DDE7F0] dark:text-[#231920]"
          />
          <ellipse
            cx="332"
            cy="152"
            rx="56"
            ry="32"
            fill="currentColor"
            className="text-[#E3ECE3] dark:text-[#1D241E]"
          />
          <ellipse
            cx="504"
            cy="446"
            rx="44"
            ry="28"
            fill="currentColor"
            className="text-[#E3ECE3] dark:text-[#1D241E]"
          />

          {/* Subtle arterial & minor road grid */}
          <g
            stroke="currentColor"
            className="text-[#E4E0D8] dark:text-[#2C1C20]"
            strokeWidth="1.2"
          >
            <line x1="0" y1="110" x2="720" y2="92" />
            <line x1="0" y1="215" x2="720" y2="235" />
            <line x1="0" y1="322" x2="720" y2="310" />
            <line x1="0" y1="430" x2="720" y2="452" />
            <line x1="0" y1="548" x2="720" y2="532" />
            <line x1="128" y1="0" x2="108" y2="680" />
            <line x1="268" y1="0" x2="292" y2="680" />
            <line x1="398" y1="0" x2="378" y2="680" />
            <line x1="518" y1="0" x2="546" y2="680" />
          </g>

          {/* Soft white-cased road corridors */}
          <g
            stroke="currentColor"
            className="text-white dark:text-[#27181C]"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          >
            <path d="M-10 254 Q 210 232, 340 288 T 730 296" />
            <path d="M180 -10 Q 250 220, 326 330 T 465 690" />
            <path d="M510 -10 Q 430 240, 385 390 T 275 690" />
          </g>

          {/* Subtle background map labels */}
          <g
            fill="currentColor"
            className="text-[#8E8A82] dark:text-[#7D666C]"
            fontSize="12"
            fontFamily="var(--font-inter), sans-serif"
            letterSpacing="0.06em"
          >
            <text x="58" y="182">SÔNG HỒNG</text>
            <text x="302" y="156">HỒ TÂY</text>
            <text x="458" y="450">CÔNG VIÊN</text>
          </g>

          {/* White-cased HUST Crimson directed route polyline */}
          <path
            d="M326 318 L262 205 L382 186 L472 274 L406 392 L254 416 L184 326 Z"
            fill="none"
            stroke="var(--route-casing)"
            strokeWidth="7.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d="M326 318 L262 205 L382 186 L472 274 L406 392 L254 416 L184 326 Z"
            fill="none"
            stroke="var(--route-solid)"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Directional chevrons on key legs */}
          <g
            fill="none"
            stroke="var(--route-solid)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M294 252 L292 262 L301 259" />
            <path d="M318 190 L328 194 L319 201" />
            <path d="M424 221 L430 232 L419 231" />
            <path d="M441 329 L438 339 L430 331" />
            <path d="M335 409 L325 405 L334 398" />
            <path d="M222 368 L215 360 L225 356" />
          </g>

          {/* Numbered stop pins matching GeoRouteMap visual grammar */}
          {ROUTE_STOPS.map((stop) => (
            <g key={stop.n}>
              <circle
                cx={stop.x}
                cy={stop.y}
                r="14.5"
                fill="var(--pin-fill)"
                stroke={stop.ring}
                strokeWidth="2.5"
              />
              <text
                x={stop.x}
                y={stop.y + 4.5}
                textAnchor="middle"
                fontSize="12"
                fontWeight="600"
                fill="var(--pin-digit)"
                fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
              >
                {stop.n}
              </text>
            </g>
          ))}

          {/* Depot square D pin */}
          <g>
            <rect
              x="311"
              y="303"
              width="30"
              height="30"
              rx="6"
              fill="var(--geo-depot-fill)"
              stroke="var(--geo-depot-ring)"
              strokeWidth="2.5"
            />
            <text
              x="326"
              y="322.5"
              textAnchor="middle"
              fontSize="13"
              fontWeight="700"
              fill="var(--geo-depot-text)"
              fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
            >
              D
            </text>
          </g>
        </svg>

        <div className="relative z-10">
          <Link
            href="/"
            className="inline-flex rounded-xl border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] px-3.5 py-2 shadow-[var(--shadow-xs)] backdrop-blur-sm focus-visible:outline-none"
          >
            <BrandLogo variant="lockup" size="md" subtitle="HUST · Route Optimizer" />
          </Link>
        </div>

        <div className="relative z-10 max-w-md">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] px-4 py-3 shadow-[var(--shadow-float)] backdrop-blur-sm">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                Hà Nội Inner-City · 25 stops
              </div>
              <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                ALNS-4VND-EP · Open &amp; Closed Time Windows
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--status-feasible-bg)] px-2.5 py-1 text-xs font-medium text-[var(--status-feasible)]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Feasible</span>
            </span>
          </div>
        </div>
      </aside>

      <main className="flex min-h-screen flex-col bg-[var(--bg-surface)] px-6 py-6 sm:px-10">
        <header className="flex items-center justify-between gap-4">
          <div className="lg:hidden">
            <Link href="/" className="inline-flex items-center">
              <BrandLogo variant="lockup" size="sm" />
            </Link>
          </div>
          <Link
            href={backHref}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backLabel}</span>
          </Link>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center py-8">
          <div className="w-full max-w-[380px]">{children}</div>
        </div>

        <footer className="text-center text-xs text-[var(--text-secondary)]">
          TSPTW Studio · Hanoi University of Science and Technology
        </footer>
      </main>
    </div>
  );
}
