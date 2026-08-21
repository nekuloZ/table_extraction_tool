# 千川数据单模块

更新日期：2026-08-21

## 1. 模块职责

千川数据单使用千川侧事实输入核对直播实际场次的消耗、成交、退款、流量和互动指标。它是直播数据单的一对一子单，也是千川数据对比的基础；不替代直播数据单，也不复用直播指标来源。

只负责：

- 读取由父直播数据单在同一事务创建的千川子单，以及同步而来的直播场次上下文。
- 接收已授权千川插件的自动输入，并按 token、稳定目标和 `revision` 校验归属。
- 在插件异常、缺失或人工核对时，提供带证据的 OCR 两阶段补录/修正候选；截图也缺失时允许提交带核算原因的人工候选。
- 保存当前待确认版本、确认版本、候选、review event 和证据时间线。
- 以千川领域公式计算基础/派生指标、处理接播扣减，并在确认前拦截字段缺失。

不负责：

- 手工创建、编辑或删除通用数据单。
- 用直播数据兜底千川字段，或把待确认版本混入数据对比、导出和经营汇总。
- 将截图池、切换当前截图或一次 OCR 写入作为正常输入路径。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营、已授权千川数据插件 |
| 页面入口 | `/qianchuan-data` |
| API 前缀 | `/api/qianchuan-data-sheets` |
| Primary action | 核对插件、OCR 或人工核算候选，显式采用后确认当前版本 |

## 3. 数据来源与所有权

| 数据 | 唯一来源/所有者 | 写入方式 |
| --- | --- | --- |
| 场次上下文 | 唯一父直播数据单 | 排班只投影直播主场；千川通过 `liveDataSheetId` 接收直播实际场次上下文，不提供通用 CRUD |
| 千川基础指标 | 已授权千川插件 | 正常自动上传；稳定目标、token 与 revision 均由服务端校验 |
| 人工 OCR 补录/修正 | 运营提交的千川后台证据截图 | 先预览 OCR 原文和字段补丁，再创建候选 |
| 人工核算补录 | 运营 | 截图也缺失时填写基础字段和核算原因，创建 `manual_calculated` 候选；不会直接覆盖指标 |
| 派生指标 | `qianchuan-sheet-metrics` | 只由千川领域公式计算 |
| 正式对比值 | 已确认 metric version | 仅 `completed` 的确认版本可进入千川数据对比 |

截图对象只作为证据保留和受控读取，不再构成可切换的数据单输入池。

## 4. 生命周期与指标规则

共享状态为 `pending`、`processing`、`waiting_predecessor`、`needs_review`、`completed`、`not_started`、`failed`；`reset` 是一个回到 `pending` 的动作。

- `needs_review` 显示 `currentVersion` 作为待确认主指标，并提供 `confirmedVersion` 对照；`completed` 只读取确认版本。
- 千川 `metricRegistry` 返回分组、标签、值状态、恢复提示和 `completionBlockers[]`。缺失基础字段显示“待补录”，派生值无法计算显示“不可计算/待补录”，真实 `0` 不得被当成缺失。
- OCR 先保存证据和预览，再通过 `previewId + expectedRevision` 创建候选；截图也缺失时，人工核算必须填写原因并创建 `manual_calculated` 候选。两种候选都需显式采用才会切换当前版本。忽略必须二次确认且填写原因，只追加 review event。
- 已完成单或已完成下游存在时，普通采用禁用；页面展示完整影响范围，只有“整链重开并采用”可执行。
- 千川接播判断由父直播单同步。接播只扣减同一千川累计链的前序已确认千川基础字段；不是接播则前序值为空，绝不读取直播指标。
- 主场和续播千川单均只绑定 `liveDataSheetId`，新建单的 `scheduleEntryId` 一律为 `null`。两类单都必须能以自身 `sheetId` 收到插件自动上传、手动上传和重试。

## 5. 历史、归属与并发保护

