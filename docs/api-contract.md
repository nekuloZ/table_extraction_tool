# API 契约

更新日期：2026-08-04

本文档汇总当前后端 API。新增或修改接口时，必须同步更新本文件和对应模块文档。

## 1. 通用约定

基础地址：

```text
本地开发：http://127.0.0.1:27890
生产服务：http://159.75.92.235:27890
```

响应：

- 成功：`{ "data": ... }`
- 失败：`{ "error": "可读错误" }`

日期：

- 使用 `YYYY-MM-DD`。
- 业务日期固定按 `Asia/Shanghai`。
- 跨日班次归属开始日期。

上传：

- 图片只支持 PNG/JPEG。
- 上传接口有文件大小和频率限制。
- 原图通过应用接口解密查看，不走静态文件。

## 2. 健康检查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 服务和依赖健康状态 |

## 3. 全局截图

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/snapshots?date=YYYY-MM-DD` | 查询某天截图 |
| POST | `/api/snapshots` | 上传全局截图，字段名 `image` |
| GET | `/api/snapshots/:id` | 获取截图详情和 OCR 数据 |
| GET | `/api/snapshots/:id/image-url` | 获取应用内原图地址 |
| GET | `/api/snapshots/:id/image` | 解密返回原图 |

## 4. 直播数据单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/live-data-sheets?date=YYYY-MM-DD` | 生成并列出当天直播数据单 |
| GET | `/api/live-data-sheets/export?month=YYYY-MM` | 导出实际直播数据单；数据单时间为实际时间 |
| GET | `/api/live-data-sheets/:id` | 获取单张直播数据单 |
| GET | `/api/live-data-sheets/:id/snapshots` | 获取截图池 |
| PATCH | `/api/live-data-sheets/:id/current-snapshot` | 切换当前采用截图 |
| POST | `/api/live-data-sheets/:id/snapshots/:snapshotId/ocr` | 重新 OCR 指定截图 |
| POST | `/api/live-data-sheets/auto-upload` | 自动上传并挂载直播数据单 |
| POST | `/api/live-data-sheets/:id/upload` | 上传当前场次截图 |
| POST | `/api/live-data-sheets/:id/import` | 手工导入直播指标 |
| POST | `/api/live-data-sheets/:id/confirm` | 保存修正并确认 |
| POST | `/api/live-data-sheets/:id/not-started` | 标记未开播 |
| POST | `/api/live-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/live-data-sheets/:id/context` | 调整实际信息 |
| POST | `/api/live-data-sheets/:id/actual-segments` | 在已记录实际结束时间后新增续播数据单，body：`startMinute`、`endMinute` |
| PATCH | `/api/live-data-sheets/:id/continuation` | 覆盖接播判断 |

同一 `scheduleEntryId` 可关联多张直播数据单，响应中的 `segmentNo` 从 1 开始递增。续播段不能与同一原排班的已有实际时段重叠；创建时锁定来源数据单和同排班范围，但不使用来源数据单的 `revision` 拒绝创建，避免采集刷新造成误拦截；创建和实际时间修改会在同一数据库事务内同步关联的千川数据单。

### 4.1 罗盘结构化导入

`POST /api/live-data-sheets/:id/import` 保留手工导入兼容性。罗盘插件提交时可额外携带：

```json
{
  "captureContext": {
    "installationId": "install_uuid",
    "containerId": "container_uuid",
    "sourceType": "compass",
    "roomName": "水泵直播间",
    "accountName": "大号"
  }
}
```

后端会校验插件安装实例、连接归属和目标数据单的直播间/账号范围；不匹配返回 `409`，不会写入数据单。

