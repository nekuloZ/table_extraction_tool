# Wave 3 主播对比实施方案

> **更正状态（2026-08-20）：** 本文为已发布主播对比的历史实施记录。其“读取排班证据”“以排班 join 提供主播身份”和 `predecessorSheetId` 作为实际链权威的叙述，已由 [实际数据单与直播链更正规格](2026-08-20-wave-3-actual-data-sheet-correction-design.md) 替换。后续实现只以数据单固化的实际身份、实际时间、实际账号和实际直播间聚合。

**状态：** `DEPLOYED_VERIFIED_1.1.190`
**日期：** 2026-08-19  
**范围：** 分析模块新增“主播对比”；现有“数据对比”改名为“直播对比”。本方案不实现评分、自动异常解释、基线比较或跨来源补值。

## 目标与边界

- “直播对比”保留为按实际续播关系核对直播链的页面。
- 新增独立路由 `/streamer-comparison`，以主播档案为入口：先看一个主播的范围表现，再选择最多三位主播进行同口径比较；账号仅为可选范围筛选。
- 直播和千川是独立来源。缺千川数据时明确显示“待补录”，绝不以直播数据补值。
- 历史表一行是一个“主播接班场次”：同主播在同一连续链中的连续数据单合并；完整直播链和数据单来源仍可审计。
- 只用稳定 `streamerId` 聚合。身份未确认场次保留在直播对比证据中，但不产生“未知主播”档案或参与比较。

## 已冻结的工程决策

| 决策 | 结论 |
| --- | --- |
| 指标定义 | 新建 `frontend/dashboard/src/comparison/comparisonMetricSchema.js`，作为直播对比、主播对比和 DataTable 列的唯一字段/分组/格式/来源定义。 |
| 拓扑顺序 | 先按完整 `roomId + 日期范围 + 可选账号` 读取直播拓扑并构链，再按稳定 `streamerId` 筛选与聚合；不得将 `streamerId` 提前传入拓扑查询。 |
| 后端接口 | 新增 `GET /api/streamer-comparison/overview`，由服务端在同一筛选快照中返回名册、已选 1–4 人档案聚合、当前聚焦主播的历史接班场次与链证据。 |
| 账号范围 | `accountName` 是可选服务端过滤条件；未选时跨账号汇总。筛选必须同时作用于拓扑、聚合和历史表。 |
| 页面收口 | `/streamers/:streamerId` 重定向/深链至新主播对比页，携带聚焦主播与返回主播管理页的上下文；不再维护两套数据详情。 |
| 组件边界 | 新建 `StreamerComparisonPage`，不继续给 `ComparisonApp` 添加主播详情分支；复用 `DateRangeFilter`、`DataTable` 和共享指标 Schema。 |
| 旧代码 | 删除无引用的 `frontend/dashboard/src/comparison/constants.js`：其中的评分、象限、角色筛选和 `hostName` 口径均不属于当前方案。 |
| 缓存与查询 | 每次范围/来源/账号/选择变更从服务端重新取数；不做前端指标缓存，不对每位主播或每条场次发起追加查询。 |

## 复用、替换、删除

| 类别 | 内容 |
| --- | --- |
| 复用 | `sourceMetricContracts.aggregateSourceMetrics`、`buildLiveChainTree`、`buildHostSessions`、`DateRangeFilter`、复杂表格 `DataTable`、数据单审计跳转能力。 |
| 替换 | `ComparisonApp` 中通过 `streamerId/pageTitle/onBack` 伪装主播详情的分支；旧单主播 `/api/live-comparison/streamers/:id/sessions` 页面消费方式；散落在 `LiveComparisonWorkspace.jsx` 的 `METRICS/METRIC_META`。 |
| 删除 | 未引用的 `comparison/constants.js` 及其评分/象限/角色/姓名口径；过时的 API、数据、测试文档叙述。 |

## 后端实施

### 1. 独立服务与路由

新增 `src/services/streamer-comparison-service.js` 与 `src/routes/streamer-comparison.js`，在 `server.js` 构造并经 `src/app.js` 挂载至 `/api/streamer-comparison`。`src/app.js` 同步加入 `/streamer-comparison` SPA 回退路由。

接口：

