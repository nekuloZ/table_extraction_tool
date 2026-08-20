# 直播对比模块

更新日期：2026-08-18
状态：Wave 3 直播对比已发布；主播档案与跨主播指标比较由独立「主播对比」模块负责

## 1. 模块目的

直播对比是只读核对工具：按日期范围、直播间和可选账号先比较整体与各账号总值，再在同一选择面手动挑选全范围的连续直播链，并保留每一段主播场次和对应来源数据单。它提供场次链对比与证据，不提供自动评价。

```text
source + 日期范围 + roomId
  -> 直播间总计（当前范围的已确认来源数据）
    -> 账号总计（经营结果 / 流量与转化 / 效率与成本 / 每小时效率）
      -> 日期 / 账号 / 连续开播链（少量场次直接画链图；下播后再次开播即为另一条）
        -> 主播场次（单选链时可横向对比链内主播时段；连续接播保留在同一链）
          -> 来源数据单 -> 按需审计版本
```

## 2. 已冻结的边界

| 范围 | 约束 |
| --- | --- |
| 直播与千川 | 各自只读自己的数据单与 metric contract；同名字段不 fallback、不拼接。 |
| 指标计算 | 服务端负责派生、范围总计、账号总计与缺失语义；浏览器只格式化和渲染。比率、ROI、客单价和每小时指标都由范围基础值/总时长重新计算，不能相加或平均场次派生值。 |
| 连续直播 | 仅直播数据单有效 `predecessorSheetId` 前序边可合为一条链；时间只用于定位。时间相接但无前序必拆，有空档但有效前序仍同链。 |
| 主播身份 | 链内身份仅使用 `streamerId`；名称是展示快照。身份未确认行保留为证据，不进入独立的主播对比汇总。 |
| 链图与链内主播对比 | 当前范围不超过 12 条链时，直接在同一张日期 / 账号 / 时段链图中手动选择，可跨账号对比；超过才改为默认显示全部账号的紧凑选择列表，并允许按账号缩窄。单选一条链先显示该链完整指标；若含多位主播，再以该链的 `hostSessions` 比较各主播时段的当前来源指标；这不是独立的“主播对比”页面。 |
| 审计 | 每个来源数据单显示状态和前序数据单；展开时才从所属数据单模块读取版本、OCR 修正或接播扣减审计。 |
| 不做 | 自动异常解释、评分、均值/排名、阈值和可执行建议不属于 Wave 3。 |

数据单的插件上传、OCR 补录、人工字段修正、历史恢复和“整链重开”仍由数据单模块负责；对比页不得反向写入或复制这些流程。

## 3. 接口与前端

| 层级 | 实现 | 职责 |
| --- | --- | --- |
| route | `src/routes/live-comparison.js` | 只接收 `source`、日期、`roomId` 和可选精确 `accountName`。 |
| service | `src/services/live-comparison-chains-service.js` | 数据库范围查询、缺失来源补位、直播间总计、账号总计与链级覆盖状态。 |
| domain | `src/domain/comparison/source-metric-contracts.js`、`src/services/comparison/live-chain-model.js` | 来源字段合同和无 I/O 的连续链聚合。 |
| shell | `frontend/dashboard/src/comparison/App.jsx` | 来源切换、范围选择和手动刷新；没有浏览器端公式或 payload 缓存。 |
| 对比工作面 | `frontend/dashboard/src/comparison/components/LiveComparisonWorkspace.jsx` | 账号总计四组指标矩阵、全范围场次链图（超过 12 条才使用默认全部账号的紧凑列表）、单链内主播时段对比、跨链对比与按需审计；范围变化不自动选入场次。 |
| 审计读取 | `frontend/dashboard/src/comparison/sheetReviewApi.js` | 展开具体来源单后读取各自 `/review`，无跨源读取。 |
| 主播档案 | [主播对比模块](streamer-comparison.md) | `/streamers/:streamerId` 深链到独立 `/streamer-comparison`，不在本模块添加主播详情分支。 |

接口为：

- `GET /api/live-comparison/chains?source&startDate&endDate&roomId&accountName?`

`chains` 响应新增 `summary.roomTotal` 和 `summary.accountTotals[]`。`accounts -> dates -> chains` 仍只承担明细与证据，不再是范围对比的首屏入口。

直播与千川的汇总矩阵均固定为「经营结果、流量与转化、效率与成本、每小时效率」四组。千川每小时指标以当前范围内已确认千川数据单的总时长重算，不从直播来源取时长或成本字段。

旧 `/share`、`/interpret`、`/hosts/:hostName/sessions`、`/streamers/:hostName` 和 `/live-comparison/session/:sheetId` 已删除，不保留兼容层。

## 4. 状态与证据

链及数据单可显示 `included`、`pending`、`needs_review`、`missing_source`、`identity_unresolved`。未完成、缺来源和身份未确认都不能静默丢弃。

接播在审计中显示“本场累计值 → 前序值 → 系统计算值”。历史 OCR 修正显示“OCR 原值 → 修正值 → 前序值 → 系统计算值”。审计版本属于原来源数据单，只在展开时加载，避免范围查询携带全量版本载荷。

切换 Wave 3 实际链入口前，必须用受控发布任务先对实际数据单链进行干跑：

```powershell
node scripts\rebuild-actual-chain-metrics.js --start-date 2026-08-17 --end-date 2026-08-17
```

干跑不会写入数据库；任何 `skipped` 链（端点歧义、未确认或来源版本不完整）都必须先修正。确认全部链可安全重建后才显式执行：

```powershell
node scripts\rebuild-actual-chain-metrics.js --start-date 2026-08-17 --end-date 2026-08-17 --apply
```

任务按实际链事务化写入 `calculated_metrics`、`final_metrics` 与新的 `system_recalculation` 当前版本；单链失败整体回滚并停止后续链。原始插件/OCR/人工输入版本及已确认状态保持不变。

## 5. 验收

```powershell
node --test test\comparison-chains-frontend-model.test.js test\comparison-frontend-contract.test.js test\comparison-source-contracts.test.js test\live-comparison-chains-service.test.js test\live-comparison-route.test.js test\wave-3-historical-golden-samples.test.js
npm run build:dashboard
```

发布前还需：三条脱敏历史黄金样本（连续接播、同日下播再开播、缺千川或身份未确认）、桌面/窄屏/移动端及 Light/Dark 主题实测。未完成这些 gate 前不得部署。
