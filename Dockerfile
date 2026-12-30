# Adventures of the Almighty - self-hosted container (Vultr-ready)
FROM oven/bun:1.4.5 AS build
WORKDIR /app

# Client build variables (Vite inlines these into the browser bundle at build time).
ARG VITE_DISCORD_CLIENT_ID=
ARG VITE_GAME_ID=minicraft-skyward
ARG VITE_GAME_VERSION=1.0.0
ARG VITE_SITE_URL=https://webprojecthosting.com/
ENV VITE_DISCORD_CLIENT_ID=$VITE_DISCORD_CLIENT_ID \
    VITE_GAME_ID=$VITE_GAME_ID \
    VITE_GAME_VERSION=$VITE_GAME_VERSION \
    VITE_SITE_URL=$VITE_SITE_URL

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM oven/bun:1.4.5
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
ENV STATIC_DIR=/app/dist/client

COPY --from=build /app/package.json ./
COPY --from=build /app/tsconfig.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/src ./src
COPY --from=build /app/dist ./dist

EXPOSE 3000
VOLUME ["/data"]
CMD ["bun", "run", "src/server/index.ts"]
