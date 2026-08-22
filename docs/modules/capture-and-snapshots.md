# 截图、OCR 与采集执行器

更新日期：2026-08-14

## 1. 模块职责

本模块是输入证据与采集能力集合，包含截图上传、R2 存储、OCR、插件输入证据以及两类页面采集运行记录。它不承担经营口径，也不将“采集成功”视为业务数据单已确认。

只负责：

- 接收直播/千川截图。
- 加密保存原图到 Cloudflare R2。
- 调用腾讯云 OCR。
- 保存 OCR 原始结果和结构化结果。
- 为 OCR 人工补录保存证据、OCR 原文与字段补丁预览。
- 为插件自动输入保存原始 payload 和证据引用，由数据单领域决定候选、采用和确认。
- 人工核算不依赖本模块的截图证据；数据单领域需将其作为带核算原因的版本化候选保存，而非直接覆盖指标。
- 维护注册执行器的心跳、领取、上传与失败回报。
- 记录 Capture Lab 运行摘要、tab 结果、错误和原始 payload，供采集质量排查。

不负责：

- 决定最终指标公式。
- 用 OCR 派生字段覆盖业务公式。
- 替代直播/千川数据单确认。
- 管理插件之外的千川账号登录状态。
- 把 Capture Lab 运行记录当作数据单截图、素材批次或经营指标的唯一事实来源。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 / 浏览器执行器 |
| 页面入口 | `/live-data`、`/qianchuan-data`、`/qianchuan-materials`、`/capture-executors`、`/capture-lab` |
| API 前缀 | `/api/snapshots`、数据单输入 API、`/api/capture`、`/api/capture-lab`、素材上传 API |
| Primary action | 保存可追溯证据，并把输入安全提交给正确的领域数据单 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| OCR 证据图片 | 运营在数据单详情上传 | PNG/JPEG；只用于两阶段 OCR 补录/修正 |
| OCR | 腾讯云 `GeneralAccurateOCR` | 识别文本与坐标 |
| 原图 | Cloudflare R2 | AES-256-GCM 加密存储 |
| 插件自动输入上下文 | 领域 token + 稳定目标 | 以数据单 ID、token 和 revision 精确校验，不按时间猜配 |
| 人工核算输入 | 数据单领域 | 截图缺失时填写基础字段和核算原因，创建无图片证据的 `manual_calculated` 候选 |
| 素材 payload | 浏览器执行器 | 表格行、tab、采集时间、rawPayload |

## 4. 核心规则

### 截图

- 只接受 PNG/JPEG。
- 上传接口有大小限制和频率限制。
- 原图不公开静态访问，必须通过应用解密接口查看。
- 原图和 OCR 结果是输入证据；数据单不会把它作为“当前截图”直接写入主指标。
- OCR 结果必须先返回原文与字段补丁预览，再由运营提交为候选；采用由数据单领域显式完成。
- 截图也缺失时，不伪造 OCR 证据；运营改走人工核算候选，并保留核算原因、操作者和字段补丁。

### 插件自动输入

- 插件先获取绑定数据单、输入 schema 和 revision 的短期 token，再提交输入。
- token 或稳定身份不能验证时，原始输入保留为待归属候选；不覆盖任何指标。
- 人工归属只能按稳定 ID 选择同域可写数据单，名称与时间只可辅助检索。

### 采集作业协议

- **注册执行器**：`/api/capture` 管理执行器注册、心跳、领取、上传和失败回报；素材作业可经该路径被分派给 `qianchuan_material` 执行器。
- **短期 token**：`/api/qianchuan-materials/tasks` 创建独立的短期 token，并由 `/api/qianchuan-materials/tasks/:token/upload` 上传；它与注册执行器协议并存，不能互相替代。
- **Capture Lab**：`/api/capture-lab/runs` 记录一次采集运行的 URL、tab 摘要、状态、耗时、错误与 raw payload；它用于观测和回放线索，不落入数据单生命周期。
- 插件上传的业务上下文、采集时间和 payload 版本必须由各自业务入口校验；跨协议的完整兼容矩阵为 `unknown`，留待 W4/W5 复验。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 通用截图 route | `src/routes/snapshots.js` | 全局截图 API |
| 数据单 route | `src/routes/live-data-sheets.js`、`src/routes/qianchuan-data-sheets.js` | 插件输入凭据、版本化候选与 OCR 辅助 |
| 注册执行器 route/service | `src/routes/capture.js`、`src/services/capture-service.js` | 执行器身份、心跳、作业领取、上传和失败回报 |
| Capture Lab route/service | `src/routes/capture-lab.js`、`src/services/capture-lab-service.js` | 运行记录列表、写入与详情查询 |
| 素材 route | `src/routes/qianchuan-materials.js` | 执行器上传 |
| OCR | `src/ocr/*`、`src/domain/extract-snapshot.js` | OCR 调用和结构化 |
| R2 | `src/storage/*` | 图片加密存储和读取 |
| snapshot service | `src/services/snapshot-service.js` | 全局快照上传和查询 |
| sheet input | `src/services/sheet-input-versioning.js`、`src/services/sheet-input-adoption-service.js` | 插件输入账本、人工 OCR/人工核算候选与显式采用 |
| material capture | `src/services/capture-lab-service.js`、`src/services/qianchuan-material-service.js` | 采集运行和素材入库 |
| plugin | `extensions/qianchuan-material-capture/` | 浏览器侧页面采集 |

