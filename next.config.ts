import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(process.env.LEXITRACE_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  outputFileTracingExcludes: {
    "/*": ["./data/**/*", "./.env*", "./.vercel/**/*", "./.wrangler/**/*"],
  },
  serverExternalPackages: ["js-mdict"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
