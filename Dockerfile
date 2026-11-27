FROM node:24-slim AS css
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY css css
COPY templates templates
COPY static static
RUN npm run css

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV DB_PATH=/data/health.db
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY api.ts app.ts db.ts schemas.ts server.ts ./
COPY migrations migrations
COPY templates templates
COPY --from=css /app/static static
USER node
CMD ["node", "server.ts"]
