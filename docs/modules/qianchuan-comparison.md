# 千川数据对比模块

更新日期：2026-07-08

## 1. 模块职责

千川数据对比模块负责把已确认的千川数据单组织成经营视图，让运营/管理者按直播间、账号、主播维度查看千川侧的投放效果、成交效率与售后风险。

只负责：

- 按日期范围、直播间、主播聚合千川数据单。
- 区分整体 / 大号 / 小号账号拆分。
- 计算千川派生指标（ROI、GPM、退款率、转化率等）。
- 标记千川侧异常数据。
- 提供主播汇总 → 单场明细 → 单场详情页的下钻路径。

不负责：

- 生成或修改千川数据单（归属 `qianchuan-data` 模块）。
- 分析单个素材明细（归属 `qianchuan-materials` 模块）。
- 用千川数据覆盖或替代直播数据口径。
- 直播数据对比（归属 `live-comparison` 模块的 `CombinedComparisonView`）。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 / 管理者 |
| 页面入口 | `/live-comparison`，数据来源切换为「千川数据（实验）」 |
| API 前缀 | `/api/live-comparison` |
| Primary action | 看清当前范围千川投放表现、异常和可追溯单场证据 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 千川数据单 | `qianchuan_data_sheets.finalMetrics` | 只读取状态为 `completed` 的千川数据单 |
| 场次上下文 | 排班 + 直播数据单 | 用于关联主播、直播间、账号、时段 |
| 异常规则 | `frontend/dashboard/src/comparison/anomalyThresholds.js` | 退款率阈值、ROI 阈值等 |
| 派生指标 | 前端 `qianchuanComparisonModel.js` + 后端 `qianchuan-operator-metrics.js` | 两边各自按需重算，以各自消费侧为准 |

## 4. 核心规则

### 数据源隔离

- 千川数据对比只读千川数据单，不读取直播数据单的成交/退款字段。
- 缺少千川数据单的场次不进入千川对比视图。
- 当前视图右上角明确标注「千川数据（实验）」，避免与直播数据对比混淆。

### 汇总层级

1. 整个直播间（overall）。
2. 大号 / 小号账号拆分。
3. 主播汇总表 / 每小时效率表。
4. 单场明细（行内展开）。

### 聚合与派生

后端 `qianchuan-operator-metrics.js` 负责：

- 按 `hostName` 分组聚合。
- 对可加指标求和。
- 计算派生指标：`qianchuanPaymentRoi`、`qianchuanNetRevenueRoi`、`qianchuanGpm`、退款率、转化率等。

前端 `qianchuanComparisonModel.js` 再次归一化并 enriched 异常字段，确保表格展示口径一致。

### 异常规则

当前异常判定：

- 缺少千川消耗、整体成交金额、净成交金额。
- 千川消耗 / 成交金额为负。
- 1 小时退款率或直播间退款率超过阈值。
- 有消耗但支付 ROI < 1。
- 有消耗但成交金额为 0。

