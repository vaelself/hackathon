# Контейнер «Поле 55» содержит сервис, API и интерфейс. База SQLite лежит в томе /data.
FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5525 POLE55_DB=/data/pole55.db NODE_OPTIONS=--no-warnings=ExperimentalWarning
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY service ./service
COPY server ./server
COPY data ./data
COPY docs/schema.sql ./docs/schema.sql
COPY pole55.html ./
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 5525
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5525/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server/index.js"]
