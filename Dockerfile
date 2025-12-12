# Multi-stage build for Next.js application
FROM node:22-alpine AS base

# Install dependencies only when needed
FROM base AS deps
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
RUN apk add --no-cache libc6-compat curl
WORKDIR /app

# Install dependencies based on the preferred package manager
COPY package*.json ./
# Copy Prisma schema before running npm ci (needed for prisma generate in postinstall)
COPY prisma ./prisma
# Use npm ci with optimizations for Docker builds
RUN npm ci --only=production --frozen-lockfile --prefer-offline --no-audit --maxsockets 1

# Install build dependencies
FROM base AS build-deps
RUN apk add --no-cache libc6-compat curl
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
# Use npm ci with optimizations for Docker builds
RUN npm ci --frozen-lockfile --prefer-offline --no-audit --maxsockets 1

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=build-deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma client
RUN npx prisma generate

# Disable telemetry during the build and optimize for Docker
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=3072"
ENV NODE_ENV=production

# Build Next.js application with timeout and retry logic
RUN timeout 1200 npm run build || (echo "Build timed out, retrying with lower memory..." && NODE_OPTIONS="--max-old-space-size=2048" timeout 1200 npm run build)

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

# Install curl and dumb-init for health checks and signal handling
RUN apk add --no-cache curl dumb-init

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Create nextjs user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy the public folder
COPY --from=builder /app/public ./public

# Set the correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Copy production dependencies and Prisma files needed for runtime
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Health check with longer timeout for stability
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -f http://localhost:3000/api/health || exit 1

# Use dumb-init for proper signal handling
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "server.js"]