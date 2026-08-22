# API 端口与 Agent 接入说明

> 更新时间：2026-08-11
> 项目路径：`E:\Seafile\Jarvis\projects\table-extraction-tool\.worktrees\wave-d-identity-workbench`

本文档说明外部 agent、脚本或其他客户端如何通过 HTTP API 获取本项目后端数据。这里的“接入”指作为 API client 调用后端服务，不是维护代码。

## 1. Base URL

| 场景 | Base URL | 用途 | 备注 |
|---|---|---|---|
| 本地开发服务 | `http://127.0.0.1:27890` | 本机运行 Node/Express 应用 | 默认 `PORT=27890`，见 `src/config.js` |
| VPS 生产服务 | `http://159.75.92.235:27890` | 线上数据 API 和页面 | 正式数据来源 |
| VPS 预览服务 | `http://127.0.0.1:27891` | VPS 本机预览 | 只在 VPS 内部监听 |
| 本机 SSH 隧道预览 | `http://127.0.0.1:27910` | 本机访问 VPS 预览 | 本机端口转发到 VPS `127.0.0.1:27891` |

端口原则：

- 生产应用固定使用 `27890`。
- 预览服务使用 `27891`，本机通过 SSH 隧道映射到 `27910`。
- 外部 agent 只需要配置一个 `BASE_URL`，不要在代码里写死环境。
- 避免占用常见端口 `3000`、`5000`、`5173`、`8080`。

## 2. 接口总览

| 模块 | 路径前缀 | 主要能力 |
|---|---|---|
| 健康检查 | `/health` | 服务存活与依赖状态 |
| 直播数据单 | `/api/live-data-sheets` | 查询、上传截图、确认、标记未开播、调整实际信息、接播设置 |
| 千川数据单 | `/api/qianchuan-data-sheets` | 查询、上传、结构化导入、确认、重置、接播设置 |
| 排班 | `/api/schedules` | 直播间、主播字典、排班 CRUD、导入、复制 |
| 历史快照 | `/api/snapshots` | 查询、上传、获取原图 |
| 数据对比 | `/api/live-comparison` | 生成解读、分享日报 |
| 千川素材 | `/api/qianchuan-materials` | 生成插件抓取任务、导入素材数据、查询素材明细 |
| 千川计划 | `/api/qianchuan-plans` | 计划登记 CRUD |
| 采集执行器 | `/api/capture`、`/api/capture-lab` | 执行器登记、任务领取、结果上传和采集实验运行 |
| 直播监控 | `/api/live-monitor` | 按直播间和账号读取采集监控状态 |
| 浏览器会话 | `/api/browser-sessions` | 电脑授权、浏览器实例与数据来源连接管理 |
| 快捷回复 | `/api/quick-replies` | 快捷回复与未匹配评论记录 |
| 协作事件 | `/api/events` | SSE 变更通知；非审计查询接口 |

## 3. 健康检查

```http
GET /health
```

PowerShell：

```powershell
$baseUrl = "http://127.0.0.1:27890"
Invoke-RestMethod "$baseUrl/health"
```

期望返回：

```json
{
  "status": "ok",
  "dependencies": {
    "database": "ok",
    "r2": "ok"
  }
}
```

## 4. 返回格式

业务 API 成功响应通常是：

```json
{ "data": {} }
```

失败响应通常是：

```json
{ "error": "错误说明" }
```

客户端接入建议：

- 先检查 HTTP status code。
- 再读取 `data` 或 `error`。
- 日期统一使用 `YYYY-MM-DD`，业务日期按上海时区理解。

## 5. Agent 最常用读取接口

### 5.1 获取某天直播数据单

日报、图表、主播对比主要从这个接口取数：

```http
GET /api/live-data-sheets?date=YYYY-MM-DD
```

PowerShell：

```powershell
$baseUrl = "http://127.0.0.1:27890"
$date = "2026-06-24"
$day = Invoke-RestMethod "$baseUrl/api/live-data-sheets?date=$date"
$day.data.sheets
```

curl：

