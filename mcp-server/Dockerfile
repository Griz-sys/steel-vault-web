# Single-stage build for MCP Server
FROM node:22-alpine

WORKDIR /app

# Install cURL for health checks
RUN apk add --no-cache curl

# Copy package files
COPY package*.json ./

# Install production dependencies only
RUN npm ci --only=production --frozen-lockfile --prefer-offline

# Copy application files
COPY server.js db.js validators.js ./

ENV NODE_ENV=production

# Run server
CMD ["node", "server.js"]
