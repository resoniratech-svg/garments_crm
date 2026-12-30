FROM node:22-alpine

RUN apk add --no-cache openssl libc6-compat
RUN corepack enable && corepack prepare pnpm@10.28.1 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/package.json

RUN pnpm install --prod=false --no-frozen-lockfile

COPY backend ./backend

RUN pnpm --filter backend exec prisma generate --config prisma7.config.ts \
  && pnpm --filter backend build

WORKDIR /app/backend

RUN mkdir -p /app/backend/storage/private

ENV NODE_ENV=production
EXPOSE 5000

CMD ["sh", "-c", "pnpm exec prisma migrate deploy --config prisma7.config.ts && pnpm run seed:permissions && pnpm start"]
