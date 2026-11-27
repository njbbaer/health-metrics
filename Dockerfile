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
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY app.ts server.ts ./
COPY templates templates
COPY --from=css /app/static static
USER node
CMD ["node", "server.ts"]
