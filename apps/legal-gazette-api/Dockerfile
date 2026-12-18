# syntax=docker/dockerfile:1
# Install dependencies only when needed
FROM docker.io/node:24.19.0-alpine as deps
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
RUN apk add --no-cache libc6-compat
# Production dependencies come from the root yarn.lock, the same lockfile CI
# installs and Dependabot scans, so the image runs the tested tree, resolutions
# included. Yarn needs the root manifest and every workspace manifest to match
# the lockfile; nothing else of the source is copied.
#
# `workspaces focus` prunes and re-resolves, so it does not refuse a manifest
# that has drifted from yarn.lock even in immutable mode. The lockfile-only
# install before it does the check instead: it links nothing, and the build
# fails if it changed yarn.lock. (Yarn will not combine --immutable with
# --mode=update-lockfile, hence the comparison.)
#
# The pruned yarn.lock Nx writes into dist/ cannot be used: Yarn rejects it,
# and it drops the packages behind resolution-pinned edges.
WORKDIR /repo
COPY --parents ./package.json ./yarn.lock ./.yarnrc.yml ./apps/*/package.json ./libs/**/package.json ./
# The runner uses the system Chromium (PUPPETEER_EXECUTABLE_PATH).
ENV PUPPETEER_SKIP_DOWNLOAD=true \
  YARN_ENABLE_IMMUTABLE_INSTALLS=true
RUN corepack enable && \
  cp yarn.lock /tmp/yarn.lock.committed && \
  YARN_ENABLE_IMMUTABLE_INSTALLS=false yarn install --mode=update-lockfile && \
  if ! cmp -s yarn.lock /tmp/yarn.lock.committed; then \
    echo "yarn.lock does not match the workspace manifests: run yarn install and commit yarn.lock" >&2; exit 1; \
  fi && \
  yarn workspaces focus --production @dmr.is/legal-gazette-api
# The runner gets only the root node_modules, so a dependency Yarn could not
# hoist there would be silently missing from the image: fail instead. (A nested
# node_modules in the build context, picked up by the libs/** glob, also trips
# this.)
RUN nested="$(find apps libs -name node_modules -prune)" && \
  if [ -n "$nested" ]; then echo "Nested node_modules in: $nested" >&2; exit 1; fi
WORKDIR /usr/src/app
# The @dmr.is/* workspace libs are already bundled into main.js; their links
# would point at /repo, which the runner does not have.
RUN mv /repo/node_modules ./node_modules && \
  find node_modules/@dmr.is -maxdepth 1 -type l -delete
COPY ./apps/legal-gazette-api/dist/package.json ./
# Nx lists what the bundle imports in dist/package.json; fail the build if the
# install lacks any of it. sequelize-cli is installed globally in the runner.
COPY ./scripts/docker/check-installed-dependencies.js /tmp/
RUN node /tmp/check-installed-dependencies.js package.json node_modules sequelize-cli && \
  rm /tmp/check-installed-dependencies.js
COPY ./apps/legal-gazette-api/db/migrations ./db/migrations
COPY ./apps/legal-gazette-api/.sequelizerc ./
COPY ./libs/shared/sequelize/src/lib/sequelize.config.js ./
# Production image, copy all the files and run nest
FROM docker.io/node:24.19.0-alpine as runner
RUN apk add --no-cache \
  dumb-init \
  udev \
  ttf-freefont \
  chromium
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
ENV NODE_ENV production
ENV PORT 4100
WORKDIR /usr/src/app
COPY --from=deps /usr/src/app/node_modules ./node_modules
COPY --from=deps /usr/src/app/package.json ./package.json
COPY --from=deps /usr/src/app/db/migrations ./db/migrations
COPY --from=deps /usr/src/app/.sequelizerc ./
COPY --from=deps /usr/src/app/sequelize.config.js ./
COPY ./apps/legal-gazette-api/dist .
RUN npm install -g sequelize-cli
# Validate the environment at container start. The image is built with an empty
# environment and run with ECS supplying the values, so boot is the only moment
# this can be checked. ./env is the flattened schema produced by the app's
# flatten-env target -- the Dockerfile packages apps/<app>/dist only, and the
# root .env.schema is not in there. Pinned from npm rather than curl | sh.
#
# The version is STILL duplicated: nothing passes VARLOCK_VERSION today, so this
# default is what every build uses, and it is one of seven places holding 1.17.0
# (here, the five sibling Dockerfiles, and the root package.json). The arg only
# means a build CAN override it without editing six files. Keep the default in
# step with package.json -- the varlock that flattens the schema at build time
# and the one that reads it at boot have to agree.
ARG VARLOCK_VERSION=1.17.0
RUN npm install -g varlock@${VARLOCK_VERSION}
USER node
EXPOSE 4100
ENTRYPOINT ["dumb-init", "--"]
CMD ["varlock", "run", "--path", "./env", "--", "sh", "-c", "sequelize-cli db:migrate && node main.js"]

