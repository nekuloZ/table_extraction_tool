# API 契约

## 2026-09-24：主播全生命周期本地集成（未部署）

本节为当前契约入口；后文旧主播表格不能替代本节。生产切换及正式品映射尚未执行。

- 原 `/api/schedules/streamers` 前缀不变。创建显式提交 `name,stage,startDate,productIds,notes,requestId`；基本资料只更新姓名、备注和品，携带 `expectedRevision`。
- 主播返回统一品字典的 `productIds/products`；房间使用 `productId` 和版本检查。新排班候选、保存及 readiness 使用同一资格，历史实际记录不按当前资格过滤。
- `GET /api/schedules/streamers/:id` 返回档案、合作段、阶段段和历史问题。稳定 ID 定位；旧档案只生成待核实摘要，未知日期不推算。
- `POST /api/schedules/streamers/:id/lifecycle` 处理 `change_stage/end_cooperation/resume_cooperation/correct_history/undo_archive`，原子保存期间、投影与留痕；旧归档/恢复不能旁路命令校验。
- 员工认证与 CSRF 保持；操作者取现有中间件。同请求编号与内容重放原回执，不覆盖后来资料；前端另读当前状态，未知结果不能换号自动重试。
- `GET /api/schedules/streamers/:id/workload` 接收 `startDate,endDate,page,pageSize,pendingOnly,resultToken`。完整汇总先于分页；来源变化返回 `409 STREAMER_WORKLOAD_CHANGED`，重新读取首页，不混用旧页。
- 工作量返回 `summary/items/undatedSources`；原单链接使用 `businessDate`，相交证据含 `conflictSources`。时长来自实际数据单，不从排班或审核状态推算，不计算工资。

精确字段及迁移约束见[实施契约](designs/streamer-lifecycle-implementation-contract.md)，验证与发布边界见[交付核对](implementation-history/2026-09-24-streamer-delivery-audit.md)。

更新日期：2026-08-11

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
| GET | `/api/live-data-sheets?date=YYYY-MM-DD` | 只读列出当天当前直播数据单；历史孤儿另在 `historicalSheets` 与 `historyCount` 返回 |
| GET | `/api/live-data-sheets/export?month=YYYY-MM` | 导出实际直播数据单；数据单时间为实际时间 |
| GET | `/api/live-data-sheets/:id` | 获取单张直播数据单 |
| GET | `/api/live-data-sheets/:id/review` | 获取当前候选、上次确认版本、指标 registry、完成阻断项、证据时间线和重开计划 |
| GET | `/api/live-data-sheets/:id/input-evidence` | 仅读取该单版本化输入及证据摘要 |
| GET | `/api/live-data-sheets/input-submission-targets?date=YYYY-MM-DD` | 服务端签发绑定数据单与 revision 的插件输入凭据 |
| POST | `/api/live-data-sheets/plugin-targets/resolve` | 新版罗盘插件携带 `captureId`、完整原始采集包及已确认 `accountId + capturedAt`；自动任务还携带已计划的 `scheduledTarget(sheetId, revision, scheduleEntryId)`，服务端只在同账号、当前/上一业务日且版本/排班一致时签发短时操作凭据 |
| POST | `/api/live-data-sheets/plugin-targets/manual-candidates` | 仅凭服务端已保存的 `captureId` 重验同账号、当前或上一业务日可用数据单；不接受客户端传来的直播间、账号或时间作为路由依据 |
| POST | `/api/live-data-sheets/plugin-targets/manual-select` | 原采集设备以 `captureId + sheetId + reasonCode` 明确选择一张重验后的数据单，并记录审计信息 |
| POST | `/api/live-data-sheets/plugin-targets/smoke` | 仅在该 `captureId` 已成功写入目标数据单后记录该连接的新版上传验证 |
| POST | `/api/live-data-sheets/input-submissions` | 插件提交正常自动输入；capture 感知请求只能采用既有根输入的子记录，无法自动采用时保留候选，不覆盖当前版本 |
| POST | `/api/live-data-sheets/input-submissions/:inputVersionId/assign` | 对待归属插件输入按稳定 ID 人工指定目标，并创建子候选 |
| POST | `/api/live-data-sheets/input-candidates/:inputVersionId/ignore` | 二次确认后带原因忽略候选；只追加 review event，不删除候选或证据 |
| POST | `/api/live-data-sheets/:id/ocr-previews` | 第一步：上传 OCR 补录证据并返回 OCR 原文/字段补丁预览 |
| POST | `/api/live-data-sheets/:id/ocr-inputs` | 第二步：以 `previewId`、字段补丁和 `expectedRevision` 提交人工 OCR 候选 |
| POST | `/api/live-data-sheets/:id/manual-inputs` | 截图缺失时以 `basePatch + reason + expectedRevision` 提交人工核算候选；不会直接覆盖当前版本 |
| POST | `/api/live-data-sheets/:id/input-candidates/:inputVersionId/adopt` | 显式采用不影响已完成下游的候选 |
| POST | `/api/live-data-sheets/:id/input-candidates/:inputVersionId/reopen-and-adopt` | 以完整 revision 集合原子重开整条已完成链路后采用 |
| POST | `/api/live-data-sheets/:id/confirm` | 以当前待确认版本确认；缺少领域 `completionBlockers` 时返回 `409` |
| POST | `/api/live-data-sheets/:id/not-started` | 标记未开播 |
| POST | `/api/live-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/live-data-sheets/:id/context` | 调整实际信息 |
| POST | `/api/live-data-sheets/:id/actual-segments` | 在已记录实际结束时间后新增续播数据单，body：`startMinute`、`endMinute` |
| PATCH | `/api/live-data-sheets/:id/continuation` | 覆盖接播判断 |