异常行/单元格标红，汇总卡显示异常数量。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| frontend view | `frontend/dashboard/src/comparison/views/QianchuanComparisonView.jsx` | 千川数据对比页面编排、直播间筛选、汇总卡、表格组合 |
| frontend model | `frontend/dashboard/src/comparison/qianchuanComparisonModel.js` | 千川对比行归一化、汇总计算、异常 enriched |
| data loader | `frontend/dashboard/src/comparison/dataLoaders.js` | `loadQianchuanComparisonData` 请求封装 |
| route | `src/routes/live-comparison.js` | `/api/live-comparison/interpret` HTTP 边界 |
| interpret service | `src/services/live-comparison-interpret-service.js` | 模板路由与参数校验 |
| template registry | `src/services/comparison/template-registry.js` | `qianchuanOperator`、`qianchuanOperatorSlot` 模板配置 |
| metrics aggregation | `src/services/comparison/qianchuan-operator-metrics.js` | 千川指标聚合与派生计算 |
| repository | `src/db/repositories/qianchuan-data-sheet-repository.js` | 千川数据单 SQL 查询 |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/live-comparison/interpret` | 千川对比核心接口，template 传 `qianchuanOperator` 或 `qianchuanOperatorSlot` |
| GET | `/api/live-comparison/hosts/:hostName/sessions` | 查询主播历史直播场次（单场详情页使用） |

请求示例：

```json
{
  "template": "qianchuanOperator",
  "params": {
    "startDate": "2026-06-20",
    "endDate": "2026-06-27"
  },
  "audience": "operator"
}
```

响应约定：

- 成功：`{ data: { summary, groups, ... } }`
- 失败：`{ error: "可读错误" }`

## 7. 前端展示

### 复用组件

- `DataTable`：主播表现表、每小时效率表，支持排序、固定列、列设置、父子行展开、异常标红。
- `CoverageText`：日期范围、时段覆盖等长字段摘要。
- `SessionDetailLink`：子行单场详情跳转。

### 页面结构

1. **顶部蓝色提示区**：说明当前为「千川数据（实验）」数据源，与直播数据独立。
2. **直播间筛选标签**：横向标签切换直播间，显示各直播间场次数量；默认选中首个有数据的直播间，不再写死。
3. **整体汇总卡**：整个直播间 + 大号/小号拆分，展示成交金额、消耗、ROI、退款率等；复用通用 `AccountSummary` 组件。
4. **千川主播表现表**：父行主播累计，展开子行单场明细。
5. **千川每小时效率表**：父行主播单位时间产出，展开子行单场每小时效率。

### loading / empty / error / partial / success

当前实现主要依赖 `App.jsx` 的全局 loading 骨架屏和全局 error banner。模块自身状态覆盖不完整，已知缺口：

| 状态 | 当前表现 | 待补齐 |
| --- | --- | --- |
| loading | 全局骨架屏 + 来源级 loading | 已覆盖 |
| empty | 「暂无汇总数据」纯文本 | 区分无排班/无千川单/筛选为空，给出主操作 |
| error | 全局 error banner | 支持「仅重试千川数据」的局部恢复 |
| partial | 直接过滤缺失千川单的场次 | 顶部提示条告知用户哪些场次未计入，引导补录 |
| success | 无反馈 | 顶部显示「更新于 HH:MM:SS」时间戳 |

### 设计债务（来自设计评审）

1. ✅ **首屏冗余**：4 个指标分组说明区已移除，避免与表格列重复。
2. **汇总卡信息过载**：保留 7 个核心千川指标，后续可视优先级再收敛。
3. ✅ **默认直播间写死**：`useState("吹风机直播间")` 已改为 `useState("")`，默认回退到首个有数据的直播间。
4. ✅ **组件重复**：`QianchuanAccountSummary` 已删除，统一复用通用 `AccountSummary` 组件，通过 `metrics` 配置区分直播/千川指标。
5. ✅ **响应式/可访问性**：直播间筛选按钮已补 `aria-pressed`；汇总卡与表格已使用响应式网格。
6. ✅ **数据时效**：页面顶部显示「更新于 HH:MM:SS」时间戳。

## 8. 测试

修改本模块后优先运行：

```powershell
node --test test\qianchuan-operator-metrics.test.js test\live-comparison-interpret.test.js
node --test test\comparison-frontend-contract.test.js
```

涉及千川数据单字段时加跑：

```powershell
node --test test\qianchuan-sheet-metrics.test.js test\qianchuan-data-sheet-service.test.js
```

涉及前端视觉或交互时，还要浏览器验证桌面和移动端。

## 9. 新功能添加指南

新增千川对比字段：

1. 更新 `docs/data-contract.md`。
2. 后端：在 `src/domain/comparison-metric-schema.js` 标记为可加指标；在 `qianchuan-operator-metrics.js` 补充聚合/派生逻辑。
3. 前端：在 `frontend/dashboard/src/qianchuan-data/lib/metrics.js` 增加 `QIANCHUAN_METRIC_META`；在 `qianchuanComparisonModel.js` 增加字段分组或表格列配置。
4. 更新 `comparison-frontend-contract.test.js`。

新增异常规则：

1. 确认业务含义。
2. 在 `qianchuanComparisonModel.js` 的 `buildQianchuanAnomalyReasons` 中添加判定。
3. 同步更新 `anomalyThresholds.js` 阈值。
4. 测试异常字段标红和汇总卡异常计数。

## 10. 已知风险

- **口径混淆**：千川「整体成交金额」与直播「GMV」概念相近但来源不同，UI 必须持续明确标注「千川」。
- **缺失场次不可见**：当前直接过滤缺少千川单的场次，运营可能意识不到数据缺口。
- **前后端重复计算**：`qianchuan-operator-metrics.js` 和 `qianchuanComparisonModel.js` 都计算派生指标，修改时必须两边同步或明确分工。
- **表格列过多**：移动端体验差，依赖 `DataTable` 横向滚动；关键列已固定左侧。
