import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(process.env.LEXITRACE_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  outputFileTracingExcludes: {
    "/*": ["./data/**/*", "./.env*", "./.vercel/**/*", "./.wrangler/**/*"],
  },
  serverExternalPackages: ["js-mdict"],
};

export default nextConfig;
