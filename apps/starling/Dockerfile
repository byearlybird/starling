# Built from the root of the repository: docker build --file apps/starling/Dockerfile .
FROM oven/bun:1.5.0-slim
LABEL org.opencontainers.image.source=https://github.com/byearlybird/starling
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --production --filter @starling/starling
# ONCE expects port 80, /storage, and a health check at /up. Without a volume there, the users are lost with the container.
ENV NODE_ENV=production PORT=80
WORKDIR /storage
CMD ["bun", "--config=/app/bunfig.toml", "/app/apps/starling/src/index.ts"]