```bash
curl "http://127.0.0.1:27890/api/live-data-sheets?date=2026-06-24"
```

用途：

- 获取当天排班生成的数据单。
- 获取每个场次的主播、直播间、时间、状态和指标。
- `/live-comparison` 页面当前也是复用这个接口拉取日报数据。

注意：

- 当前没有实现 `GET /api/live-comparison/query`。
- 如果要做日报分析，优先拉 `GET /api/live-data-sheets?date=...`，再在客户端侧聚合。

### 5.2 获取单条直播数据单

```http
GET /api/live-data-sheets/:id
```

示例：

```powershell
$baseUrl = "http://127.0.0.1:27890"
Invoke-RestMethod "$baseUrl/api/live-data-sheets/8"
```

用途：

- 查看单个场次的 OCR、人工修正、接播扣减、最终指标。

### 5.3 数据对比解读

```http
POST /api/live-comparison/interpret
Content-Type: application/json
```

请求体：

```json
{
  "template": "daily",
  "params": { "date": "2026-06-24", "roomName": "一号直播间" },
  "audience": "operator",
  "options": { "includeRawSheets": false }
}
```

`template` 可选值：`daily`、`hostRace`、`accountRace`、`weekOverWeek`。
`audience` 可选值：`operator`、`manager`、`boss`。

用途：

- 按角色生成日报/主播对比/账号对比/周环比解读。
- 返回结构化的事实分组、指标口径和原始数据单（可选）。

### 5.4 查询排班

```http
GET /api/schedules?date=YYYY-MM-DD
GET /api/schedules/week?start=YYYY-MM-DD&room=直播间名称
GET /api/schedules/rooms
GET /api/schedules/streamers
```

PowerShell：

```powershell
$baseUrl = "http://127.0.0.1:27890"
Invoke-RestMethod "$baseUrl/api/schedules?date=2026-06-24"
Invoke-RestMethod "$baseUrl/api/schedules/streamers"
```

用途：

- 获取当天排班。
- 获取周排班。
- 获取主播字典。
- 获取直播间槽位。

### 5.5 查询历史截图 / OCR 快照

```http
GET /api/snapshots?date=YYYY-MM-DD
GET /api/snapshots/:id
GET /api/snapshots/:id/image-url
GET /api/snapshots/:id/image
```

PowerShell：

```powershell
$baseUrl = "http://127.0.0.1:27890"
Invoke-RestMethod "$baseUrl/api/snapshots?date=2026-06-24"
Invoke-RestMethod "$baseUrl/api/snapshots/1"
```

用途：

- 查看全局截图历史。
- 查看 OCR 原文和指标解析结果。
- 获取原始截图。

### 5.6 查询千川素材数据

```http
GET /api/qianchuan-materials?qianchuanDataSheetId=ID
```

用途：

- 查询某个千川数据单下已经导入或插件上传的素材批次。
- 查看素材明细，包括素材 ID、标题、展现、点击、成交金额、消耗、支付 ROI 等字段。

素材数据与千川数据单绑定；外部 agent 不应脱离数据单单独上传素材。

## 6. 写入接口

外部 agent 默认应先只读接入。确实需要写入时，必须明确调用目的。

### 6.1 OCR 人工补录直播数据

```http
POST /api/live-data-sheets/:id/ocr-inputs
Content-Type: multipart/form-data
field: image
```

限制：

- 图片类型：`image/png`、`image/jpeg`。
- 字段名必须是 `image`。
- 大小由 `MAX_UPLOAD_MB` 控制，默认 8 MB。
- 上传限流由 `UPLOAD_RATE_LIMIT` 控制，默认每小时 30 次。
- OCR 结果作为待采用候选保留，不会自动覆盖当前数据；正常数据来源是浏览器插件自动提交。
- 必须随 multipart body 提交当前数据单的 `expectedRevision`；陈旧 revision 返回 `409 SHEET_REVISION_CONFLICT`。

### 6.2 保存人工确认数据

```http
POST /api/live-data-sheets/:id/confirm
Content-Type: application/json
```

示例：

