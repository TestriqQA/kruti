import { fileURLToPath } from "node:url";
import { buildRedirects, buildCanonicalHostRedirect } from "./lib/redirects.mjs";

// next/font/google reads its CSS and font files from lib/web-fonts instead of
// downloading them, so a build does not depend on Google. See google-fonts.cjs.
process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES = fileURLToPath(
  new URL("./lib/web-fonts/google-fonts.cjs", import.meta.url)
);

/**
 * Files the OCR verifier (lib/ocr.ts) needs at runtime that the tracer cannot
 * find on its own: the worker script is spawned by path (`new Worker(file)`),
 * the Tesseract core is picked by CPU feature at runtime (`require()` of one of
 * three builds), and the language data is read with fs. The small packages are
 * the worker's own dependencies, which nothing else traces either.
 *
 * BOTH core families are listed, the full ones and the -lstm ones. OEM.LSTM_ONLY
 * should need only -lstm, but tesseract.js 7.0.0 loads the FULL core on Node
 * whatever the OEM (its getCore compares an "lstmOnly" boolean against the OEM
 * numbers). With only -lstm listed the worker never started in production and
 * every AI image shipped without its text check. The -lstm files stay so a
 * library version that fixes this does not break it again the other way round.
 * The .wasm.js variants (wasm inlined as base64, browser only) are left out.
 * Keep in step with the Dockerfile.
 */
const OCR_TRACE_INCLUDES = [
  "./node_modules/tesseract.js/package.json",
  "./node_modules/tesseract.js/src/**",
  "./node_modules/tesseract.js-core/package.json",
  "./node_modules/tesseract.js-core/index.js",
  "./node_modules/tesseract.js-core/tesseract-core{,-simd,-relaxedsimd}{,-lstm}.js",
  "./node_modules/tesseract.js-core/tesseract-core{,-simd,-relaxedsimd}{,-lstm}.wasm",
  "./node_modules/@tesseract.js-data/eng/package.json",
  "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/**",
  "./node_modules/wasm-feature-detect/**",
  "./node_modules/is-url/**",
  "./node_modules/bmp-js/**",
  "./node_modules/regenerator-runtime/**",
];

/**
 * Where stored images are served from (lib/storage.ts). Both stores stay listed
 * until the last file has left Vercel Blob. These end up in headers fixed at BUILD
 * time, and the Docker build cannot see .env, so the live address is written out;
 * S3_PUBLIC_BASE_URL adds a different one (a test bucket) for `next dev` and for
 * builds that do see it.
 */
const IMAGE_HOSTS = Array.from(
  new Set([
    "*.public.blob.vercel-storage.com",
    "media.kruti.io",
    ...(process.env.S3_PUBLIC_BASE_URL ? [new URL(process.env.S3_PUBLIC_BASE_URL).host] : []),
  ])
);

/** @type {import('next').NextConfig} */
const GA_HOSTS = "https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com";

const nextConfig = {
  /**
   * Standalone output: a self-contained server.js plus only the node_modules
   * it actually traced, which is what the Docker image copies instead of the
   * whole dependency tree.
   *
   * Gated on an env var rather than switched on permanently, because Vercel
   * builds this same config and uses its own Build Output API. Leaving it off
   * there keeps the live deploy on exactly the path it ships on today; the
   * Dockerfile sets DOCKER_BUILD=1 for itself.
   */
  output: process.env.DOCKER_BUILD === "1" ? "standalone" : undefined,
  experimental: {
    instrumentationHook: true,
    /**
     * Dynamic pages are fetched fresh on every visit instead of reused from the
     * browser's router cache for 30 seconds (the Next 14 default; Next 15 made 0
     * the default). The post editor saves edits on the way out (useAutoSave),
     * and coming back within 30 seconds showed the text from before that save -
     * the next keystroke then autosaved the old text over the saved edit.
     */
    staleTimes: { dynamic: 0 },
    /**
     * The code-rendered post images (lib/render-card.tsx) read their font files
     * from disk at request time. Next's tracer cannot see a runtime
     * `fs.readFileSync(path.join(process.cwd(), ...))`, so without this the
     * .woff files are left out of the serverless bundle and every designed image
     * fails in production while working fine locally. Keep in step with
     * lib/og-fonts.ts if the fonts ever move.
     */
    outputFileTracingIncludes: {
      "/api/generate/**": ["./lib/fonts/**", ...OCR_TRACE_INCLUDES],
      // The mobile app renders images through the same lib/render-card.tsx.
      "/api/mobile/**": ["./lib/fonts/**", ...OCR_TRACE_INCLUDES],
    },
    /**
     * lib/ocr.ts runs tesseract.js, which starts a worker_threads Worker from a
     * file path and loads its wasm + language data from disk at runtime.
     * Bundled by webpack, those `__dirname`-relative paths point into .next and
     * the worker fails to spawn - so these stay real node_modules packages.
     */
    serverComponentsExternalPackages: ["tesseract.js", "tesseract.js-core", "@tesseract.js-data/eng"],
  },
  /**
   * D-10 (one canonical hostname) and D-19 (redirect map).
   *
   * Order matters: the host redirect runs first, so a request to
   * www.kruti.io/blog/old-slug lands on kruti.io/blog/old-slug and is then
   * redirected on to the new slug. Two hops only ever happen for a www request
   * to a renamed URL; everything else is a single 301.
   */
  async redirects() {
    return [...buildCanonicalHostRedirect(), ...buildRedirects()];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "media.licdn.com" },
      { protocol: "https", hostname: "**.linkedin.com" },
      ...IMAGE_HOSTS.map((host) => ({
        protocol: "https",
        hostname: host.replace(/^\*\./, "**."),
      })),
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-XSS-Protection", value: "1; mode=block" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Content-Security-Policy",
            // GA_HOSTS: Google Analytics 4 (components/AnalyticsConsent.tsx loads gtag.js, only after consent). The
            // host list is Google's own CSP guidance for GA4: the script from
            // googletagmanager.com, hits to the regional *.google-analytics.com
            // and *.analytics.google.com endpoints, and pixel fallbacks.
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com https://*.googletagmanager.com",
              "style-src 'self' 'unsafe-inline'",
              `img-src 'self' data: blob: https://media.licdn.com https://*.linkedin.com ${IMAGE_HOSTS.map(
                (host) => `https://${host}`
              ).join(" ")} ${GA_HOSTS}`,
              "font-src 'self'",
              `connect-src 'self' https://api.razorpay.com https://lux.razorpay.com ${GA_HOSTS}`,
              "frame-src https://api.razorpay.com https://checkout.razorpay.com",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
