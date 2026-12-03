import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TSPTW Studio — Route Optimization & Time-Window Visualizer",
  description:
    "Commercial TSPTW route optimization workbench featuring C++20 ALNS-VND-TWPX solving, 2D route visualization, Time-Window Gantt diagnostics, and Best Solution Time Machine.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="light" className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="overflow-hidden antialiased">{children}</body>
    </html>
  );
}
