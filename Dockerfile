FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@10.34.10 --ignore-scripts --no-audit --no-fund

FROM base AS manifests
COPY package.json pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/db/package.json packages/db/
COPY packages/integrations/package.json packages/integrations/

FROM manifests AS dependencies
COPY pnpm-lock.yaml ./
RUN --mount=type=cache,id=offermaster-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY packages/db/prisma.config.ts packages/db/
COPY packages/db/prisma packages/db/prisma/
RUN pnpm generate

FROM dependencies AS migration
COPY packages/db/migrate.mjs packages/db/
CMD ["pnpm", "--filter", "@offermaster/db", "migrate"]

FROM dependencies AS source
COPY . .

FROM source AS build
RUN pnpm build && pnpm openapi:check

FROM manifests AS runtime-deps
COPY pnpm-lock.yaml ./
RUN --mount=type=cache,id=offermaster-store,target=/pnpm/store pnpm --filter @offermaster/api... --filter @offermaster/worker... install --prod --frozen-lockfile --ignore-scripts

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS frontend
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv/
USER 1000:1000
EXPOSE 8080

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=runtime-deps /app/ ./
COPY --from=build /app/apps/api/dist apps/api/dist/
COPY --from=build /app/apps/worker/dist apps/worker/dist/
COPY --from=build /app/packages/contracts/dist packages/contracts/dist/
COPY --from=build /app/packages/domain/dist packages/domain/dist/
COPY --from=build /app/packages/db/dist packages/db/dist/
COPY --from=build /app/packages/integrations/dist packages/integrations/dist/
USER node
EXPOSE 3000
CMD ["node","apps/api/dist/main.js"]