### 4.2 浏览器会话代理、电脑授权与采集租约

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/browser-sessions/register` | 幂等登记浏览器安装实例、非敏感容器信息与电脑凭据哈希；旧实例授权会在此并入电脑 |
| GET | `/api/browser-sessions/devices` | 运营侧查看电脑状态，并返回该电脑下的浏览器实例诊断信息 |
| POST | `/api/browser-sessions/devices/:deviceId/authorize` | 运营侧授权待处理电脑；路径保留 `deviceId` 兼容名 |
| POST | `/api/browser-sessions/devices/:deviceId/revoke` | 撤销电脑，全部浏览器实例后续不能续租或提交 |
| POST | `/api/browser-sessions/connections` | 已授权电脑认领 `sourceType + roomName + accountName` 连接；其他容器已认领时返回 `409` |
| POST | `/api/browser-sessions/connections/owned` | 插件携带 `installationId + deviceCredential`，只读取当前已授权电脑拥有的连接 |
| POST | `/api/browser-sessions/connections/lease` | 已授权电脑申请或续租连接，默认两分钟；活跃租约不可被另一电脑静默覆盖 |
| GET | `/api/browser-sessions/connections` | 运营管理端列出全部已登记连接、所属电脑/容器和已确认的运行 URL；插件禁止使用此全局接口 |
| GET | `/api/browser-sessions/connections/identity-audit` | 只读返回连接稳定 ID 回填、唯一性与就绪状态；仅用于迁移 Validate，不包含连接或登录态数据 |
| POST | `/api/browser-sessions/connections/page` | 由当前归属容器更新该连接的运行 URL；地址按来源严格校验 |
| POST | `/api/browser-sessions/connections/migrate` | 当前归属容器显式迁移连接到已登记目标容器 |

接口不接受 Cookie、密码或本机 profile 路径。`deviceCredential` 来自浏览器会话代理的电脑身份文件，服务端仅保存 `credential_hash`，响应不会回显原始凭据。新电脑默认 `pending`，授权一次后该电脑的全部浏览器实例自动继承；带电脑上下文的结构化导入仍会校验有效租约。

当前工作台尚未具备用户登录和 HTTPS 强制策略，因此 P2.2 是运营层面的电脑归属与并发保护，不可视为网络级身份认证；正式多同事分发前必须部署 HTTPS，并将电脑授权入口纳入工作台权限边界。

创建独立会话时，`POST /connections/reserve` 会返回仅供插件、Native Host 和后续 `POST /connections` 传递的 `reservationToken`。认领与取消都必须原子匹配当前有效 token；取消 reservation 会留下不可认领的围栏，重新预留才会生成新的 token，因此旧配对页（包括未携带 token 的旧版流程）不能重新创建绑定记录，也不能取消后来重新预留的连接。该字段和内部 `reservationState` 均不出现在运营列表或普通连接查询中。

### 4.3 同行定时采集

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/competitors/collection/sessions` | 只读返回终端投影的抖店同行采集会话；Web 不创建、重绑或修改会话 |
| POST | `/api/competitors/collection/terminal/sessions/project` | 仅采集终端投影本机独立容器的状态与版本；`created / verifying / busy` 不会改写既有远端登录结论 |
| POST | `/api/competitors/collection/sessions/:id/validation` | 仅终端上报验证结论；只接受 `ready + ready_page` 或 `needs_login + login_page` |
| POST | `/api/competitors/collection/sessions/:id/retire` | 仅由已授权终端在本机独立容器删除成功后调用；必须携带 `expectedContainerId`，旧容器延迟事件返回 `STALE_CONTAINER_EVENT` 且不会影响新绑定 |
| GET / POST / PATCH / DELETE | `/api/competitors/collection/targets` | 管理同行目标；目标仅绑定一个同行采集会话 |
| GET | `/api/competitors/collection/dashboard` | 同一 revision 的当前目标账本：目标、每目标最新任务、会话和当天健康；不返回全量历史 |
| GET | `/api/competitors/collection/targets/:id/runs?cursor=&limit=` | 某一目标的历史任务 cursor 分页；不受全局最近任务条数影响 |
| GET | `/api/competitors/collection/runs?limit=50` | 查询采集任务与审计结果；返回独立的 `status`（采集执行）与 `projectionStatus`（资料库投影），以及活动每日任务的 `executionSlaAt`；不返回手动截止、回传收据或任务领取凭据 |
| GET | `/api/competitors/collection/runs/:id/events?cursor=&limit=` | 运行事件时间线 cursor 分页；事件只追加，payload 已脱敏 |
| GET | `/api/competitors/collection/health?businessDate=YYYY-MM-DD` | 返回当天每个目标的 `succeeded / pending / missing / needs_login / needs_upgrade` 摘要 |
| POST / GET | `/api/competitors/collection/identity-lookups`、`/identity-lookups/:id` | 企业号按罗盘账号名创建/查询候选任务；终端只回传稳定 UID 候选，过期任务收敛为 `expired` 后可重试 |
| POST | `/api/competitors/collection/targets/:id/manual-runs` | 在所绑定同行会话可用时创建一次手动任务 |
| POST | `/api/competitors/collection/runs/:id/retry-projection` | 仅 `status=succeeded` 且 `projectionStatus=failed` 的任务可立即重试资料库投影；跳过态和采集失败不能重试入库 |
| POST | `/api/competitors/collection/runs/claim` | 采集终端以 `installationId + deviceCredential + collectionSessionId + protocolVersion` 原子领取下一任务 |
| POST | `/api/competitors/collection/runs/:id/complete` | 采集终端携带 `claimToken`、`resultSnapshot`、`evidenceSnapshot` 和 `capturedAt` 提交结果 |
| POST | `/api/competitors/collection/runs/:id/fail` | 采集终端携带 `claimToken`、失败状态和可选脱敏 `evidenceSnapshot` 提交；证据最多 `256 KiB`，保留 90 天 |
| POST | `/api/competitors/collection/maintenance/evidence-retention` | 删除已超过 90 天保留期的页面证据，不删除运行审计 |

