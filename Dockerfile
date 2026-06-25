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

COPY code.html schedule.html streamers.html comparison.html server.js data-processing.js ./
COPY public ./public
COPY src ./src
COPY scripts ./scripts

# 将 echarts 打包到 public，避免前端依赖 CDN
RUN cp node_modules/echarts/dist/echarts.min.js public/echarts.min.js

# 截图输出目录需要 node 用户可写
RUN mkdir -p /app/public/comparison-generated \
  && chown -R node:node /app/public

USER node
EXPOSE 27890

CMD ["node", "server.js"]
