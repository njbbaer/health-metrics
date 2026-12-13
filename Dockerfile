FROM node:24-slim AS css
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run css

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV DB_PATH=/data/health.db
# The chat's Claude keeps its settings and conversations with the data.
ENV CLAUDE_CONFIG_DIR=/data/claude
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY . .
COPY --from=css /app/static/app.css static/
USER node
CMD ["node", "server/main.ts"]
