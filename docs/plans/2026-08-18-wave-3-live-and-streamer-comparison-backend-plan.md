# Wave 3 直播对比后端实施方案

> **更正状态（2026-08-20）：** 本文记录的是已发布实现的历史方案。其中“以 `scheduleEntryId + predecessorSheetId` 建链”、比较查询读取排班身份，以及把排班段作为比较候选的做法，已被 [实际数据单与直播链更正规格](2026-08-20-wave-3-actual-data-sheet-correction-design.md) 替换。后续修复必须以该规格为准，不为旧口径叠加兼容分支。

更新日期：2026-08-18
状态：直播对比已实施并部署；全量回归与完整视觉门槛通过

## 1. 目标与边界

本轮只提供一个只读分析工作面：`/live-comparison`，比较 2–4 条连续直播链。主播对比的产品边界、选择规则与 API 另立计划，本轮不实现或冻结。

直播与千川的指标、覆盖状态、来源数据单和审计严格独立。共享的不是指标，而是“哪些排班段构成同一场连续直播”的业务拓扑。

不新增评分、基线、异常解释、浏览器计算、OCR 上传、人工修正或数据单确认操作。

## 2. 连续直播链拓扑

### 2.1 权威关系

链拓扑以直播数据单的实际关系为权威：

```text
scheduleEntryId + predecessorSheetId
```

`predecessorSheetId` 指向上一张实际续播的直播数据单时，两个排班段属于同一链。它不是由两个时间端点是否相等推断出来的。有效前序边必须同直播间、同账号、时间顺序有效且不形成循环；不满足任一条件的节点标记为 `topology_unconfirmed`，不按时间兜底。

| 情形 | 链处理 | 地图表达 |
| --- | --- | --- |
| 时间相接，`predecessorSheetId = null` | 两条独立链 | 两块相邻但分离 |
| 有时间空档，存在有效前序关系 | 同一链 | 两块时段由续播连接标记关联 |
| 跨午夜 | 保持开始业务日期所属链 | 向右延展至次日实际结束时间 |
| 无法读取直播侧实际关系 | 独立保留 | `topology_unconfirmed`，不按时间猜测合并 |

本轮不新增 `live_chains` 持久表。服务端在查询时以现有实际关系生成拓扑投影，避免复制与迁移已有数据。每条已确认链的 canonical `chainId` 固定为 `live-chain:<rootLiveSheetId>`；来源切换、刷新和当前来源缺单都不得改变它。

### 2.2 指标来源映射

无论当前请求 `source=live` 还是 `source=qianchuan`，服务端都先在同一 `roomId + 日期范围` 查询直播数据单，建立实际续播拓扑；随后把当前来源数据单按 `scheduleEntryId` 映射到该拓扑节点：

```text
共享链拓扑
├─ live：live_data_sheets 的指标、版本、审计与覆盖状态
└─ qianchuan：qianchuan_data_sheets 的指标、版本、审计与覆盖状态
```

千川缺来源时仍返回该拓扑节点及 `missing_source`，但 metrics 为空，不能读取或回填直播 metrics。低频千川字段缺失保留字段级缺失语义，不改变链归属。

## 3. 查询与响应

继续使用来源、日期、`roomId` 限定的服务端范围查询。初始响应不加载截图或版本审计。

`GET /api/live-comparison/chains?source&startDate&endDate&roomId` 返回：

```text
account -> businessDate -> liveChain -> hostSession -> sourceSheet
```

其中 `liveChain` 必须带 canonical `chainId`、`topologyStatus`、真实时段段列表、覆盖汇总与当前来源专属 metrics。链下主播/数据单信息仅作为直播链的证据层级，不形成主播对比选择或新的主播比较 contract。

审计继续按 sourceSheetId 惰性读取。本轮不新增或调整主播对比 endpoint，也不改变主播详情入口。

## 4. 可比资格与状态

一条记录进入主矩阵需满足：

```text
topologyStatus = confirmed
AND 当前来源的每个主播段 coverageStatus = included
```

