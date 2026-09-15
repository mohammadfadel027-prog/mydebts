import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // jsPDF lazily imports canvg only for doc.addSvgAsImage(); stub it so it isn't required.
  turbopack: {
    resolveAlias: { canvg: "./src/lib/pdf/empty-module.ts" },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
