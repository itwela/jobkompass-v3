import type { NextConfig } from "next";

// The Convex backend's HTTP address (…convex.site), from the client URL (…convex.cloud).
const convexSiteUrl = (process.env.NEXT_PUBLIC_CONVEX_SITE_URL || (process.env.NEXT_PUBLIC_CONVEX_URL || "").replace(/\.convex\.cloud\/?$/, ".convex.site")).replace(/\/$/, "");

const nextConfig: NextConfig = {
  // Google sign-in runs on our own domain: Google's consent screen names the
  // domain it sends people back to, so the OAuth start and callback are served
  // here and forwarded to the backend. The backend builds these URLs from
  // CUSTOM_AUTH_SITE_URL (a Convex env var). See proxy.ts for the matcher.
  async rewrites() {
    if (!convexSiteUrl) return [];
    return [
      { source: "/api/auth/signin/:path*", destination: `${convexSiteUrl}/api/auth/signin/:path*` },
      { source: "/api/auth/callback/:path*", destination: `${convexSiteUrl}/api/auth/callback/:path*` },
    ];
  },
  // Baseline security headers on every response. frame-ancestors 'self' (not DENY): the app
  // frames its own pages, and nobody else may frame it (clickjacking on billing/delete).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
  experimental: {
    mcpServer: true,
  },
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'openrouter.ai', pathname: '/**' },
      { protocol: 'https', hostname: 'www.google.com', pathname: '/**' },
      { protocol: 'https', hostname: 'openai.com', pathname: '/**' },
    ],
  },
  // Include template files in serverless function bundles for Vercel deployment
  outputFileTracingIncludes: {
    '/api/chat': ['./templates/**/*'],
    '/api/template/generate': ['./templates/**/*'],
    '/api/coverletter/export/jake': ['./templates/coverletter/**/*'],
    '/api/resume/export/*': ['./templates/resume/**/*'],
  },
};

export default nextConfig;
