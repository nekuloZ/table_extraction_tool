# 数据对比与主播详情模块

更新日期：2026-07-08

## 1. 模块职责

数据对比模块负责把已确认的数据单整理成经营视图：整体汇总、账号拆分、主播表现、每小时效率、异常核对和单场证据。

只负责：

- 按日期、直播间、账号、主播等维度做汇总。
- 区分直播数据源和千川数据源。
- 展示整体 / 大号 / 小号拆分。
- 展示主播详情中的直播天数、场数、直播时长和所有历史场次。
- 标记异常并高亮异常字段。
- 提供单场详情入口。

不负责：

- 修改原始数据单。
- 用千川数据补直播数据。
- 用直播数据兜底千川数据。
- 承载所有核对明细；核对应回到数据单或单场详情。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 管理者 / 运营 / 主播 |
| 页面入口 | `/live-comparison`、`/streamers/:hostName`、`/live-comparison/session/:sheetId` |
| API 前缀 | `/api/live-comparison` |
| Primary action | 看清当前范围表现、异常和可追溯单场证据 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 直播数据对比 | 直播数据单 `finalMetrics` | 默认主口径 |
| 千川数据对比 | 千川数据单 `finalMetrics` | 实验数据源，必须隔离 |
| 主播详情 | 直播数据单 + 排班上下文 | 当前先以直播数据为主 |
| 异常规则 | 前端/领域 model | 规则清单必须和数据契约一致 |

## 4. 核心规则

### 数据源隔离

- 直播数据对比只读直播数据单。
- 千川数据对比只读千川数据单。
- 临时切换按钮只切换对比来源，不改变原直播数据对比页。
- 千川某直播间没有数据时显示无数据，不展示直播数据。

### 汇总层级

推荐顺序：

1. 整个直播间。
2. 大号。
3. 小号。
4. 主播表 / 每小时效率表。
5. 单场证据。

整体汇总必须先看完整直播间，再看账号拆分。

### 异常

