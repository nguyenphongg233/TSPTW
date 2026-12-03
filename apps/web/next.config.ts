import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@tsptw/shared"],
  devIndicators: false,
};

export default nextConfig;