同一 `scheduleEntryId` 可关联多张直播数据单，响应中的 `segmentNo` 从 1 开始递增。排班创建直播主场数据单时，必须在同一事务创建并绑定一张千川子数据单，响应包含 `qianchuanDataSheetId`；新增续播时也按同一规则创建新的直播/千川单对。所有新千川单只绑定其父直播单，`scheduleEntryId` 为 `null`，排班不得直接投影或覆盖千川单。续播段不能与同一原排班的已有实际时段重叠；创建时锁定来源数据单和同排班范围，但不使用来源数据单的 `revision` 拒绝创建，避免采集刷新造成误拦截。直播实际信息修改时，在同一事务同步场次上下文（日期、直播间、主播、账号、运营、起止时间、接播标记）并重算千川派生指标；千川的插件、OCR、人工原始指标和证据版本不会被直播字段覆盖。

`PATCH /api/live-data-sheets/:id/context` 的实际主播只接收 `actualStreamerId`。服务端在同一事务中从 `schedule_streamers` 读取档案并写入不可伪造的名称快照；客户端提交的名称不作为身份依据。要清除已确认身份，必须同时提交 `actualStreamerId: null` 与 `markActualStreamerUnresolved: true`；未知 ID 返回 `409 ACTUAL_STREAMER_NOT_FOUND`。

### 4.1 数据单输入、版本与所有权

- 排班投影只生成直播主场数据单及其场次上下文，并在同一事务创建千川子单；它不是任一领域的指标来源。插件是正常自动输入来源；有截图时，OCR 是两阶段补录/修正工具；截图也缺失时，运营可按人工核算提交带原因的候选。
- `GET /:id/review` 是数据单详情的唯一读模型：`currentVersion` 用于 `needs_review` 页面主指标，`confirmedVersion` 用于“上次确认”对照；经营汇总和导出只读取 `completed` 的确认版本。
- OCR 第一步只保存证据和预览，不产生指标覆盖；第二步创建待确认候选。无截图的人工核算也只创建 `manual_calculated` 候选，必须填写核算原因。两种候选都要显式采用才会切换当前版本。已完成单或其下游已完成时，必须走 `reopen-and-adopt`，不得普通采用。
- 值状态由领域 `metricRegistry` 返回：基础字段缺失为“待补录”，派生字段依赖缺失为“不可计算/待补录”，真实 `0` 仍是有效零值。前端不得用旧值或 `0` 伪装缺失。`metricRegistry.groups[]` 同时返回稳定的 `key`、`section`（`input` / `calculated`）、`label`、`order`；服务端拥有业务语义，前端只映射图标、颜色与布局。
- 排班删除时，关联直播单及其千川子单转为 `not_started`，不出现在业务前端、详情、插件目标或待处理消息中；后端仅保留版本与证据审计，不能恢复、重绑或写入。其他历史/孤儿单返回 `readOnlyReason`，仅可查看版本与证据时间线；补录、归属、采用、忽略、重开和确认均不可用。
- 旧全局 `/api/snapshots/:id/image` 仅作为既有/新 OCR 证据的受控读取地址；它不再是数据单的截图池或输入写入口。

