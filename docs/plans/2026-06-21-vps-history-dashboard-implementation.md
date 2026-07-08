# VPS OCR History Dashboard Implementation Plan

> ⚠️ **This plan is superseded and no longer reflects the current product.**
>
> The product has evolved from a single OCR snapshot dashboard into the "直播运营工作台" (live streaming operations workspace): schedule → live data sheets → qianchuan data sheets → comparison → materials.
>
> See `docs/README.md` and `docs/modules/*.md` for the current architecture.
>
> Kept for historical reference only. Do not use as an implementation guide.

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. ⚠️ **NO LONGER APPLIES.**

**Goal:** 将旧版 OCR 代理重构为支持 PostgreSQL、私有 R2、整图 OCR、模块化结果和当天历史比较的共享工作台，并部署到腾讯云 VPS。

> ⚠️ **The original goal above is obsolete.** The current system no longer uses a standalone OCR snapshot dashboard. Snapshot/OCR capabilities now live inside the data-sheet modules (`live-data`, `qianchuan-data`).

**Architecture:** Express 提供同源静态页面和 JSON API；业务逻辑拆分为 OCR、R2、数据库、指标解析、增长率五个独立模块。PostgreSQL 保存快照与 JSONB 结果，R2 保存原图，前端只消费标准化快照 API。

**Tech Stack:** Node.js 22、Express、PostgreSQL、MinIO S3 client、腾讯云 OCR SDK、原生 HTML/CSS/JavaScript、Docker Compose。

---

### Task 1: 依赖与应用骨架

**Files:**
- Modify: `package.json`
- Create: `src/config.js`
- Create: `src/app.js`
- Modify: `server.js`
- Test: `test/config.test.js`

**Steps:**
1. 写配置校验失败测试。
2. 运行测试确认 RED。
3. 增加 `pg`、`minio`、`multer`、`express-rate-limit`，创建 app factory。
4. 运行测试确认 GREEN。

### Task 2: 指标定义、坐标解析与增长率

**Files:**
- Create: `src/domain/metric-definitions.js`
- Create: `src/domain/extract-snapshot.js`
- Create: `src/domain/compare-snapshots.js`
- Test: `test/extract-snapshot.test.js`
- Test: `test/compare-snapshots.test.js`

**Steps:**
1. 用真实看板的简化坐标 fixture 编写字段和值配对失败测试。
2. 编写“万”、货币、百分比及孤立数字噪声测试。
3. 实现按 label 下方最近值的坐标配对。
4. 实现模块区域和增长率规则。
5. 运行测试。

### Task 3: PostgreSQL 持久化

**Files:**
- Create: `src/db/index.js`
- Create: `src/db/migrations.js`
- Test: `test/db-shape.test.js`

**Steps:**
1. 写 schema 与序列化契约测试。
2. 实现连接池、迁移、插入、当天列表、上一条查询。
3. 使用事务保存快照。
4. 运行测试。

### Task 4: 私有 R2

**Files:**
- Create: `src/storage/r2.js`
- Test: `test/r2.test.js`

**Steps:**
1. 写 object key 与配置测试。
2. 复用 seedance-lab 的 MinIO client 连接方式。
3. 实现 buffer 上传和短期预签名读取。
4. 运行测试。

### Task 5: 腾讯云整图 OCR

**Files:**
- Create: `src/ocr/tencent.js`
- Test: `test/ocr-normalization.test.js`

**Steps:**
1. 写响应标准化测试。
2. 调用 `GeneralAccurateOCR`，开启文字坐标。
3. 返回 requestId、elapsedMs、detections。
4. 运行测试。

### Task 6: 快照 API

**Files:**
- Create: `src/routes/snapshots.js`
- Create: `src/services/snapshot-service.js`
- Test: `test/snapshot-service.test.js`

**Steps:**
1. 写上传编排失败测试。
2. 实现文件校验、IP 记录、R2、OCR、解析、数据库编排。
3. 实现当天历史、详情和图片短期 URL API。
4. 加入限流与错误响应。
5. 运行测试。

### Task 7: 模块化前端

**Files:**
- Replace: `code.html`
- Create: `public/app.js`
- Create: `public/styles.css`

**Steps:**
1. 实现上传状态机和空状态。
2. 实现核心指标、实时流量、渠道文字、商品文字模块。
3. 实现当天历史时间线与上一条比较。
4. 实现原图预览和 OCR 调试区。
5. 验证移动端和键盘操作。

### Task 8: Docker 与部署

**Files:**
- Create: `Dockerfile`
- Create: `compose.yaml`
- Create: `.env.example`
- Create: `scripts/deploy.ps1`
- Modify: `README.md`

**Steps:**
1. 创建 app + PostgreSQL Compose 配置，数据库不暴露宿主端口。
2. 添加健康检查和持久卷。
3. 在 VPS 创建私有 R2 bucket 或确认可用 bucket。
4. 安全写入 VPS `.env`，构建并启动。
5. 开放测试端口 `27890`，执行真实上传与历史比较验证。

### Task 9: 完整验证

**Steps:**
1. 运行 `npm test`。
2. 运行 `npm audit --omit=dev`。
3. 运行 Docker Compose 配置校验。
4. 调用 VPS `/health`。
5. 连续上传两张测试截图，验证时间线、IP、R2 object key 和增长率。
6. 检查 Git diff，提交并推送分支。

