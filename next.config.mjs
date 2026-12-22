import { MOVED_ROUTES, SHORT_ROUTES } from "./src/lib/navigation/shortRoutes.mjs";

// NEXT_PUBLIC_* values are baked in at build time. A release built on a
// developer's machine once shipped http://localhost:3070, so a release build
// now stops here unless it names the real public address.
if (/^\.next-rel-/.test(process.env.NEXT_DIST_DIR || "") && process.argv.includes("build")) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "";
  if (!/^https:\/\/(?!localhost|127\.|\[::1\]|0\.0\.0\.0)[^/]+\.[a-z]{2,}\/?$/i.test(appUrl))
    throw new Error(`Release build stopped: NEXT_PUBLIC_APP_URL is "${appUrl}". Run the build with NEXT_PUBLIC_APP_URL=https://aifekr.com`);
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets a deploy build into a scratch directory and swap it in afterwards,
  // instead of `rm -rf .next && npm run build` on the live server. That
  // sequence deletes the build out from under the running process, so every
  // page not already in memory returns 500 for the whole ~10-minute build —
  // measured on 2026-09-06: 24 of 39 page/language probes failed mid-deploy
  // while pm2 had not restarted at all. Unset in normal use, so `npm run dev`
  // and a local build behave exactly as before.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@react-pdf/renderer", "pdf-parse"],
  experimental: {
    ...(process.env.NEXT_BUILD_CPUS ? { cpus: Number(process.env.NEXT_BUILD_CPUS) } : {}),
  },
  typescript: { ignoreBuildErrors: true },
  async redirects() {
    return [...SHORT_ROUTES, ...MOVED_ROUTES].map(([source, destination]) => ({ source, destination, permanent: false }));
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "placehold.co" },
      { protocol: "https", hostname: "*.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "*.r2.dev" },
      { protocol: "https", hostname: "*.s3.amazonaws.com" },
      { protocol: "https", hostname: "fal.media" },
      { protocol: "https", hostname: "*.fal.ai" },
    ],
    unoptimized: true,
  },
  async headers() {
    const base = [
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=()" },
    ];
    // Private links shared by token (owner statements, property and lead
    // pages, shared results): robots.txt stops crawling, but a leaked URL can
    // still be listed without its content unless the response says noindex.
    const privateShare = { key: "X-Robots-Tag", value: "noindex, nofollow" };
    return [
      { source: "/o/:path*", headers: [privateShare] },
      { source: "/owner/:path*", headers: [privateShare] },
      { source: "/p/:path*", headers: [privateShare] },
      { source: "/share/:token((?!1980s).*)", headers: [privateShare] },
      { source: "/verify-certificate/:path*", headers: [privateShare] },
      // Lead forms (/f/<slug>) are embedded on customers' own sites by
      // /api/public/leadform/<slug>/embed, so only they may be framed.
      { source: "/f/:path*", headers: [...base, privateShare] },
      { source: "/((?!f/).*)", headers: [...base, { key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "Content-Security-Policy", value: "frame-ancestors 'self'" }] },
      // Applied after the generic CSP: generated HTML must never execute as the app origin.
      { source: "/api/website-designer/:id", headers: [{ key: "Content-Security-Policy", value: "sandbox allow-scripts; default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https:; font-src https: data:; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'" }] },
    ];
  },
};

export default nextConfig;