```text
GET /api/streamer-comparison/overview
  ?source=live|qianchuan
  &startDate=YYYY-MM-DD
  &endDate=YYYY-MM-DD
  &roomId=<stable room id>
  &accountName=<optional exact account>
  &focusStreamerId=<optional stable id>
  &streamerIds=<optional comma-separated 1-4 stable ids>
```

响应须包含：

```text
source, scope, coverage
roster[]                 // 已确认 streamerId、展示快照、场次数和时长
selectedProfiles[]       // 最多 4 位，完整来源专属指标、覆盖和时长
focusedProfile           // 当前聚焦主播的完整档案
history[]                // 当前聚焦主播的主播接班场次、完整链证据、数据单引用
identityUnresolvedCount  // 本范围内未参与主播聚合的事实数
```

参数非法、`streamerIds` 超过四项、`focusStreamerId` 不在可选名册、日期逆序均返回明确的 4xx；不接受姓名作为身份输入。

### 2. 正确的数据流水线

1. 校验来源、日期、稳定 `roomId`、可选精确 `accountName` 与稳定主播 ID。
2. 读取当前范围内完整直播数据单以建立实际 `predecessorSheetId` 拓扑。`source=live` 时该查询同时为来源查询；`source=qianchuan` 时并行读取千川来源数据单。
3. 同时读取同一范围的排班证据，生成缺来源状态；账号过滤在上述全部读取中一致执行。
4. 调用既有 `buildLiveChainTree` 和 `buildHostSessions`，保持“有前序即同链、无前序即独立链”的事实。
5. 仅在树生成后按 resolved `streamerId` 分组。对每组使用既有 `aggregateSourceMetrics` 在服务端重算比率、ROI、千展/千次和每小时指标。
6. 从聚焦主播的 `hostSessions` 输出历史表行，并保留完整链、时段、数据单数量和可审计的数据单 ID；不得按 `hostName` 兜底，不得在浏览器计算或跨来源补值。

### 3. 仓储调整

为 `live-data-sheet-repository`、`qianchuan-data-sheet-repository` 的 `listComparisonRange`，以及 `schedule-repository.listEntriesRange` 增加可选账号条件。该条件必须由参数化 SQL 实现，并应用于同一范围内的拓扑、来源与排班读取。不得逐主播、逐场次查询。

## 前端实施

### 1. 路由与导航

- `Sidebar.jsx`：将“数据对比”改名为“直播对比”；在分析分组新增“主播对比”指向 `/streamer-comparison`。
- `router.jsx`：注册 `StreamerComparisonPage`。
- `StreamerDetailView.jsx`：改为新页面深链/重定向，保留返回主播管理的上下文；不再导入 `ComparisonApp`。

### 2. 页面与状态

新增 `frontend/dashboard/src/streamer-comparison/`：

- `StreamerComparisonPage`：管理 URL 范围、来源、可选账号、聚焦主播、比较选择和请求状态。
- `streamerComparisonApi.js`：只调用新聚合接口；不拼接旧单主播接口结果。
- `streamerComparisonModel.js`：只做展示模型归一化，禁止公式计算。
- 主播档案区：名册选择、当前主播完整指标、覆盖/来源状态。
- 多主播矩阵：单人也显示完整指标；增加至 2–4 人后展示相同字段的列比较。
- 历史场次区：直接复用 `DataTable`，固定日期/时段/账号/直播链/数据单列；指标列来自 `comparisonMetricSchema.js`，保留排序、显示设置、拖拽、固定列、横向滚动、行激活与数据单审计跳转。
- 空态、加载、错误重试、仅身份未确认、千川缺失均为明确运营文案；不展示评分或自动解释。

### 3. 指标 Schema

`comparisonMetricSchema.js` 需按 `live` 与 `qianchuan` 声明四组字段：经营结果、流量与转化、效率与成本、每小时效率；每项包括稳定 key、标签、值类型、来源/系统计算标识及展示顺序。直播对比与主播对比均从此 Schema 取字段，不再维护两份 `METRICS/METRIC_META`。

## 文档更新

- 新增 `docs/modules/streamer-comparison.md`，明确页面职责、口径、来源隔离、身份规则和 DataTable 行粒度。
- 更新 `docs/modules/live-comparison.md` 与 `docs/modules/streamers.md`，说明直播对比/主播对比/主播管理各自职责和深链关系。
- 更新 `docs/api-contract.md`、`docs/data-contract.md`、`docs/testing.md`，删除 `/share`、`/interpret`、`hostName` 等失效描述，加入新接口、稳定身份、账号范围和验收命令。

