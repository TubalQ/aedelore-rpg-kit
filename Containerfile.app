# Next.js 16 web app, built in one stage and run from another: the image that
# runs holds only what `next start` needs. No devDependencies (typescript,
# eslint, vitest, drizzle-kit ...) and no source, docs or scripts, apart from the
# migrations and the operator's scripts that run in it.
# Non-standalone on purpose: `next start` keeps its graceful shutdown (see CMD),
# and nothing depends on output file tracing (jsdom loads files dynamically).

# --- Build -------------------------------------------------------------------
FROM docker.io/library/node:24-bookworm-slim AS build

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Which game system to bundle/default to (a dir under src/systems/). NEXT_PUBLIC_*
# is inlined at build time, so it must be set here; runtime env can still override
# the server-side default. The shell defaults to the generic `example` system.
ARG NEXT_PUBLIC_ACTIVE_SYSTEM=example
ENV NEXT_PUBLIC_ACTIVE_SYSTEM=$NEXT_PUBLIC_ACTIVE_SYSTEM
# The forum's address for the sidebar and the footer (a separate program on
# the same site). Empty: no forum link. Inlined at build time like the above.
ARG NEXT_PUBLIC_FORUM_URL=
ENV NEXT_PUBLIC_FORUM_URL=$NEXT_PUBLIC_FORUM_URL

# Install ALL dependencies (devDependencies too: the build needs tailwind and
# typescript). NODE_ENV is NOT set to production here, which would skip them.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# The build no longer needs a database: the db client connects lazily and the
# DB-backed pages (wiki) render dynamically at request time. So a plain build
# works with `docker compose build` / `podman build` - no build secret, no DB.
# .next/cache holds Turbopack's build cache (about 115 MB), which `next start`
# never reads. The image optimizer makes its own cache there at run time.
RUN npm run build && rm -rf .next/cache
# The operator commands catalog-import and import-translations are the app's
# TypeScript (the schemas, the limits, the queries), bundled for scripts/admin.mjs, which runs
# with plain node. The packages stay outside the bundle and load from
# node_modules.
RUN npm run build:ops

# The build stage keeps every dependency: the kit's compose runs migrations,
# seeds and the password reset from it (target: build).

# --- Runtime dependencies ----------------------------------------------------
# Only the dependencies `next start` runs with go on to the final stage.
# A fresh `npm ci --omit=dev` from the lockfile alone, not `npm prune` on the
# build stage: the layer is cached as long as the lockfile is unchanged, and
# no layer of thousands of deleted files has to be diffed, which takes minutes
# on a small build host. Same dependency set.
FROM docker.io/library/node:24-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
# npm installs the native packages for both glibc and musl. The image runs on
# Debian (glibc), so the musl builds of Next's SWC (about 95 MB) and of sharp's
# libvips never load. The glibc SWC stays: `next start` uses it to read
# next.config.ts.
RUN npm ci --omit=dev \
 && rm -rf node_modules/@next/swc-*-musl node_modules/@img/*-linuxmusl-*

# --- Run ---------------------------------------------------------------------
FROM docker.io/library/node:24-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ARG NEXT_PUBLIC_ACTIVE_SYSTEM=example
ENV NEXT_PUBLIC_ACTIVE_SYSTEM=$NEXT_PUBLIC_ACTIVE_SYSTEM

COPY --from=build /app/package.json ./
COPY --from=build /app/next.config.ts ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/public ./public
# The migrations travel with the image: a deploy runs scripts/migrate.mjs in
# this very image before the new code starts.
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts/migrate.mjs ./scripts/migrate.mjs
# The operator's admin commands, which run in this image, and
# the SQL they share with the app, at the path the script imports it from.
COPY --from=build /app/scripts/admin.mjs ./scripts/admin.mjs
COPY --from=build /app/scripts/catalog-import.bundle.mjs ./scripts/catalog-import.bundle.mjs
COPY --from=build /app/scripts/import-translations.bundle.mjs ./scripts/import-translations.bundle.mjs
COPY --from=build /app/src/lib/db/shared-ops.mjs ./src/lib/db/shared-ops.mjs
COPY --from=build /app/src/lib/uploads/webp.mjs ./src/lib/uploads/webp.mjs
# The app runs without root, as a user that exists only in the
# container. It writes in two places: Next's cache under .next/cache, and the
# uploads volume mounted on public/uploads (the host folder is owned by the same
# uid). It also runs on a read-only root filesystem (compose.yaml's read_only,
# ReadOnly=true in a Podman Quadlet) when .next/cache and /tmp are tmpfs: every
# page renders at request time and writes nothing else.
COPY --chown=10001:10001 --from=build /app/.next ./.next
# A new named volume takes its owner from this folder. An uploads folder made
# by an older, root-run image needs `chown -R 10001:10001` once.
RUN mkdir -p public/uploads && chown 10001:10001 public/uploads
USER 10001:10001

EXPOSE 3002
# Overrides package.json's start (which binds 127.0.0.1) with 0.0.0.0 for a
# published port. node directly as PID 1 (not npx): npm turns Next's exit 143
# into 1. Next shuts down gracefully by itself (closes the server, waits for
# running requests) and exits with 143 = 128+SIGTERM on purpose, so a service
# manager should count 143 as a clean stop (SuccessExitStatus=143 in systemd).
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3002"]
