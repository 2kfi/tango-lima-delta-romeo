# syntax=docker/dockerfile:1.7

# Build the browser bundle and compile the Node server.
# Alpine keeps both stages small; this app uses Node built-ins and JS-only
# server dependencies, so the runtime does not need glibc compatibility.
FROM node:26-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm install --no-audit --no-fund

COPY . .
RUN npm run build \
    && npm prune --omit=dev --no-audit --no-fund

# Keep the production image free of compilers, Vite, React tooling and
# browser-only dependencies. Only server dependencies and built assets remain.
FROM node:26-alpine AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data

WORKDIR /app

COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/dist-server ./dist-server

RUN mkdir -p /data && chown node:node /data

USER node

EXPOSE 3000
VOLUME ["/data"]

STOPSIGNAL SIGTERM
CMD ["node", "dist-server/index.js"]
