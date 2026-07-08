# /live-comparison/interpret 后端服务设计

> ⚠️ **本计划已过时（superseded）**
>
> `POST /api/live-comparison/interpret` 接口仍然存在，但「老板 / 运营 / 主播」角色视图设计已被废弃。当前 `/live-comparison` 使用「直播数据 / 千川数据（实验）」数据源切换，由 `CombinedComparisonView` 和 `QianchuanComparisonView` 消费 interpret 数据。
>
> 当前架构见 `docs/modules/live-comparison.md` 和 `docs/modules/qianchuan-comparison.md`。
>
> 本文档保留仅作历史参考，不应作为实现依据。

> 最后更新：2026-06-26（已废弃）
> 状态：已过时，角色视图设计被当前数据源切换架构取代

## 1. 背景与目标

当前 `/live-comparison` 页面的数据聚合和图表渲染全部在前端完成，存在几个问题：

1. **AI 难以读取结论**：页面以图表为主，外部 AI 无法从 DOM 中稳定提取数字和口径。
2. **口径分散**：前端和后端可能使用不同的聚合方式，导致 AI 结论与页面显示不一致。
3. **角色视角未区分**：老板、运营、主播需要的信息密度和侧重点不同，但当前模板只按业务维度分，没有按角色分。

本设计新增 `POST /api/live-comparison/interpret` 接口，由后端统一完成：

- 按模板筛选、分组、聚合数据单
- 输出带口径说明的结构化指标
- 生成客观事实和异常标记（不是预设结论）
- 支持 `audience` 参数（boss/operator/host），让后端知道给谁看

## 2. 设计原则

1. **AI 可读优先**：响应结构是机器优先的，每个数字都带单位和口径；图表只是人类的可视化投影。
2. **口径一致**：interpret 服务独立实现查询/分组/聚合/异常检测，但**复用** `src/domain/live-data-sheet-metrics.js` 中的纯函数计算衍生指标，避免同一套数学逻辑写两遍。
3. **只给事实，不给结论**：`insights.facts` 只放可验证的事实和异常；`insights.questions` 是开放问题。真正的结论交给 AI 或用户自己下。
4. **角色绑定模板**：模板解决"对比什么"，角色解决"怎么看"。

## 3. 服务架构

```text
POST /api/live-comparison/interpret
        │
        ▼
┌─────────────────────────────────────┐
│  live-comparison-interpret-service  │
│  - 参数校验                          │
│  - 查询数据单 + 排班                 │
│  - 按模板筛选/分组/聚合              │
│  - 调用指标纯函数计算衍生指标         │
│  - 生成异常标记和开放问题             │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│  响应：metadata + summary + groups   │
│        + metricsSchema + insights    │
│        + rawSheets(可选)             │
└─────────────────────────────────────┘
```

新增/修改文件：

- `src/services/live-comparison-interpret-service.js`（新）
- `src/domain/comparison-metric-schema.js`（新）
- `src/routes/live-comparison.js`（增加 `POST /interpret`）
- `test/live-comparison-interpret.test.js`（新）
- `docs/plans/2026-06-26-live-comparison-interpret-design.md`（本文档）

## A. 数据聚合算法

### A.1 输入数据

interpret 服务从 repository 读取两类数据：

- **数据单（live_data_sheets）**：包含排班上下文、状态、`final_metrics`（已确认）或 `calculated_metrics`（未确认但已识别）。
- **排班（schedules）**：用于确认直播间、主播、账号、产品、时段等维度。

#### A.1.1 跨日期模板的数据范围

| 模板 | 日期参数 | 后端查询范围 |
|---|---|---|
| daily | `date` | 指定日期 1 天 |
| hostRace | `startDate`, `endDate` | 指定日期区间（默认 7 天） |
| accountRace | `startDate`, `endDate` | 指定日期区间（默认 7 天） |
| weekOverWeek | `date` | 本周日期 + 上周同一天 |

跨日期模板直接查询 `live_data_sheets` 表，不通过排班表反查历史场次。原因：数据单表本身保存了完整的直播间、主播、账号、时段等上下文，排班表可能被覆盖，不适合作为历史数据源。

### A.2 数据单筛选规则

只使用 `status = 'completed'` 的数据单。未确认、未开播、识别中的场次不参与对比，但在 `metadata.excludedSheets` 中说明原因和数量。

