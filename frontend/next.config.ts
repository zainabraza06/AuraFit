import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server build (traced dependencies only): keeps the Docker image small.
  output: "standalone",
};

export default nextConfig;
