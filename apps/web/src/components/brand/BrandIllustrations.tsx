import React from "react";

export interface AuthRouteBackdropProps {
  className?: string;
  tone?: "dark" | "auto";
}

export function AuthRouteBackdrop({
  className = "",
  tone = "dark",
}: AuthRouteBackdropProps) {
  const isDarkPanel = tone === "dark";

  const frameFill = isDarkPanel ? "#231519" : "var(--bg-surface)";
  const frameStroke = isDarkPanel ? "rgba(255,232,236,0.12)" : "var(--border-subtle)";
  const gridStroke = isDarkPanel ? "rgba(255,232,236,0.06)" : "var(--border-row)";
  const ghostRouteStroke = isDarkPanel ? "rgba(255,232,236,0.18)" : "var(--border-strong)";
  const labelColor = isDarkPanel ? "#C6B1B6" : "var(--text-secondary)";
  const labelStrong = isDarkPanel ? "#F7EDF0" : "var(--text-primary)";
  const depotFill = isDarkPanel ? "#F7EDF0" : "var(--depot-fill)";
  const depotInner = isDarkPanel ? "#1A0F12" : "var(--bg-surface)";
  const stopFill = isDarkPanel ? "#2F1D22" : "var(--bg-surface)";
  const stopStroke = isDarkPanel ? "#FDA4AF" : "#C8102E";
  const ganttBg = isDarkPanel ? "#1A0F12" : "var(--bg-subtle)";
  const railFill = isDarkPanel ? "rgba(255,232,236,0.12)" : "var(--border-strong)";
  const routePrimary = isDarkPanel ? "#FB7185" : "#C8102E";
  const routeCore = "#C8102E";
  const feasibleColor = isDarkPanel ? "#4ADE80" : "#147A46";
  const tightColor = isDarkPanel ? "#FDE68A" : "#D98A20";
  const tightRing = isDarkPanel ? "rgba(253,230,138,0.22)" : "rgba(217,138,32,0.20)";

  return (
    <div
      className={`overflow-hidden rounded-xl border ${className}`}
      style={{
        backgroundColor: frameFill,
        borderColor: frameStroke,
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 560 330"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="block h-auto w-full"
      >
        <g stroke={gridStroke} strokeWidth="1">
          <line x1="0" y1="48" x2="560" y2="48" />
          <line x1="0" y1="96" x2="560" y2="96" />
          <line x1="0" y1="144" x2="560" y2="144" />
          <line x1="0" y1="192" x2="560" y2="192" />
          <line x1="70" y1="0" x2="70" y2="226" />
          <line x1="140" y1="0" x2="140" y2="226" />
          <line x1="210" y1="0" x2="210" y2="226" />
          <line x1="280" y1="0" x2="280" y2="226" />
          <line x1="350" y1="0" x2="350" y2="226" />
          <line x1="420" y1="0" x2="420" y2="226" />
          <line x1="490" y1="0" x2="490" y2="226" />
        </g>

        <g fill={labelColor} fontSize="12" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
          <text x="16" y="24" opacity="0.72">21.0056°N</text>
          <text x="466" y="24" opacity="0.72">105.8431°E</text>
        </g>

        <g stroke={ghostRouteStroke} strokeWidth="1.25" strokeDasharray="4 4">
          <line x1="78" y1="126" x2="184" y2="178" />
          <line x1="168" y1="62" x2="306" y2="148" />
          <line x1="282" y1="64" x2="394" y2="178" />
          <path d="M474 118 Q 280 232 78 126" />
        </g>

        <path
          d="M78 126 L168 62 L282 64 L306 148 L184 178 L394 178 L474 118"
          stroke={routeCore}
          strokeOpacity="0.34"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <path
          d="M78 126 L168 62 L282 64 L306 148 L184 178 L394 178 L474 118"
          stroke={routePrimary}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <g
          stroke={routePrimary}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M120 89 L128 90 L125 97" />
          <path d="M222 58.5 L229 63 L222 67.5" />
          <path d="M294.5 102 L295 110 L287.5 106.5" />
          <path d="M248 167.5 L240 164.5 L245.5 159" />
          <path d="M292 173.5 L299 178 L292 182.5" />
          <path d="M432 143.5 L439 144.5 L436.5 151.5" />
        </g>

        <circle cx="394" cy="178" r="19" fill={tightRing} />
        <circle cx="394" cy="178" r="13" stroke={tightColor} strokeOpacity="0.55" strokeWidth="1.2" strokeDasharray="3 3" />

        <g>
          <rect
            x="66"
            y="114"
            width="24"
            height="24"
            rx="3"
            transform="rotate(45 78 126)"
            fill={depotFill}
            stroke={routeCore}
            strokeWidth="2"
          />
          <text
            x="78"
            y="130"
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fill={depotInner}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            D
          </text>
        </g>

        {[
          { x: 168, y: 62, n: "1", ring: stopStroke, text: labelStrong },
          { x: 282, y: 64, n: "2", ring: feasibleColor, text: labelStrong },
          { x: 306, y: 148, n: "3", ring: stopStroke, text: labelStrong },
          { x: 184, y: 178, n: "4", ring: feasibleColor, text: labelStrong },
          { x: 394, y: 178, n: "5", ring: tightColor, text: tightColor },
          { x: 474, y: 118, n: "6", ring: feasibleColor, text: labelStrong },
        ].map((stop) => (
          <g key={stop.n}>
            <circle
              cx={stop.x}
              cy={stop.y}
              r="11"
              fill={stopFill}
              stroke={stop.ring}
              strokeWidth="2"
            />
            <text
              x={stop.x}
              y={stop.y + 4}
              textAnchor="middle"
              fontSize="12"
              fontWeight="600"
              fill={stop.text}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {stop.n}
            </text>
          </g>
        ))}

        <rect
          x="16"
          y="224"
          width="528"
          height="90"
          rx="8"
          fill={ganttBg}
          stroke={frameStroke}
          strokeWidth="1"
        />

        <g fill={labelColor} fontSize="12" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
          <text x="64" y="242">08:00</text>
          <text x="176" y="242">09:30</text>
          <text x="288" y="242">11:00</text>
          <text x="400" y="242">12:30</text>
          <text x="492" y="242">14:00</text>
        </g>

        <g stroke={gridStroke} strokeWidth="1">
          <line x1="64" y1="248" x2="64" y2="306" />
          <line x1="176" y1="248" x2="176" y2="306" />
          <line x1="288" y1="248" x2="288" y2="306" />
          <line x1="400" y1="248" x2="400" y2="306" />
          <line x1="512" y1="248" x2="512" y2="306" />
        </g>

        <g fontSize="12" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill={labelColor}>
          <text x="28" y="264">S1</text>
          <rect x="64" y="256" width="160" height="8" rx="4" fill={railFill} />
          <rect x="82" y="256" width="66" height="8" rx="4" fill={feasibleColor} />
          <rect x="82" y="253" width="2.5" height="14" rx="1" fill={labelStrong} />

          <text x="28" y="282">S3</text>
          <rect x="176" y="274" width="196" height="8" rx="4" fill={railFill} />
          <rect x="206" y="274" width="28" height="8" rx="4" fill={tightColor} fillOpacity="0.8" />
          <rect x="234" y="274" width="76" height="8" rx="4" fill={routeCore} />

          <text x="28" y="300">S5</text>
          <rect x="316" y="292" width="184" height="8" rx="4" fill={railFill} />
          <rect x="394" y="292" width="72" height="8" rx="4" fill={tightColor} />
          <rect x="394" y="289" width="2.5" height="14" rx="1" fill={labelStrong} />
        </g>
      </svg>
    </div>
  );
}

export type EmptyStateGraphicVariant = "history" | "api-keys" | "not-found" | "route";

export interface EmptyStateGraphicProps {
  variant: EmptyStateGraphicVariant;
  className?: string;
}

export function EmptyStateGraphic({
  variant,
  className = "",
}: EmptyStateGraphicProps) {
  return (
    <svg
      width="136"
      height="92"
      viewBox="0 0 136 92"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {variant === "history" && (
        <>
          <rect
            x="16"
            y="16"
            width="92"
            height="58"
            rx="8"
            fill="var(--bg-subtle)"
            stroke="var(--border-subtle)"
            strokeWidth="1.5"
          />
          <rect
            x="24"
            y="24"
            width="92"
            height="56"
            rx="8"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />
          <path
            d="M36 52C44 40 52 56 62 44C70 34 78 48 86 38"
            stroke="#C8102E"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="36" cy="52" r="2.8" fill="#C8102E" />
          <circle cx="62" cy="44" r="2.8" fill="var(--bg-surface)" stroke="#C8102E" strokeWidth="1.8" />
          <circle cx="86" cy="38" r="2.8" fill="#C8102E" />
          <rect x="36" y="64" width="38" height="4" rx="2" fill="var(--border-strong)" />
          <rect x="80" y="64" width="22" height="4" rx="2" fill="var(--accent-soft-bg)" />
          <circle
            cx="108"
            cy="24"
            r="14"
            fill="var(--accent-soft-bg)"
            stroke="var(--border-accent)"
            strokeWidth="1.5"
          />
          <path
            d="M108 17.5V24L112.5 26.5"
            stroke="#C8102E"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}

      {variant === "api-keys" && (
        <>
          <rect
            x="16"
            y="22"
            width="104"
            height="52"
            rx="10"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />
          <rect
            x="28"
            y="34"
            width="42"
            height="6"
            rx="3"
            fill="var(--border-strong)"
          />
          <rect
            x="28"
            y="46"
            width="28"
            height="5"
            rx="2.5"
            fill="var(--bg-subtle)"
          />
          <g fill="#C8102E">
            <circle cx="32" cy="61" r="2.4" />
            <circle cx="42" cy="61" r="2.4" />
            <circle cx="52" cy="61" r="2.4" />
            <circle cx="62" cy="61" r="2.4" />
          </g>
          <circle
            cx="94"
            cy="48"
            r="15"
            fill="var(--accent-soft-bg)"
            stroke="var(--border-accent)"
            strokeWidth="1.5"
          />
          <circle cx="90" cy="48" r="4.2" stroke="#C8102E" strokeWidth="2" />
          <path
            d="M94.5 48H103M99.5 48V51.5M102.5 48V50.5"
            stroke="#C8102E"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      )}

      {variant === "not-found" && (
        <>
          <circle
            cx="68"
            cy="46"
            r="34"
            fill="var(--bg-subtle)"
            stroke="var(--border-subtle)"
            strokeWidth="1.5"
          />
          <path
            d="M36 60L54 34H72"
            stroke="var(--text-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M72 34L96 58"
            stroke="#C8102E"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="4 4"
          />
          <rect
            x="31"
            y="55"
            width="10"
            height="10"
            rx="1.5"
            transform="rotate(45 36 60)"
            fill="var(--text-primary)"
          />
          <circle
            cx="54"
            cy="34"
            r="4.5"
            fill="var(--bg-surface)"
            stroke="var(--text-primary)"
            strokeWidth="2"
          />
          <circle
            cx="72"
            cy="34"
            r="4.5"
            fill="var(--bg-surface)"
            stroke="#C8102E"
            strokeWidth="2"
          />
          <circle
            cx="96"
            cy="58"
            r="9"
            fill="var(--accent-soft-bg)"
            stroke="#C8102E"
            strokeWidth="1.8"
          />
          <path
            d="M92.8 54.8L99.2 61.2M99.2 54.8L92.8 61.2"
            stroke="#C8102E"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      )}

      {variant === "route" && (
        <>
          <rect
            x="16"
            y="14"
            width="104"
            height="64"
            rx="10"
            fill="var(--bg-surface)"
            stroke="var(--border-subtle)"
            strokeWidth="1.5"
          />
          <g stroke="var(--border-row)" strokeWidth="1">
            <line x1="42" y1="14" x2="42" y2="78" />
            <line x1="68" y1="14" x2="68" y2="78" />
            <line x1="94" y1="14" x2="94" y2="78" />
            <line x1="16" y1="36" x2="120" y2="36" />
            <line x1="16" y1="58" x2="120" y2="58" />
          </g>
          <path
            d="M34 56L56 30L86 38L102 58"
            stroke="#C8102E"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M34 56L102 58"
            stroke="var(--border-strong)"
            strokeWidth="1.6"
            strokeDasharray="3.5 3.5"
            strokeLinecap="round"
          />
          <rect
            x="29.5"
            y="51.5"
            width="9"
            height="9"
            rx="1.2"
            transform="rotate(45 34 56)"
            fill="var(--text-primary)"
          />
          <circle cx="56" cy="30" r="4.2" fill="var(--bg-surface)" stroke="#C8102E" strokeWidth="2" />
          <circle cx="86" cy="38" r="4.2" fill="var(--bg-surface)" stroke="#C8102E" strokeWidth="2" />
          <circle cx="102" cy="58" r="4.5" fill="var(--warning-soft-bg)" stroke="var(--warning)" strokeWidth="2" />
        </>
      )}
    </svg>
  );
}
