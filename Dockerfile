# Production image for the AWS box (Docker Compose behind the box's Caddy).
#
# Three stages so the thing that ships carries neither the toolchain nor the
# full dependency tree: deps installs, builder compiles, runner holds the
# standalone output and nothing else.
#
# On the box, compose.yaml builds and runs it - including the NEXT_PUBLIC_*
# build args, which it reads from .env. See DEPLOY.md:
#   docker compose up -d --build
#
# By hand:
#   docker build -t kruti:latest \
#     --build-arg NEXT_PUBLIC_SITE_URL=https://kruti.io \
#     --build-arg NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_live_xxx .
#
# The CI image is separate - docker/Dockerfile.ci. That one runs checks; this
# one is what serves traffic.

# ─── base ────────────────────────────────────────────────────────────────────
# bookworm-slim, not alpine: Prisma's engines and sharp both want glibc, and
# the musl builds are the usual source of "works locally, segfaults in prod".
FROM node:22-bookworm-slim AS base
# openssl is what Prisma's query engine links against; the slim image drops it.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# ─── deps ────────────────────────────────────────────────────────────────────
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Full install including devDependencies - the build needs next, prisma and tsc.
RUN npm ci

# ─── builder ─────────────────────────────────────────────────────────────────
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# NEXT_PUBLIC_* are inlined into the client bundle at build time, so they have
# to be present HERE - passing them at `docker run` does nothing. Getting this
# wrong is quiet: the site builds and serves, and Razorpay checkout fails only
# when a real user reaches the payment step.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_RAZORPAY_KEY_ID
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_PUBLIC_RAZORPAY_KEY_ID=${NEXT_PUBLIC_RAZORPAY_KEY_ID}

# Turns on `output: "standalone"` in next.config.mjs. Gated so Vercel's build,
# which reads the same config, is unaffected.
ENV DOCKER_BUILD=1
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

RUN npx prisma generate

# Server-side secrets are deliberately NOT build args. These placeholders only
# stop module-scope reads throwing during static generation, and they are set
# inline on this one command so they never become layer metadata - the real
# values arrive as runtime env.
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build"     NEXTAUTH_SECRET="build-time-placeholder-not-used-at-runtime"     npx next build

# ─── runner ──────────────────────────────────────────────────────────────────
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Containers must bind all interfaces; the default 127.0.0.1 is unreachable
# from outside the container, so Caddy would get nothing but connection errors.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs nextjs

# The traced server and its node_modules subset.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
# Static assets and public/ are not part of the trace and must come separately.
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# The post-image renderer reads its .woff files at REQUEST time with
# fs.readFileSync(path.join(process.cwd(), "lib", "fonts", ...)). Next's tracer
# cannot see a runtime path join, so without this copy every designed image
# fails in production while working on a developer's machine. Keep in step with
# lib/og-fonts.ts and next.config.mjs's outputFileTracingIncludes.
COPY --from=builder --chown=nextjs:nodejs /app/lib/fonts ./lib/fonts

# The image verifier's OCR (lib/ocr.ts). tesseract.js spawns its worker from a
# file path, picks a wasm core by CPU feature at runtime and reads the English
# language data with fs - none of which the tracer follows reliably. Copied
# explicitly, same as the fonts; a missing file would not crash anything (OCR
# reports "skipped") but would silently turn the text check off - which is what
# happened while only the -lstm cores were listed: tesseract.js 7.0.0 loads the
# full core on Node even for OEM.LSTM_ONLY. Both families are copied, and the
# ocr-check below fails the build if the worker cannot start. Keep in step with
# OCR_TRACE_INCLUDES in next.config.mjs.
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/tesseract.js ./node_modules/tesseract.js
COPY --from=builder --chown=nextjs:nodejs \
  /app/node_modules/tesseract.js-core/package.json \
  /app/node_modules/tesseract.js-core/index.js \
  /app/node_modules/tesseract.js-core/tesseract-core.js \
  /app/node_modules/tesseract.js-core/tesseract-core.wasm \
  /app/node_modules/tesseract.js-core/tesseract-core-simd.js \
  /app/node_modules/tesseract.js-core/tesseract-core-simd.wasm \
  /app/node_modules/tesseract.js-core/tesseract-core-relaxedsimd.js \
  /app/node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm \
  /app/node_modules/tesseract.js-core/tesseract-core-lstm.js \
  /app/node_modules/tesseract.js-core/tesseract-core-lstm.wasm \
  /app/node_modules/tesseract.js-core/tesseract-core-simd-lstm.js \
  /app/node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm \
  /app/node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.js \
  /app/node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm \
  ./node_modules/tesseract.js-core/
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@tesseract.js-data/eng/package.json ./node_modules/@tesseract.js-data/eng/package.json
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@tesseract.js-data/eng/4.0.0_best_int ./node_modules/@tesseract.js-data/eng/4.0.0_best_int
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/wasm-feature-detect ./node_modules/wasm-feature-detect
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/is-url ./node_modules/is-url
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/bmp-js ./node_modules/bmp-js
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/regenerator-runtime ./node_modules/regenerator-runtime

# Schema only, so `prisma db push` can be run against a new environment from a
# one-off task. The generated client is already inside the traced node_modules.
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma

# Box runtime helpers. The cron service runs this same image with
# docker/cron-runner.mjs, which reads its schedules from vercel.json - so both
# have to be in the image. healthcheck.mjs is the probe below. storage-migrate.mjs
# is run by hand for the move from Vercel Blob to S3.
COPY --from=builder --chown=nextjs:nodejs /app/docker/cron-runner.mjs /app/docker/healthcheck.mjs /app/docker/ocr-check.mjs /app/docker/storage-migrate.mjs ./docker/
COPY --from=builder --chown=nextjs:nodejs /app/vercel.json ./vercel.json

USER nextjs

# Start the OCR worker once from the files this image actually ships. At run
# time a missing file only shows up as "text check skipped" in the logs.
RUN node docker/ocr-check.mjs

# lib/storage.ts loads the S3 client on the first S3 call, so a copy the tracer
# missed would surface as a failed upload instead of a failed build.
RUN node -e "require('@aws-sdk/client-s3')"

EXPOSE 3000

# Hits a real route rather than just the port, so a process that is up but
# failing to render is still reported unhealthy. The script presents the
# staging gate's credentials when they are set; without them a locked
# environment answers 401 and reads as down.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "docker/healthcheck.mjs"]

CMD ["node", "server.js"]
