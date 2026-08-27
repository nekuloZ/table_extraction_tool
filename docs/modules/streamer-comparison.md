# 主播对比模块

更新日期：2026-08-27
状态：生产基线为 `1.1.230 / 4015967`；本文描述最新开发契约

## 1. 模块职责

路由 `/streamer-comparison` 是一个只读分析工作面：先选直播间（品），再从该直播间的主播名册中选择比较对象。它提供两种方式：

- **主播对比**：在同一当前范围并列比较 2–4 位主播。
- **主播自比**：选择 1 位主播，将当前范围与紧邻的等长上一自然日周期比较。

模块不负责排班、数据单上传、OCR 补录、人工核算、评分或版本采用；写入仍在直播/千川数据单模块完成。

## 2. 范围、身份与缺失口径

请求范围为 `source + startDate + endDate + roomId + streamerIds`，其中 `roomId` 是直播间（品）的稳定标识，`streamerId` 是主播的稳定身份；`hostName` 仅为展示快照，不能用来聚合或匹配。

自比由服务端严格校验真实日期，当前范围最多 31 个自然日，并返回 `comparison.currentRange`、`comparison.baselineRange` 和可用性。当前期或上一期没有场次时，保留另一期间的账号、场次和时段证据，缺失不填 `0`，也不计算虚假的差值或相对变化。

账号先按 `accountId` 对齐；只有双方都没有 ID 时，才可按同一 `roomId + accountName` 回退。ID 冲突或一侧缺 ID 必须保留为不可比证据。账号行使用稳定 `accountKey`，历史场次使用稳定 `historyKey`。

稳定 `actual_streamer_id` 缺失的场次不进入主播聚合，但 `overview` 和 `availability` 都会返回 `identityUnresolved`：按实际直播场次分组，并列出其来源数据单与 `identityTargetLiveSheetId`。页面把它作为可展开的待办面板；“补充实际主播”只深链到既有直播数据单编辑器，保存后回到原比较条件并重新读取结果，绝不按主播显示名自动归属。

## 3. 页面流与数据展示

```text
直播间（品） -> 比较方式与主播名册 -> 来源与日期范围 -> 场次可用性 -> 开始/更新对比
  -> 主播总览（自比为个人总览） / 按账号 / 按场次 / 按时段
  -> 待确认归属（如有，展开后补充实际主播） -> 历史场次数据 DataTable
```

完整主播名册由排班服务提供，最多选择数量只约束当前草稿，不能把名册截断为四人。页面在直播间、来源与日期范围都有效后调用 `/availability`：`confirmed` 仅表示稳定 `streamerId` 且存在至少一张 `included` 来源数据单；`none`、`pending`、`needs_review`、`missing_source` 均不能伪装成 0 场。主播对比需要每位已选主播至少一场已确认数据；主播自比需要当前范围至少一场已确认数据。若上一周期没有已确认场次，页面进入“当前范围表现”，保留当前证据但不计算或伪造差值。

四个维度均复用共享 `DataTable` 和 `comparisonMetricSchema` 的完整来源字段；默认显示全部字段，按“比较范围 / 经营结果 / 流量与转化 / 效率与成本 / 每小时效率”分组表头。表内筛选即时生效，不重新请求数据：按维度展示主播、账号、比较周期、开播时段或日期；筛选结果为零时可一键清空。列标题支持升序/降序排序并显示当前方向。自比将每项指标组织为“当前、前期、变化、环比”两行单元格，左侧固定“主播 / 周期”上下文。按时段固定为 2 小时段；自比会显示两期的排除数量和原因。历史表一行是一个主播在同一连续直播链内的接班场次，包含逐段来源数据单和排班证据，并在自比时标明所属周期；单段完整证据直接跳转，多段或不完整证据先在选择器中明确选择，零段可打开证据不提供行点击。移动端保持完整表格与固定上下文，并提供横向滑动提示。

百分比指标展示百分点差与相对变化；金额、计数和 ROI 展示绝对差与相对变化。前期为 0 时明确显示“相对变化未计算”。浏览器只渲染服务端给出的 `comparisonMetrics`，不自行重算业务公式。

## 4. 实现边界

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| route | `src/routes/streamer-comparison.js` | 适配 `mode=inter|self` 和请求错误。 |
| service | `src/services/streamer-comparison-service.js` | 读取两个周期、对齐账号/时段、返回名册、四类聚合和历史证据；不做 N+1 查询。 |
| 日期范围 | `src/services/live-comparison-chains-service.js` | 严格日期校验和等长上一周期计算。 |
| schema | `frontend/dashboard/src/comparison/comparisonMetricSchema.js` | 直播/千川字段、格式和字段顺序的唯一前端定义。 |
| 页面 | `frontend/dashboard/src/streamer-comparison/StreamerComparisonPage.jsx` | 以已应用请求为读取快照；切换分析 tab 不重新请求 overview。 |

## 5. 状态与验收

页面明确区分初始引导、加载、可恢复错误、当前期无场次、身份不可对齐和千川待补录。待确认归属为零时不显示面板；存在时显示实际“场次 / 数据单”计数，键盘可展开，补录后以状态消息和焦点反馈剩余数量。已有成功结果在刷新失败时保留，避免把历史结果伪装成新结果。

```powershell
node --test test\comparison-frontend-contract.test.js test\streamer-comparison-service.test.js test\streamer-comparison-route.test.js
node --test test\live-comparison-chains-service.test.js test\live-comparison-route.test.js
npm --prefix frontend/dashboard run build
npm run verify:frontend-design:smoke
```

视觉 smoke 使用 Puppeteer 真浏览器，在桌面和移动视口加载“主播对比”和“主播自比”，各自切换四个维度并保存截图；同时断言切换 tab 不会额外请求 `/api/streamer-comparison/overview`。