```javascript
function isInterpretableSheet(sheet) {
  return sheet.status === 'completed' && hasValidMetrics(sheet);
}
```

### A.3 指标取值链

每个数据单的指标按以下优先级取值：

1. `finalMetrics[key].value` —— 人工确认后的最终值
2. `calculatedMetrics[key].value` —— 系统计算值
3. `normalizedMetrics[key].value` —— OCR 标准化值
4. `null`

```javascript
function getActiveMetrics(sheet) {
  const sources = [
    sheet.final_metrics || sheet.finalMetrics || {},
    sheet.calculated_metrics || sheet.calculatedMetrics || {},
    sheet.normalized_metrics || sheet.normalizedMetrics || {},
  ];
  const result = {};
  for (const key of BASE_METRIC_KEYS) {
    for (const source of sources) {
      const value = numericValue(source[key]?.value);
      if (Number.isFinite(value)) {
        result[key] = { value };
        break;
      }
    }
  }
  return result;
}
```

### A.4 接播扣减

单场指标已经由现有流程在 `calculatedMetrics`/`finalMetrics` 中处理过接播扣减。interpret 服务**不做二次扣减**，只读取最终值。但要在 `metadata` 中标记哪些场次是接播场次，让 AI 知道数据口径。

### A.5 分组聚合

根据模板 `groupBy` 字段分组：

| 模板 | groupBy | 聚合方式 |
|---|---|---|
| daily | hostName | 同主播多场次累加 |
| hostRace | hostName | 同主播多场次累加 |
| accountRace | accountName | 同账号多场次累加 |
| weekOverWeek | weekLabel | 本周/上周分别累加 |

聚合规则：

```javascript
function aggregateGroup(sheets) {
  const sums = {};
  const totalDurationMinutes = sum(sheets.map(durationMinutes));

  for (const sheet of sheets) {
    const metrics = getActiveMetrics(sheet);
    for (const [key, metric] of Object.entries(metrics)) {
      if (isAdditiveMetric(key)) {
        sums[key] = (sums[key] || 0) + numericValue(metric.value);
      }
    }
  }

  // 衍生指标在聚合后重新计算
  const derived = deriveGroupMetrics(sums, totalDurationMinutes);

  return { sums: { ...sums, ...derived }, sheetIds: sheets.map(s => s.id) };
}
```

**关键规则：**

- 可加指标：`liveRevenue`, `netRevenue`, `qianchuanSpend`, `dealPeople`, `dealItems`, `refundAmount`, `cumulativeViewers`, `exposureCount`
- 不可加指标：`returnRate`, `viewConversionRate`, `exposureEntryRate`, `netRevenueRoi`, `averageOrderValue`, `gmvAverageOrderValue` 等**必须在分组累加后重新计算**
- 小时均指标：`hourlyExposure` 等用分组总计除以分组总时长

```javascript
const ADDITIVE_METRIC_KEYS = new Set([
  "liveRevenue", "netRevenue", "qianchuanSpend",
  "dealPeople", "dealItems", "refundAmount",
  "cumulativeViewers", "exposureCount"
]);

function isAdditiveMetric(key) {
  return ADDITIVE_METRIC_KEYS.has(key);
}
```

### A.6 复用现有纯函数

衍生指标计算复用 `src/domain/live-data-sheet-metrics.js` 中的 `deriveMetrics` 和 `buildFinalMetrics`：

```javascript
const { deriveMetrics } = require('../domain/live-data-sheet-metrics');

function deriveGroupMetrics(sums, totalDurationMinutes) {
  const base = Object.fromEntries(
    Object.entries(sums).map(([key, value]) => [key, { value }])
  );
  return deriveMetrics(base, { durationMinutes: totalDurationMinutes });
}
```

这样聚合后的 `netRevenueRoi`、`averageOrderValue`、`returnRate` 等和单场口径完全一致。

## B. 指标口径与元数据

### B.1 指标元数据结构

每个指标在响应中不仅有值，还有完整口径说明：

```json
{
  "metricsSchema": {
    "netRevenueRoi": {
      "key": "netRevenueRoi",
      "label": "净成交 ROI",
      "formula": "净成交金额 / 千川消耗",
      "unit": "multiple",
      "higherIsBetter": true,
      "module": "performance",
      "additive": false,
      "description": "每消耗 1 元千川广告费带来的净成交金额"
    },
    "returnRate": {
      "key": "returnRate",
      "label": "退款率",
      "formula": "退款金额 / 直播间成交金额 × 100%",
      "unit": "ratio",
      "higherIsBetter": false,
      "module": "performance",
      "additive": false,
      "description": "退款金额占 GMV 的比例"
    }
  }
}
```

