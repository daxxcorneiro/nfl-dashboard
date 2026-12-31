import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Where sign-in forms may send the browser: our own server actions, then (for Google) Supabase's
// authorize endpoint and Google's sign-in page. Chrome applies form-action to the redirects
// that follow a form post, so both must be listed.
const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : "";

// Live scores arrive over a WebSocket to the same Supabase host (http → ws, https → wss). CSP
// treats that as a separate origin.
const realtimeOrigin = supabaseOrigin.replace(/^http/, "ws");

// Content Security Policy: what the page may load and where it may connect.
// script-src keeps 'unsafe-inline' because Next.js inlines its bootstrap scripts, and a nonce
// would force every page to render per request (losing the static shell /teams relies on).
// Revisit with nonces or SRI at launch (M7). Everything else is locked down.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`, // dev needs eval for fast refresh
  // Hashes can't replace 'unsafe-inline': partial prerendering streams per-request inline scripts.
  // Inline event-handler attributes (onerror=…, a classic injection payload) are never needed,
  // since React attaches handlers in JS, so those stay blocked.
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${supabaseOrigin ? ` ${supabaseOrigin} ${realtimeOrigin}` : ""}${isDev ? " ws:" : ""}`,
  `form-action 'self'${supabaseOrigin ? ` ${supabaseOrigin}` : ""} https://accounts.google.com`,
  "frame-ancestors 'none'", // nobody may put our pages in an iframe (clickjacking)
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" }, // older browsers that ignore frame-ancestors
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // HTTPS only, for a year. Browsers ignore it over plain http (localhost). No includeSubDomains
  // until we know which domain the site lives on (M7).
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