### 4.2 全局数据单待处理摘要

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/data-sheet-pending-messages?limit=1..100` | 仅读取直播与千川已归属候选，以及每张 `needs_review` 数据单最多一条待确认摘要 |

响应的 `messages[]` 只包含 `id`、`kind`、领域、原因码/阻断项摘要、创建时间和详情 `href`。气泡只展示摘要并跳转，绝不暴露采用、忽略、重开或其他跨领域写操作。候选已采用、已忽略或不存在时，领域详情显示“已处理”，并以最新读取结果收敛气泡。

### 4.3 罗盘版本化输入

罗盘插件在新版灰度开启后，先为每次采集生成并本地保存 UUID `captureId`，将已绑定稳定连接、采集时刻和完整原始输入包提交到 `POST /api/live-data-sheets/plugin-targets/resolve`。服务端先持久化该 `captureId` 唯一的根输入，再返回自动目标或人工恢复状态；成功选择后才可用候选随附的输入凭据调用 `POST /api/live-data-sheets/input-submissions`：

```json
{
  "captureId": "2c36de6d-a60e-4e2c-8a9d-699778e6234c",
  "captureContext": {
    "installationId": "install_uuid",
    "containerId": "container_uuid",
    "sourceType": "compass",
    "connectionId": 91,
    "accountId": 41
  },
  "capturedAt": "2026-09-01T10:15:00.000Z",
  "capture": {
    "inputSchemaVersion": "live-v1",
    "basePatch": { "liveRevenue": { "value": 1234 } },
    "evidence": []
  }
}
```

服务端只查询 `live_data_sheets`。没有预定目标时，以已确认实际时段优先、否则计划投影时段按采集时刻计算候选；恰好一张为 `auto_targeted`，零张或多张均为 `manual_required`。定时任务在调度阶段已经确定数据单时会提交 `scheduledTarget`；服务端仍重验其账号、当前/上一业务日、`id/revision/scheduleEntryId`，但不再因结束后延迟采集落到计划窗口外而改投或拒绝。零/多候选时，原设备调用 `manual-candidates` 读取同账号当前或上一业务日的最新候选，再用 `manual-select` 提交 `sheetId + reasonCode`；客户端传来的直播间、账号或时间不会参与路由。选择令牌绑定 `captureId`、`accountId`、`connectionId`、`capturedAt`、数据单 `id/revision` 与匹配依据，提交时会重新验证并只派生根输入的目标子记录；不匹配或过期的原始输入仍会保存为待归属候选，不会直接写入指标。`smoke` 在成功写入前一律拒绝。

### 4.3 浏览器会话代理、电脑授权与采集租约

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/browser-sessions/register` | 幂等登记浏览器安装实例、非敏感容器信息、能力列表与电脑凭据哈希；旧实例授权会在此并入电脑 |
| GET | `/api/browser-sessions/devices` | 运营侧查看电脑状态，并返回该电脑下的浏览器实例诊断信息 |
| POST | `/api/browser-sessions/devices/:deviceId/authorize` | 运营侧授权待处理电脑；路径保留 `deviceId` 兼容名 |
| POST | `/api/browser-sessions/devices/:deviceId/revoke` | 撤销电脑，全部浏览器实例后续不能续租或提交 |
| POST | `/api/browser-sessions/connections` | 已授权电脑认领连接；罗盘/千川客户端传 `allowSharedBinding: true`，按 `sourceType + accountId` 复用账号级连接，同时新增当前容器绑定；`roomName + accountName` 仅作旧客户端兼容 |
| POST | `/api/browser-sessions/connections/owned` | 插件携带 `installationId + deviceCredential`，只读取当前已授权电脑的会话绑定，包含各自 URL 与采集通道状态 |
| POST | `/api/browser-sessions/connections/lease` | 已授权且已绑定的设备和会话申请或续租账号采集通道，默认两分钟；同电脑的另一个会话也不能续租或覆盖活跃租约 |
| POST | `/api/browser-sessions/connections/lease/release` | 仅当前租约持有的设备和会话可手动释放，解除占用不删除绑定 |
| GET | `/api/browser-sessions/connections` | 运营管理端列出当前连接、所属电脑/容器和已确认的运行 URL；默认隐藏已收口旧连接，传 `includeSuperseded=true` 仅供迁移审计读取；插件禁止使用此全局接口 |
| GET | `/api/browser-sessions/connections/identity-audit` | 只读返回连接稳定 ID 回填、唯一性与就绪状态；仅用于迁移 Validate，不包含连接或登录态数据 |
| POST | `/api/browser-sessions/connections/page` | 由当前已绑定容器更新该会话的运行 URL；地址按来源严格校验，不覆盖其他会话 URL |
| POST | `/api/browser-sessions/connection-identity-migrations/preview` | 按旧连接 ID 返回候选全局账号、迁移 revision、活跃租约和待处理采集阻塞状态；优先返回旧直播间和账号名称的精确候选，名称已变更时回退到全部已确认全局账号，均只供人工确认 |
| POST | `/api/browser-sessions/connection-identity-migrations/apply` | 以 `sourceConnectionId + targetAccountId + operationId + previewRevision` 执行幂等账号身份迁移；不移动浏览器容器 |
| POST | `/api/browser-sessions/connections/:connectionId/rebind` | 目标电脑插件在当前页面明确确认后重新绑定账号连接；成功后收口旧运行关联，但不退出或删除旧 Chrome 会话 |
| GET | `/api/browser-sessions/account-target-rollout` | 查看新版账号目标灰度与两台授权电脑的能力、重绑、上传验证就绪情况 |
| POST | `/api/browser-sessions/account-target-rollout` | 以 `{ enabled: true|false }` 开关新版账号目标；启用前必须恰好两台授权电脑均已完成验收 |

