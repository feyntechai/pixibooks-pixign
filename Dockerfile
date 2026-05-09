# syntax=docker/dockerfile:1.7

# ---- builder ----
FROM node:20-trixie-slim AS builder
WORKDIR /app

# Native build deps for sharp + @resvg/resvg-js + pdf-lib's fontkit.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# NEXT_PUBLIC_* must be available at build time — they're statically inlined
# into the client bundle. They are not secrets (publishable key is public).
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci --prefer-offline --no-audit

COPY . .
# --no-lint because the pre-existing Drive-era files have lint errors that block
# `next build`. They're slated for cleanup in a follow-up; type-checks still run.
RUN npx next build --no-lint

# ---- runtime ----
FROM node:20-trixie-slim AS runtime
WORKDIR /app

# `libheif-examples` provides the `heif-convert` CLI which is what
# /api/photos/heic-convert shells out to for HEIC→JPEG. We use the system
# libheif (not sharp's bundled one) because sharp's prebuilt static libheif
# is compiled without the dynamic plugin loader, so it can't pick up the
# de265 HEVC decoder plugin at runtime — every iPhone HEIC fails with
#   `heif: Error while loading plugin: Support for this compression format
#    has not been built in (11.6003)`.
# `libheif-plugin-libde265` is the patent-free HEVC decoder bridge; apt
# pulls in `libheif1` and `libde265-0` automatically as Depends.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libheif-examples libheif-plugin-libde265 \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NEXT_TELEMETRY_DISABLED=1

# Run as a non-root user.
RUN useradd --system --create-home --shell /usr/sbin/nologin nextjs
USER nextjs

# Standalone bundle (Next 14 'output: standalone') — server.js + minimal node_modules.
COPY --from=builder --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/.next/static     ./.next/static
COPY --from=builder --chown=nextjs:nextjs /app/public           ./public
# Static assets used by the cover/PDF generators. Safe to copy when present;
# the build above failed to include them automatically because they're read at runtime.
COPY --from=builder --chown=nextjs:nextjs /app/covers           ./covers
COPY --from=builder --chown=nextjs:nextjs /app/output           ./output
# Test images for the studio's "Load test images" dev shortcut. Read by /api/dev-images
# from process.cwd()/testimages, which resolves to /app/testimages at runtime.
COPY --from=builder --chown=nextjs:nextjs /app/testimages       ./testimages

EXPOSE 3000
CMD ["node", "server.js"]
