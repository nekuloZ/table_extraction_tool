# 直播数据单模块

更新日期：2026-08-14

## 1. 模块职责

直播数据单把排班投影的场次上下文与直播侧事实输入分开管理，形成可核对、可确认、可追溯的经营数据。

只负责：

- 读取由排班投影生成的直播数据单；日视图读取绝不触发投影、OCR 或修复。
- 接收已授权插件的正常自动输入，并按 token、稳定目标和 `revision` 校验归属。
- 在插件缺失、失败或需人工核对时，提供带证据的 OCR 两阶段补录/修正候选；截图也缺失时允许提交带核算原因的人工候选。
- 保存当前待确认版本、确认版本、候选、review event 与证据时间线。
- 按直播领域规则计算指标、处理接播和实际续播段，并在确认前拦截缺失基础字段。

不负责：

- 通用人工新建、编辑或删除数据单。
- 将截图池、切换当前截图或重新 OCR 截图作为主输入流程。
- 用千川数据填充直播字段，或把待确认结果写进经营汇总。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营、已授权直播数据插件 |
| 页面入口 | `/live-data` |
| API 前缀 | `/api/live-data-sheets` |
| Primary action | 核对插件、OCR 或人工核算候选，显式采用后确认当前版本 |

## 3. 数据来源与所有权

| 数据 | 唯一来源/所有者 | 写入方式 |
| --- | --- | --- |
| 场次上下文 | 排班投影 | 只生成或更新计划上下文，不提供手工 CRUD |
| 直播基础指标 | 已授权插件 | 正常自动上传；归属、token 和目标 revision 均由服务端校验 |
| 人工 OCR 补录/修正 | 运营提交的证据截图 | 先生成 OCR 预览，再以字段补丁创建候选；不会直接覆盖指标 |
| 人工核算补录 | 运营 | 截图也缺失时填写基础字段和核算原因，创建 `manual_calculated` 候选；不会直接覆盖指标 |
| 派生指标 | `live-data-sheet-metrics` | 只由领域公式计算，不人工录入 |
| 正式经营值 | 已确认 metric version | 仅 `completed` 的确认版本可被导出和汇总读取 |

旧 `snapshot` 仅保留为已有记录及 OCR 证据的受控读取资源，不再是数据单可切换的输入池。

## 4. 生命周期与指标规则

状态为 `pending`、`processing`、`waiting_predecessor`、`needs_review`、`completed`、`not_started`、`failed`。`reset` 是回到 `pending` 的动作，不是状态。

- `needs_review`：页面主指标显示 `currentVersion`，并标记“待确认”；`confirmedVersion` 只用于“上次确认”对照。
- `completed`：页面、导出和经营汇总读取确认版本。普通候选不得直接改变它。
- `completionBlockers[]` 由直播 `metricRegistry` 返回。基础字段缺失显示“待补录”，派生字段依赖缺失显示“不可计算/待补录”，真实 `0` 保持为有效零值。存在阻断项时确认返回 `409 SHEET_COMPLETION_BLOCKED`。
- OCR 采用两步式：上传证据并查看 OCR 原文/字段补丁；提交后只创建候选；在候选详情显式采用。截图也缺失时，人工核算必须填写原因并创建 `manual_calculated` 候选，同样需要显式采用。忽略候选必须二次确认并填写原因，只追加 review event，不删除候选或证据。
- 已完成单或其下游已有完成单时，普通采用不可用；必须展示完整影响范围，并以最新 revision 走“整链重开并采用”。
- 同直播间、账号和相邻实际时段的接播，按领域规则扣减累计字段。前序未完成时状态为 `waiting_predecessor`，不能确认。
- 提前下播先修正实际结束时间，再新增续播段；续播段仍是场次事实操作，不属于已删除的通用数据单 CRUD。

## 5. 历史与并发保护

