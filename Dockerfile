FROM node:24.24.0-bookworm-slim AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY public ./public
COPY src ./src
COPY tools ./tools
COPY tests ./tests
RUN node tools/bundle.js && TEST_ENTRY=eprest.cjs node --test tests/*.test.js

FROM node:24.24.0-bookworm-slim
WORKDIR /app
RUN mkdir -p /app/dados /app/backups && chown node:node /app/dados /app/backups
COPY --from=build /build/eprest.cjs ./
COPY --from=build /build/public ./public
COPY --from=build /build/tools/backup.js /build/tools/check-upgrade.mjs ./tools/
USER node
EXPOSE 3510
CMD ["node","eprest.cjs"]
