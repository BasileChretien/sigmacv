import type { NextConfig } from "next";

/** Every path except `/p/<slug>/embed` (tests/next-config-headers.test.ts). */
const ALL_BUT_EMBED = "/:path((?!p/[^/]+/embed$).*)";

// Read from disk at runtime: the CSL styles + locales, and the citation worker thread.
const CITEPROC_FILES = ["./src/lib/citeproc/assets/**/*", "./src/lib/citeproc/worker/**/*"];

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker image small (app + traced deps only).
  output: "standalone",

  // Drop the `X-Powered-By: Next.js` response header. It tells an attacker which
  // stack (and so which CVE set) to try first, and buys nothing in return.
  poweredByHeader: false,

  // Dev only: allow a tunnel origin (ngrok/cloudflared) to load the dev server's
  // client assets/HMR. Set NEXT_ALLOWED_DEV_ORIGIN to your tunnel host; not
  // hardcoded so no personal tunnel address lands in the public repo.
  allowedDevOrigins: process.env.NEXT_ALLOWED_DEV_ORIGIN
    ? [process.env.NEXT_ALLOWED_DEV_ORIGIN]
    : [],

  // These packages must not be bundled by the server compiler: they are loaded
  // from node_modules at runtime instead. Most are native or CommonJS. nodemailer
  // 10 is an ES module that the build loads with import(), so the standalone
  // image carries only its dist/esm files and a require("nodemailer") there fails.
  serverExternalPackages: [
    "citeproc",
    "playwright",
    "@prisma/client",
    "@prisma/adapter-pg",
    "pg",
    "nodemailer",
  ],

  // citeproc reads CSL style + locale XML from disk at runtime. Make sure the
  // standalone trace includes the vendored assets for the routes that render.
  // playwright-core resolves browsers.json with a dynamic require the file
  // tracer can't see; without it the standalone server can't even load
  // `playwright`, and every PDF export 500s (dev is unaffected — it resolves
  // from the real node_modules).
  outputFileTracingIncludes: {
    "/api/cv/preview": [...CITEPROC_FILES],
    "/api/cv/export/[format]": [...CITEPROC_FILES, "./node_modules/playwright-core/browsers.json"],
    "/p/[slug]": [...CITEPROC_FILES],
    "/p/[slug]/embed": [...CITEPROC_FILES],
    "/api/internal/resync": [...CITEPROC_FILES],
  },

  // Baseline security headers on every response.
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
    ];
    // HSTS only when actually served over HTTPS — emitting it over plain HTTP
    // (local/IP testing on :80) would lock a browser out of the HTTP origin.
    if (process.env.AUTH_URL?.startsWith("https://")) {
      base.push({
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains",
      });
    }
    return [
      { source: "/:path*", headers: base },
      // Never framed, except the embed route (/p/<slug>/embed), which other
      // websites may show and which sends its own `frame-ancestors` list.
      { source: ALL_BUT_EMBED, headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      // The address of a page a mailed link opens holds a token. For a key set
      // twice the last rule wins, and either replaces what the route itself sets.
      {
        source: "/api/email/:path*",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
    ];
  },
};

export default nextConfig;
