import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TSPTW Studio — Commercial Solver & Interactive Visualizer",
  description:
    "Precision Operations Research workbench for Open/Closed TSPTW: live ALNS-VND-TWPX solving, 2D Route Canvas, Time-Window Gantt, and Best Solution Time Machine.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="overflow-hidden antialiased">{children}</body>
    </html>
  );
}
