# ---- stage 1: build dashboard frontend ----
FROM node:22-bookworm AS builder

WORKDIR /build
COPY frontend/dashboard/package.json frontend/dashboard/package-lock.json ./
RUN npm ci && npm cache clean --force

COPY frontend/dashboard ./
RUN npm run build

# ---- stage 2: production ----
FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# puppeteer-core 依赖系统 Chromium；使用清华镜像加速 apt
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
RUN sed -i 's/deb.debian.org/mirrors.tuna.tsinghua.edu.cn/g' /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources 2>/dev/null || true \
  && apt-get update \
  && apt-get install -y chromium fonts-liberation ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js data-processing.js ./
COPY src ./src
COPY extensions/qianchuan-material-capture/competitor-profile-url.js ./extensions/qianchuan-material-capture/competitor-profile-url.js
COPY scripts ./scripts
COPY --from=builder /build/dist ./frontend/dashboard/dist

# comparison-generated 输出目录需要 node 用户可写
RUN mkdir -p /app/public/comparison-generated \
  && chown -R node:node /app/public

USER node
EXPOSE 27890

CMD ["node", "server.js"]