`POST /api/capture-lab/runs` 可以接收一张 PNG/JPEG multipart 文件，但当前 `capture-lab-service` 只序列化并保存运行 payload，未建立该文件与 R2 或快照表的持久化关联；因此不能把该可选文件表述为已确认的截图资产。

## 6. API

全局截图：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/snapshots?date=YYYY-MM-DD` | 查询某天全局截图 |
| POST | `/api/snapshots` | 上传全局截图 |
| GET | `/api/snapshots/:id` | 获取截图详情 |
| GET | `/api/snapshots/:id/image-url` | 获取应用内原图地址 |
| GET | `/api/snapshots/:id/image` | 解密返回原图 |

数据单输入：

- `/api/*-data-sheets/input-submissions`
- `/api/*-data-sheets/:id/ocr-previews`
- `/api/*-data-sheets/:id/ocr-inputs`
- `/api/*-data-sheets/:id/manual-inputs`
- `/api/*-data-sheets/:id/review`
- `/api/*-data-sheets/:id/input-evidence`

素材执行器：

- `/api/qianchuan-materials/tasks/:token/upload`
- `/api/qianchuan-materials/import`
- `/api/qianchuan-materials/assets`

注册执行器：

- `GET` / `POST` `/api/capture/executors`
- `POST /api/capture/executors/:id/heartbeat`
- `POST /api/capture/executors/:id/claim`
- `GET /api/capture/tasks`
- `POST /api/capture/tasks/material`
- `POST /api/capture/tasks/:id/upload`
- `POST /api/capture/tasks/:id/fail`

Capture Lab：

- `GET` / `POST` `/api/capture-lab/runs`
- `GET /api/capture-lab/runs/:id`

## 7. 前端展示

- 数据单详情只在插件异常、缺失或人工核对时显示 OCR 补录入口；截图缺失时显示人工核算补录入口。
- 第一步显示证据、OCR 原文和可编辑字段补丁；第二步提交候选，不能在同一步覆盖指标。
- 人工核算至少填写一个基础字段和核算原因，创建 `manual_calculated` 候选；同样不能直接覆盖指标。
- 候选、忽略原因和证据时间线由数据单详情展示；全局截图接口只提供受控证据读取。
- 上传失败需区分格式/大小、OCR 失败、证据不可读和输入归属失败；不得用成功截图伪装数据单已确认。

## 8. 测试

修改截图/OCR/采集后优先运行：

```powershell
node --test test\snapshot-service.test.js test\snapshots-route.test.js test\r2.test.js
node --test test\extract-snapshot.test.js test\ocr-normalization.test.js
node --test test\capture-service.test.js test\capture-lab.test.js test\capture-repository.test.js test\capture-lab-page-adapter.test.js
node --test test\frontend-contract.test.js
```

涉及素材执行器时加跑：

```powershell
node --test test\qianchuan-materials.test.js test\qianchuan-materials-frontend-contract.test.js
```

## 9. 新功能添加指南

新增截图来源：

1. 先明确它是全局证据、插件自动输入、OCR 人工兜底，还是截图缺失时的人工核算；不能只按“截图”决定路径。
2. 插件输入必须带领域 token 和稳定目标；人工 OCR 和人工核算都只能通过候选流进入数据单。
3. 原图仍走 R2 加密存储。
4. OCR 预览后进入对应数据单候选生命周期，不直接写业务指标。

新增插件 payload：

1. 先明确走数据单截图、`/api/capture` 注册执行器、短期 token 还是 Capture Lab；不要只按“采集”名称猜测。
2. 再更新对应入口的 import 规则和 payload 版本判断。
3. 最后更新 service 入库、前端契约和执行器文档。

## 10. 已知风险

- 截图和数据单挂错会污染后续所有汇总。
- OCR 可识别到派生字段，但最终口径必须由 domain 重算。
- Capture Lab 的可选图片目前没有已确认的服务端资产关联，不能用其证明截图已被安全保存。
- 插件 payload 是否会携带、过滤或拒绝 Cookie / 账号密码缺少跨入口契约证据，结论为 `unknown`；插件改动不要混入普通业务部署，除非明确要发布插件。

## 11. Review 决议

- 复用：R2 加密存储、OCR 原文、受控原图读取和采集运行证据。
- 替换：截图池选中即写、一步 OCR 直写和按时间自动挂载，替换为插件精确输入、OCR 预览→候选→采用，以及截图缺失时人工核算→候选→采用。
- 删除：将上传成功解释为数据单确认的页面语义，以及旧截图交互的兼容主路径。

保留既有截图资产和证据不代表保留旧写入设计。