同行目标输入包含稳定 `canonicalPlatformUid`（兼容字段 `douyinAccountId`）、`name`、`targetKind`、会话已确认的 `platformCategoryPath`、可选 `analysisSegment` 和 `collectionSessionId`；不再接收或返回 `accessAccountId`。`targetKind=creator` 由服务端固定路由到 `buyin`，数值抖音号只按明确身份字段精确匹配，名称仅允许完全相等且唯一时辅助确认；`targetKind=enterprise` 固定路由到 `compass`，先按账号名查询、由用户选择稳定 UID 后才允许执行。采集会话必须是采集电脑终端登记的独立浏览器容器，且容器没有既有页面连接；它不能复用千川、罗盘或直播实时链路。会话重选时如该目标有 `queued / claimed / running / retrying` 任务，接口返回 `409 TARGET_SESSION_CHANGE_BLOCKED`。独立容器删除采用本机持久化 `pendingRetire` 补偿：远端确认后会话变为 `unbound`，未完成任务暂停；Web 只可让用户重新选择另一条终端已确认可用的会话。

`status=succeeded` 只表示终端已把页面结果和最小证据固化；资料库是否已可查询由 `projectionStatus` 单独表示。`projectionStatus=failed` 时，Web 只展示“重试入库”，不能把它误写成重新采集。每天 12:00 负责创建定时任务；每条任务的 `executionSlaAt` 由所属会话的排队顺序和近期执行耗时计算，未在自己的时限内完成的每日任务才会标记 `missed`，不是所有任务在 12:15 统一超时。手动任务使用服务端私有的 5 分钟领取截止；该字段及迟到/终态回传收据不扩展现有 Web API。