## 测试与验收

```text
服务聚合 ──┬─ 完整链后再按 streamerId 聚合
          ├─ 同链多主播 / 同主播跨日跨账号 / 独立开播
          ├─ 账号范围 / 身份未确认 / 来源缺失
          └─ 直播与千川字段绝不回退混用

路由契约 ── 新 overview 参数与 4xx、服务端注入、旧单主播入口深链

前端契约 ── 新路由导航、Schema 复用、DataTable 功能、无 ComparisonApp 分支/评分

视觉 smoke ── 单人、2–4 人、空态、错误、千川待补录；1440/900 与 390 宽度
```

新增独立服务/路由/前端契约测试，替换现有“主播详情必须嵌入 `ComparisonApp`、不得使用 `DataTable`”的过时断言。准备并固化三条脱敏历史样本：单主播完整链、同链多主播接播、跨日或跨账号且含千川缺失；用其断言聚合值、链证据和待补录状态。部署验收前必须执行全量 `npm test`（含 dashboard build）；本切片的目标测试、构建与前端设计 smoke 必须通过，既有无关失败需单列，不得掩盖或归因到本切片。

## 性能与安全门槛

- 每次请求最多执行：直播拓扑查询、当前来源查询（直播时合并为一次）和排班查询；全部并行，查询次数不随主播/场次数增长。
- 服务端最多返回 4 位已选主播的完整档案，以及聚焦主播的历史表；不下发全体主播完整历史。
- 所有账号、主播和日期条件使用参数化查询；无姓名身份回退。
- 不引入数据库迁移、缓存或外部依赖；事实数据变更后刷新即重新聚合。

## GSTACK REVIEW REPORT

**结论：** 评审通过，可进入实现阶段。范围明确为独立的主播对比垂直切片；不为旧主播详情、评分或姓名口径叠加兼容分支。

**关键风险已关闭：** 旧实现会在构建直播拓扑前按主播过滤，导致接播链断裂；方案已固定为完整范围构链后再聚合。旧前端同时存在两份指标元数据和无引用的评分常量；方案已固定为共享 Schema 加删除旧代码。旧前端测试和文档仍描述已废弃的主播详情与 API；方案要求同一变更同步替换。

**实施准入：** 仅在上述服务端聚合、DataTable 历史表、来源隔离、稳定身份、三条历史样本和完整 smoke 均通过后，才可申请部署。未包含评分、异常解释、基线比较、自动优化建议或任何跨来源回填。

## 实施回写（2026-08-19）

- 已新增独立 `streamer-comparison-service` 与 `/api/streamer-comparison/overview`；查询始终先按完整 `roomId + 日期 + 可选账号` 构建续播拓扑，再按稳定 `streamerId` 聚合，避免交接链被主播筛选截断。
- 已新增 `/streamer-comparison` 和“主播对比”导航；主播管理详情仅保留稳定 ID 深链与返回上下文。新页复用 `DateRangeFilter`、`DataTable`，单人即可完整查看，2–4 人进入同口径比较。
- 已把直播/千川四组指标收敛至共享 `comparisonMetricSchema.js`，删除旧 `comparison/constants.js` 的评分、象限、角色/姓名口径；千川缺失只显示“待补录”，不回退直播来源。
- 已通过目标回归 71/71、三条脱敏历史样本、`npm run build:dashboard`，以及主播对比的成功态（2/2）与六种状态（6/6）浏览器视觉验证。
- 在合并生产 `1.1.188` 前，曾观察到 7 项既有无关失败（采集实验室、协作实时、千川素材、排班 revision、直播数据单旧前端合同）；本切片相关 71 项当时已通过。合并线上修复后，最终发布门槛已由下方部署验收记录覆盖。

## 部署验收（2026-08-19）

- 先合并生产已发布的 `1.1.188` 千川/排班修复，避免以旧基线覆盖线上代码；最终发布为 `1.1.190 / 67f8588`。
- 发布脚本串行全量测试通过 `1092/1092`，远端 manifest、`/opt/table-extraction-current` 与 Docker 应用容器均指向该 release，应用和数据库容器均为 `healthy`。
- 公网 `/health` 返回 database/R2 均为 `ok`；`/streamer-comparison` 返回 `200`；缺失范围的 overview 返回 `400`，有效范围 overview 返回 `200`。
