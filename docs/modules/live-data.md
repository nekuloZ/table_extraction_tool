# 直播数据单模块

更新日期：2026-07-08

## 1. 模块职责

直播数据单模块负责把排班场次变成可核对、可确认、可追溯的直播经营数据单。

只负责：

- 按排班生成每日直播数据单。
- 上传或自动挂载中控截图。
- OCR 识别直播指标。
- 保存原始值、标准化值、计算值、最终值。
- 处理接播扣减、人工修正、确认、未开播、重置清零。
- 为数据对比、主播详情、单场详情提供直播侧事实数据。

不负责：

- 维护排班本身。
- 使用千川数据补齐直播口径。
- 分析素材表现。
- 发送飞书排班。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 |
| 页面入口 | `/live-data` |
| API 前缀 | `/api/live-data-sheets` |
| Primary action | 找到场次，上传截图，核对指标，确认完成 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 场次上下文 | 排班模块 | 日期、直播间、账号、主播、时段、中控 |
| 截图 | 手动上传 / 自动上传 / 本地截图夹 | PNG/JPEG |
| OCR 原始值 | 腾讯云 OCR | 保存为 raw/normalized |
| 人工修正 | 前端指标编辑器 | 只修正基础字段 |
| 最终值 | 领域公式 + 人工修正 | 供汇总和详情使用 |

## 4. 核心规则

### 状态

典型状态：

- `pending`：待上传或待处理。
- `processing`：OCR 或导入处理中。
- `waiting_predecessor`：接播但前序未完成。
- `confirmed`：已确认完成。
- `not_started`：未开播。
- `failed`：处理失败。

页面必须允许用户从已处理状态回退到可编辑流程；`reset` 用于清空指标和完成状态，但保留截图历史。

### 指标

