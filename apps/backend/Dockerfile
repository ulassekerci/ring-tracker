# The backend's image: the backend with its own dependencies, `data/`, and the commands run by hand or by its
# timers. Built from the repo root: `docker build -f apps/backend/Dockerfile .`. The README's The images says
# what it reads from the environment.
FROM node:26-alpine AS with-pnpm
WORKDIR /app
COPY package.json ./
# The pnpm the workspace names in `packageManager`. It stays in the image, so that a command is typed in the
# container's terminal as on the laptop: `pnpm nightly-run`.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"

FROM with-pnpm AS dependencies
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/
COPY packages/types/package.json packages/types/
RUN pnpm install --frozen-lockfile --prod --filter backend

FROM with-pnpm
COPY --from=dependencies /app ./
# In the same folders as in the repo, which is where the backend looks for `data/`.
COPY data data
COPY packages/types/src packages/types/src
COPY apps/backend/src apps/backend/src
USER node
# Healthy once today is rebuilt. Until then `/health` answers 503, and so does a backend that can't read a
# table it needs; one that can't load `data/` doesn't start. The minute lets a slow start through.
HEALTHCHECK --interval=5s --timeout=3s --start-period=1m \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/health"
CMD ["node", "apps/backend/src/main.ts"]