### B.2 分组指标输出格式

```json
{
  "groups": [
    {
      "id": "host-刘洋",
      "label": "刘洋",
      "type": "host",
      "rank": 1,
      "sheetCount": 2,
      "sheetIds": [8, 9],
      "metrics": {
        "netRevenue": { "value": 35000, "unit": "currency" },
        "netRevenueRoi": { "value": 4.38, "unit": "multiple" },
        "returnRate": { "value": 0.12, "unit": "ratio" }
      },
      "flags": ["highestNetRevenue", "aboveAverageSpend"]
    }
  ]
}
```

### B.3 单位约定

| unit | 含义 | 显示示例 |
|---|---|---|
| `currency` | 人民币元 | ¥35,000.00 |
| `counter` | 计数 | 12,345 |
| `ratio` | 百分比 | 12.50% |
| `multiple` | 倍数 | 4.38 |
| `minutes` | 分钟 | 120 |

### B.4 指标来源说明

响应 `metadata` 中需要说明指标来源，让 AI 知道可信度：

```json
{
  "metadata": {
    "metricSource": "final_metrics",
    "metricSourceNote": "仅使用已确认数据单的 final_metrics；未确认场次已排除"
  }
}
```

## C. 异常检测规则

### C.1 设计原则

- 只检测**统计上显著**的异常，不做主观评价。
- 异常标记是事实标签，例如 `aboveAverage`、`belowAverage`、`highest`、`lowest`。
- 开放问题（questions）基于事实标签生成，但不是结论。

### C.2 检测规则

| 规则 | 触发条件 | 标签 |
|---|---|---|
| 冠军/垫底 | 某组在某指标上排名第一/倒数第一 | `highest{Metric}` / `lowest{Metric}` |
| 高于均值 | 值 > 均值 + 10% | `aboveAverage{Metric}` |
| 低于均值 | 值 < 均值 - 10% | `belowAverage{Metric}` |
| 显著异常 | 值偏离均值超过 30% | `significantlyAboveAverage` / `significantlyBelowAverage` |
| 数据缺失 | 某组的关键指标为 null | `missing{Metric}` |
| 时长异常 | 某组直播时长明显短于其他组（< 均值 50%） | `shortDuration` |

### C.3 生成开放问题

根据 `audience` 生成不同风格的问题：

```javascript
function generateQuestions(groups, facts, audience) {
  const questions = [];
  
  // boss: 关注 total 和排名突变
  if (audience === 'boss') {
    const top = facts.find(f => f.type === 'rank' && f.metric === 'netRevenue' && f.rank === 1);
    if (top) questions.push(`${top.group} 净成交最高（¥${format(top.value)}），但需结合 ROI 看效率。`);
  }
  
  // operator: 关注可干预异常
  if (audience === 'operator') {
    const anomalies = facts.filter(f => f.type === 'anomaly');
    for (const a of anomalies) {
      questions.push(`${a.group} 的 ${a.metricLabel} 为 ${format(a.value)}，比组内均值 ${a.benchmark} 偏离 ${a.deviation}，建议核实。`);
    }
  }
  
  // host: 关注个人 vs 平均/目标
  if (audience === 'host') {
    const hostName = params.hostName;
    const self = groups.find(g => g.label === hostName);
    if (self) {
      questions.push(`你的净成交为 ¥${format(self.metrics.netRevenue.value)}，在组内排名第 ${self.rank}。`);
      questions.push(`你的净成交 ROI ${self.metrics.netRevenueRoi.value} 与组内平均 ${avgRoi} 相比如何？`);
    }
  }
  
  return questions;
}
```

### C.4 异常示例

```json
{
  "insights": {
    "facts": [
      {
        "type": "rank",
        "metric": "netRevenue",
        "metricLabel": "净成交金额",
        "group": "刘洋",
        "groupType": "host",
        "rank": 1,
        "value": 35000
      },
      {
        "type": "anomaly",
        "metric": "returnRate",
        "metricLabel": "退款率",
        "group": "张三",
        "value": 0.28,
        "benchmark": 0.12,
        "deviation": "+133%",
        "direction": "significantlyAboveAverage"
      }
    ],
    "questions": [
      "张三的退款率 28%，显著高于组内平均 12%，是否需要核实售后或话术？",
      "刘洋净成交最高但 ROI 低于平均值，是否消耗结构有问题？"
    ]
  }
}
```