```powershell
$baseUrl = "http://127.0.0.1:27890"
$body = @{
  manualOverrides = @{
    liveRevenue = 1200
    netRevenue = 900
  }
} | ConvertTo-Json -Depth 10

Invoke-RestMethod "$baseUrl/api/live-data-sheets/8/confirm" `
  -Method Post `
  -ContentType "application/json" `
  -Body $body
```

说明：

- `netRevenue`（净成交金额）必填。
- 确认后会自动重算下游接播数据单。

### 6.3 标记未开播

```http
POST /api/live-data-sheets/:id/not-started
Content-Type: application/json
```

请求体：

```json
{
  "reason": "主播请假",
  "notes": "已通知运营"
}
```

说明：

- `reason` 必填。
- 标记后会自动重算下游接播数据单。

### 6.4 调整数据单实际信息

```http
PATCH /api/live-data-sheets/:id/context
Content-Type: application/json
```

请求体：

```json
{
  "roomName": "一号直播间",
  "hostName": "主播A",
  "accountName": "大号",
  "operatorName": "运营B",
  "productName": "产品C",
  "startMinute": 600,
  "endMinute": 720,
  "notes": ""
}
```

说明：

- 用于修正直播间、主播、账号、运营、产品、时段等基础信息。
- 修改后会自动重算下游接播数据单。

### 6.5 修改接播设置

```http
PATCH /api/live-data-sheets/:id/continuation
Content-Type: application/json
```

请求体：

```json
{
  "mode": "manual_yes",
  "predecessorSheetId": 7
}
```

`mode` 可选值：

- `auto`：自动寻找前序接播数据单。
- `manual_yes`：手动指定前序数据单，必须传 `predecessorSheetId`。
- `manual_no`：不接播。

### 6.6 上传独立历史截图

```http
POST /api/snapshots
Content-Type: multipart/form-data
field: image
```

用途：

- 不关联具体数据单，直接上传一张截图生成 OCR 快照。
- 与 `POST /api/live-data-sheets/:id/ocr-inputs` 不同，后者会把快照绑定到数据单并生成待采用 OCR 候选。

限制与 6.1 相同。

### 6.7 排班管理接口

外部 agent 默认只读；写入排班需明确目的。

#### 直播间槽位

```http
GET /api/schedules/rooms
PUT /api/schedules/rooms/:slot
```

`PUT` 请求体：

```json
{ "name": "水泵直播间" }
```

#### 主播字典

```http
GET /api/schedules/streamers
POST /api/schedules/streamers
PUT /api/schedules/streamers/:id
DELETE /api/schedules/streamers/:id
```

`POST/PUT` 请求体：

```json
{
  "name": "妮妮",
  "isActive": true
}
```

#### 排班条目 CRUD

```http
GET /api/schedules?date=YYYY-MM-DD
POST /api/schedules
PUT /api/schedules/:id
DELETE /api/schedules/:id
```

`POST/PUT` 请求体：

```json
{
  "scheduleDate": "2026-06-24",
  "roomName": "水泵直播间",
  "hostNames": ["妮妮"],
  "accountName": "小号",
  "operatorName": "运营A",
  "startMinute": 600,
  "endMinute": 720,
  "notes": ""
}
```

#### 排班导入与复制

```http
POST /api/schedules/preview-text
POST /api/schedules/preview-file
POST /api/schedules/import
POST /api/schedules/copy-day
POST /api/schedules/copy-week
```

- `preview-text`：粘贴文本预览可导入排班。
- `preview-file`：上传 Excel 预览可导入排班，字段名 `file`。
- `import`：确认导入预览结果。
- `copy-day`：复制整日前一天排班到目标日期。
- `copy-week`：复制上一周到目标周。

### 6.8 千川素材抓取与导入

#### 生成浏览器插件抓取任务

```http
POST /api/qianchuan-materials/tasks
Content-Type: application/json
```

请求体：

```json
{
  "qianchuanDataSheetId": 8,
  "tabs": ["live_room", "video"]
}
```

返回里包含短期 `token` 和 `uploadPath`。token 只用于插件上传，不代表千川登录态。

#### 手动导入 JSON / CSV

```http
POST /api/qianchuan-materials/import
Content-Type: application/json
```

JSON 导入：

```json
{
  "qianchuanDataSheetId": 8,
  "tabType": "video",
  "records": [
    {
      "标题": "素材标题",
      "素材ID": "7644889236895678498",
      "展现": "3,641",
      "点击": "145",
      "成交金额": "1,076.00",
      "消耗": "138.16",
      "支付ROI": "7.79"
    }
  ]
}
```

CSV 导入：

```json
{
  "qianchuanDataSheetId": 8,
  "tabType": "video",
  "source": "manual_csv",
  "csvText": "标题,素材ID,展现,点击,成交金额,消耗\n素材标题|7644889236895678498|3,641|145|1,076.00|138.16"
}
```

#### 插件上传抓取结果

```http
POST /api/qianchuan-materials/tasks/:token/upload
Content-Type: application/json
```

请求体与手动导入类似。插件不需要也不应上传 Cookie。

### 6.9 生成 / 分享日报图

```http
POST /api/live-comparison/share
Content-Type: application/json
```

请求体结构：

```json
{
  "template": "daily",
  "params": {
    "date": "2026-06-24",
    "room": "一号直播间",
    "account": "all"
  },
  "target": {
    "type": "feishu",
    "chatId": "oc_xxx"
  }
}
```

注意：

- `template` 必填。
- `params` 必填，且必须是对象。
- `target` 可选；是否发送飞书取决于后端服务配置和请求参数。

## 7. 本机访问 VPS 预览

如果本机不能直接访问 VPS 内部端口，用 SSH 隧道：

```powershell
ssh -N `
  -o ExitOnForwardFailure=yes `
  -o ServerAliveInterval=30 `
  -o ServerAliveCountMax=3 `
  -i "$HOME\.ssh\openclaw.pem" `
  -L 27910:127.0.0.1:27891 `
  ubuntu@159.75.92.235
