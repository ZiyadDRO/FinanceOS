const path = require("path");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // A self-contained server in .next/standalone. The scripts in bin copy it out of this
  // folder, so start-up never waits for files that iCloud or OneDrive moved off the computer.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  experimental: { optimizePackageImports: ["lucide-react"] },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

module.exports = nextConfig;
