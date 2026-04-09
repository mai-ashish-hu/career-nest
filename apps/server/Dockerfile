# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# Copy root package files
COPY package.json package-lock.json* ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/config/ ./packages/config/
COPY apps/server/package.json ./apps/server/

# python3/make/g++ are needed by node-gyp for any native addons.
# Do NOT install vips-dev here: sharp detects it and tries a source build,
# which fails without node-addon-api. Instead, tell sharp to use its own
# prebuilt linux-musl binary (bundled libvips, no system deps required).
RUN apk add --no-cache python3 make g++

# Force sharp to use its prebuilt musl binary rather than building from source.
ENV npm_config_sharp_ignore_global_libvips=1

# Install dependencies
RUN npm install --workspace=@careernest/server --include-workspace-root

# Copy source code
COPY packages/shared/ ./packages/shared/
COPY apps/server/ ./apps/server/

# Compile shared package first, then server
RUN npm run build --workspace=@careernest/shared
RUN npm run build --workspace=@careernest/server

# ─── Production stage ───
FROM node:20-alpine AS runner

WORKDIR /app

# Same flag as builder: use prebuilt sharp musl binary.
ENV npm_config_sharp_ignore_global_libvips=1

# Copy from builder
COPY --from=builder /app/ ./

# Install explicit production dependencies (which now includes tsx)
RUN npm install --workspace=@careernest/server --include-workspace-root --omit=dev

ENV NODE_ENV=production
ENV PORT=4000

EXPOSE 4000

CMD ["node", "--enable-source-maps", "apps/server/dist/apps/server/src/index.js"]
