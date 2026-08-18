# 数据对比与主播详情模块

更新日期：2026-08-18
状态：Wave 3 Delivery 进行中，未部署

## 1. 模块目的

数据对比是只读核对工具：按日期范围和直播间，展示每个账号从开播到下播的连续直播链，并保留每一段主播场次和对应来源数据单。它提供对比与证据，不提供自动评价。

```text
source + 日期范围 + roomId
  -> 账号
    -> 日期
      -> 连续开播链（下播后再次开播即为另一条）
        -> 主播场次（连续接播保留在同一链）
          -> 来源数据单 -> 按需审计版本
```

## 2. 已冻结的边界

| 范围 | 约束 |
| --- | --- |
| 直播与千川 | 各自只读自己的数据单与 metric contract；同名字段不 fallback、不拼接。 |
| 指标计算 | 服务端负责派生、汇总与缺失语义；浏览器只格式化和渲染。 |
| 连续直播 | 仅直播数据单有效 `predecessorSheetId` 前序边可合为一条链；时间只用于定位。时间相接但无前序必拆，有空档但有效前序仍同链。 |
| 主播身份 | 路由与归集仅使用 `streamerId`；名称是展示快照。身份未确认行保留为证据，不进入主播详情汇总。 |
| 审计 | 每个来源数据单显示状态和前序数据单；展开时才从所属数据单模块读取版本、OCR 修正或接播扣减审计。 |
| 不做 | 自动异常解释、评分、均值/排名、阈值和可执行建议不属于 Wave 3。 |

数据单的插件上传、OCR 补录、人工字段修正、历史恢复和“整链重开”仍由数据单模块负责；对比页不得反向写入或复制这些流程。

## 3. 接口与前端

| 层级 | 实现 | 职责 |
| --- | --- | --- |
| route | `src/routes/live-comparison.js` | 只接收 `source`、日期、`roomId` 和可选 `streamerId` 路径参数。 |
| service | `src/services/live-comparison-chains-service.js` | 数据库范围查询、缺失来源补位、链级覆盖状态。 |
| domain | `src/domain/comparison/source-metric-contracts.js`、`src/services/comparison/live-chain-model.js` | 来源字段合同和无 I/O 的连续链聚合。 |
| shell | `frontend/dashboard/src/comparison/App.jsx` | 来源切换、范围选择和手动刷新；没有浏览器端公式或 payload 缓存。 |
| 树表 | `frontend/dashboard/src/comparison/components/LiveChainTreeTable.jsx` | 专用于真实层级，不复用旧 `DataTable`。 |
| 审计读取 | `frontend/dashboard/src/comparison/sheetReviewApi.js` | 展开具体来源单后读取各自 `/review`，无跨源读取。 |
| 主播详情 | `frontend/dashboard/src/views/StreamerDetailView.jsx` | `/streamers/:streamerId` 复用同一只读树，只请求该稳定身份。 |

接口为：

- `GET /api/live-comparison/chains?source&startDate&endDate&roomId`
- `GET /api/live-comparison/streamers/:streamerId/sessions?source&startDate&endDate&roomId`

旧 `/share`、`/interpret`、`/hosts/:hostName/sessions` 和 `/live-comparison/session/:sheetId` 已删除，不保留兼容层。

## 4. 状态与证据

链及数据单可显示 `included`、`pending`、`needs_review`、`missing_source`、`identity_unresolved`。未完成、缺来源和身份未确认都不能静默丢弃。

接播在审计中显示“本场累计值 → 前序值 → 系统计算值”。历史 OCR 修正显示“OCR 原值 → 修正值 → 前序值 → 系统计算值”。审计版本属于原来源数据单，只在展开时加载，避免范围查询携带全量版本载荷。

## 5. 验收

```powershell
node --test test\comparison-chains-frontend-model.test.js test\comparison-frontend-contract.test.js test\comparison-source-contracts.test.js test\live-comparison-chains-service.test.js test\live-comparison-route.test.js
npm run build:dashboard
```

发布前还需：三条脱敏历史黄金样本（连续接播、同日下播再开播、缺千川或身份未确认）、桌面/窄屏/移动端及 Light/Dark 主题实测。未完成这些 gate 前不得部署。
