# 截图、OCR 与采集执行器

更新日期：2026-07-06

## 1. 模块职责

本模块是数据输入能力集合，包含截图上传、R2 存储、OCR、截图池、自动上传和千川素材执行器。它提供数据入口，不承担经营口径。

只负责：

- 接收直播/千川截图。
- 加密保存原图到 Cloudflare R2。
- 调用腾讯云 OCR。
- 保存 OCR 原始结果和结构化结果。
- 维护截图池和当前采用截图。
- 自动上传时按上下文挂载数据单。
- 千川素材执行器上传页面采集结果。

不负责：

- 决定最终指标公式。
- 用 OCR 派生字段覆盖业务公式。
- 替代直播/千川数据单确认。
- 管理插件之外的千川账号登录状态。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 / 浏览器执行器 |
| 页面入口 | `/live-data`、`/qianchuan-data`、`/qianchuan-materials` |
| API 前缀 | `/api/snapshots`、数据单上传 API、素材上传 API |
| Primary action | 把截图或页面采集结果安全挂到正确数据单 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 图片 | 手动上传、粘贴、读取本地截图夹、自动上传 | PNG/JPEG |
| OCR | 腾讯云 `GeneralAccurateOCR` | 识别文本与坐标 |
| 原图 | Cloudflare R2 | AES-256-GCM 加密存储 |
| 自动上传上下文 | payload | 日期、直播间、账号、时段或数据单 ID |
| 素材 payload | 浏览器执行器 | 表格行、tab、采集时间、rawPayload |

## 4. 核心规则

### 截图

- 只接受 PNG/JPEG。
- 上传接口有大小限制和频率限制。
- 原图不公开静态访问，必须通过应用解密接口查看。
- 当前截图可以切换，历史截图保留用于审计。
- 重新 OCR 指定截图会更新当前数据单识别结果。

### 自动上传

- 如果 payload 提供数据单 ID，优先精确挂载。
- 否则按日期、直播间、账号和排班时间窗口匹配。
- 缺少直播间或账号时，不靠时间猜测。
- 超出排班结束时间误差时跳过 OCR，避免误挂。

### 素材执行器

- 执行器在页面定时采集，不再使用旧任务系统作为主流程。
- 上传时必须包含足够业务上下文和采集时间。
- 不上传 Cookie 或账号密码。
- 旧插件 payload 要拒绝或显式兼容，不能静默入库。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 通用截图 route | `src/routes/snapshots.js` | 全局截图 API |
| 数据单 route | `src/routes/live-data-sheets.js`、`src/routes/qianchuan-data-sheets.js` | 数据单截图上传和 OCR |
| 素材 route | `src/routes/qianchuan-materials.js` | 执行器上传 |
| OCR | `src/ocr/*`、`src/domain/extract-snapshot.js` | OCR 调用和结构化 |
| R2 | `src/storage/*` | 图片加密存储和读取 |
| snapshot service | `src/services/snapshot-service.js` | 全局快照上传和查询 |
| auto upload | `src/services/sheet-auto-upload-service.js` | 自动匹配数据单 |
| material capture | `src/services/capture-lab-service.js`、`src/services/qianchuan-material-service.js` | 采集运行和素材入库 |
| plugin | `extensions/qianchuan-material-capture/` | 浏览器侧页面采集 |

## 6. API

全局截图：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/snapshots?date=YYYY-MM-DD` | 查询某天全局截图 |
| POST | `/api/snapshots` | 上传全局截图 |
| GET | `/api/snapshots/:id` | 获取截图详情 |
| GET | `/api/snapshots/:id/image-url` | 获取应用内原图地址 |
| GET | `/api/snapshots/:id/image` | 解密返回原图 |

数据单截图：

- `/api/live-data-sheets/:id/upload`
- `/api/qianchuan-data-sheets/:id/upload`
- `/api/live-data-sheets/auto-upload`
- `/api/qianchuan-data-sheets/auto-upload`
- `/api/*-data-sheets/:id/snapshots`
- `/api/*-data-sheets/:id/current-snapshot`
- `/api/*-data-sheets/:id/snapshots/:snapshotId/ocr`

素材执行器：

- `/api/qianchuan-materials/tasks/:token/upload`
- `/api/qianchuan-materials/import`
- `/api/qianchuan-materials/assets`

## 7. 前端展示

- 上传区支持选择文件、粘贴截图、读取截图夹。
- 读取截图夹必须是文件夹选择，不是文件选择。
- 截图池要展示当前采用截图和历史截图。
- OCR 完成后显示可核对指标。
- 上传失败要告诉用户原因：格式、大小、匹配失败、OCR 失败或配置缺失。

## 8. 测试

修改截图/OCR/采集后优先运行：

```powershell
node --test test\snapshot-service.test.js test\snapshots-route.test.js test\r2.test.js
node --test test\extract-snapshot.test.js test\ocr-normalization.test.js
node --test test\capture-service.test.js test\capture-lab.test.js test\capture-repository.test.js
node --test test\frontend-contract.test.js
```

涉及素材执行器时加跑：

```powershell
node --test test\qianchuan-materials.test.js test\qianchuan-materials-frontend-contract.test.js
```

## 9. 新功能添加指南

新增截图来源：

1. 先明确它要挂直播数据单、千川数据单还是全局快照。
2. 自动匹配必须有足够上下文，不能靠时间猜。
3. 原图仍走 R2 加密存储。
4. OCR 后进入对应数据单生命周期。

新增插件 payload：

1. 先更新 import 规则和 payload 版本判断。
2. 再更新 service 入库。
3. 最后更新前端契约和执行器文档。

## 10. 已知风险

- 截图和数据单挂错会污染后续所有汇总。
- OCR 可识别到派生字段，但最终口径必须由 domain 重算。
- 插件改动不要混入普通业务部署，除非明确要发布插件。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

本模块没有独立页面，UI 能力嵌入在 `live-data`、`qianchuan-data` 等页面中：

- `UploadZone`：文件选择、拖拽、粘贴截图上传。
- `LocalScreenshotLibrary`：读取本地截图夹批量匹配。
- `SnapshotSelector`：截图池选择、切换当前采用截图、重新 OCR。
- `ImageDialog`：查看加密原图。

### 优点

- 上传区状态指示清晰：等待上传 / 正在识别 / 已有关联截图 / 上次识别失败。
- 支持多种上传方式：文件选择、拖拽、剪贴板粘贴、本地截图夹，覆盖运营常见工作流。
- 截图池标签信息完整：时间、直播间、账号、截图类型、OCR 状态。
- 重新 OCR 和切换截图都有明确反馈。
- 错误提示具体：格式不支持、剪贴板无图片、OCR 失败等。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 上传进度 | `UploadZone` 只有 busy 状态，无进度条 | 大文件上传时增加进度反馈 |
| 截图池空状态 | 无历史截图时显示空下拉 | 提示「暂无历史截图，上传后自动加入」 |
| 本地截图夹匹配失败 | 依赖自动匹配上下文 | 匹配失败时明确告诉用户原因：缺少直播间/账号/时间不匹配 |
| 素材执行器状态 | 执行器是否在线缺乏全局入口 | 可在 `/qianchuan-materials` 顶部增加执行器心跳提示 |
| 移动端拖拽 | 拖拽上传在触屏设备上不可用 | 移动端隐藏拖拽提示，强调文件选择 |

### 结论

`capture-and-snapshots` 作为底层输入模块，前端交互覆盖全面，主要缺口在上传进度和匹配失败反馈。
