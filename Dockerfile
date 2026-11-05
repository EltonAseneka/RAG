# syntax=docker/dockerfile:1

# ---- Build stage: compile native modules (hnswlib-node needs python3, make, g++) ----
FROM node:20-slim AS deps

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- Runtime stage: slim image without the compiler toolchain ----
FROM node:20-slim

ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json rag.js morerag.js ./
COPY lib ./lib

# Writable location for generated vector indexes (mount a volume here to persist them).
RUN mkdir -p /app/vector && chown node:node /app/vector

USER node

# Offline smoke test: loads the full pipeline (including native bindings) without calling any provider.
CMD ["node", "-e", "require('./rag.js'); require('hnswlib-node'); console.log('SimpleRAG is ready')"]