接口不接受 Cookie、密码或本机 profile 路径。`deviceCredential` 来自浏览器会话代理的电脑身份文件，服务端仅保存 `credential_hash`，响应不会回显原始凭据。新电脑默认 `pending`，授权一次后该电脑的全部浏览器实例自动继承；带电脑上下文的结构化导入仍会校验有效租约。

当前工作台尚未具备用户登录和 HTTPS 强制策略，因此 P2.2 是运营层面的电脑归属与并发保护，不可视为网络级身份认证；正式多同事分发前必须部署 HTTPS，并将电脑授权入口纳入工作台权限边界。

创建独立会话时，`POST /connections/reserve` 会返回仅供插件、Native Host 和后续 `POST /connections` 传递的 `reservationToken`。认领与取消都必须原子匹配当前有效 token；取消 reservation 会留下不可认领的围栏，重新预留才会生成新的 token，因此旧配对页（包括未携带 token 的旧版流程）不能重新创建绑定记录，也不能取消后来重新预留的连接。该字段和内部 `reservationState` 均不出现在运营列表或普通连接查询中。

`account_target_v1` 仅在两台已授权插件电脑都上报该 capability、各自以确认账号重新绑定连接、且都完成一次成功写入后的 smoke 后才可开启。开启前 `resolve` 返回 `legacy_fallback`，旧插件继续走原输入凭据接口；开启后旧客户端不会被静默映射到新规则，而会收到需要升级/重绑的明确错误。

### 4.4 同行定时采集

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
| GET | `/api/qianchuan-data-sheets?date=YYYY-MM-DD` | 只读列出当天可见直播数据单的一对一千川子单；`not_started` 与无唯一父直播单的历史记录不进入业务列表 |
| GET | `/api/qianchuan-data-sheets/:id` | 获取单张千川数据单 |
| GET | `/api/qianchuan-data-sheets/:id/review` | 获取当前候选、上次确认版本、指标 registry、完成阻断项、证据时间线和重开计划 |
| GET | `/api/qianchuan-data-sheets/:id/input-evidence` | 仅读取该单版本化输入及证据摘要 |
| GET | `/api/qianchuan-data-sheets/input-submission-targets?date=YYYY-MM-DD` | 服务端签发千川插件输入凭据 |
| POST | `/api/qianchuan-data-sheets/input-submissions` | 提交千川插件自动输入；无法自动采用时保留候选 |
| POST | `/api/qianchuan-data-sheets/input-submissions/:inputVersionId/assign` | 对待归属插件输入按稳定 ID 人工指定目标，并创建子候选 |
| POST | `/api/qianchuan-data-sheets/input-candidates/:inputVersionId/ignore` | 二次确认后带原因忽略候选；只追加 review event，不删除候选或证据 |
| POST | `/api/qianchuan-data-sheets/:id/ocr-previews` | 第一步：上传 OCR 补录证据并返回 OCR 原文/字段补丁预览 |
| POST | `/api/qianchuan-data-sheets/:id/ocr-inputs` | 第二步：以 `previewId`、字段补丁和 `expectedRevision` 提交人工 OCR 候选 |
| POST | `/api/qianchuan-data-sheets/:id/manual-inputs` | 截图缺失时以 `basePatch + reason + expectedRevision` 提交人工核算候选；不会直接覆盖当前版本 |
| POST | `/api/qianchuan-data-sheets/:id/input-candidates/:inputVersionId/adopt` | 显式采用不影响已完成下游的候选 |
| POST | `/api/qianchuan-data-sheets/:id/input-candidates/:inputVersionId/reopen-and-adopt` | 以完整 revision 集合原子重开整条已完成链路后采用 |
| POST | `/api/qianchuan-data-sheets/:id/confirm` | 以当前待确认版本确认；缺少领域 `completionBlockers` 时返回 `409` |
| POST | `/api/qianchuan-data-sheets/:id/reset` | 重置清零 |

