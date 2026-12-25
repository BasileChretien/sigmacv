# ─── Build stage ─────────────────────────────────────────────────────────────
# Debian-based Node so the Prisma engine target matches the Playwright runtime:
# bookworm and Ubuntu noble are both OpenSSL 3.0.x, so the engine generated here
# runs in the runtime stage. Do NOT move to trixie (OpenSSL 3.5) without checking
# that Prisma still emits a matching engine target.
#
# Node 26 matches the runtime: mcr.microsoft.com/playwright:v1.64.1-noble ships
# NODE_VERSION=26 (v1.64.0-noble and earlier shipped 24). Building on another
# major than the runtime's means compiling on one and running on another. This
# pairing is load-bearing, so Dependabot ignores Node MAJOR bumps for this image
# (.github/dependabot.yml). dependabot-train.yml moves this line and the Playwright
# runtime tag below together, reading the Node major from the image itself: v1.64.1
# was rebuilt on 2026-11-01, after Node 26 became LTS, and its major changed.
FROM node:26-bookworm-slim AS builder
WORKDIR /app

# Prisma needs OpenSSL present at generate time.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install deps first (postinstall runs `prisma generate`, so the schema AND the
# Prisma 7 config must exist; generate works without DATABASE_URL).
COPY package.json package-lock.json* ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

# Build the standalone Next.js server.
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# `next build` collects each route's page-data, which imports `lib/db.ts` →
# `export const prisma = … ?? createPrismaClient()` eagerly creates the Prisma
# client → `getEnv()` validates the env. Supply BUILD-ONLY placeholders so a clean
# image builds without real secrets. These are server-side (not NEXT_PUBLIC_*), so
# they are NOT inlined into the client bundle, and they do NOT reach the runtime
# stage — which receives the real values from the environment (compose / .env).
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public" \
    AUTH_SECRET="build-only-placeholder-secret-build-only-placeholder" \
    AUTH_URL="http://localhost:3000" \
    ORCID_CLIENT_ID="build" \
    ORCID_CLIENT_SECRET="build" \
    ORCID_ENVIRONMENT="sandbox" \
    OPENALEX_MAILTO="build@example.com"
# Public (NEXT_PUBLIC_*) config is INLINED into the client bundle at build time,
# so it must be present now — the runtime env can't change an already-inlined
# value, and `.env` is not in the build context (.dockerignore). Compose passes
# these through `build.args` from the deploy `.env`; blank simply omits the
# feature (e.g. no "buy me a coffee" link). NEXT_PUBLIC_SITE_URL falls back to
# https://sigmacv.org in code when blank.
ARG NEXT_PUBLIC_SITE_URL=""
ARG NEXT_PUBLIC_BUYMEACOFFEE_URL=""
ARG NEXT_PUBLIC_GITHUB_URL=""
ARG NEXT_PUBLIC_LINKEDIN_URL=""
ARG NEXT_PUBLIC_PLAUSIBLE_DOMAIN=""
ARG NEXT_PUBLIC_PLAUSIBLE_SRC=""
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_BUYMEACOFFEE_URL=$NEXT_PUBLIC_BUYMEACOFFEE_URL \
    NEXT_PUBLIC_GITHUB_URL=$NEXT_PUBLIC_GITHUB_URL \
    NEXT_PUBLIC_LINKEDIN_URL=$NEXT_PUBLIC_LINKEDIN_URL \
    NEXT_PUBLIC_PLAUSIBLE_DOMAIN=$NEXT_PUBLIC_PLAUSIBLE_DOMAIN \
    NEXT_PUBLIC_PLAUSIBLE_SRC=$NEXT_PUBLIC_PLAUSIBLE_SRC
RUN npm run build

# ─── Runtime stage ───────────────────────────────────────────────────────────
# Playwright image ships Chromium + its system deps for HTML→PDF rendering.
# Keep this tag in sync with the `playwright` version in package.json (exact-pinned).
# `tests/dockerfile-playwright-sync.test.ts` fails CI if this drifts — a Playwright
# bump that doesn't bump this tag ships a Chromium revision the npm package can't
# launch, and every PDF export 500s ("Export failed").
FROM mcr.microsoft.com/playwright:v1.66.1-noble AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Prisma CLI for `migrate deploy` on startup. Also symlink the globally-installed
# `prisma` package into /app/node_modules: prisma.config.ts does
# `import "prisma/config"`, which Node resolves RELATIVE TO the config file in
# /app — a bare `-g` install isn't reachable from there, so the CLI would fail to
# load the config (and the schema would never be applied).
# `--allow-scripts` is required from npm 12 on, where dependency install scripts
# are blocked by default: without it prisma's preinstall and @prisma/engines'
# postinstall are skipped, the query engine never lands, and `migrate deploy`
# fails at container start. npm 11 (bundled with the current base image) ignores
# the flag with a warning, so this is safe on both.
RUN npm install -g --allow-scripts=prisma,@prisma/engines prisma@7 \
  && mkdir -p node_modules \
  && ln -sfn "$(npm root -g)/prisma" node_modules/prisma

# Standalone server + static assets + public dir. The Rust-free Prisma 7 client
# (src/generated/prisma) is traced into the standalone bundle automatically.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# Prisma schema + config (datasource url for the CLI) + vendored CSL assets.
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/src/lib/citeproc/assets ./src/lib/citeproc/assets
# The citation worker thread (bibliographyWorker.ts), also loaded from disk.
COPY --from=builder /app/src/lib/citeproc/worker ./src/lib/citeproc/worker
# playwright-core loads browsers.json via a dynamic require that Next's output
# file tracer can drop; without it `require("playwright")` throws and every PDF
# export 500s. next.config.ts pins it into the trace, but copy it explicitly
# too so the PDF renderer never depends on tracer behavior.
COPY --from=builder /app/node_modules/playwright-core/browsers.json ./node_modules/playwright-core/browsers.json

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Drop root: run the Node server AND Chromium as the Playwright image's
# non-root `pwuser` (uid 1000). A future Chromium/markup-injection RCE then
# lands as an unprivileged user, not root, so it can't read the process env
# (DATABASE_URL / AUTH_SECRET / ORCID_CLIENT_SECRET) from a privileged context.
# Own the app dir so Prisma/Next runtime writes still succeed.
RUN chown -R pwuser:pwuser /app
USER pwuser

EXPOSE 3000
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
