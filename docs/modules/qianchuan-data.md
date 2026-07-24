# 千川数据单模块

更新日期：2026-07-06

## 1. 模块职责

千川数据单模块负责按直播场次核对千川后台数据，补充消耗、成交、退款、流量和互动字段。它是千川数据对比和千川素材分析的基础，但不替代直播数据单。

只负责：

- 按排班生成每日千川数据单。
- 上传或自动挂载千川后台截图。
- OCR 识别千川字段。
- 支持退款等基础字段人工修正。
- 接播扣减千川累计字段。
- 重算千川派生指标。
- 为千川数据对比和素材模块提供千川事实数据。

不负责：

- 回填直播数据对比的直播口径。
- 分析单个素材明细。
- 替代直播数据单确认流程。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 |
| 页面入口 | `/qianchuan-data` |
| API 前缀 | `/api/qianchuan-data-sheets` |
| Primary action | 上传千川截图，核对消耗/成交/退款，确认数据单 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 场次上下文 | 排班模块 | 与直播数据单同一场次维度 |
| 千川截图 | 手动上传 / 自动上传 | 千川后台页面截图 |
| OCR 字段 | 腾讯云 OCR | 识别千川后台字段 |
| 人工修正 | 前端指标编辑器 | 重点用于退款、金额、订单等基础字段 |
| 最终值 | OCR + 修正 + 公式 | 供千川数据对比使用 |

## 4. 核心规则

