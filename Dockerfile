FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY account-client.js index.html main.js style.css engine.js offline.mjs ./
COPY public ./public
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY auth.js server.js package.json engine.js ./
RUN mkdir -p /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=4173 DB_FILE=/data/liget.sqlite
EXPOSE 4173
CMD ["node","server.js"]