# Wave 3 Architecture Review

更新日期：2026-08-18<br>
状态：`historical_review__implemented_in_1.1.220`

> 状态更新（2026-08-22）：下文保留 2026-08-18 的需求冻结快照。相关实现后来已随 `1.1.220` / `9cdd73b` 交付；当前实现与接口以稳定契约、模块文档和测试矩阵为准。

## 收口结论

Wave 3 的架构审查结论已冻结，但修正后的实现尚未开始，不能视为交付验收完成。它不是对旧模板对比页的渐进修补，而是以“来源独立、实际续播拓扑、稳定主播身份、证据优先”为边界进行替换。历史数据验收保持只读，不修改生产数据。

已确认的目标层级：

```text
日期范围 + 直播间(roomId) + source(live | qianchuan)
  -> 账号
    -> 日期（多日时）
      -> liveChain（从开播到下播的一条连续直播）
        -> 主播场次（同一主播的连续接播已合并）
          -> 来源数据单与审计版本
```

同一账号、同一直播间、同一日期，下播后再次开播是另一条 `liveChain`，必须可比较；只有直播数据单的 `predecessorSheetId` 指向有效前序数据单时才能归为同一链。`end/start` 只用于时间轴定位：相接而无前序关系必须拆链，有空档且有前序关系仍是同链。

## 已确认架构决策

| 决策 | 已确认处理 | 替换 / 删除边界 |
| --- | --- | --- |
| D-W3-001 | 服务端是千川派生指标和数据质量结果的唯一 owner；前端只格式化和渲染。 | 删除浏览器端千川公式 fallback。 |
| D-W3-002 | 连续直播的业务拓扑由直播数据单实际续播关系生成；千川在同一拓扑节点只挂自身指标、覆盖状态与审计。 | 千川缺来源保持 `missing_source`，不回填直播指标；不按千川时间或直播指标建立假链。 |
| D-W3-003 | 新 API 为 `GET /api/live-comparison/chains?source&startDate&endDate&roomId`。 | 删除旧 `/interpret`、模板注册、旧 loader 和前端兼容计算。 |
| D-W3-004 | 覆盖/待处理事实在链级返回 `included`、`pending`、`needs_review`、`missing_source`、`identity_unresolved` 与相关 ID。 | 不再静默过滤未完成或缺千川场次。 |
| D-W3-005 | URL、服务和分组唯一使用 `roomId`；展示使用名称快照。 | 不再用可变 `roomName` 作为筛选/归并 key。 |
| D-W3-006 | 直播与千川各自维护 metric contract，分别定义基础值、派生值、聚合语义与缺失语义。 | 不共享同名字段的兜底、拼接或公式。 |
| D-W3-007 | 自动异常解释、评分、均值/排名/阈值与建议不属于 Wave 3。 | 删除 `insights` 生成及其前端消费；以后单独设计。 |
| D-W3-008 | 新树表使用 `LiveChainTreeTable`；只可复用无业务语义的排序、格式化工具。 | Wave 3 不复用旧两层 `DataTable`，也不重构其他模块的表格。 |
| D-W3-009 | 删除旧 `/share`、截图、飞书图片发送服务和旧图表模板依赖。 | 未来导出从新 API 单独设计，不保留兼容接口。 |
| D-W3-010 | 主播详情与 `/streamers/:streamerId` 使用稳定身份；可解析行通过 `schedule_entries.streamer_id` 归集。 | 删除姓名路由和 `listByHostName` 详情查询；历史未确认行保留证据但不进入主播汇总。 |
| D-W3-011 | 直播、千川各自展示来源数据和审计链；关联另一来源只提供跳转。 | 删除混合 `buildSessionSummaryValues` 与“直播入口加载千川”的场次对象。 |
| D-W3-012 | 分析模块拆为 `/live-comparison`（连续直播链）和 `/streamer-comparison`（主播时段）。 | 删除单一“数据对比”入口承担两种粒度的设计；主播详情仅提供上下文跳转。 |
| D-W3-013 | 主矩阵只允许 2–4 条 `topology confirmed` 且当前来源每个主播段均 `included` 的记录。 | 待补录、缺来源、拓扑未确认留在候选地图和证据入口，不伪装为可比数据。 |

## 证据与风险

