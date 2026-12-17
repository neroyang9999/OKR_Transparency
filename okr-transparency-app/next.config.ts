import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.OKR_ENGINEERING_PREVIEW === "1" ? { devIndicators: false } : {}),
  allowedDevOrigins: [
    "192.168.94.42",
    "192.168.94.42:3001"
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "1mb"
    }
  }
};

export default nextConfig;