## 5. 千川数据单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-data-sheets?date=YYYY-MM-DD` | 生成并列出当天千川数据单 |
| GET | `/api/qianchuan-data-sheets/:id` | 获取单张千川数据单 |
| GET | `/api/qianchuan-data-sheets/:id/snapshots` | 获取截图池 |
| PATCH | `/api/qianchuan-data-sheets/:id/current-snapshot` | 切换当前采用截图 |
| POST | `/api/qianchuan-data-sheets/:id/snapshots/:snapshotId/ocr` | 重新 OCR 指定截图 |
| POST | `/api/qianchuan-data-sheets/auto-upload` | 自动上传并挂载千川数据单 |
| POST | `/api/qianchuan-data-sheets/:id/upload` | 上传当前场次截图 |
| POST | `/api/qianchuan-data-sheets/:id/import` | 手工导入千川指标 |
| POST | `/api/qianchuan-data-sheets/:id/structured-import` | 浏览器大屏导入指定实际数据段的结构化千川指标 |
| POST | `/api/qianchuan-data-sheets/schedule/:scheduleEntryId/structured-import` | 按计划排班导入结构化千川指标的兼容入口；续播采集必须使用数据单 ID 入口 |
| POST | `/api/qianchuan-data-sheets/:id/confirm` | 保存修正并确认 |
| POST | `/api/qianchuan-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/qianchuan-data-sheets/:id/context` | 仅限未关联直播数据单的历史记录；关联记录的实际时间由直播数据单同步 |
| PATCH | `/api/qianchuan-data-sheets/:id/continuation` | 覆盖接播判断 |

## 6. 千川素材

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-materials/assets` | 查询素材资产分析 |
| GET | `/api/qianchuan-materials?qianchuanDataSheetId=ID` | 查询单张千川数据单下素材 |
| GET | `/api/qianchuan-materials/tasks?date=YYYY-MM-DD` | 列出当天采集任务 |
| PUT | `/api/qianchuan-materials/links` | 保存直播间 + 账号链接 |
| POST | `/api/qianchuan-materials/tasks` | 创建短期采集 token |
| POST | `/api/qianchuan-materials/import` | 手工导入素材数据 |
| POST | `/api/qianchuan-materials/tasks/:token/upload` | 执行器上传采集结果 |

常用查询参数：

- `date`
- `startDate`
- `endDate`
- `roomName`
- `accountName`
- `tabType`
- `granularity`

## 7. 排班与主播

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/schedules?date=YYYY-MM-DD` | 获取当天排班 |
| GET | `/api/schedules/week?start=YYYY-MM-DD&room=直播间` | 获取周排班 |
| GET | `/api/schedules/range?start=YYYY-MM-DD&end=YYYY-MM-DD&room=直播间` | 获取指定直播间的范围排班，最长 42 天，供月视图使用 |
| GET | `/api/schedules/rooms` | 获取直播间、账号列表和飞书群配置 |
| PUT | `/api/schedules/rooms/:slot` | 更新直播间名称、`accountNames` 和飞书群配置 |
| GET | `/api/schedules/streamers` | 获取主播列表 |
| POST | `/api/schedules/streamers` | 新增主播 |
| PUT | `/api/schedules/streamers/:id` | 更新主播 |
| DELETE | `/api/schedules/streamers/:id` | 删除主播 |
| GET | `/api/schedules/control-shifts?start=YYYY-MM-DD&end=YYYY-MM-DD` | 按当天所有直播间的最早、最晚排班自动返回早班、晚班和交接点，最长 42 天 |
| GET | `/api/schedules/control-shifts/:date/latest` | 仅预览指定日期当前全部排班重新计算的中控时段，忽略历史快照和人工调整，不写入任何数据 |
| PUT | `/api/schedules/control-shifts/:date` | 保存当天中控人工调整（早/晚班人员、开始、交接、结束）；不修改主播排班或实际数据单 |
| DELETE | `/api/schedules/control-shifts/:date` | 移除当天中控人工调整，恢复中控快照或自动计算 |
| GET | `/api/schedules/export` | 导出 Excel 工作簿：排班总览、排班明细、计划实际对照和中控日班；未调整实际时间时按计划时段统计，显式未开播不计入实际，中控人工调整优先 |
| POST | `/api/schedules/preview-text` | 预览文本排班 |
| POST | `/api/schedules/preview-file` | 预览文件排班 |
| POST | `/api/schedules/import` | 导入排班 |
| POST | `/api/schedules/copy-day` | 复制一天 |
| POST | `/api/schedules/copy-week` | 复制上一周 |
| POST | `/api/schedules/share-day` | 发送当天排班到飞书；卡片同时附带当天中控值班，优先人工日期调整 |
| POST | `/api/schedules/share-day/revoke` | 撤回当前页面刚发送的飞书排班消息；请求体传回 `share-day` 响应中的 `deliveries`，逐条返回撤回结果 |
| POST | `/api/schedules` | 新增排班 |
| PUT | `/api/schedules/:id` | 更新排班 |
| PATCH | `/api/schedules/:id/correction` | 修正已开播排班的计划；须提交当前 `revision` 和 `reason`，不会修改实际数据单、实际导出或飞书快照 |
| GET | `/api/schedules/:id/corrections` | 获取已开播排班的修订审计链 |
| DELETE | `/api/schedules/:id` | 删除排班 |

