FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS push
RUN npm ci --omit=dev --no-audit --no-fund \
    && mkdir -m 700 data && chown node:node data
COPY server/ ./server/
ENV NODE_ENV=production
USER node
CMD ["node", "server/index.mjs"]

FROM base AS build
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && test -s dist/sw.js && test -s dist/manifest.webmanifest

FROM nginx:stable-alpine AS web
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist/ /srv/app/
USER nginx
RUN nginx -t -e stderr
EXPOSE 8080
ENTRYPOINT ["nginx", "-e", "stderr", "-g", "daemon off;"]
