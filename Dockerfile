# syntax=docker/dockerfile:1

FROM node:26-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app

# Copy dependency manifests first to improve build caching.
COPY --chown=node:node package*.json ./

# Use the lockfile when available for reproducible installs.
USER node
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

# Copy the application source.
COPY --chown=node:node . .

EXPOSE 3000

CMD ["npm", "start"]