- 排班删除时，父直播单和千川子单一并转为 `not_started`，不出现在业务前端或插件提交目标中，且不能重绑、恢复、补录、归属、采用、忽略、重开或确认；版本、输入和证据仅保留后端审计。重新创建排班时必须创建新的直播/千川单对。
- 无法证明唯一父直播单的历史/孤儿单明确返回 `readOnlyReason`，保留版本、输入和证据时间线，但没有补录、归属、采用、忽略、重开、确认或上下文写入口。
- 待归属插件输入只能在同域可写单内按稳定 ID 人工选择目标，并创建保留原输入引用的子候选；名称和时间只用于检索展示。
- `SHEET_REVISION_CONFLICT` 后，前端必须刷新数据单、候选和影响范围；不得自动重试。
- `SHEET_INPUT_SCHEMA_UNSUPPORTED` 不可强制采用，保留原始证据并允许另建 OCR 或带原因的人工核算候选。`EVIDENCE_UNAVAILABLE` 禁止采用而不删除已有数据。

## 6. 实现边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/QianchuanDataView.jsx` | 日/周编排、选单与刷新 |
| 详情 UI | `frontend/dashboard/src/qianchuan-data/components/SheetDetail.jsx`、`frontend/dashboard/src/sheets/*` | 领域指标、OCR 两阶段、人工核算候选、候选审核与证据时间线 |
| 前端请求 | `frontend/dashboard/src/qianchuan-data/hooks/useSheets.js`、`frontend/dashboard/src/sheets/useSheetReview.js` | 领域操作和最新 review 刷新 |
| route | `src/routes/qianchuan-data-sheets.js` | HTTP 边界、上传限制 |
| service | `src/services/qianchuan-data-sheet-service.js` | 千川规则和生命周期编排 |
| 输入/版本 | `src/services/sheet-input-adoption-service.js`、`src/services/sheet-review-presentation.js` | 候选、采用、重开与详情读模型 |
| domain | `src/domain/qianchuan-metric-registry.js`、`src/domain/qianchuan-sheet-metrics.js` | 字段状态、完成阻断和千川公式 |

## 7. API 与页面

完整路径见 [API contract](../api-contract.md#5-千川数据单)。业务日视图只展示可见父直播单的一对一千川子单；`not_started`、排班删除单和历史/孤儿单不出现在业务前端。审计读取必须走独立受控入口。右侧详情先展示当前/确认版本，再展示候选与证据，最后才呈现领域事实操作。待处理消息只能深链到详情，不能跨域写入候选。

## 8. 数据迁移 runbook

1. 在可丢弃 PostgreSQL 执行 migration、预检和回放；不连接生产库。
2. 对既有完成单追加 `legacy_snapshot` 确认版本，完整保留旧字段和证据引用，不把它伪装成插件或 OCR 输入。
3. 无法唯一回填关联直播单、稳定身份或证据归属的记录零写入主版本，列入人工核对清单；禁止按名称或时间自动匹配。
4. 验证每个历史单的版本/输入/证据不减少，且对比与汇总只读 `completed` 确认版本。
5. 新输入只允许插件 token、OCR 预览→候选→采用，或截图缺失时人工核算→候选→采用；不恢复旧截图池/一步 OCR/直接字段写入口。

生产历史迁移和 `W2-E1` 脱敏真实样本尚未执行，状态为 `unknown` / `blocked_external`；Wave 2 不能据此标记完成或部署。

## 9. 验证

```powershell
node --test test\qianchuan-data-sheet-service.test.js test\qianchuan-data-sheets-route.test.js test\metric-registry.test.js test\sheet-input-adoption-service.test.js test\frontend-contract.test.js
npm run build:dashboard
npm run verify:frontend-design:smoke
```

还需完成 Gate `W2-U1/U2/U4`、`W2-PG1/PG2/PG4`、`W2-P1/B1` 与 `W2-E1`。

## 10. Review 决议

| 分类 | 结论 |
| --- | --- |
| 复用 | 直播到千川的一对一子单创建、千川接播事实规则、千川领域公式、受控证据读取 |
| 替换 | 手工截图/OCR 直写、人工字段覆盖和 `confirmed`，替换为 OCR 或人工核算的版本化候选、`needs_review` 与 `completed` |
| 删除 | 排班直接投影千川、通用人工数据单 CRUD、直播数据兜底、截图池作为主输入、读取时隐式投影/OCR/修复 |

此决议以数据和证据不丢失为前提，不为旧设计叠加兼容补丁。

### 当前 P0 对齐缺口（2026-08-21）

当前源码仍有千川直接排班投影、固定无前序计算，以及插件按 `scheduleEntryId` 反查目标的旧路径；这与本模块的父直播单一对一、独立接播扣减和统一 `sheetId` 提交契约不一致。修复并验收前，任何千川主场或续播均不能宣称已完整支持自动/手动上传。