千川插件提交一律先通过 `input-submission-targets` 取得服务端签发的 `sheetId`、`token`、`submissionKey` 和目标 `revision`，再调用 `input-submissions`。所有新千川单均由父直播数据单创建，`scheduleEntryId = null`；客户端不得以排班 ID 重新定位、拒绝或替换这个目标。不存在人工“关联直播数据单”或手工覆盖接播的 API；接播判断始终来自父直播实际场次拓扑。签发接口只返回可见且可写的千川子单；没有目标时必须返回机器可读原因。自动上传的时间窗口使用目标数据单自身的 `businessDate`、`startMinute` 与 `endMinute`。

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

## 7. 千川计划

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-plans` | 列出计划登记 |
| POST | `/api/qianchuan-plans` | 创建计划登记 |
| PATCH | `/api/qianchuan-plans/:id` | 更新计划登记 |
| DELETE | `/api/qianchuan-plans/:id` | 删除计划登记 |

写入 `planName`、`roomName`、`accountName` 和 `planUrl`；`qianchuanAccountName` 可为空。`planUrl` 仅接受 `https://qianchuan.jinritemai.com/uni-prom/detail`，且必须带 `aavid` 与 `adId`。服务端持久化和回传去除登录态、追踪参数后的 `canonicalUrl`；同一 `adId` 重复登记返回 `409`。

## 8. 采集执行器、采集实验与直播监控

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/capture/executors` | 列出或登记采集执行器 |
| POST | `/api/capture/executors/:id/heartbeat` | 上报执行器心跳 |
| POST | `/api/capture/executors/:id/claim` | 领取采集任务 |
| GET | `/api/capture/tasks?date=YYYY-MM-DD&targetType=...` | 查询采集任务 |
| POST | `/api/capture/tasks/material` | 创建素材采集任务 |
| POST | `/api/capture/tasks/:id/upload` | 上传采集任务结果 |
| POST | `/api/capture/tasks/:id/fail` | 标记采集任务失败 |
| GET / POST | `/api/capture-lab/runs` | 列出或记录采集实验运行；POST 可附 PNG/JPEG 图片 |
| GET | `/api/capture-lab/runs/:id` | 获取单次采集实验运行 |
| GET | `/api/live-monitor/status?roomName=...&accountName=...` | 按直播间和账号读取监控状态 |

直播监控只读取 `capture-lab` 运行记录，不直接写入数据单。

## 9. 快捷回复与协作事件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/quick-replies` | 查询或创建快捷回复 |
| PUT / DELETE | `/api/quick-replies/:id` | 更新或删除快捷回复 |
| GET / POST | `/api/quick-replies/no-match-log` | 查询或记录未匹配评论；GET 支持 `limit`、`type` |
| DELETE | `/api/quick-replies/no-match-log/:id` | 删除未匹配评论记录 |
| GET | `/api/events` | 建立协作 SSE 连接 |

`/api/events` 连接建立后先发送 `ready` 事件；业务变更以 `changed` 事件广播去重后的 `topics`，并附 `occurredAt`、`resourceType`、`resourceId` 与 `operation`。服务端审计先于广播写入，审计接口未向外暴露；客户端不得假设可通过 HTTP 读取审计历史。

