# Wave 3 Code Quality Review

更新日期：2026-08-17<br>
状态：`historical_review__implemented_in_1.1.220`

> 状态更新（2026-08-22）：下文记录的是交付前的质量审查结论。相关替换已在后续生产基线完成；不得再把“delivery_not_started”解读为当前状态。

## 结论

本 Wave 的质量处理是明确替换旧比较层，而非为它新增 adapter。可复用的只有无业务语义的日期、排序和格式化纯函数；业务状态、指标和树形结构不复用。

| ID | 级别 | 证据 | 已确认处理 |
| --- | --- | --- | --- |
| CQ-W3-001 | P1 | `frontend/dashboard/src/comparison/components/DataTable.jsx:320-381` 只构造 depth 0/1；同时耦合 comparison navigation/anomaly state，且被其他模块使用。 | 创建 Wave 3 专用 `LiveChainTreeTable`。旧 `DataTable` 留给无关调用方，不把多层链预扁平为两层。 |
| CQ-W3-002 | P1 | `src/services/live-comparison-service.js:47-234` 依赖 Puppeteer、固定旧诊断图 selector、图片目录与飞书发送；本仓库没有 dashboard 调用。 | 删除 `/share` 和该服务；不把旧截图服务迁入新结构。 |
| CQ-W3-003 | P1 | `frontend/dashboard/src/comparison/sessionDetailState.js:17-43` 将直播 GMV/退款与千川消耗/ROI 组合；`loadSessionEvidenceData()` 从直播单反查千川。 | 删除混合摘要；每个来源各自的审计视图只展示本源值，跨源仅跳转。 |
| CQ-W3-004 | P1 | `comparison/dataLoaders.js` 混放日期范围、旧模板请求、按名称主播详情和浏览器聚合；`QianchuanMaterialsView` 仅复用 `resolveDateRange`。 | 将日期范围提取为无业务语义模块并迁移使用方；新 comparison API/loader 不再依赖旧文件，然后删除其余旧逻辑。 |
| CQ-W3-005 | P1 | `router.jsx:38`、`StreamerRosterList.jsx:62/260` 和 `StreamerDetailView.jsx` 使用 `hostName` URL。 | 全量切换到 `streamerId`，名称只展示，不保留双路由。 |
| CQ-W3-006 | P0 | `live-chain-model.js` 以相邻时间相等作为业务续播判定，遗漏已存在的 `predecessorSheetId` 事实关系。 | 用显式前序边构建拓扑；时间仅用于布局。直播对比与主播对比按不同记录类型消费同一服务端投影。 |

## 删除清单

- 旧 `/api/live-comparison/interpret`、`/share` 和 `/hosts/:hostName/sessions` route。
- `live-comparison-interpret-service`、`live-comparison-service`、template registry、insights 及仅为其服务的模型/视图。
- 浏览器端 `deriveCanonicalMetrics`、千川派生公式、混合 session evidence/summary。
- 旧模板导向的 comparison loader、姓名主播详情查询与旧路由。

## 允许复用

- `roomId`、`streamerId`、确认版本、数据单 ID 和审计版本的既有事实关系。
- 纯日期范围、数值格式化、排序 helper（迁出后无 comparison 业务依赖）。
- 数据单现有的来源版本与接播审计读取能力；不复制其计算或写入流程。
