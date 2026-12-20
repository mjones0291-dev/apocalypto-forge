# syntax=docker/dockerfile:1
# Apocalypto Character Forge: SvelteKit (adapter-node) on Node 24, SQLite on a fly volume.

FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY packages/engine/package.json packages/engine/
COPY packages/data/package.json packages/data/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter web build
# A runtime manifest with only the real runtime dependencies (no workspace: links).
RUN node -e "const p=require('./apps/web/package.json');require('fs').writeFileSync('runtime-package.json',JSON.stringify({name:'forge',private:true,type:'module',dependencies:p.dependencies},null,2))"

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning
# Only runtime dependencies (native argon2); everything else is bundled into build/.
COPY --from=build /app/runtime-package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/apps/web/build ./build
EXPOSE 3000
CMD ["node", "build"]
