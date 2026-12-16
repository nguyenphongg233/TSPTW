import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        hust: {
          red: "#C8102E",
          redHover: "#A30D25",
          tint50: "#FDF1F2",
          tint100: "#FBE0E3",
          orange: "#F28C28",
          orangeTint: "#FFF4E6",
          maroon: "#1A0F12",
        },
        neutral: {
          ink: "#1B1717",
          muted: "#6B6464",
          border: "#ECE7E6",
          surface: "#FFFFFF",
          shell: "#F8F6F6",
        },
      },
      spacing: {
        gutter: "var(--page-gutter)",
      },
      fontFamily: {
        sans: [
          "var(--font-be-vietnam)",
          "var(--font-inter)",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
        mono: [
          "var(--font-jetbrains-mono)",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
      borderRadius: {
        control: "8px",
        card: "12px",
        panel: "16px",
        shell: "20px",
      },
      boxShadow: {
        shell: "0 8px 30px rgba(120, 20, 40, 0.08)",
        card: "0 1px 2px rgba(27, 23, 23, 0.04)",
        "card-hover": "0 12px 28px rgba(120, 20, 40, 0.10)",
      },
    },
  },
  plugins: [],
};

export default config;
