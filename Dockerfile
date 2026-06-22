FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY code.html schedule.html streamers.html server.js data-processing.js ./
COPY public ./public
COPY src ./src
COPY scripts ./scripts

USER node
EXPOSE 27890

CMD ["node", "server.js"]