排班查询会返回 `isLocked`、`lockReason`、`correctionCount` 与 `isCorrected`。到该场次计划开始时间后，服务端会拒绝对既有排班的普通修改和删除；已开播场次只能经修正接口保留审计记录，且不会同步实际数据单。历史日期遗漏的班次仍可通过新增接口或仅含 `creates` 的 operations 补录，创建后按同一锁定规则处理并同步当天数据单；导入、复制及任何会覆盖既有已开播排班的操作仍被拒绝。飞书计划快照不参与锁定。中控班次独立于单条直播排班：服务按当天全部直播间的最早开始与最晚结束生成固定早班、晚班和中点交接，不累计并行直播时长，也不读取实际数据单；中控结果优先级为“人工日期调整 > 已生效中控快照 > 自动计算”。飞书发送在当次生成消息时读取同一优先级，不会回写已经发送的历史消息。发送成功后，页面只在当前会话保留本次返回的 `messageId`，可调用撤回接口逐条撤回；刷新页面、历史发送或未返回 `messageId` 的消息不提供撤回。编辑器的“同步最新排班”只把当前排班重算的开始、交接、结束时间带回未保存表单，保留早/晚班人员，必须由用户再保存才会生效。

## 8. 数据对比

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/live-comparison/share` | 生成或分享日报图 |
| POST | `/api/live-comparison/interpret` | 按模板解释数据 |
| GET | `/api/live-comparison/hosts/:hostName/sessions` | 查询主播历史场次 |

`interpret` 常用模板：

- `daily`
- `qianchuanOperator`
- `hostRace`
- `accountRace`
- `weekOverWeek`

`interpret` 响应的账号范围元数据：

- `metadata.accountNames`：当前日期与请求筛选范围内的数据单账号集合；直播数据单由排班生成，因此包含尚未完成的排班账号。
- `metadata.accountNamesByRoom`：按直播间拆分的账号集合，供整体汇总在切换直播间时生成 0 场账号分组。
- 上述字段只决定账号分组；经营指标和场次数仍只读取 `completed` 数据单的 `final_metrics`。

直播间账号配置规则：

- `schedule_rooms.account_names` 是账号名称的唯一人工配置源，API 使用 `accountNames: string[]`。
- 运营在排班页“直播间设置”中增删和排序账号；排班编辑器、插件连接和采集执行器都读取这份配置，不得硬编码“大号/小号”。
- 账号名称按数组顺序展示，保存时去空白、去重；单个名称最长 30 个字符。
- 删除账号只影响后续新建排班和连接选项，不改写历史排班、数据单或已有连接。编辑历史对象时可临时保留其旧账号值。

## 9. 接口新增规则

新增接口前先判断：

1. 能否复用现有模块 API。
2. 是否需要幂等。
3. 是否会改变数据口径。
4. 是否需要失败隔离。
5. 是否需要前端契约测试。

route 文件只做 HTTP 适配，不写关键业务规则。

## 浏览器会话代理原型（P1）

这不是工作台服务器 API，而是浏览器会话代理的 P1 开发原型，运行在用户本机 `127.0.0.1:17891`。插件仅调用：`GET /health`、`GET/POST /v1/containers`、`DELETE /v1/containers/:id`、`DELETE /v1/containers/:id/cache`、`POST /v1/containers/:id/pair`、`POST /v1/pairings/verify` 和 `POST /v1/containers/:id/open`。缓存清理只接受已关闭的 isolated Profile，只删可再生缓存；所有响应只包含容器 ID、名称、模式和脱敏的清理汇总，不允许返回 `user-data-dir`、Cookie、密码或 token。

本机启动器另支持 POST /v1/containers/register-shared：登记默认共享 Chrome 的公开容器元数据，以便按连接打开。shared 打开不带 --user-data-dir；isolated 仍只使用受控目录。

P2.1 的正式名称为“浏览器会话代理”。`GET /health` 可额外返回代理名称和启动时间，用于插件区分“代理离线 / 版本过旧”与“工作台接口缺失”；这些状态不得混为普通 HTTP 错误。

## 采集终端本机桥接（P0-B）

这不是工作台服务器 API。Electron 采集终端启动 `collector-runtime` 后，仅在本机 `127.0.0.1:17892` 监听。浏览器扩展必须经已登记的 Native Host 转发，不得从网页或远程设备直接访问。

| Native Host 动作 | 本机桥接 | 用途 |
| --- | --- | --- |
| `getCollectorRuntimeStatus` | `GET /v1/status` | 读取脱敏终端、来源与任务状态 |
| `registerCollectorSource` | `POST /v1/sources` | 在已绑定的固定会话中登记本机 `captureContext` |
| `takeCollectorTask` | `POST /v1/tasks/next` | 对完全匹配的来源取得已打开页面的任务 |
| `completeCollectorTask` | `POST /v1/tasks/:id/complete` | 回传结构化 `resultSnapshot` |
| `failCollectorTask` | `POST /v1/tasks/:id/fail` | 回传 `failed` 或 `login_required` |
| `registerCollectionSession` | `POST /v2/collection-sessions` | 以当前独立容器验证抖店登录态后登记同行采集会话 |
| `retireCollectionSession` | `POST /v2/collection-sessions/:id/retire` | 仅在本机容器删除成功后回传 `expectedContainerId`；Native Host 以持久化待办重试 |
| `reconcileCollectionSessions` | `POST /v2/collection-sessions/reconcile` | Native Host 发送实际存在的独立容器 ID；终端退役本地登记但已缺失的容器，会话凭据不回显 |
| `takeNextCollectionTask` | `POST /v2/collection-tasks/next` | 仅领取当前同行采集会话的一个任务，返回本机专用 `claimToken` |
| `completeCollectionTask` | `POST /v2/collection-tasks/:id/complete` | 使用 `claimToken` 回传采集结果和截断后的页面证据 |
| `failCollectionTask` | `POST /v2/collection-tasks/:id/fail` | 使用 `claimToken` 回传失败和可选最小证据；可重试错误由终端在 12:15 前重试 |

`deviceCredential`、`claimToken`、Cookie、密码、token 和浏览器 profile 路径都只能留在本机可信链路，不能进入 DOM payload、Electron renderer 或 Web 页面。`claimToken` 不在任务列表、健康接口或审计记录中回显。runtime 未启动时 Native Host 返回 `collector_runtime_offline`；终端、插件和服务端的协议版本不一致时返回 `SESSION_PROTOCOL_MISMATCH`，旧 Native Host 不支持这些动作时沿用 `browser_session_agent_outdated`。