## 4. API 契约

### 4.1 请求

```http
POST /api/live-comparison/interpret
Content-Type: application/json
```

```json
{
  "template": "daily",
  "params": {
    "date": "2026-06-24",
    "roomName": "吹风机直播间",
    "accountName": "all"
  },
  "audience": "boss",
  "options": {
    "includeRawSheets": false,
    "includeInsights": true
  }
}
```

### 4.2 响应

```json
{
  "data": {
    "metadata": {
      "template": "daily",
      "params": { "date": "2026-06-24", "roomName": "吹风机直播间", "accountName": "all" },
      "audience": "boss",
      "generatedAt": "2026-06-26T15:30:00+08:00",
      "timezone": "Asia/Shanghai",
      "metricSource": "final_metrics",
      "metricSourceNote": "仅使用已确认数据单的 final_metrics；未确认场次已排除",
      "groupCount": 4,
      "totalSheets": 6,
      "excludedSheets": {
        "pending": 1,
        "notStarted": 0,
        "needsReview": 2
      }
    },
    "summary": {
      "liveRevenue": 125000,
      "netRevenue": 98000,
      "qianchuanSpend": 18000,
      "netRevenueRoi": 5.44
    },
    "groups": [ ... ],
    "metricsSchema": { ... },
    "insights": { ... },
    "rawSheets": [ ... ]
  }
}
```

### 4.3 错误响应

```json
{ "error": "缺少 template" }
{ "error": "template 无效" }
{ "error": "audience 必须是 boss/operator/host 之一" }
{ "error": "date 格式应为 YYYY-MM-DD" }
```

## 5. 前端消费方式

interpret 接口不是替代 `/api/live-data-sheets`，而是补充：

- `/api/live-data-sheets?date=...`：给数据单录入页面用，字段全、可编辑。
- `/api/live-comparison/interpret`：给对比/日报页面用，已聚合、带口径、带异常。

前端 `/live-comparison` 页面后续可逐步迁移：

1. 先用 interpret 接口渲染总览层和排名层（事实+异常）。
2. 诊断层图表仍用 interpret 返回的 `groups` 数据，但渲染逻辑不变。
3. 模板切换时，interpret 服务负责按模板重新聚合，前端只负责渲染。

## 6. 测试策略

### 6.1 单元测试

- `test/live-comparison-interpret.test.js`
- 覆盖：参数校验、聚合算法、衍生指标复用、异常检测、audience 问题生成。

### 6.2 关键测试场景

1. 同主播多场次的累加是否正确。
2. 接播场次是否只读 final_metrics，不做二次扣减。
3. 衍生指标是否在聚合后重新计算，且与单场口径一致。
4. 未确认/未开播场次是否正确排除。
5. 异常检测在只有 1 个组、2 个组、多个组时的行为。
6. 不同 audience 生成的问题是否不同。

## 7. 风险与边界

### 7.1 不在本次范围

- **PNG 截图导出**：用户明确不需要，保留交互性优势。
- **飞书推送**：当前 share 接口已用 OpenAPI 实现图片推送；interpret 接口只返回数据，不直接推送。
- **目标阈值配置**：异常检测先用"均值±百分比"占位；业务目标 ROI、退款率警戒线后续再配置化。
- **实时数据**：interpret 只读已确认的历史数据，不处理直播中数据。

### 7.2 关键风险

1. **数据质量依赖**：`netRevenue` 必须人工填写，缺失会直接影响排名和 ROI 计算。需要在响应中明确标记缺失场次。
2. **分组数量少时的异常检测**：只有 1-2 个组时，均值和异常意义不大，需要降级处理。
3. **性能**：单日数据单通常不超过 50 条，聚合计算在毫秒级；无需额外缓存。

## 8. 下一步

1. 实现 `src/domain/comparison-metric-schema.js`。
2. 实现 `src/services/live-comparison-interpret-service.js`。
3. 在 `src/routes/live-comparison.js` 注册 `POST /interpret`。
4. 编写 `test/live-comparison-interpret.test.js`。
5. 前端逐步迁移到 interpret 接口。