千川口径见 [数据口径契约](../data-contract.md#5-千川数据单口径)。

关键规则：

- 千川数据单只使用千川数据源。
- 千川数据对比只展示有千川数据单的场次。
- 不再使用旧直播数据兜底。
- 退款字段允许人工修正，适配交接前下单、交接后退款的场景。
- 人工修正基础字段后，相关派生字段必须自动重算。

### 接播

千川后台字段多为累计值。接播时先扣减前序场次最终值，再计算 ROI、退款率、订单成本、转化率等派生指标。

累计字段包括成交、消耗、订单、退款、观看、曝光、商品曝光、商品点击、新增粉丝、评论、分享、打赏、补贴、优惠券等。

### 重置清零

规则与直播数据单一致：

- 清空 raw/normalized/calculated/final/manual metrics。
- 状态回到 `pending`。
- 保留截图、当前截图和截图版本历史。
- 刷新后续接播数据单。

### 排班已删除的历史单

若排班被删除但数据单已有截图，系统保留该数据单及截图作为历史核对记录，并返回 `isScheduleOrphaned: true`。这类数据单不再计入当天排班进度，前端显示“排班已删除、只读”，后端以 `409` 拦截截图上传、插件导入、截图切换、指标确认、重置和实际信息修改。重新排班后会生成新的有效数据单。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/QianchuanDataView.jsx` | 页面状态和数据单选择 |
| 前端 hook | `frontend/dashboard/src/qianchuan-data/hooks/useSheets.js`、`frontend/dashboard/src/hooks/useSheetWeek.js` | 日数据单流程；周一至周日并行读取与刷新 |
| 前端 model | `frontend/dashboard/src/qianchuan-data/lib/sheetDetailModel.js` | 详情状态、指标分组、动作可用性 |
| route | `src/routes/qianchuan-data-sheets.js` | HTTP 边界和上传限制 |
| service | `src/services/qianchuan-data-sheet-service.js` | 千川数据单流程编排 |
| 共享流程 | `src/services/sheet-workflow.js` | 与直播数据单共用的生命周期 |
| domain | `src/domain/qianchuan-sheet-metrics.js` | 千川字段归一、接播扣减、派生公式 |
| repository | `src/db/repositories/qianchuan-data-sheet-repository.js` | SQL、状态写入、截图关联 |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-data-sheets?date=YYYY-MM-DD` | 生成并列出当天千川数据单 |
| GET | `/api/qianchuan-data-sheets/:id` | 获取单张数据单详情 |
| GET | `/api/qianchuan-data-sheets/:id/snapshots` | 获取截图池 |
| PATCH | `/api/qianchuan-data-sheets/:id/current-snapshot` | 切换当前截图 |
| POST | `/api/qianchuan-data-sheets/:id/snapshots/:snapshotId/ocr` | 重新 OCR 指定截图 |
| POST | `/api/qianchuan-data-sheets/auto-upload` | 自动上传并挂载 |
| POST | `/api/qianchuan-data-sheets/:id/upload` | 上传当前场次截图并 OCR |
| POST | `/api/qianchuan-data-sheets/:id/import` | 手工导入指标 |
| POST | `/api/qianchuan-data-sheets/:id/confirm` | 保存修正并确认 |
| POST | `/api/qianchuan-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/qianchuan-data-sheets/:id/context` | 调整实际信息 |
| PATCH | `/api/qianchuan-data-sheets/:id/continuation` | 设置接播判断 |

## 7. 前端展示

- 支持日视图与周视图：日视图保留原有上传、截图池、指标核对和确认结构；周视图先选择直播间，再按周一至周日汇总该直播间单据，点击单据回到对应日期详情。
- 千川字段按业务模块展示：成交与消耗、退款与结算、流量与粉丝、互动指标、效率指标。
- 退款字段可编辑，修正后派生字段立即反映。
- 空数据要明确显示“暂无千川数据”，不能展示直播数据替代值。

## 8. 测试

修改本模块后优先运行：

```powershell
node --test test\qianchuan-sheet-metrics.test.js test\sheet-workflow.test.js test\qianchuan-data-sheet-service.test.js test\qianchuan-data-sheets-route.test.js
node --test test\qianchuan-sheet-detail-model.test.js test\frontend-contract.test.js
```

涉及千川数据对比时还要运行：

```powershell
node --test test\qianchuan-operator-metrics.test.js test\live-comparison-interpret.test.js test\comparison-frontend-contract.test.js
```

## 9. 新功能添加指南

新增千川字段：

1. 更新 `docs/data-contract.md`。
2. 在 `src/domain/qianchuan-metric-definitions.js` 增加定义和 OCR alias。
3. 如果接播要扣减，加入 `CUMULATIVE_METRIC_KEYS`。
4. 如果是派生字段，在 `deriveMetrics` 计算。
5. 更新千川数据单 UI 和千川数据对比字段配置。

新增人工修正字段：

1. 确认它是基础字段。
2. 保存到 manual overrides。
3. 修改后必须重算依赖字段。

## 10. 已知风险

- 千川后台 OCR 字段多，字段缺失时不要从直播数据兜底。
- 千川截图页面布局变化会影响 OCR alias。
- 退款跨场次调整需要人工判断，系统只负责重算依赖指标。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

页面采用左右分栏：左侧 `SheetList`（当天千川单列表 + 筛选），右侧 `SheetDetail`（单张数据单上传、截图、核对、确认）。

### 优点

- 空状态有主操作：「当天没有千川数据单」时直接引导去 `/schedule` 排班。
- 处理进度可视化：顶部进度条 + 已处理/未处理数量。
- 未生成数据单有橙色提示条，明确告诉用户哪些排班还没生成千川单。
- 数据单状态用颜色标签区分（待上传 / 待确认 / 已完成 / 识别失败）。
- 详情页按「截图工具 → 核对指标」两步流程展示，符合操作心智。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 刷新成功反馈 | 刷新按钮 loading 结束后无提示 | 增加轻量 toast 或最后更新时间戳 |
| 重置确认 | 使用 `window.confirm` | 可替换为更柔和的弹窗，避免阻断 |
| 移动端双栏 | 小屏下左右分栏可能拥挤 | 确认移动端是否切换为单栏（列表全屏 / 详情全屏） |
| 截图为空 | 未上传截图时「查看原图」禁用 | 文案可说明「上传截图后查看原图」 |

### 结论

`qianchuan-data` 前端设计整体合理，主要缺口在操作反馈和移动端适配，不属于结构性问题。
