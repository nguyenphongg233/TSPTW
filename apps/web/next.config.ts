import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@tsptw/shared"],
  devIndicators: false,
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
