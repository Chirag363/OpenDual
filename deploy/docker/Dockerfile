# OpenDual for a server: the host and the phone service, run by compose.yaml. Build from the repository root:
#   DOCKER_BUILDKIT=1 docker build -f deploy/docker/Dockerfile -t opendual .
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY . .
RUN corepack pnpm --filter @opendual/cli... --filter @opendual/companion... install --prod --frozen-lockfile --ignore-scripts

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/*
# Codex runs the owner's ChatGPT plan as the model. The same version as deploy/vps/manage.
RUN npm install --prefix /opt/codex --no-audit --no-fund --ignore-scripts --no-save @openai/codex@0.179.0 && rm -rf /root/.npm
# An account number no server login has, so only root can read the data folder on the server.
RUN groupadd --gid 10001 opendual && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin opendual \
    && install -d -m 0700 -o opendual -g opendual /run/opendual-phone
COPY --from=build /app /app
# `opendual` chats and `opendual setup` chooses the model, from: docker compose exec host opendual
RUN printf '#!/bin/sh\nexec node --disable-warning=ExperimentalWarning /app/apps/cli/src/cli.ts "$@"\n' > /usr/local/bin/opendual && chmod 0755 /usr/local/bin/opendual
WORKDIR /app
ENV NODE_ENV=production HOME=/tmp OPENDUAL_VPS=1 \
    OPENDUAL_CODEX_PATH=/opt/codex/node_modules/.bin/codex \
    OPENDUAL_DATA_DIR=/var/lib/opendual/host \
    OPENDUAL_COMPANION_DIR=/var/lib/opendual/phone \
    OPENDUAL_COMPANION_SOCKET=/run/opendual-phone/admin.sock \
    OPENDUAL_COMPANION_BIND=127.0.0.1
USER opendual
CMD ["node", "apps/host/src/main.ts"]