## 10. 排班与主播

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/schedules?date=YYYY-MM-DD` | 获取当天排班 |
| GET | `/api/schedules/week?start=YYYY-MM-DD&room=直播间` | 获取周排班 |
| GET | `/api/schedules/range?start=YYYY-MM-DD&end=YYYY-MM-DD&room=直播间` | 获取指定直播间的范围排班，最长 42 天，供月视图使用 |
| GET | `/api/schedules/rooms` | 获取直播间稳定槽位、名称、品和可用账号关联 |
| PUT | `/api/schedules/rooms/order` | 提交完整 `slotIndexes` 数组保存展示顺序；稳定 `slotIndex`、排班和历史数据不变 |
| PUT | `/api/schedules/rooms/:slot` | 更新直播间名称、`productName` 和 `accountIds`；不再写入飞书群或账号名称数组 |
| GET / POST | `/api/schedules/accounts` | 读取全局直播账号，或创建一个已确认账号 |
| PATCH | `/api/schedules/accounts/:id` | 修改未合并账号的展示名称；稳定账号 ID、直播间关联和历史排班/数据单不变 |
| POST | `/api/schedules/accounts/:id/confirm` | 将候选账号确认成独立全局账号 |
| POST | `/api/schedules/accounts/:id/merge` | 将候选账号人工合并到一个已确认账号；只迁移直播间可用账号关联，不改写历史排班或数据单 |
| GET / POST | `/api/schedules/send-configs` | 读取或新建发送配置；一条配置可关联多个直播间 |
| PUT | `/api/schedules/send-configs/:id` | 更新发送配置名称、群 chat_id、启用状态和直播间关联 |
| GET | `/api/schedules/readiness?roomId&date` | 读取指定直播间、日期或最长 42 天范围的派生待处理项；单日响应同时返回 `roomRevision`、`scopeGeneration` 与 `entryCount`，供外发确认使用 |
| GET | `/api/schedules/projections?date=YYYY-MM-DD` | 读取唯一 `data_sheets` 排班投影任务及其稳定状态、generation 与错误码 |
| POST | `/api/schedules/projections/:date/data_sheets/retry` | 基础设施失败可直接重试；历史 `SHEET_PROJECTION_FACTUAL_CONFLICT` 的 `blocked` 任务必须提交当前 `generation`，以 CAS 安全重新入队，不改写或解绑已有数据单 |
| GET | `/api/schedules/streamers` | 获取主播列表 |
| POST | `/api/schedules/streamers` | 新增主播 |
| PUT | `/api/schedules/streamers/:id` | 更新主播 |
| POST | `/api/schedules/streamers/:id/archive` | 以 `expectedRevision` 归档主播，并回传受影响的未来排班 |
| POST | `/api/schedules/streamers/:id/restore` | 以 `expectedRevision` 恢复主播 |
| DELETE | `/api/schedules/streamers/:id` | 删除主播 |
| GET | `/api/schedules/control-shifts?start=YYYY-MM-DD&end=YYYY-MM-DD` | 按当天所有直播间的最早、最晚排班自动返回早班、晚班和交接点，最长 42 天 |
| GET | `/api/schedules/control-shifts/:date/latest` | 仅预览指定日期当前全部排班重新计算的中控时段，忽略历史快照和人工调整，不写入任何数据 |
| PUT | `/api/schedules/control-shifts/:date` | 保存当天中控人工调整（早/晚班人员、开始、交接、结束）；不修改主播排班或实际数据单 |
| DELETE | `/api/schedules/control-shifts/:date` | 移除当天中控人工调整，恢复中控快照或自动计算 |
| GET | `/api/schedules/export` | 导出 Excel 工作簿：排班总览、实际总览、排班明细、计划实际对照和中控日班；实际总览优先已调整实际分段，未调整时按计划时段统计，显式未开播不计入实际；中控人工调整优先 |
| POST | `/api/schedules/preview-text` | 预览文本排班 |
| POST | `/api/schedules/preview-file` | 预览文件排班 |
| POST | `/api/schedules/import` | 导入排班 |
| POST | `/api/schedules/copy-day` | 复制一天 |
| POST | `/api/schedules/copy-week` | 复制上一周 |
| POST | `/api/schedules` | 新增排班 |
| PUT | `/api/schedules/:id` | 更新排班 |
| POST | `/api/schedules/:id/cancel` | 已开播但尚无实际数据时，以当前 `revision` 请假取消；仅工作流状态或空的接播占位版本不视为实际数据 |
| PATCH | `/api/schedules/:id/correction` | 修正已开播排班的计划；须提交当前 `revision` 和 `reason`，不会修改实际数据单、实际导出或飞书快照 |
| GET | `/api/schedules/:id/corrections` | 获取已开播排班的修订审计链 |
| DELETE | `/api/schedules/:id` | 删除排班 |
| GET | `/api/schedule-shares/readiness?sendConfigId&date` | 读取发送配置所含全部直播间当天的汇总 readiness，并返回配置版本和各直播间版本/范围 generation |
| POST | `/api/schedule-shares` | 创建飞书外发记录；新请求必须提交 `requestId`、`date`、`sendConfigId`、`expectedConfigRevision` 和每个直播间的 `expectedRooms` 版本快照，目标只从发送配置读取；旧 `roomId` 请求保留兼容 |
| GET | `/api/schedule-shares?roomId&from&to&cursor` | 按当前直播间分页读取近 30 天外发摘要；配置汇总记录按其冻结的直播间快照回显，范围最长 365 天，默认 `limit=50`、最大 100 |
| GET | `/api/schedule-shares/:recordId` | 读取排班快照和逐目标发送/撤回状态；不返回原始 chat ID 或飞书 card/payload |
| POST | `/api/schedule-shares/:recordId/retry` | 以新的 `requestId` 仅重试该记录最后失败目标的原快照 |
| POST | `/api/schedule-shares/:recordId/revoke` | 以新的 `requestId` 发起按记录撤回；`unknown` 后需 `confirmedMessagePresent: true` 才能再次人工确认撤回 |

排班查询会返回 `isLocked`、`lockReason`、`correctionCount` 与 `isCorrected`。账号允许暂不指定，服务层以 `NULL` 持久化；外发前会由同一 readiness 规则返回 `ACCOUNT_MISSING` 并拒绝未完成的排班。`readiness` 仅按 `roomId + date` 或 `[from,to)` 读取，范围上限 42 天；单日查询还返回当前 `roomRevision`、该业务日 `scopeGeneration` 和 `entryCount`，创建外发记录必须原样携带前两者。直播账号由 `live_accounts` 统一管理，旧直播间账号按“每房间一条候选”迁移，不会因同名自动合并；只有用户选定已确认账号后才迁移可用账号关联，历史排班和数据单仍保留原身份快照。新建或编辑的排班返回并持久化稳定 `accountId`；数据单返回 `accountId` 和 `actualIntervalConfirmedAt`。只有保存完整实际时段时才写入 `actualIntervalConfirmedAt`：该场全部计划时段不再参与自动匹配，改为使用已确认的实际分段；未确认实际和没有 `accountId` 的历史名称快照均不自动参与。系统以业务日加分钟数计算跨日 `[start,end)`，并在排班新增、编辑、修正、保存实际时段或新增续播前按稳定账号 ID 排序领取事务锁；同账号跨直播间重叠返回 `409 LIVE_ACCOUNT_OVERLAP`，未确认账号或与直播间无关联返回 `409 LIVE_ACCOUNT_UNRESOLVED`。发送配置的读取响应只返回 `chatIdMasked`，更新既有配置时省略 `chatId` 即表示不变；本阶段仅建立配置，不重写既有按直播间发送的 record/delivery 流程。排班投影以单条排班为边界：仅创建或更新该排班对应的第 1 段数据单；已有实际事实的直播单或其千川单会保留原计划快照、实际数据和关联，不会阻断同日其他直播间或其他排班的数据单同步。历史 `SHEET_PROJECTION_FACTUAL_CONFLICT` 若仍处于 `blocked`，客户端提交当前 `generation` 调用重试接口；服务以 `generation + blocked + 错误码` CAS 重新入队，版本变化返回 `409 PROJECTION_RETRY_STALE`，不改写或解绑事实数据单。issue 以 `issueKey`、`ruleCode`、`severity`、关联条目和回流 action 返回，`ACCOUNT_MISSING`、`STREAMER_ARCHIVED`、`STREAMER_ROOM_MISMATCH`、`LARK_TARGET_MISSING` 为阻断项，`SHARE_VERSION_STALE` 为提示项。主播归档、恢复须使用独立命令；移除主播房间归属或直播间账号时，若仍存在未来排班引用，服务返回 `409 STREAMER_ROOM_IN_USE` 或 `409 ACCOUNT_IN_USE`，不落库。到该场次计划开始时间后，服务端会拒绝对既有排班的普通修改和删除；已开播场次只能经修正接口保留审计记录，且不会同步实际数据单。历史日期遗漏的班次仍可通过新增接口或仅含 `creates` 的 operations 补录，创建后按同一锁定规则处理并同步当天数据单；导入、复制及任何会覆盖既有已开播排班的操作仍被拒绝。飞书计划快照不参与锁定。中控班次独立于单条直播排班：服务按当天全部直播间的最早开始与最晚结束生成固定早班、晚班和中点交接，不累计并行直播时长，也不读取实际数据单；中控结果优先级为“人工日期调整 > 已生效中控快照 > 自动计算”。飞书外发先冻结持久化 record/delivery 快照，再由 worker 限时投递；创建确认会在同一事务重算 readiness，存在阻断项时返回 `409 SCHEDULE_NOT_READY` 与相同 issue 列表，且不会创建外发记录。浏览器只用 record ID 查看、重试或撤回，刷新后仍可恢复状态。发送窗口结束且没有确认 `messageId`、或撤回结果可能已离开进程但未确认时均显示为 `unknown`，禁止自动补发/自动重试。编辑器的“同步最新排班”只把当前排班重算的开始、交接、结束时间带回未保存表单，保留早/晚班人员，必须由用户再保存才会生效。

## 11. 直播对比与主播对比

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/live-comparison/chains?source&startDate&endDate&roomId&accountName?` | 只读返回指定来源的连续直播链、范围总计、账号总计与数据单证据；`accountName` 是可选精确范围条件。 |
| GET | `/api/streamer-comparison/overview?source&mode=inter|self&startDate&endDate&roomId&accountName?&focusStreamerId?&streamerIds?` | 只读返回主播名册、档案、按账号/固定 2 小时时段聚合与完整历史证据。`inter` 比较最多 4 位主播；`self` 只比较 1 位主播与服务端计算的等长上一周期。 |
| GET | `/api/streamer-comparison/availability?source&mode=inter|self&startDate&endDate&roomId` | 只读返回当前范围的已观察主播可用性；前端与完整主播名册合并后展示。`confirmed` 必须同时满足稳定 `streamerId` 和至少一张 `coverageStatus=included` 数据单；`unavailable` 不以 0 场代替，未观察到稳定身份的候选由前端展示为 `none`。 |