`pending`、`needs_review`、`missing_source` 与 `topology_unconfirmed` 留在候选地图并可打开证据，但默认不可加入矩阵。`identity_unresolved` 不丢弃链经营数据；它只禁用对应主播时段的主播归因入口。

字段级“待补录”或“不可计算”由服务端 metric contract 返回，不能被前端替换为 `0`。

## 5. 实施任务与验证

1. 替换 `buildChainsForContext()` 的纯时间连续规则：以实际前序边建链，并为无法解析关系的节点返回 `topology_unconfirmed`。
2. 让来源适配器把来源指标映射到共享拓扑节点；不得把直播 metrics 传入千川节点。
3. 扩展 `chains` contract，返回 canonical `chainId`、真实时段段列表、`topologyStatus`、来源覆盖事实与来源专属 metrics。
4. 新增并通过以下测试：
   - 时间相接但没有前序关系，必须拆成两条链。
   - 有空档但有效前序关系，必须归入同一链。
   - 千川缺来源时，同一拓扑链可见但不回退直播 metrics。
   - 跨午夜链仍归属开始业务日期，时段不被截断。

## 6. 不做

- 不建立中心 `live_chains` 表，不迁移历史数据。
- 不根据开始/结束时间自动推断续播。
- 不让千川来源复用直播指标、覆盖状态或审计值。
- 不改变插件上传、OCR 补录、人工字段修正、版本恢复与整链重开流程。
- 不设计或实现 `/streamer-comparison`、主播时段 2–4 选择、主播详情跳转或其专属 API；待直播对比交付后另立计划。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Codex Review | `/codex review` | Independent 2nd opinion | 1 | CLEAR | 1 revision-continuity concern folded into the plan |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR | 13 architecture decisions, all resolved for live comparison scope |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR | Comparison hierarchy and source-isolation layout were frozen separately |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

**CODEX:** 独立审视确认：候选创建后的 revision 必须来自服务端最新响应，后续采用不得复用旧快照。

**CROSS-MODEL:** 一致同意以实际 `predecessorSheetId` 建拓扑、来源指标与审计严格隔离；不保留旧模板、姓名路由或浏览器公式 fallback。

**VERDICT:** ENG CLEARED — Wave 3 直播对比后端方案可实施。主播对比仍明确不在本 Wave 范围内，须另立计划。

NO UNRESOLVED DECISIONS

## 实施回写（2026-08-18）

- 已以实际 `predecessorSheetId` 建立直播链拓扑；时间相接不再自动合链，跨空档的有效续播仍保持同链。
- `source=qianchuan` 先读取直播侧拓扑，再以 `live_data_sheet_id`（唯一时才允许 `scheduleEntryId`）映射千川来源。缺失来源返回 `missing_source` 和空指标，不回退直播数据。
- contract 已补充 `topologyStatus`、`topologyLiveSheetId`、`predecessorLiveSheetId` 与来源段证据；前端仅据直播侧真实前序关系展示续播。
- 已覆盖无前序相接、跨空档续播、千川缺来源、跨午夜、无效前序及脱敏历史样本；Wave 3 专项回归 43/43 通过，`npm run build:dashboard`、视觉 smoke 22/22 与完整视觉门槛 106/106 通过。
- 全量 `npm run test:serial` 通过（1084/1084）。既存全局回归已分别修复为插件版本同步、DOM 契约重新满足及排班测试冻结时钟。
- 已部署 `1.1.176`（`30a5879`）：生产 manifest、应用容器与公网 `/health` 均已验证，`/live-comparison` 返回 HTTP 200。
- 初次 `1.1.175` 发布发现遗留的 `StreamerDetailView` 仍引用已删除的旧对比模块，Docker 构建失败且未切换 manifest；补入依赖迁移后以 `1.1.176` 成功发布，无需回滚。
- 发布集仅包含 Wave 3 相关提交；工作区其余并行改动保持未暂存、未发布。