| ID | 级别 | 代码证据 | 冻结处理 |
| --- | --- | --- | --- |
| A-W3-001 | P0 | `src/services/live-comparison-interpret-service.js:407-452` 先读取直播单，再通过 `joinLiveAndQianchuanSheets()` 将千川单关联并过滤；`src/services/comparison/sheet-metric-reader.js:134-197` 以直播单为循环起点。 | 以来源独立 repository adapter 替换；有效千川单不再依赖直播单存在。 |
| A-W3-002 | P0 | `frontend/dashboard/src/comparison/api.js:109-168` 以“prefer Qian fallback live”构造 canonical metrics；`qianchuanComparisonModel.js:227-321` 在浏览器重复派生千川指标。 | 服务端唯一计算；前端删除所有计算和跨源 fallback。 |
| A-W3-003 | P1 | `src/routes/live-comparison.js:5-50` 暴露 `/interpret` 与按姓名的 `/hosts/:hostName/sessions`；`template-registry.js` 将数据形态绑定到旧模板。 | 原子替换为 `chains` 和 `streamerId` 详情 API。 |
| A-W3-004 | P1 | `live_data_sheets` 通过 `predecessor_sheet_id` 与 `continuation_mode` 记录接播；旧 comparison service 只做模板分组，无法表达整场直播链。 | 服务端建立连续链与主播场次，前端递归展示真实层级。 |
| A-W3-005 | P1 | `live-data-sheet-repository.js:63-79` 直接 `WHERE host_name = $1`；`schedule_entries.streamer_id`、别名与身份问题表已存在于 `migrations.js:432-472`。 | stable ID 唯一归集；不确定身份显示证据。 |
| A-W3-006 | P0 | `src/services/comparison/live-chain-model.js:187` 以 `current.endAtMinute === sheet.startAtMinute` 合链，未读取 `predecessorSheetId`。水泵历史样本存在同账号、同日、时间相接但前序根不同的独立场次。 | 替换为实际前序边建链；缺关系返回 `topology_unconfirmed`，不使用时间兜底。 |

## 明确不做

- 不实现异常解释、评分、均值/排名基线或行动建议。
- 不改动数据单的插件上传、OCR 补录、人工字段修正和审计写入流程。
- 不在 Wave 3 重构千川素材、评论分析或无关模块的共享表格。
- 不做新的对比截图、导出或飞书推送；这些功能须基于新 contract 另行设计。

## 三条脱敏历史黄金样本验收

真实来源通过只读接口提取后，主播、账号、直播间、数据单和排班 ID 全部替换；仅保留业务日期、时段连续性、状态与 `finalMetrics` 数值。可重复测试 fixture 位于 `test/fixtures/wave-3-historical-golden-samples.json`，提取器为 `scripts/capture-wave-3-historical-golden-samples.js`。

| 样本 | 真实历史形态（脱敏） | 断言结果 |
| --- | --- | --- |
| W3-HIST-01 | 2026-08-01，直播来源，四段 `completed` 且前序关系连续。 | 合并为 1 条 `liveChain`（08:00–16:00）；聚合 `finalMetrics.liveRevenue=15075`，且不读取千川字段。 |
| W3-HIST-02 | 2026-08-01，直播来源，同一账号 17:47 下播、20:00 重开。 | 拆为两条可比较链：16:00–17:47 与 20:00–24:00，未因同日同账号误合并。 |
| W3-HIST-03 | 2026-06-30，千川来源，两条排班有已完成直播单，但没有对应千川数据单。 | 生成 2 条 `missing_source` 证据；千川指标为空，禁止回退读取直播数据。 |

现有三条样本是历史验收基线，但不足以关闭新的拓扑实现 Gate：还必须新增“时间相接无前序关系”和“有空档有效前序关系”两个反例。旧的全量测试结果不能证明本次冻结修订已实现。

## Delivery 顺序

1. 建立双来源 metric contract、source adapter 与链路聚合 pure model。
2. 增加 roomId 范围查询、`chains` route 和 `streamerId` 主播详情 query。
3. 删除旧 comparison route/service/template/insights/混合证据链路。
4. 先替换纯时间合链为实际续播拓扑，扩展 `chains` contract，并补正反例测试。（待实施）
5. 实施直播对比与主播对比两个工作面，重做账本、来源专属审计展开及 stable-ID 主播详情跳转。（待实施）
6. 跑更新后的黄金样本、全量测试、构建和 Light/Dark 多视口验收后，才可申请部署授权。（待实施）
