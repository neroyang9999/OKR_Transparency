FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The snapshots are private and absent from Git. Without them the image builds, starts and serves empty pages.
RUN node scripts/check-snapshots.mjs
RUN npm run build
RUN ./node_modules/.bin/tsc scripts/ap-roster.ts --outDir dist --target es2022 --module commonjs --esModuleInterop --skipLibCheck --strict

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=8080

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/engineering-snapshots ./engineering-snapshots
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts

EXPOSE 8080
CMD ["npm", "run", "start"]