主播比较接口只接受稳定 `roomId` 和 `streamerId`；不能以 `hostName` 作为身份或聚合参数。`streamerIds` 是最多四个逗号分隔的正整数；`mode=inter` 严格要求 2–4 位，`mode=self` 严格要求 1 位。服务端校验 `startDate/endDate` 为真实日期，自比当前范围不超过 31 个自然日，并返回 `comparison.currentRange`、`comparison.baselineRange` 与 `comparison.availability`。主播比较界面先按直播间读取完整配置名册，再选择主播；名册中的已选主播即使两个期间均无已确认场次，也在 `missingSelectedStreamerIds` 返回，不以零值参与聚合、平均或排序。若仅当前期无场次，`currentEmptySelectedStreamerIds` 与 `availability.reason=current_empty` 会保留上一周期证据。`focusStreamerId` 可用于兼容主播详情深链；若它同时属于 `streamerIds`，即使当前范围无场次也不报错。`accountName` 保留为接口兼容的精确范围条件，新的主播比较界面将账号作为分析维度而不是前置筛选。非法日期、无效来源、模式不合法、主播人数不合法或自比超过 31 天返回明确 4xx。

两接口同时返回 `identityUnresolved` 与兼容计数 `identityUnresolvedCount`。前者的 `sessionCount` 是待确认的**直播场次**数，而非数据单数；`dataSheetCount` 是可编辑实际直播数据单的去重计数；`items[]` 按 `period=current|baseline + accountKey + hostSessionId` 定位场次，并提供日期、直播间、账号、时段和 `sheets[]`。每个来源数据单保留其自身 `sourceSheetId` 与 `coverageStatus`，并在可定位时返回 `liveDataSheetId`、`topologyLiveSheetId` 和唯一可写的 `identityTargetLiveSheetId`。客户端只能使用该目标 ID 打开现有实际主播编辑器；无法定位时保持不可操作，不能凭名称猜测、创建副本编辑器或把它计入主播比较。