- 排班事实冲突或来源已转历史的数据单保留版本、输入与证据时间线，返回稳定 `readOnlyReason`，并隐藏所有写入口。
- `SHEET_REVISION_CONFLICT` 后，页面必须停止提交并刷新详情、候选、阻断项和影响范围；不得自动重试或复用旧确认。
- `SHEET_INPUT_SCHEMA_UNSUPPORTED` 只显示证据、输入版本和原因；可重新走 OCR 或带原因的人工核算补录，不能强制采用或猜测映射。
- 候选证据不可读时显示 `EVIDENCE_UNAVAILABLE` 并禁用采用；数据和候选仍保留，等待证据恢复或新提交。

## 6. 实现边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/LiveDataView.jsx` | 日/周编排、选单与刷新 |
| 详情 UI | `frontend/dashboard/src/live-data/components/SheetDetail.jsx`、`frontend/dashboard/src/sheets/*` | 指标展示、OCR 两阶段、人工核算候选、候选审核与证据时间线 |
| 前端请求 | `frontend/dashboard/src/live-data/hooks/useSheets.js`、`frontend/dashboard/src/sheets/useSheetReview.js` | 领域操作和最新 review 刷新 |
| route | `src/routes/live-data-sheets.js` | 领域 HTTP 边界、上传限制 |
| service | `src/services/live-data-sheet-service.js` | 生命周期、实际分段和直播规则编排 |
| 输入/版本 | `src/services/sheet-input-adoption-service.js`、`src/services/sheet-review-presentation.js` | 候选、采用、重开、详情读模型 |
| domain | `src/domain/live-metric-registry.js`、`src/domain/live-data-sheet-metrics.js` | 字段状态、完成阻断和公式 |

## 7. API 与页面

完整路径见 [API contract](../api-contract.md#4-直播数据单)。日视图保留左侧清单和右侧详情：当前工作单与“历史/孤儿”明确分组；详情按“当前版本与上次确认 → 候选/证据 → 领域事实操作”组织。待处理消息只提供领域深链，不提供采用、忽略或重开写按钮。

## 8. 数据迁移 runbook

1. 先在可丢弃 PostgreSQL 执行迁移和预检；不得直接连接生产库。
2. 对既有已完成单只追加 `legacy_snapshot` 确认版本，保留原始字段与证据引用，不伪造插件/OCR 来源。
3. 不能唯一回填稳定身份或证据归属的记录零写入主版本，列入清单并转为待人工核对；禁止按名称或时间自动猜配。
4. 验证每张历史单的版本、输入和证据计数不减少；常规汇总只读取确认版本。
5. 新输入仅走插件 token、OCR 预览→候选→采用，或截图缺失时人工核算→候选→采用。旧截图池/一步 OCR/直接字段写入口不作为兼容主路径恢复。

生产历史迁移与三条脱敏真实样本验收尚未执行，状态为 `unknown` / `blocked_external`，因此 Wave 2 不得据此标记完成或部署。

## 9. 验证

```powershell
node --test test\live-data-sheet-service.test.js test\live-data-sheets-route.test.js test\metric-registry.test.js test\sheet-input-adoption-service.test.js test\frontend-contract.test.js
npm run build:dashboard
npm run verify:frontend-design:smoke
```

另需完成 Gate `W2-U1/U2/U4`、`W2-PG1/PG2/PG4`、`W2-P1/B1` 和用户提供的 `W2-E1` 脱敏真实样本。

## 10. Review 决议

| 分类 | 结论 |
| --- | --- |
| 复用 | 排班投影、接播/实际续播事实规则、领域指标公式、全局证据受控读取 |
| 替换 | 直接 OCR 写指标、手工覆盖与 `confirmed` 语义，替换为 OCR 或人工核算的版本化候选、`needs_review` 与 `completed` |
| 删除 | 通用人工数据单 CRUD、把截图池当主输入、读取时隐式投影/OCR/历史修复 |

此决议以不丢失既有数据和证据为边界，不为旧交互叠加兼容补丁。
