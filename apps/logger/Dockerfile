# The logger's image: the logger alone, with its own dependencies. Built from the repo root:
# `docker build -f apps/logger/Dockerfile .`. The README's The images says what it reads from the environment.
FROM node:26-alpine AS dependencies
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/logger/package.json apps/logger/
# The pnpm the workspace names in `packageManager`, installing from its one lockfile.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile --prod --filter logger

FROM node:26-alpine
WORKDIR /app
COPY --from=dependencies /app/node_modules node_modules
COPY --from=dependencies /app/apps/logger/node_modules apps/logger/node_modules
COPY apps/logger/package.json apps/logger/
COPY apps/logger/src apps/logger/src
USER node
# Node itself is the container's first process, so Docker's stop signal reaches the logger, which exits at once.
CMD ["node", "apps/logger/src/main.ts"]