```

打开或调用：

```text
http://127.0.0.1:27910/live-comparison
http://127.0.0.1:27910/health
http://127.0.0.1:27910/api/live-data-sheets?date=2026-06-24
```

检查隧道：

```powershell
Invoke-RestMethod http://127.0.0.1:27910/health
```

## 8. Agent 接入最小配置

给外部 agent 这段即可：

```text
你是本项目的 API client，通过 HTTP API 获取后端数据。

BASE_URL=http://127.0.0.1:27890
健康检查：GET /health
日报数据：GET /api/live-data-sheets?date=YYYY-MM-DD
单条数据单：GET /api/live-data-sheets/:id
排班数据：GET /api/schedules?date=YYYY-MM-DD
周排班：GET /api/schedules/week?start=YYYY-MM-DD&room=直播间名称
主播列表：GET /api/schedules/streamers
直播间槽位：GET /api/schedules/rooms
历史快照：GET /api/snapshots?date=YYYY-MM-DD
数据对比：POST /api/live-comparison/interpret
日报分享：POST /api/live-comparison/share
千川素材：GET /api/qianchuan-materials?qianchuanDataSheetId=ID
千川计划：GET /api/qianchuan-plans
协作变更订阅：GET /api/events（SSE；非读取审计历史）

所有成功响应优先读取 JSON 的 data 字段。
日期格式使用 YYYY-MM-DD。
默认只读；写入接口必须先确认操作目的。
```

如果 agent 从本机访问 VPS 预览，把 `BASE_URL` 改为：

```text
BASE_URL=http://127.0.0.1:27910
```

如果 agent 直接访问生产，把 `BASE_URL` 改为：

```text
BASE_URL=http://159.75.92.235:27890
```

## 9. 正式部署与安全边界

正式部署按 `docs/deployment.md`，不要用预览流程替代生产发布。

禁止：

- 删除 `/opt/table-extraction-shared`。
- 删除数据库 volume。
- 执行 `docker compose down -v`。
- 把 `.env`、Token、Secret 打包、提交或粘贴给外部 agent。
