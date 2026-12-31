FROM node:24-alpine

WORKDIR /app

COPY --chown=node:node package.json package-lock.json ./

RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force

COPY --chown=node:node src ./src

ENV NODE_ENV=production

USER node

EXPOSE 3000

CMD ["node", "src/server.ts"]