直播数据单口径见 [数据口径契约](../data-contract.md#4-直播数据单口径)。

关键规则：

- `netRevenue = liveRevenue - refundAmount`，不再人工录入。
- 退款金额可人工修正；修正后净成交、退款率、净成交 ROI、每小时净成交自动重算。
- OCR 的派生字段只可作为参考，不作为最终值。
- 直播时长来自排班实际时段，跨日时段要按完整持续时间计算。

### 接播

同直播间、同账号、相邻时段且主播变化时，系统自动判断为接播。接播场次先扣减前序数据单最终值，再重算派生字段。

人工可以覆盖接播判断：

- 自动：按排班上下文寻找前序。
- 手动是：指定前序数据单。
- 手动否：不扣减。

### 重置清零

重置用于“数据单已能回退但还需要清空重来”的场景。

规则：

- 清空 raw/normalized/calculated/final/manual metrics。
- 清空 productName、warnings、error、not_started、confirmed、locked 等处理状态。
- 状态回到 `pending`。
- 保留截图、当前截图指针和截图版本历史。
- 重置后刷新后续接播场次。

### 排班已删除的历史单

若排班被删除但数据单已有截图，系统保留该数据单及截图作为历史核对记录，并返回 `isScheduleOrphaned: true`。这类数据单不再计入当天排班进度，前端显示“排班已删除、只读”，后端以 `409` 拦截截图上传、插件导入、截图切换、指标确认、重置和实际信息修改。重新排班后会生成新的有效数据单。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/LiveDataView.jsx` | 页面编排、日期/直播间/数据单选择 |
| 前端 hook | `frontend/dashboard/src/live-data/hooks/useSheets.js`、`frontend/dashboard/src/hooks/useSheetWeek.js` | 日数据单流程；周一至周日并行读取与刷新 |
| 前端 model | `frontend/dashboard/src/live-data/lib/*.js` | 列表筛选、详情状态、指标草稿和来源标签 |
| route | `src/routes/live-data-sheets.js` | HTTP 边界和上传限制 |
| service | `src/services/live-data-sheet-service.js` | 直播数据单流程编排 |
| 共享流程 | `src/services/sheet-workflow.js` | 识别保存、确认、上下文、接播、重置、刷新下游 |
| domain | `src/domain/live-data-sheet-metrics.js` | 直播指标归一、接播扣减、派生公式 |
| repository | `src/db/repositories/live-data-sheet-repository.js` | SQL、状态写入、截图关联 |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/live-data-sheets?date=YYYY-MM-DD` | 生成并列出当天数据单 |
| GET | `/api/live-data-sheets/:id` | 获取单张数据单详情 |
| GET | `/api/live-data-sheets/:id/snapshots` | 获取数据单截图池 |
| PATCH | `/api/live-data-sheets/:id/current-snapshot` | 切换当前采用截图 |
| POST | `/api/live-data-sheets/:id/snapshots/:snapshotId/ocr` | 重新 OCR 指定截图 |
| POST | `/api/live-data-sheets/auto-upload` | 自动上传并按上下文挂载 |
| POST | `/api/live-data-sheets/:id/upload` | 上传当前场次截图并 OCR |
| POST | `/api/live-data-sheets/:id/import` | 手工导入指标 |
| POST | `/api/live-data-sheets/:id/confirm` | 保存修正并确认 |
| POST | `/api/live-data-sheets/:id/not-started` | 标记未开播 |
| POST | `/api/live-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/live-data-sheets/:id/context` | 调整实际信息 |
| PATCH | `/api/live-data-sheets/:id/continuation` | 设置接播判断 |

## 7. 前端展示

- 支持日视图与周视图：日视图保留左侧列表与右侧详情；周视图先选择直播间，再按周一至周日汇总该直播间的数据单，点击单据回到对应日期的原详情继续处理。
- 左侧列表按时段排序，展示当天进度和筛选。
- 详情区按“截图工具 / 指标核对 / 底部操作”组织。
- 指标分组为基础数据、业绩数据、每小时数据。
- 已确认、未开播、等待前序、处理失败要有明确状态和反馈。
- 危险动作“重置清零”必须有确认弹窗。

## 8. 测试

修改本模块后优先运行：

```powershell
node --test test\live-data-sheet-metrics.test.js test\sheet-workflow.test.js test\live-data-sheet-service.test.js test\live-data-sheets-route.test.js
node --test test\live-data-sheets-frontend-model.test.js test\metric-editor-model.test.js test\sheet-detail-model.test.js test\frontend-contract.test.js
```

涉及整体回归时运行：

```powershell
npm test
npm run build:dashboard
```

## 9. 新功能添加指南

新增直播字段：

1. 先更新 `docs/data-contract.md`。
2. 在 `src/domain/metric-definitions.js` 增加字段定义。
3. 如果是基础字段，加入 `BASE_METRIC_KEYS`。
4. 如果是派生字段，在 `deriveMetrics` 统一计算。
5. 更新前端指标分组、表格列和测试。

新增数据单操作：

1. 优先判断直播和千川数据单是否都需要。
2. 可复用则放到 `sheet-workflow.js`。
3. 单模块差异留在对应 service。
4. route 只接 HTTP，hook 只接请求，页面只接状态。

## 10. 已知风险

- OCR 结构变化会影响字段识别，需要用真实截图抽样核对。
- 接播判断依赖排班质量，排班错会影响扣减。
- 重置会清空指标但保留截图，运营需要理解这是“重新核对”，不是删除历史。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

`LiveDataView.jsx` 采用左右分栏：左侧 `SheetList`（当天数据单列表 + 进度 + 筛选），右侧 `SheetDetail`（单张数据单上传、截图池、指标核对、确认/未开播/重置）。

### 优点

- 与千川数据单保持一致的左右分栏模式，降低运营学习成本。
- 当天进度可视化：顶部进度条 + 已处理/未处理数量。
- 直播间标签 + 主播/状态筛选组合，帮助快速定位场次。
- 详情页按「截图工具 → 核对指标 → 底部操作」三步组织，流程清晰。
- 状态标签颜色区分明确（待上传 / 待确认 / 已完成 / 识别失败 / 未开播）。
- 空状态有主操作：无排班时引导去 `/schedule`。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 刷新成功反馈 | ✅ 刷新成功后显示绿色反馈条，并在副标题显示「更新于 HH:MM:SS」 |
| 重置确认 | 使用 `window.confirm` | 可替换为更柔和的弹窗，避免阻断 |
| 移动端双栏 | ✅ 小屏下 `flex-col`，大屏 `lg:flex-row` 双栏 |
| 接播提示 | 接播场次在列表中缺乏明显标识 | 可在列表项增加「接播」标签或提示 |
| 未开播入口 | 未开播按钮在详情页底部 | 列表项也可提供快捷标记入口 |

### 结论

`live-data` 前端设计成熟，与 `qianchuan-data` 形成统一的工作台模式。主要缺口在操作反馈和移动端适配，不属于结构性问题。