自比返回的 `selectedProfiles[]`、`breakdowns.accounts[]` 与 `breakdowns.slots[]` 均包含 `metrics`（当前）、`baselineMetrics`（上一周期）、`comparisonMetrics`（服务端差值/相对变化）和 `availability`。账号行另返回稳定 `accountKey` 与 `alignmentStatus`：`account_id`、`fallback_room_name`、`identity_incomplete` 或 `identity_conflict`。历史行返回 `period=current|baseline`、稳定 `historyKey=period + accountKey + hostSessionId` 以及逐段 `evidenceSegments[]`；只有一段 `included + sourceSheetId` 可直接打开，多段或不完整证据必须由界面明确选择，零段可打开证据保持非交互。`breakdowns.slotExcluded` 按两期给出缺少可靠开播时间而未进入固定 2 小时分段的数量与原因。

`source=live|qianchuan` 决定唯一指标来源。千川缺单返回 `missing_source` / `待补录`，绝不回退直播指标；连续链仍统一以直播数据单的有效 `predecessorSheetId` 事实构建。两接口均为只读，不产生评分、异常解释、分享或数据单写入。

旧 `/api/live-comparison/share`、`/interpret`、`/hosts/:hostName/sessions` 和 `/streamers/:hostName` 已删除，不提供兼容层。

## 12. 接口新增规则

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