当前异常规则见 [数据口径契约](../data-contract.md#8-异常规则)。

异常展示要求：

- 行上有异常标签。
- 异常字段本身标红。
- 有异常的数据默认仍可展开查看，不直接隐藏。
- 有效汇总需要排除哪些异常，必须在模型层统一处理。

### 主播详情

主播详情需要展示：

- 直播天数。
- 直播场数。
- 直播时长。
- 有效汇总。
- 账号拆分。
- 所有详细场次表格。

日期筛选复用数据对比组件。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/ComparisonView.jsx` | 页面布局 |
| 对比前端 | `frontend/dashboard/src/comparison/*` | 汇总视图、主播详情、异常标记 |
| 通用汇总卡 | `frontend/dashboard/src/comparison/components/AccountSummary.jsx` | 直播/千川汇总卡统一组件 |
| 前端模型 | `frontend/dashboard/src/comparison/hostDetailModel.js` | 主播详情行、活动统计、有效汇总 |
| 异常规则 | `frontend/dashboard/src/comparison/anomalyRules.js` | 异常清单和字段标记 |
| route | `src/routes/live-comparison.js` | 分享、解释、主播场次 API |
| service | `src/services/live-comparison-interpret-service.js` | 解释模板和数据组织 |
| 千川汇总 | `src/services/comparison/qianchuan-operator-metrics.js` | 千川数据对比指标聚合 |
| 指标 schema | `src/domain/comparison-metric-schema.js` | 对比字段名称、说明和可见性 |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/live-comparison/share` | 生成或分享日报图 |
| POST | `/api/live-comparison/interpret` | 按模板返回对比数据 |
| GET | `/api/live-comparison/hosts/:hostName/sessions` | 查询主播历史直播场次 |

常用 interpret 模板：

- `daily`：直播数据日报。
- `qianchuanOperator`：千川数据对比。
- `hostRace`：主播对比。
- `accountRace`：账号对比。
- `weekOverWeek`：周期对比。

## 7. 前端展示

- 数据源切换要明确标注当前来源。
- 直播数据源和千川数据源可以复用组件，但 model 和字段配置必须隔离。
- 表格优先使用可展开父子行，保留单场详情入口。
- 指标卡只放决策有用的字段，避免把所有字段堆到首屏。
- 空状态要说明是“暂无直播数据”还是“暂无千川数据”。

## 8. 测试

修改本模块后优先运行：

```powershell
node --test test\comparison-frontend-contract.test.js test\host-detail-model.test.js
node --test test\live-comparison-interpret.test.js test\live-comparison-route.test.js
node --test test\qianchuan-operator-metrics.test.js
```

涉及直播数据单字段时加跑：

```powershell
node --test test\live-data-sheet-metrics.test.js test\live-data-sheet-service.test.js
```

涉及千川字段时加跑：

```powershell
node --test test\qianchuan-sheet-metrics.test.js test\qianchuan-data-sheet-service.test.js
```

## 9. 新功能添加指南

新增对比字段：

1. 更新 `data-contract.md`。
2. 更新 `comparison-metric-schema.js`。
3. 确认直播和千川是否都支持；不支持就不要展示空列。
4. 更新对应 model 和前端契约测试。

新增异常规则：

1. 先确认业务含义。
2. 更新 `data-contract.md`。
3. 在异常 model 中返回异常字段 key。
4. 表格标签和字段标红一起测试。

## 10. 已知风险

- 直播和千川字段同名但口径不同，最容易混用。
- 主播重名、历史别名和试播后改名需要归一，但原始记录要可追溯。
- 有效汇总排除异常时，必须保证表格仍能看到被排除的证据。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

`/live-comparison` 当前架构：

- 顶部数据来源切换：[直播数据] / [千川数据（实验）]
- 直播数据：`CombinedComparisonView`（汇总卡 + 主播对比表 + 每小时效率表）
- 千川数据：`QianchuanComparisonView`（见 `qianchuan-comparison.md`）
- 主播视角：`HostView`（主播详情页，含 KPI、账号占比、趋势、场次明细）
- 单场详情：`SessionDetailView`（直播指标 + 千川指标 + 预留素材位）

旧有的「老板 / 运营 / 主播」角色视图已不存在；`BossView.jsx`、`OperatorView.jsx`、`ModuleComparisonView.jsx`、`HostView.jsx` 等残留文件已清理。

### 优点

- 直播与千川数据源明确隔离，顶部切换有清晰文案说明。
- 汇总层级符合设计预期：整个直播间 → 大号/小号 → 主播表 → 单场证据。
- `DataTable` 统一处理排序、固定列、列设置、父子行展开、异常标红。
- `SessionDetailView` 单场详情把直播指标和千川指标分区展示，避免口径混用。
- `HostView` 给主播提供了自我复盘视图（GMV、ROI、退款率、场次明细）。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 残留旧视图文件 | ✅ 已清理 `BossView.jsx`、`OperatorView.jsx`、`ModuleComparisonView.jsx`、`HostView.jsx` |
| 数据来源切换反馈 | ✅ 切换按钮增加 `aria-pressed`；数据加载中显示来源级骨架屏；顶部显示「更新于 HH:MM:SS」 |
| 空状态 | 数据为空时显示「暂无汇总数据」纯文本 | 区分无排班/无数据单/无 completed 数据单 |
| 主播详情入口 | 主播详情入口为 `/streamers/:hostName`（`StreamerDetailView.jsx`），与 `/live-comparison` 通过单场详情链接回跳 |
| 异常汇总 | 汇总卡显示异常数量，但无异常下钻 | 点击异常数量可展开或过滤异常场次 |

### 结论

`live-comparison` 当前架构合理，数据源隔离和证据追溯都到位。主要工作是清理残留旧视图文件和补状态反馈。
