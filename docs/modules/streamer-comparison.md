# 主播对比模块

更新日期：2026-08-19
状态：已部署并验收（1.1.190）

## 1. 模块职责

「主播对比」是分析模块的独立只读工作面，路由为 `/streamer-comparison`。运营先查看一位主播在当前范围内的完整档案，再选择最多三位主播，以同一来源、日期、直播间和可选账号范围并列比较。

它不负责排班、数据单上传、OCR 补录、人工核算、版本采用或评分。数据单的所有写流程仍留在直播/千川数据单模块。

## 2. 范围与身份口径

请求范围固定为：`source + startDate + endDate + roomId + accountName?`。账号仅是可选精确过滤条件；未选择时允许跨账号汇总，不将账号做成强制标签页。

服务端必须先对完整范围构建直播实际续播链，再按稳定 `streamerId` 归集。`hostName` 只用于展示快照，身份未确认的场次保留在直播对比的链证据中，但不能进入主播名册、档案或比较矩阵。

直播和千川严格各自读取来源数据单。千川缺失显示“待补录”，不得以直播字段、旧缓存或零值伪装补齐。

## 3. 页面层级

```text
范围：来源 / 日期 / 直播间 / 可选账号
  -> 主播名册：聚焦一位，勾选 1–4 位
    -> 主播档案：四组来源专属指标
    -> 主播维度对比：同一指标组横向比较
    -> 历史接班场次 DataTable：完整链、数据单引用、全量当前来源字段
```

历史表一行是一个「主播接班场次」：同一主播在同一连续直播链内的连续数据单合并。每行保留完整链的所有主播时段、来源数据单 ID 与排班 ID；激活行跳转到所属直播或千川数据单复核。表格复用共享 `DataTable`，保持排序、列设置、固定列和横向滚动。

`/streamers/:streamerId` 只负责带 `focusStreamerId` 深链到该页面，并保留返回主播管理页的上下文；它不再维护独立详情读模型。

## 4. 接口与实现边界

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| route | `src/routes/streamer-comparison.js` | 适配 `GET /api/streamer-comparison/overview` 参数和错误。 |
| service | `src/services/streamer-comparison-service.js` | 在同一范围快照输出名册、档案、历史场次和覆盖事实；不做逐主播查询。 |
| 链拓扑 | `src/services/live-comparison-chains-service.js` | 读取完整范围的直播拓扑、当前来源和排班证据。 |
| schema | `frontend/dashboard/src/comparison/comparisonMetricSchema.js` | 直播/千川四组指标、格式和字段顺序的唯一前端定义。 |
| 页面 | `frontend/dashboard/src/streamer-comparison/StreamerComparisonPage.jsx` | 使用 `DateRangeFilter`、`DataTable` 和 schema 渲染；不在浏览器计算公式。 |

接口返回 `roster[]`、`selectedProfiles[]`、`focusedProfile`、`history[]`、`coverage` 和 `identityUnresolvedCount`。最多返回四位已选主播的档案与一位聚焦主播的历史行，防止按全体主播下发完整历史。

## 5. 验收

```powershell
node --test test\streamer-comparison-service.test.js test\streamer-comparison-route.test.js test\comparison-frontend-contract.test.js test\wave-3-historical-golden-samples.test.js
npm run build:dashboard
```

脱敏历史样本必须覆盖：连续接播且主播交接、同日下播后重开、千川来源缺失。视觉验收覆盖单人、2–4 人、空态、保留旧数据的刷新错误、身份未确认和千川待补录，以及 1440 / 900 / 390 三档视口和 Light / Dark 主题。
