---
title: 代码质量分模块审查
date: 2026-07-04
tags:
  - maintainability
  - refactor
  - frontend
---

# 代码质量分模块审查

MVP 目标：按模块分别检查，优先把关键规则拆到可单测、可替换的位置，让代码分工明确、主流程清爽。检查维度仍参考单一职责、幂等性、低耦合高内聚、失败隔离、演进友好、可读性、可维护性、健壮性和资源效率，但不追求一次性补齐所有防御性代码。

## 当前结论

素材模块已经完成第一轮核心解耦，先冻结，不继续做防御性扩展。当前优先级切到直播数据单和千川数据单：先把上传、确认、状态流转、接播扣减、OCR 修正、字段口径这些高频规则从服务主流程里拆清楚，做到关键规则可单测、可替换，页面和 service 不再各自理解一套口径。

本轮目标边界：

- 做：关键规则下沉到 `domain` / `lib` / `model`，服务层保留编排，repository 保留 SQL，补最小必要测试。
- 做：消除直播数据单和千川数据单之间已经出现的重复口径与状态判断。
- 不做：大规模重写、复杂状态机、完整失败重试框架、过度防御性校验。
- 不做：继续扩展素材模块防重、飞书发送记录或插件采集防御策略，除非它们阻塞数据单 MVP。

已完成的调整：

- 新增 `frontend/dashboard/src/qianchuan-data/lib/materials.js`，集中承载素材数据页的纯计算逻辑。
- `QianchuanMaterialsView.jsx` 继续收敛为页面编排层；素材列表读取、选项兜底和刷新状态已下沉到 `useQianchuanMaterialsAnalysis`。
- `test/qianchuan-materials-frontend-contract.test.js` 改为验证页面依赖工具模块，并新增纯函数聚合测试。
- 新增 `src/services/qianchuan-material-analytics.js`，集中承载素材累计扣减、资产池占比、趋势汇总和范围汇总。
- 新增 `src/services/qianchuan-material-window.js`，集中承载素材入库上传时间、账号开播窗口、跨日窗口和宽限边界匹配。
- 新增 `src/services/qianchuan-material-import.js`，集中承载素材入库 payload 清洗、真实表格校验、旧插件拒绝、tab summary 和批次 summary 规则。
- 新增 `src/services/qianchuan-material-query.js`，集中承载素材资产查询 scope、批次/明细序列化、资产分层响应和全量占比分母组装。
- 新增 `src/services/qianchuan-material-tasks.js`，集中承载素材任务 token、链接校验、任务序列化、TTL 和上传状态规则。
- 扩展素材入库幂等：同一个 token 任务或执行器任务的同一个 tab 重复上传时复用已完成 batch，不重复写入 items，并补充任务+tab 查询索引。
- 新增 `src/services/qianchuan-material-idempotency.js`，用采集时间、业务上下文、tab 和 payload 生成导入指纹；同一次采集重复上传复用已完成 batch，不同采集时间继续保留时间点。
- 新增 `src/services/schedule-formatters.js` 与 `src/services/schedule-share.js`，把排班展示格式和飞书分享卡片从服务主体拆出。
- 新增 `src/db/repositories/transaction.js`，统一 repository 事务提交、失败回滚和连接释放。
- 扩展排班导入：`importGroups` 先完成全部引用校验再写入，`schedule-repository.replaceGroups` 支持多直播间替换共用一个事务。
- `qianchuan-material-repository.js` 复用共享事务 helper，并为素材批次范围查询补充复合索引。
- `capture-repository.js` 与 `migrate.js` 复用共享事务 helper，避免各自手写 `BEGIN / COMMIT / ROLLBACK / release`。
- 新增 `frontend/dashboard/src/schedule/lib/keyboard-shortcuts.js` 与 `useScheduleKeyboardShortcuts.js`，把排班全局快捷键规则从页面组件中拆出。
- 新增 `frontend/dashboard/src/schedule/lib/timeline-interactions.js`，把时间轴拖拽、resize、创建和框选预览计算从 `TimelineGrid.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/lib/timeline-rendering.js`，把时间轴展示段、粘贴预览段和 guide label 组装从 `TimelineGrid.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/lib/pointer-session.js` 与 `useTimelinePointerSession.js`，统一时间轴全局 pointer listener 的开始、结束和卸载清理。
- 新增 `frontend/dashboard/src/streamers/lib/roster.js`，把主播花名册统计、筛选、排序、归档状态和房间归一化从 `StreamersView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/streamers/components/*` 与 `useStreamerDraft.js`，把主播管理的新增表单、花名册卡片、表格、编辑抽屉、状态徽章和控件从页面中拆出。
- 新增 `frontend/dashboard/src/lib/streamers.js` 的 `isSchedulableStreamer` 共享规则，排班编辑器和主播花名册统一使用录用/归档判断。
- 新增 `frontend/dashboard/src/comparison/hostDetailModel.js`，把主播详情页的行适配、有效汇总、活动统计、账号汇总和时长格式化从 UI 组件中拆出。
- 收敛 `frontend/dashboard/src/comparison/anomalyRules.js` 的异常清单，移除“低消耗 ROI 失真”这类未确认规则，避免正常记录被排除出主播有效汇总。
- 新增 `frontend/dashboard/src/live-data/lib/sheets.js`，把直播数据页的当天进度、房间 tabs、列表筛选、默认选中和接播候选规则从页面、列表组件和 hook 中拆出。
- 新增 `frontend/dashboard/src/live-data/lib/metricEditorModel.js`，把直播数据单指标草稿、接播扣减核对链和来源标签从 `MetricEditor.jsx` 中拆出。
- 新增 `frontend/dashboard/src/live-data/lib/sheetDetailModel.js`，把直播数据单详情的状态判断、前序匹配、时长展示和反馈消息从 `SheetDetail.jsx` 中拆出。
- 新增 `frontend/dashboard/src/qianchuan-data/lib/sheetDetailModel.js`，把千川数据单详情的状态判断、确认动作、指标分组和反馈消息从 `SheetDetail.jsx` 中拆出。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的识别保存、重算、确认保存、确认前校验、状态流转、实际信息调整校验和接播设置解析收敛到共享生命周期 helper。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的无截图孤儿单清理、自动接播前序链接和按开播时间排序收敛到日同步 helper。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的 API 基础序列化字段收敛到 `serializeSheetBase`，两个业务服务只补各自差异字段。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单上传/导入共用的 `markProcessing -> action -> markFailed` 生命周期收敛到 `runSheetProcessing`。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的识别保存和下游刷新收敛到 `applySheetRecognitionUpdate`。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的接播设置保存、当前重算和下游刷新收敛到 `applySheetContinuationSetting`。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的实际信息保存、上下文归一化和下游刷新收敛到 `applySheetContextUpdate`。
- 扩展 `src/services/sheet-workflow.js`，把直播数据单与千川数据单共用的确认保存和下游刷新收敛到 `applySheetConfirmation`。
- 新增 `src/domain/continuation-metrics.js`，把直播数据单和千川数据单共用的累计指标接播扣减、自动倒退保护和负数 warning 规则收敛到领域层纯函数。
- 新增 `src/services/comparison/qianchuan-operator-metrics.js`，把千川运营模板的分组聚合、趋势汇总、summary 和派生指标口径从解释服务中拆出。
- 新增 `src/db/migration-groups.js`，并把 `src/db/migrations.js` 按 snapshots、schedule、live_data、qianchuan_data、qianchuan_materials、capture 分组后展平执行。
- 补充整体架构复盘，明确服务层、仓库层、前端页面层的剩余风险和下一轮优先级。
- 新增 `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsTables.jsx`，把素材父子行表格、直播间画面表、素材表和素材详情明细表的列配置从主页面拆出，并移除未使用的旧抽屉详情组件。
- 新增 `frontend/dashboard/src/schedule/hooks/useScheduleExport.js`，把排班页 Excel 导出的参数、下载和保存副作用从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/hooks/useScheduleShare.js`，把排班页飞书发送、当前直播间群配置保存和分享反馈状态从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`，把排班页顶部周切换、日期选择、快捷操作、飞书、导出和发送按钮从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/components/ScheduleShareDialog.jsx` 与 `ScheduleLarkSettingsDialog.jsx`，把排班页发送确认和飞书群配置弹窗 JSX 从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/components/ScheduleExportDialog.jsx`，把排班页 Excel 导出弹窗 JSX 从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/components/ScheduleHelpDialog.jsx`，把排班页快捷操作帮助弹窗 JSX 从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/hooks/useScheduleActions.js`，把排班页编辑、移动、resize、复制粘贴、撤销、删除、右键菜单和快捷键动作从 `ScheduleView.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/components/TimelineCards.jsx`，把时间轴班次卡片、预览卡片、创建预览和时间引导线展示从 `TimelineGrid.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/components/ShiftEditorSections.jsx`，把排班编辑器的时间、主播、账号/中控、备注和动作区表单展示从 `ShiftEditor.jsx` 中拆出。

验证证据：

- `node --test test/qianchuan-materials-frontend-contract.test.js`：8/8 通过。
- `node --test test/qianchuan-material-window.test.js test/qianchuan-materials.test.js test/qianchuan-material-repository.test.js`：28/28 通过。
- `node --test test/qianchuan-materials.test.js test/qianchuan-material-repository.test.js test/qianchuan-materials-frontend-contract.test.js`：31/31 通过。
- `node --test test/qianchuan-materials.test.js test/qianchuan-material-repository.test.js test/qianchuan-materials-frontend-contract.test.js`：32/32 通过。
- `node --test test/qianchuan-materials.test.js test/qianchuan-material-repository.test.js test/qianchuan-materials-frontend-contract.test.js`：33/33 通过。
- `node --test test/qianchuan-materials.test.js test/qianchuan-material-repository.test.js test/qianchuan-materials-frontend-contract.test.js test/db-shape.test.js`：41/41 通过。
- `node --test test/schedule-service.test.js test/schedule-repository.test.js test/schedules-route.test.js`：31/31 通过。
- `node --test test/db-shape.test.js test/qianchuan-material-repository.test.js test/schedule-repository.test.js`：7/7 通过。
- `node --test test/migrate.test.js test/capture-repository.test.js test/db-shape.test.js test/schedule-repository.test.js test/qianchuan-material-repository.test.js`：11/11 通过。
- `node --test test/schedule-keyboard.test.js test/schedule-frontend-contract.test.js`：19/19 通过。
- `node --test test/schedule-timeline-interactions.test.js test/schedule-timeline.test.js test/schedule-frontend-contract.test.js`：38/38 通过。
- `node --test test/schedule-timeline-rendering.test.js test/schedule-timeline-interactions.test.js test/schedule-timeline.test.js test/schedule-frontend-contract.test.js`：43/43 通过。
- `node --test test/schedule-pointer-session.test.js test/schedule-frontend-contract.test.js`：20/20 通过。
- `node --test test/schedule-frontend-contract.test.js`：17/17 通过。
- `node --test test/streamer-roster.test.js test/streamers-frontend-contract.test.js`：8/8 通过。
- `node --test test/streamers-lib.test.js test/streamer-roster.test.js test/schedule-frontend-contract.test.js`：21/21 通过。
- `node --test test/comparison-frontend-contract.test.js test/streamer-roster.test.js test/streamers-frontend-contract.test.js`：26/26 通过。
- `node --test test/host-detail-model.test.js test/comparison-frontend-contract.test.js`：24/24 通过。
- `node --test test/live-data-sheets-frontend-model.test.js test/frontend-contract.test.js`：13/13 通过。
- `node --test test/metric-editor-model.test.js test/frontend-contract.test.js`：13/13 通过。
- `node --test test/sheet-detail-model.test.js test/frontend-contract.test.js`：13/13 通过。
- `node --test test/sheet-workflow.test.js test/live-data-sheet-service.test.js test/qianchuan-data-sheet-service.test.js`：38/38 通过。
- `node --test test/live-data-sheet-metrics.test.js test/qianchuan-sheet-metrics.test.js test/live-data-sheet-service.test.js test/qianchuan-data-sheet-service.test.js`：37/37 通过。
- `node --test test/sheet-workflow.test.js test/live-data-sheet-service.test.js test/qianchuan-data-sheet-service.test.js test/live-data-sheet-metrics.test.js test/qianchuan-sheet-metrics.test.js`：57/57 通过。
- `node --test test/qianchuan-sheet-detail-model.test.js test/sheet-detail-model.test.js test/frontend-contract.test.js test/sheet-workflow.test.js test/live-data-sheet-service.test.js test/qianchuan-data-sheet-service.test.js`：65/65 通过。
- `node --test test/qianchuan-operator-metrics.test.js test/live-comparison-interpret.test.js test/host-detail-model.test.js test/comparison-frontend-contract.test.js`：50/50 通过。
- `node --test test/migration-groups.test.js test/db-shape.test.js test/migrate.test.js`：8/8 通过。
- `npm run build:dashboard`：通过。
- `npm test`：329/329 通过。

## 模块审查记录

### 千川素材前端页面

涉及文件：

- `frontend/dashboard/src/views/QianchuanMaterialsView.jsx`
- `frontend/dashboard/src/qianchuan-data/lib/materials.js`
- `test/qianchuan-materials-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。页面不再承载纯计算工具，数据聚合与格式化可单独测试。
- 幂等性：纯函数以输入数组为准返回新结果，不写外部状态；页面请求逻辑保持原状。
- 低耦合高内聚：素材口径相关常量、分桶、汇总和格式化聚合在 `materials.js`，页面只通过显式 import 依赖。
- 失败隔离：纯函数测试失败会定位到数据口径模块，不再和页面渲染混在一起。
- 演进友好：后续调整 30 分钟/1 小时/每日口径时，可以先改工具模块和对应测试。
- 可读性：页面减少约 300 行，顶部常量和底部工具函数噪声下降。
- 健壮性：新增测试覆盖趋势聚合、明细聚合、资产汇总和 ROI 计算。
- 性能：本次未改变算法复杂度；后续可继续评估大数据量表格和图表渲染。

### 排班服务

涉及文件：

- `src/services/schedule-service.js`
- `src/services/schedule-formatters.js`
- `src/services/schedule-share.js`
- `test/schedule-service.test.js`

审查结果：

- 单一职责：已改善。`schedule-service.js` 不再直接承载飞书分享卡片构造和通用排班时间格式化；服务层保留 repository 编排、引用校验和业务写入。
- 幂等性：本轮未改变写入语义。现有 `copyDay` / `copyWeek` 仍依赖 repository 的整体替换能力；后续需要继续下探 repository 事务边界。
- 低耦合高内聚：飞书分享目标归一化、按直播间分组、文本和卡片构造集中到 `schedule-share.js`；Excel 导出和飞书分享共同复用 `schedule-formatters.js`，避免时间/中控文案重复。
- 失败隔离：飞书卡片格式化现在可以独立测试。发送失败仍由 `shareDay` 的调用链抛出，不影响排班保存路径。
- 演进友好：后续调整飞书卡片为更复杂表格、增加字段或换消息通道时，优先改 `schedule-share.js`，不需要触碰排班 CRUD。
- 可读性：`schedule-service.js` 从 1469 行降到 1221 行，顶部职责更清楚，分享逻辑从服务主体中移出。
- 健壮性：新增纯函数测试覆盖直播间分组、群配置过滤、文本内容和表格卡列权重；原有排班服务、排班路由和完整测试均通过。
- 性能：本次只做模块拆分，排序和分组复杂度不变。

### 千川素材服务

涉及文件：

- `src/services/qianchuan-material-service.js`
- `src/services/qianchuan-material-import.js`
- `src/services/qianchuan-material-idempotency.js`
- `src/services/qianchuan-material-query.js`
- `src/services/qianchuan-material-tasks.js`
- `src/services/qianchuan-material-analytics.js`
- `src/services/qianchuan-material-window.js`
- `src/services/qianchuan-material-idempotency.js`
- `src/db/repositories/qianchuan-material-repository.js`
- `src/db/migrations.js`
- `test/qianchuan-material-window.test.js`
- `test/qianchuan-materials.test.js`

审查结果：

- 单一职责：已改善。服务层保留上下文匹配、任务兼容、repository 编排和输入校验；素材累计扣减、资产池占比、趋势点和范围汇总移入 analytics 模块；上传时间与账号开播窗口匹配移入 window 模块；入库 payload 清洗、tab 解析、旧插件拒绝和批次 summary 移入 import 模块；资产查询 scope、序列化和分层响应组装移入 query 模块；任务 token、链接校验、TTL 和上传状态判断移入 tasks 模块。
- 幂等性：分析函数按输入 history / batches 纯计算，重复读取不会写状态；同一个 token 任务或执行器任务的同一个 tab 重复上传时，服务层会先复用已完成 batch；带采集时间的同一 payload 重复上传时，会按导入指纹复用既有 batch，避免重复生成 items。
- 低耦合高内聚：数据口径集中到 `qianchuan-material-analytics.js`，账号窗口规则集中到 `qianchuan-material-window.js`，入库 payload 规则集中到 `qianchuan-material-import.js`，资产查询响应集中到 `qianchuan-material-query.js`，任务和链接规则集中到 `qianchuan-material-tasks.js`，导入指纹集中到 `qianchuan-material-idempotency.js`，SQL 查重只通过 repository 入口访问。
- 失败隔离：素材分析口径、时间窗口匹配、payload 校验、查询响应组装、链接配置、上传任务状态、重复 tab 复用和 payload 指纹复用都可以独立定位；插件任务领取和数据库保存仍在服务层，避免一个公式、窗口边界、旧插件判断、分组展示口径、token 状态或重复上传牵动完整入库流程。
- 演进友好：后续调整 baseline、半小时累计扣减、直播间画面/视频素材占比时，优先改 analytics；调整跨日、连续账号窗口和宽限时间时，优先改 window；调整 tab summary、旧插件 payload 或真实表格校验时，优先改 import；调整资产筛选返回结构或全量占比分母时，优先改 query；调整任务 TTL、链接约束或 token 上传状态时，优先改 tasks；调整重复采集防重时，优先改 idempotency 模块和 repository 查询。
- 可读性：`qianchuan-material-service.js` 从约 1290 行降到 415 行，素材分析、账号窗口匹配、入库 payload 规则、查询响应组装、任务 token 和链接状态规则都从服务主体中移出；新增的 payload 指纹仍以短 helper 接入 service。
- 健壮性：新增测试覆盖累计抓取转增量、资产池占比、范围汇总、趋势汇总、上海时区换算、连续账号窗口、跨日窗口、宽限边界、时间标签格式、tab meta/rawPayload、旧插件拒绝、tab summary、查询 scope、全量占比分母、链接归一化、token hash、最小 TTL、上传状态错误、同 token 同 tab 重复上传、同采集时间 payload 指纹复用、不同采集时间保留时间点和 repository 查重查询；既有测试继续覆盖回退、倒退累计、AIGC 标签、插件上传等路径。
- 性能：本次只做职责拆分，算法复杂度不变；后续再按真实素材规模评估批量聚合成本。

### 千川素材入库 payload 规则

涉及文件：

- `src/services/qianchuan-material-service.js`
- `src/services/qianchuan-material-import.js`
- `test/qianchuan-materials.test.js`
- `test/qianchuan-materials-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`qianchuan-material-service.js` 的 `saveImportedMaterials` 只负责解析上下文、调用 payload 规则、写入 repository 和序列化；`qianchuan-material-import.js` 负责 records/csv 提取、tab 类型、source、visible_text 拒绝、旧插件 DOM payload 拒绝、tab summary 和 batch summary。
- 幂等性：规则模块只根据输入 payload 返回标准化结果或抛出可读错误，不写库、不改状态；重复调用同一 payload 只得到同一结果。
- 低耦合高内聚：导入规则不依赖 repository、任务 token、时间窗口或 HTTP 路由，服务层只消费 `normalizeMaterialImportPayload`、`payloadTabs`、`hasImportableTab` 和 `extractTabSummary`。
- 失败隔离：旧插件、页面文本兜底、空 payload、tab summary 解析等失败都在 import 模块先失败，避免污染批次和明细写入。
- 演进友好：后续插件 payload 版本、可选 tab、AIGC 字段或汇总行口径变化时，优先改 import 模块和素材测试。
- 可读性：服务主体从 820 行降到 681 行，新增 182 行 import 规则模块承接入库清洗逻辑。
- 健壮性：素材测试继续覆盖 tab meta/rawPayload、旧插件拒绝、visible_text 拒绝、tab summary 优先和插件上传路径；前端契约继续约束过时任务设计不回流页面。
- 性能：没有新增数据库访问或额外遍历层级；records 标准化和 summary 构造仍按原路径执行一次。

### 千川素材查询响应规则

涉及文件：

- `src/services/qianchuan-material-service.js`
- `src/services/qianchuan-material-query.js`
- `src/services/qianchuan-material-analytics.js`
- `test/qianchuan-materials.test.js`

审查结果：

- 单一职责：已改善。`listAssets` 只负责归一化 scope、按 scope 读 repository、必要时读取全量资产池；`qianchuan-material-query.js` 负责 batch/item 序列化、资产分层、趋势点、summary 和 live/video/AIGC 分组响应。
- 幂等性：query 模块只根据 repository 返回的 rows 组装响应，不写库、不发请求；同一批 rows 重复执行得到同一份资产响应。
- 低耦合高内聚：查询响应规则不依赖 token、导入 payload、时间窗口匹配或 HTTP 路由，服务层只消费 `normalizeAssetScope`、`serializeBatch`、`serializeItem` 和 `buildMaterialAssetsResponse`。
- 失败隔离：字段序列化、资产 identity、全量占比分母或响应分组出错时，可以先定位 query 模块和素材测试，不需要穿过导入流程或插件任务。
- 演进友好：后续调整素材页筛选范围、详情数据源、直播间画面/视频/AIGC 分组或占比分母，优先改 query/analytics 与测试。
- 可读性：服务主体从 681 行降到 497 行，新增 217 行 query 模块承接查询响应规则。
- 健壮性：新增测试覆盖 date scope 默认近 7 日、中文 tabType 归一化、按直播间画面筛选时只返回 liveRoomAssets，以及占比分母仍来自全量素材池。
- 性能：repository 读取次数不变；tabType 筛选时仍只额外读取一次全量池用于占比分母，组装逻辑按 rows 线性处理。

### 千川素材任务与链接规则

涉及文件：

- `src/services/qianchuan-material-service.js`
- `src/services/qianchuan-material-tasks.js`
- `test/qianchuan-materials.test.js`

审查结果：

- 单一职责：已改善。`createCaptureTask` / `uploadByToken` 只保留 sheet、link、task repository 编排；`qianchuan-material-tasks.js` 负责链接输入、千川 URL、token hash、requested tabs、TTL、任务序列化和上传状态判断。
- 幂等性：除生成 token 的 `buildCaptureTaskDraft` 外，其余 helper 都是纯规则；链接归一化、序列化和上传状态检查重复执行不写库、不改外部状态。
- 低耦合高内聚：任务规则不依赖 repository、HTTP 路由、导入 payload 或窗口匹配；服务层只消费显式的 normalize/assert/build/serialize 入口。
- 失败隔离：链接无效、未配置链接、token 无效、任务过期或失败状态会在进入素材入库前失败，避免污染批次和明细数据。
- 演进友好：后续调整抓取任务 TTL、链接白名单、任务状态机或 requested tabs 默认值时，优先改 tasks 模块和素材测试。
- 可读性：服务主体从 497 行降到 375 行，新增 201 行 tasks 模块承接任务和链接规则，服务层更接近“读上下文 -> 调规则 -> 写 repository”。
- 健壮性：新增测试覆盖直播间/账号 trim、https 链接约束、token hash 不外泄、最小 10 分钟 TTL、中文 tab 归一化、无效 token、过期任务和失败任务状态。
- 性能：本次不新增数据库访问；token hash、tabs 归一化和状态判断都是常量或按 tabs 线性的小计算。

### 千川素材重复上传幂等

涉及文件：

- `src/services/qianchuan-material-service.js`
- `src/db/repositories/qianchuan-material-repository.js`
- `src/db/migrations.js`
- `test/qianchuan-materials.test.js`
- `test/qianchuan-material-repository.test.js`
- `test/db-shape.test.js`

审查结果：

- 单一职责：已改善。service 只判断“入库前是否存在可复用 batch”；任务+tab SQL 和指纹 SQL 封装在 repository；指纹生成在 idempotency 模块；索引定义留在 migration。
- 幂等性：同一个 `captureTaskId` 或 `executorCaptureTaskId` 的同一个 `tabType` 已经有 completed batch 时，直接返回既有 batch；同一采集时间、业务上下文、tab 和 payload 的重复上传也复用既有 batch，不再插入新的 batch/items。
- 低耦合高内聚：防重规则只依赖任务 ID、tab、采集时间和原始 payload，不理解素材指标、窗口匹配和页面展示口径；token 上传、执行器上传和手工导入共享同一条入库保护。
- 失败隔离：重复上传被收敛为无副作用返回，不会污染素材明细，也不会阻塞同一任务后续上传其他 tab；同样数据但采集时间不同会继续保留，避免破坏半小时累计时间序列。
- 演进友好：后续如果要处理缺少采集时间的 payload，可以继续扩展 `qianchuan-material-idempotency.js`，而不需要改素材分析或前端。
- 可读性：`saveImportedMaterials` 的防重逻辑保持在入库前 1 个短入口，避免把重复采集判断散落在 token 上传、执行器上传和手工导入三处。
- 健壮性：新增测试覆盖同 token 同 tab 重复上传不新增 batch/items、同 token 不同 tab 仍可继续入库、同采集时间 payload 指纹复用、不同采集时间保留时间点，以及 repository 使用 completed batch 查询。
- 性能：新增 `capture_task_id + tab_type`、`executor_capture_task_id + tab_type` 和 `raw_payload->>'importFingerprint'` 索引，避免重复上传检查变成批次表扫描。

### 数据对比千川运营口径

涉及文件：

- `src/services/live-comparison-interpret-service.js`
- `src/services/comparison/qianchuan-operator-metrics.js`
- `test/qianchuan-operator-metrics.test.js`
- `test/live-comparison-interpret.test.js`
- `test/host-detail-model.test.js`
- `test/comparison-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。解释服务只保留模板编排、过滤、分组和响应组装；千川运营模板的分组聚合、日报趋势、summary 和派生公式移入独立口径模块。
- 幂等性：千川运营口径模块是纯函数，重复执行同一批 joined sheets 不写状态、不触发 repository，也不会改变输入对象。
- 低耦合高内聚：GMV、净成交 fallback、ROI、GPM、退款率、曝光进入率、观看成交率等千川运营口径集中在一个模块，页面和服务不再分别理解公式细节。
- 失败隔离：公式或字段口径出错时，`qianchuan-operator-metrics.test.js` 可以先定位到纯规则层，不需要先经过接口、页面或数据库。
- 演进友好：后续如果业务确认改“整体成交金额”来源，只需要调整该模块和测试；当前锁定为直播数据 `liveRevenue`，不 fallback 到 `qianchuanGmv`。
- 可读性：`live-comparison-interpret-service.js` 删除千川运营公式细节，模板解释流程更接近“取数 -> 合并 -> 分组 -> 输出”。
- 健壮性：新增测试覆盖 `qianchuanGmv` 不参与 GMV fallback、千川净成交显式为 0 不被当缺失、单场净成交 fallback、日报趋势 fallback 和 summary fallback。
- 性能：本次不增加额外查询；聚合仍按 sheets 单次遍历完成，复杂度保持 O(n)。

### 排班仓库

涉及文件：

- `src/db/repositories/schedule-repository.js`
- `src/db/repositories/transaction.js`
- `test/schedule-repository.test.js`

审查结果：

- 单一职责：已改善。仓库仍负责 SQL 读写，事务生命周期改由 `withTransaction` 统一处理。
- 幂等性：补充测试锁住 `copyDay` 的空来源语义：来源日期没有排班时，不删除目标日期。
- 低耦合高内聚：`schedule-repository.js` 不再重复管理连接释放和回滚；事务控制集中到 repository 通用 helper。
- 失败隔离：补充测试锁住 `replaceGroup` 失败回滚，避免导入替换在插入失败时留下半写入状态。
- 演进友好：后续其他 repository 的事务写入可以复用 `withTransaction`，减少每个模块各自实现回滚细节。
- 可读性：排班仓库中 5 段 `connect / BEGIN / COMMIT / ROLLBACK / release` 样板收敛为 `withTransaction`。
- 健壮性：`withTransaction` 在业务异常后优先保留原始异常，同时记录 rollback 失败信息到 `rollbackError`。
- 性能：事务数量和 SQL 路径不变，不新增额外数据库往返。

### 排班导入失败隔离

涉及文件：

- `src/services/schedule-service.js`
- `src/db/repositories/schedule-repository.js`
- `test/schedule-service.test.js`
- `test/schedule-repository.test.js`

审查结果：

- 单一职责：已改善。服务层负责解析、引用校验和选择批量写入口；SQL 删除/插入和事务边界仍只在 repository。
- 幂等性：同一组导入仍以日期和直播间为替换边界；重复导入同一预览结果会得到同一目标状态。
- 低耦合高内聚：新增 `replaceGroups` 作为多直播间导入的稳定仓库入口，`replaceGroup` 继续兼容单组替换和旧测试。
- 失败隔离：服务层先校验所有导入组和主播/直播间引用，避免前一组已写入、后一组校验失败；仓库层把多组替换包进同一事务，任一组插入失败整体回滚。
- 演进友好：后续导入预览增加更多字段时，仍先扩展 `validateGroup` / `validateReferences`，再进入统一事务写入。
- 可读性：排班仓库复用 `replaceScheduleGroup` helper，单组和多组导入不再复制 DELETE/INSERT SQL。
- 健壮性：新增测试覆盖多组导入校验失败不写入、多组导入优先使用批量事务入口，以及第二组插入失败时整体回滚。
- 性能：多组导入从多个独立事务收敛为一个事务，减少事务往返；SQL 插入次数不变。

### 千川素材仓库

涉及文件：

- `src/db/repositories/qianchuan-material-repository.js`
- `src/db/repositories/transaction.js`
- `src/db/migrations.js`
- `test/qianchuan-material-repository.test.js`
- `test-support/fake-pool.cjs`
- `test/db-shape.test.js`

审查结果：

- 单一职责：已改善。仓库继续只负责素材批次、明细、链接和任务的 SQL 持久化；事务生命周期复用 `withTransaction`。
- 幂等性：本轮未改变批次新增语义；补充测试证明批次明细写入失败时整体回滚，不留下“有批次无明细”的半状态。
- 低耦合高内聚：repository 测试共用 `test-support/fake-pool.cjs`，后续检查其他仓库时不用重复造假连接。
- 失败隔离：`createBatchWithItems` 现在和排班仓库使用同一个事务 helper，失败回滚与连接释放路径一致。
- 演进友好：后续如果要对重复采集批次做幂等键或替换策略，可以在同一个事务边界内扩展，不需要先重写事务样板。
- 可读性：移除素材仓库内嵌事务 helper，减少重复的 `connect / BEGIN / COMMIT / ROLLBACK / release`。
- 健壮性：新增测试覆盖批次和多条素材明细一起提交、明细失败整体回滚。
- 性能：新增 `qianchuan_material_batches_scope_idx`，支撑素材页按 `business_date / room_name / account_name / tab_type` 查询批次范围。

### 数据库事务与迁移入口

涉及文件：

- `src/db/migrate.js`
- `src/db/repositories/capture-repository.js`
- `src/db/repositories/transaction.js`
- `test/migrate.test.js`
- `test/capture-repository.test.js`
- `test/db-shape.test.js`

审查结果：

- 单一职责：已改善。`capture-repository.js` 和 `migrate.js` 不再各自维护事务生命周期，事务开始、提交、回滚和连接释放集中到 `withTransaction`。
- 幂等性：`claimNextTask` 没有可领取任务时仍会正常提交并释放连接；静态测试防止仓库重新引入手写事务样板。
- 低耦合高内聚：数据库事务失败处理收敛到一个 helper；仓库只表达 SQL 持久化动作，迁移入口只表达“按顺序执行 MIGRATIONS”。
- 失败隔离：业务 SQL 失败且 rollback 也失败时，优先抛出原始错误，并把 rollback 失败挂到 `rollbackError`，避免真正故障被二次错误遮住。
- 演进友好：后续仓库或迁移入口需要事务时直接复用 `withTransaction`，不用重复写连接释放和异常处理。
- 可读性：`capture-repository.js` 删除本地事务 helper，`migrate.js` 从显式 try/catch 样板收缩为一层事务回调。
- 健壮性：新增测试覆盖采集任务空领取、领取失败回滚失败、迁移失败回滚失败，以及静态约束 repository/migrate 不直接手写事务。
- 性能：事务数量不变，不新增数据库往返；只是统一错误和连接释放路径。

### 排班前端页面快捷键

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/hooks/useScheduleKeyboardShortcuts.js`
- `frontend/dashboard/src/schedule/lib/keyboard-shortcuts.js`
- `test/schedule-keyboard.test.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 不再直接持有全局 `keydown` 分发逻辑，只声明复制、粘贴、撤销、删除、移动等业务动作。
- 幂等性：快捷键解析为纯函数 `resolveScheduleKeyboardAction`，重复解析同一输入只返回动作描述，不写页面状态或触发 API。
- 低耦合高内聚：React hook 只负责注册/注销监听和分发回调；按键规则集中到 `schedule/lib`，可以独立演进和测试。
- 失败隔离：输入框、重复按键、空选区等边界在纯函数层先过滤，避免全局快捷键误伤表单输入。
- 演进友好：后续如果增加快捷键，只需要先扩展纯函数和单测，再接到 hook 分发，不必在 1000 行级页面组件里改判断。
- 可读性：页面移除大段 `handleKeyDown` 条件分支，快捷键优先级（菜单、复制态、选中态）在单测里直接表达。
- 健壮性：新增测试覆盖输入控件忽略、Ctrl/Cmd 复制粘贴撤销、Escape 优先级、删除和三十/六十分钟移动。
- 性能：监听数量和事件频率不变；本次只调整职责边界。

### 排班时间轴指针交互

涉及文件：

- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- `frontend/dashboard/src/schedule/lib/timeline-interactions.js`
- `test/schedule-timeline-interactions.test.js`
- `test/schedule-timeline.test.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`TimelineGrid.jsx` 仍负责 DOM 事件和预览状态编排，但拖拽偏移、resize 结果、创建预览、框选矩形、框选命中和前置边界计算已移入纯函数。
- 幂等性：`timeline-interactions.js` 函数只根据输入返回结果，不读取 DOM、不写 React state、不触发 API。
- 低耦合高内聚：指针坐标和时间轴规则集中到 `schedule/lib`，组件只依赖明确的 helper。
- 失败隔离：新增测试暴露并修复 `Math.round` 产生 `-0` 的边界，避免拖拽小幅反向移动时把负零传进后续状态。
- 演进友好：后续改吸附阈值、创建阈值、框选相交或 resize 边界，可以先改单测和 helper，不需要在大组件事件分支里摸索。
- 可读性：组件中 `handleWindowPointerMove` 少了多段数学计算，事件分支更接近“读取交互状态 -> 调 helper -> 更新预览”。
- 健壮性：新增测试覆盖拖拽日期/分钟吸附、resize 最短时长、创建阈值、框选相交、缺失 DOM rect 忽略和同日同直播间前置边界。
- 性能：计算复杂度不变；抽取后没有新增渲染状态，也没有新增事件监听。

### 排班时间轴渲染组装

涉及文件：

- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- `frontend/dashboard/src/schedule/lib/timeline-rendering.js`
- `test/schedule-timeline-rendering.test.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`TimelineGrid.jsx` 不再直接组装 `displayedSegments`、paste preview segments、current-time guide 和 guide label，只负责把计算结果绑定到 JSX。
- 幂等性：`timeline-rendering.js` 以 segments、plan、hoverAnchor 等输入生成展示数据，不读写 DOM、React state 或服务端状态。
- 低耦合高内聚：展示段覆盖、阻塞粘贴段、拖拽/resize guide 选择和时长文案集中在同一个渲染 helper。
- 失败隔离：渲染组装规则可以通过单测单独失败，不会和真实 DOM 指针事件、选区状态混在一起。
- 演进友好：后续如果要改变预览段样式、阻塞提示时长或 guide 文案，可以先调整 helper 和测试。
- 可读性：组件中原来的多段 map / flatMap / sort / template string 分支收敛为少量函数调用。
- 健壮性：新增测试覆盖 resize 优先覆盖 drag、阻塞粘贴提示段、跨日 display 映射、当前时间提示和 guide 文案格式。
- 性能：本次不改变计算复杂度；helper 仍按已有 segments 和 preview plan 一次性计算。

### 排班时间轴指针会话

涉及文件：

- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- `frontend/dashboard/src/schedule/hooks/useTimelinePointerSession.js`
- `frontend/dashboard/src/schedule/lib/pointer-session.js`
- `test/schedule-pointer-session.test.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`TimelineGrid.jsx` 不再直接负责全局 `pointermove` / `pointerup` 监听的注册和注销，只描述“开始哪一种交互会话”。
- 幂等性：`startPointerSession().stop()` 可重复调用；`pointerup` 会先清理监听再提交结束回调，避免重复结束产生副作用。
- 低耦合高内聚：DOM 监听生命周期集中到 `pointer-session.js`，React ref 和卸载清理集中到 `useTimelinePointerSession`，时间轴业务分支仍留在组件内。
- 失败隔离：缺少 `window` 或测试环境没有 target 时安全降级，不会因为 SSR/测试环境崩掉整页。
- 演进友好：后续如果要支持 pointer cancel、触摸兼容或捕获指针，只需要扩展 pointer session 模块和测试。
- 可读性：组件里四处重复的 `window.addEventListener` 消失，开始交互统一为 `beginPointerSession(session, handlers)`。
- 健壮性：新增测试覆盖 pointerup 单次提交、监听清理、重复 stop 幂等和缺 target 降级。
- 性能：监听数量和事件频率不变；抽离后没有额外渲染状态，也没有新增网络或数据库 I/O。

### 主播管理花名册规则

涉及文件：

- `frontend/dashboard/src/views/StreamersView.jsx`
- `frontend/dashboard/src/streamers/lib/roster.js`
- `frontend/dashboard/src/lib/streamers.js`
- `test/streamer-roster.test.js`
- `test/streamers-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`StreamersView.jsx` 不再直接定义录用/归档判断、注意事项、筛选排序、房间摘要和编辑草稿房间归一化规则。
- 幂等性：`roster.js` 只根据传入 streamers、rooms 和筛选条件返回新结果；新增测试锁住筛选排序不修改原数组。
- 低耦合高内聚：主播花名册的数据口径集中到 `streamers/lib/roster.js`，页面只负责加载、提交和 UI 组合。
- 失败隔离：状态计数、筛选、搜索、直播间摘要和房间归一化可以独立失败并通过单测定位，不会和抽屉渲染或 API 请求混在一起。
- 演进友好：后续如果调整“需处理”规则、录用池口径或默认直播间含义，只需要先改 roster helper 和测试。
- 可读性：页面顶部移除一组业务 helper，`sortedStreamers` 和统计卡变为显式调用命名良好的纯函数。
- 健壮性：新增测试覆盖录用/正式/试播/归档统计、默认录用池筛选、需处理筛选、阶段筛选、搜索过滤、房间摘要和无效房间过滤。
- 性能：筛选排序复杂度不变；统计计算被包进 `useMemo`，避免无关渲染中重复扫描列表。

### 主播管理 UI 组件边界

涉及文件：

- `frontend/dashboard/src/views/StreamersView.jsx`
- `frontend/dashboard/src/streamers/components/StreamerControls.jsx`
- `frontend/dashboard/src/streamers/components/StreamerCreateForm.jsx`
- `frontend/dashboard/src/streamers/components/StreamerRosterList.jsx`
- `frontend/dashboard/src/streamers/components/StreamerEditDrawer.jsx`
- `frontend/dashboard/src/streamers/components/StreamerStatusBadges.jsx`
- `frontend/dashboard/src/streamers/hooks/useStreamerDraft.js`
- `test/streamers-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`StreamersView.jsx` 只保留 API 加载、创建/更新/删除提交、筛选状态和页面编排；新增表单、列表卡、表格、编辑抽屉、状态徽章和基础控件都移入组件目录。
- 幂等性：编辑草稿状态集中到 `useStreamerDraft`，重置和房间切换只作用于本地草稿，不会隐式写入服务端。
- 低耦合高内聚：列表展示组件只依赖 streamer、rooms 和 onEdit；编辑抽屉只依赖 streamer、rooms、onUpdate、onDelete；页面不再知道表格行和徽章细节。
- 失败隔离：新增、编辑、列表展示和筛选控件分别在独立文件中，后续其中一个组件的渲染或交互调整不会牵动整页。
- 演进友好：后续要改花名册卡片、表格列或编辑抽屉，可在对应组件中小步演进；契约测试也改为检查页面引用组件、组件承载 UI。
- 可读性：页面从近千行级 UI 细节收缩为页面状态和主流程，组件名称直接表达用途。
- 健壮性：契约测试覆盖组件拆分后的入口、状态徽章、编辑抽屉、花名册/表格视图和移除批量操作约束。
- 性能：组件拆分不改变渲染复杂度；列表仍按当前筛选结果渲染，未新增全局监听或额外请求。

### 排班候选主播规则

涉及文件：

- `frontend/dashboard/src/lib/streamers.js`
- `frontend/dashboard/src/schedule/components/ShiftEditor.jsx`
- `frontend/dashboard/src/streamers/lib/roster.js`
- `test/streamers-lib.test.js`
- `test/schedule-frontend-contract.test.js`
- `test/streamer-roster.test.js`

审查结果：

- 单一职责：已改善。录用、归档和历史试播放弃是否能进入排班候选，由 `isSchedulableStreamer` 统一判断；排班编辑器只消费过滤后的候选列表。
- 幂等性：`filterStreamersForRoom` 仍是纯函数，重复执行同一 streamers 和 roomName 只返回同一候选结果，不修改输入数组或页面状态。
- 低耦合高内聚：主播花名册的“已录用”和排班编辑器的“可排班”复用同一规则，避免两个页面各自理解 `isActive` 与 `trial_abandoned`。
- 失败隔离：候选规则有独立单测，组件契约测试防止 `ShiftEditor.jsx` 重新引入 `streamer.isActive && ...` 这类临时判断。
- 演进友好：后续如果合作阶段或归档规则继续变化，只需要先调整 `streamers.js` 和测试，再影响花名册与排班候选。
- 可读性：`handleRoomChange` 不再内联遍历主播并拼业务条件，而是基于共享候选结果保留已选主播。
- 健壮性：新增测试覆盖默认全直播间主播、指定直播间主播、非当前直播间、已归档主播和历史试播放弃主播。
- 性能：候选过滤仍是单次线性扫描，组件只在切换直播间时生成一个 `Set` 做已选主播保留判断。

### 主播详情页汇总口径

涉及文件：

- `frontend/dashboard/src/views/StreamerDetailView.jsx`
- `frontend/dashboard/src/comparison/views/HostDetailView.jsx`
- `frontend/dashboard/src/comparison/api.js`
- `frontend/dashboard/src/comparison/hostDetailModel.js`
- `test/host-detail-model.test.js`
- `test/comparison-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`StreamerDetailView.jsx` 继续只负责路由、日期筛选、主播切换和加载状态；`HostDetailView.jsx` 只负责把汇总结果渲染成卡片和表格；行适配、异常排除后的汇总、直播天数/场数/时长和账号汇总集中到 `hostDetailModel.js`。
- 幂等性：`hostDetailModel.js` 函数只根据传入 sheets 或 rows 返回新结果，不写 React state、不触发 API、不修改输入数组。
- 低耦合高内聚：主播详情专属口径和格式化集中在 comparison model，页面只依赖命名良好的 `buildHostDetailRows`、`buildHostSummary`、`buildHostActivitySummary` 和 `buildHostAccountSummaries`；行适配层明确区分直播净成交 `netRevenue` 和千川净成交 `qianchuanNetRevenue`。
- 失败隔离：如果直播天数、时长、账号汇总、直播支付金额或直播净成交来源口径出错，`test/host-detail-model.test.js` 可以直接定位到模型层，不再需要从 JSX 里倒推公式。
- 演进友好：后续要调整异常排除、大小号排序、活动统计或日期筛选口径时，可以先改模型和测试，再决定 UI 是否需要变化；未确认的新异常规则先不进入排除逻辑。
- 可读性：`HostDetailView.jsx` 顶部删除一组业务 helper，组件更接近“取模型结果 -> 渲染 UI”。
- 健壮性：新增测试覆盖未开播排除、直播日期去重、时长格式化、异常排除后重算 ROI/退款率/转化率、大小号排序、低消耗高 ROI 不再误判异常、GMV 继续使用直播 `liveRevenue` 而不是千川支付金额，以及缺直播净成交时不能用 `qianchuanNetRevenue` 补齐。
- 性能：计算复杂度不变；拆分后仍在 `useMemo` 中按 rows 变化计算，没有新增网络或数据库 I/O。

### 直播数据页列表模型

涉及文件：

- `frontend/dashboard/src/views/LiveDataView.jsx`
- `frontend/dashboard/src/live-data/components/SheetList.jsx`
- `frontend/dashboard/src/live-data/hooks/useSheets.js`
- `frontend/dashboard/src/live-data/lib/sheets.js`
- `test/live-data-sheets-frontend-model.test.js`
- `test/frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`LiveDataView.jsx` 不再直接计算当天进度、房间 tabs 和接播候选；`SheetList.jsx` 不再直接计算房间筛选、主播筛选和进度文案；`useSheets.js` 不再手写默认房间和默认数据单选择规则。
- 幂等性：`live-data/lib/sheets.js` 全部是纯函数，只根据传入 sheets 和筛选条件返回新结果，不写 React state、不触发 API、不修改输入数组。
- 低耦合高内聚：直播数据单集合规则集中到一个模型模块，页面、列表和 hook 都依赖同一套 `PROCESSED_SHEET_STATUSES`、`chooseSelectedSheetId`、`buildSheetListModel` 和 `buildContinuationCandidates`。
- 失败隔离：如果“已处理”的定义、筛选结果、默认选中或接播候选判断出错，`test/live-data-sheets-frontend-model.test.js` 能直接定位到模型层，不会混在上传、确认和详情编辑流程里。
- 演进友好：后续要调整未开播是否算已处理、默认先选哪类状态、房间 tabs 计数或接播候选规则，可以先改模型和测试，再决定页面是否变化。
- 可读性：`LiveDataView.jsx` 删除局部 `addDays` 重复实现，日期运算复用 `lib/date`；列表组件从临时数组计算变为消费命名清楚的模型结果。
- 健壮性：新增测试覆盖完成/未开播进度、空列表文案、房间 tab 计数、筛选组合、默认选中保留、优先未完成场次，以及只把同直播间同账号且更早的场次作为接播候选。
- 性能：当前仍按 sheets 数量线性扫描，页面体量下足够；抽离没有新增网络、数据库 I/O 或全局监听。

### 直播与千川数据单生命周期

涉及文件：

- `src/services/sheet-workflow.js`
- `src/domain/continuation-metrics.js`
- `src/domain/live-data-sheet-metrics.js`
- `src/domain/qianchuan-sheet-metrics.js`
- `src/services/live-data-sheet-service.js`
- `src/services/qianchuan-data-sheet-service.js`
- `test/sheet-workflow.test.js`
- `test/live-data-sheet-metrics.test.js`
- `test/qianchuan-sheet-metrics.test.js`
- `test/live-data-sheet-service.test.js`
- `test/qianchuan-data-sheet-service.test.js`

审查结果：

- 单一职责：已改善。两个业务服务继续保留各自上传入口、字段口径和 repository 编排；识别保存与下游刷新、重算保存、确认保存与下游刷新、确认前指标校验、计算后状态映射、上传/导入处理状态、实际信息调整输入归一与保存刷新、接播设置解析与保存重算、无截图孤儿单清理、自动接播前序链接、日列表排序和 API 基础序列化字段收敛到 `sheet-workflow.js`；累计指标接播扣减规则收敛到 `continuation-metrics.js`。
- 幂等性：重算 helper 在没有源指标时直接返回原 sheet，不写 repository；上下文归一 helper 只返回待保存对象；上下文保存 helper 只执行一次 `updateContext` 和一次下游刷新；接播设置解析只读取候选并返回 `{ mode, predecessorSheetId }`；日同步 helper 只按当前排班集合清理无截图孤儿单，并只对自动接播数据单更新前序链接；处理状态 helper 只包裹一次既有上传/导入动作，成功不额外写失败状态，失败沿用既有 `markFailed` 后抛错语义；确认 helper 只基于当前 sheet 和输入生成一次确认保存参数，重复调用同一输入结果一致。
- 低耦合高内聚：直播侧通过 `normalized_metrics -> calculated_metrics` 配置表达 OCR 扣减链，千川侧通过 `raw_metrics -> normalized_metrics` 配置表达累计扣减链；二者共享生命周期壳、识别保存后的下游刷新、确认保存形状与下游刷新、实际信息校验与保存刷新、接播设置解析与保存重算、基础序列化字段和累计扣减规则，但不共享业务字段定义、专属响应字段和派生公式。
- 失败隔离：`waiting_predecessor`、`needs_review`、`completed` 的状态判定统一到 `statusAfterCalculation`；直播间、主播、账号必填和跨日时段边界统一到 `normalizeSheetContextInput`；接播模式和手动前序校验统一到 `resolveContinuationSetting`；自动接播累计倒退保护和强制接播负数 warning 统一到 `applyContinuationDelta`；日同步里的删除孤儿单、更新自动前序和排序也有单独测试，避免直播和千川以后各自改出不一致状态。
- 演进友好：后续新增数据单类型、调整接播状态、确认保存参数、实际信息字段或累计扣减保护策略，只需要复用同一组 workflow/domain helper，并传入自己的指标字段、公式、最终指标构造函数、候选读取函数和可选字段。
- 可读性：两个 service 删除重复的 `calculateSheetResult -> saveRecognition/saveRecalculation -> status` 样板、`confirm` 手工合并覆盖样板、`updateContext` 字段/时段校验样板、`setContinuation` 模式校验与保存重算样板、`serializeSheet` 基础字段样板、上传/导入 `markProcessing`/`markFailed` 样板，以及 `ensureDay` 里的孤儿单清理、自动接播链接和排序样板；两个指标模块删除重复的累计指标倒退扫描和扣减循环。
- 健壮性：新增测试覆盖空指标不写库、保留完成态重算最终指标、前序未完成时识别结果进入 `waiting_predecessor`、识别保存后刷新下游、确认前统一拒绝等待前序和空指标、确认时合并人工修正并保存最终指标、确认保存后刷新下游、基础序列化契约字段、上传/导入处理状态成功和失败路径、实际信息调整必填字段、跨日时段、直播数据单商品字段、实际信息保存后刷新下游、自动接播按业务日期读取候选、手动接播校验前序、手动否不读取候选、非法模式、接播设置保存后重算并刷新下游、无截图孤儿单清理、日同步自动前序更新、日列表排序、自动接播累计倒退不扣减，以及手动强制接播负数 warning。
- 性能：本次不新增数据库查询；仍沿用原有前序 sheet 查询和下游重算路径，只把重复循环收敛到共享 helper。

### 直播数据单指标编辑模型

涉及文件：

- `frontend/dashboard/src/live-data/components/MetricEditor.jsx`
- `frontend/dashboard/src/live-data/lib/metricEditorModel.js`
- `test/metric-editor-model.test.js`
- `test/frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`MetricEditor.jsx` 继续负责基础指标列表、展开态、输入框和视觉反馈；草稿合并、重复输入清除、接播扣减核对链和来源标签集中到 `metricEditorModel.js`。
- 幂等性：模型函数只根据 sheet、key、meta 和 draftOverrides 返回新结果，不修改输入对象、不触发 API、不写 React state。
- 低耦合高内聚：指标编辑专属规则聚合到一个模型模块，UI 通过 `buildDraftFinalMetrics`、`buildNextDraftOverrides` 和 `buildMetricAuditModel` 显式消费。
- 失败隔离：后续如果接播扣减、人工录入、人工修正或 OCR 来源标签出错，`test/metric-editor-model.test.js` 可以直接定位，不需要从 JSX 展开态中排查。
- 演进友好：后续调整指标口径、增加核对步骤或改变“与系统计算值一致则清除草稿”的规则时，优先改模型和测试，UI 结构可以保持稳定。
- 可读性：`MetricEditor.jsx` 删除 `Object.fromEntries` 合并和多段数值判断，组件主体更接近“取模型 -> 渲染”。
- 健壮性：新增测试覆盖草稿合并不可变、重复输入计算值/空值/非法值时清除覆盖、接播累计值扣减展示、人工修正和人工录入来源优先级。
- 性能：计算仍按基础指标数量线性执行；抽离没有新增请求、监听或额外渲染状态。

### 直播数据单详情状态模型

涉及文件：

- `frontend/dashboard/src/live-data/components/SheetDetail.jsx`
- `frontend/dashboard/src/live-data/lib/sheetDetailModel.js`
- `test/sheet-detail-model.test.js`
- `test/frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`SheetDetail.jsx` 继续负责上传区、指标区、底部操作和异步动作；可编辑/可确认状态、前序数据单匹配、时长标签、计算警告过滤、底部文案和反馈消息集中到 `sheetDetailModel.js`。
- 幂等性：模型函数只根据 sheet、sheets、statusMeta 和 uploading 返回新结果，不修改输入对象、不触发 API、不写 React state。
- 低耦合高内聚：直播数据单详情的状态规则聚合在一个模型模块，UI 通过 `buildSheetDetailState`、`feedbackMessage` 和 `feedbackFromError` 显式消费。
- 失败隔离：如果等待前序、处理中、未开播、已完成修正等状态规则出错，`test/sheet-detail-model.test.js` 可以直接定位到模型层，不需要从异步上传或确认流程里倒查。
- 演进友好：后续如果新增数据单状态、调整确认条件或改变上传/保存反馈文案，可以先改模型和测试，再决定 UI 是否需要变化。
- 可读性：`SheetDetail.jsx` 删除多处内联状态数组、`Object.keys(sheet.calculatedMetrics)` 判断和重复错误兜底，组件更接近“状态模型 -> 渲染与动作”。
- 健壮性：新增测试覆盖可编辑/可确认状态、锁定状态、底部文案、时长格式化、前序匹配、计算警告过滤和错误反馈兜底。
- 性能：状态计算仍按 sheets 线性查找前序；详情页只处理当前选中场次，未新增网络、数据库 I/O 或全局监听。

### 千川数据单详情状态模型

涉及文件：

- `frontend/dashboard/src/qianchuan-data/components/SheetDetail.jsx`
- `frontend/dashboard/src/qianchuan-data/lib/sheetDetailModel.js`
- `test/qianchuan-sheet-detail-model.test.js`

审查结果：

- 单一职责：已改善。`SheetDetail.jsx` 继续负责截图上传、指标编辑、确认按钮和异步动作；状态 meta、可编辑/可确认判断、指标分组、底部文案和反馈消息集中到 `sheetDetailModel.js`。
- 幂等性：模型函数只根据 sheet、statusMeta 和 uploading 返回新结果，不修改输入对象、不触发 API、不写 React state。
- 低耦合高内聚：千川详情规则保留在千川模块内，不复用直播详情 model，也不把 `normalizedMetrics` 是否可确认这类判断散落回 JSX。
- 失败隔离：如果处理中锁定、已完成修正、空指标不可确认或错误反馈文案出错，`test/qianchuan-sheet-detail-model.test.js` 可以直接定位到模型层。
- 演进友好：后续新增千川数据单状态、调整确认条件或指标分组时，先改这个 model 和测试即可；不为了未确认场景提前做复杂状态机。
- 可读性：`SheetDetail.jsx` 删除内联分组、状态三元表达式和 `Object.keys(sheet.normalizedMetrics)` 判断，组件更接近“模型结果 -> 渲染与动作”。
- 健壮性：新增测试覆盖完成态、处理中、空指标、固定分组、可编辑分组、反馈兜底，以及组件必须读取模型而不是内联状态判断。
- 性能：状态计算是常量级小对象组装；没有新增网络、数据库 I/O 或额外渲染副作用。

### 数据库迁移分组

涉及文件：

- `src/db/migrations.js`
- `src/db/migration-groups.js`
- `test/migration-groups.test.js`
- `test/db-shape.test.js`
- `test/migrate.test.js`

审查结果：

- 单一职责：已改善。`migrations.js` 仍承载 SQL 定义，但按 schema 域拆成命名迁移组；`migration-groups.js` 只负责分组校验和展平成执行序列。
- 幂等性：本轮不改任何 SQL 文本和迁移执行顺序；`MIGRATIONS` 仍由确定性的分组数组展平得到。
- 低耦合高内聚：快照、排班、直播数据、千川数据、素材数据和采集执行器相关迁移不再混在单一匿名数组里；执行入口 `migrate.js` 仍只消费公开的 `MIGRATIONS`。
- 失败隔离：分组 helper 会拒绝重复分组名、空分组和空迁移；迁移 SQL 失败的事务回滚路径继续由 `withTransaction` 覆盖。
- 演进友好：后续新增表或索引时先选择迁移组，评审时可以从分组名判断依赖边界；需要进一步目录化时也已有稳定的组名入口。
- 可读性：752 行迁移文件仍长，但结构从匿名大数组变成 6 个命名域，减少定位某类 schema 的认知成本。
- 健壮性：新增测试覆盖分组顺序、展平结果等于公开执行序列、关键依赖顺序，以及重复/空分组的防御性报错。
- 性能：分组展平只在模块加载时做一次线性扫描；不新增数据库 I/O，也不改变迁移事务数量。

### 千川素材页面展示组件边界

涉及文件：

- `frontend/dashboard/src/views/QianchuanMaterialsView.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsChart.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsControls.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsTables.jsx`
- `frontend/dashboard/src/qianchuan-data/hooks/useMaterialsAnalysis.js`
- `frontend/dashboard/src/qianchuan-data/hooks/useMaterialDetail.js`
- `test/qianchuan-materials-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`QianchuanMaterialsView.jsx` 继续负责日期、趋势指标、路由参数和页面组合；素材列表读取、直播间/账号 options、默认选择兜底和刷新状态集中到 `useQianchuanMaterialsAnalysis`；素材详情读取集中到 `useQianchuanMaterialDetail`；Recharts 折线图细节集中到 `QianchuanMaterialsChart.jsx`；筛选、分段、粒度、指标选择、指标卡和状态条集中到 `QianchuanMaterialsControls.jsx`；素材父子行表格、直播间画面表、素材表、素材详情明细表列配置和状态徽章集中到 `QianchuanMaterialsTables.jsx`。
- 幂等性：本轮只搬迁列表读取 hook 和展示组件，不改变请求参数、API、排序、筛选、指标计算或路由跳转；hook 的 refresh 重复执行只覆盖当前分析状态，表格组件只根据 props 和本地排序状态渲染，不写外部状态。
- 低耦合高内聚：主页面不再直接依赖 Recharts 的 `XAxis`、`YAxis`、`Tooltip` 等低层 API，也不再内联维护素材 assets API 拼参、通用控件、父子行表格列和详情表列；列表和详情请求状态分别聚合在 hook，图表轴值归一和 tooltip 展示聚合在图表组件，资产表行转换和列配置聚合在表格组件。
- 失败隔离：后续如果趋势图 tooltip、双轴渲染、粒度控件、父子行展开、素材表列配置或详情明细表排序出问题，可以先定位到组件层；如果列表 API、空范围默认选择、刷新失败或详情读取失败出问题，可以先定位到对应 hook；URL 日期同步仍留在页面层。
- 演进友好：后续要把素材趋势图或素材父子行表复用到素材详情、直播间详情或其他千川页面时，可以复用对应组件；列表页或详情页若要增加查询缓存、空状态策略或旧 payload 兼容，也可以优先扩展 hook。
- 可读性：主视图从 1719 行逐步降到 756 行，页面主体更接近“读取 hook/model 结果 -> 渲染页面块”的阅读顺序；旧的未使用 `AssetDrawer` 已移除，详情入口统一走路由。
- 健壮性：契约测试新增断言，固定主页面导入列表/详情读取 hook、图表/控件/表格组件，素材 assets API 拼参留在 hook，Recharts 低层实现留在图表组件，父子行表格和详情明细表实现留在 `QianchuanMaterialsTables.jsx`，避免大页面回流。
- 性能：拆分不改变渲染复杂度、图表数据构造和表格行数；Vite 仍按现有 chunk 策略拆出 `recharts`，未新增网络或数据库 I/O。

### 排班服务导出边界

涉及文件：

- `src/services/schedule-service.js`
- `src/services/schedule-core.js`
- `src/services/schedule-export.js`
- `test/schedule-export.test.js`
- `test/schedule-service.test.js`

审查结果：

- 单一职责：已改善。`schedule-service.js` 继续负责排班 CRUD、导入、复制、分享和导出编排；Excel 范围归一、文件名、总览 sheet、明细 sheet 和工作簿生成集中到 `schedule-export.js`；公共排班错误和日期工具集中到 `schedule-core.js`。
- 幂等性：本轮不改仓库写入、导入替换、复制和飞书发送逻辑；导出模块只根据输入 entries、range 和 generatedAt 生成 buffer，不写数据库、不修改输入。
- 低耦合高内聚：服务层不再直接依赖 `ExcelJS`，只消费 `normalizeExportRange`、`formatExportFilename` 和 `buildScheduleExportWorkbook` 三个导出入口；日期校验与错误对象由 core 模块复用，减少重复规则。
- 失败隔离：如果 Excel 样式、工作表列、文件名或导出范围出错，`test/schedule-export.test.js` 可直接定位到导出模块；排班新增、复制、分享等服务测试不需要承载 Excel 细节。
- 演进友好：后续导出要新增主播工时列、日报 sheet 或其他文件格式时，可以扩展 `schedule-export.js`，服务层 API 和排班校验规则保持稳定。
- 可读性：`schedule-service.js` 从 1221 行降到 724 行，移除了 497 行导出格式细节，服务主体更接近“校验输入 -> 调仓库 -> 序列化结果”的阅读路径。
- 健壮性：新增测试覆盖默认上海月份、自定义日期范围、结束日期早于开始日期、月份格式错误、非法文件名字符清理，以及生成的 Excel 双工作表关键单元格。
- 性能：导出仍只在用户请求导出时构建 workbook；拆分没有新增数据库 I/O，也没有改变 entries 遍历复杂度。

### 排班页面导出边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/hooks/useScheduleExport.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续负责排班页状态编排；Excel 导出参数初始化、范围校验、`api.download`、文件保存和导出错误状态集中到 `useScheduleExport`。
- 幂等性：本轮不改变导出 API、文件名、月份/范围/直播间参数和下载行为；重复点击仍由 `exportingSchedule` 防重，hook 内部保留原有导出中保护。
- 低耦合高内聚：页面不再直接知道 `/api/schedules/export` 和 `saveBlob`；后续调整导出接口或浏览器保存策略，只改 hook 和对应契约测试。
- 失败隔离：导出失败只影响 `exportError` 和导出弹窗，不影响排班时间轴、复制粘贴、飞书发送和编辑器状态。
- 演进友好：后续如果导出要增加主播工时、直播间分组或导出格式，可以先扩展 hook；如果只是调整导出表单布局，优先改 `ScheduleExportDialog`。
- 可读性：`ScheduleView.jsx` 从 1172 行降到 1133 行，去掉下载副作用和参数拼装，排班页主体更接近“排班交互 + 弹窗组合”。
- 健壮性：契约测试迁移断言，固定导出副作用位于 `useScheduleExport`，页面不再直接持有 `api.download` 和导出 API 路径。
- 性能：拆分不改变导出触发时机、网络请求次数和文件保存流程；未新增轮询或同步阻塞。

### 排班页面飞书分享边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/hooks/useScheduleShare.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续负责按钮、反馈条和弹窗渲染；飞书发送确认、默认次日、当前直播间群配置保存、发送/保存中的 loading 和成功/失败反馈集中到 `useScheduleShare`。
- 幂等性：本轮不改变接口语义；重复点击仍由 `sharingSchedule` / `savingLarkSettings` 防重，hook 内部保留原有发送中和保存中保护。
- 低耦合高内聚：页面不再直接知道 `/api/schedules/share-day` 和 `/api/schedules/rooms/:slotIndex`；后续调整飞书发送目标、缺群配置提示或群配置保存策略时，优先改 hook 和契约测试。
- 失败隔离：飞书发送失败和群配置保存失败只更新 `shareFeedback`，不影响排班时间轴、编辑器、复制粘贴和导出状态。
- 演进友好：后续要做发送记录、重复发送防重或发送前预览，可先扩展 `useScheduleShare`；如果只是改弹窗布局，再拆 `ScheduleShareDialog` 而不碰接口副作用。
- 可读性：`ScheduleView.jsx` 从 1133 行降到 1046 行，删除发送排班和保存群配置的 API 拼参、loading 与错误分支，页面主体更接近“排班交互 + 弹窗组合”。
- 健壮性：契约测试迁移断言，固定分享副作用位于 `useScheduleShare`，页面保留弹窗入口、日期输入和发送状态，但不再直接持有分享 API 路径。
- 性能：拆分不改变发送触发时机、网络请求次数和状态更新路径；未新增轮询、全局监听或同步阻塞。

### 排班页面工具栏边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续持有当前周、导出、飞书分享和帮助弹窗状态；顶部周切换、日期选择、快捷操作、飞书群、导出和发送按钮的展示集中到 `ScheduleToolbar`。
- 幂等性：本轮不改变任何回调语义；工具栏只调用父层传入的 handler，不直接写 API、不保存状态、不派生业务数据。
- 低耦合高内聚：工具栏视觉和按钮禁用文案聚合在组件层；页面只通过命名 props 表达动作，不再直接依赖 Tremor `Button`、周切换图标和工具栏布局细节。
- 失败隔离：导出中、发送中和日期切换的按钮状态仍由父层控制；如果工具栏布局或按钮文案出错，可先定位 `ScheduleToolbar`，不影响时间轴、编辑器或弹窗逻辑。
- 演进友好：后续调整工具栏密度、移动端折行、更多菜单或按钮顺序时，优先改组件和契约测试，不需要触碰排班移动、复制粘贴或飞书发送副作用。
- 可读性：`ScheduleView.jsx` 从 1046 行降到 990 行，移除顶部工具栏 JSX 和相关图标 import，页面主体更接近“状态编排 + 页面区域组合”。
- 健壮性：契约测试迁移断言，固定顶部工具栏实现位于 `ScheduleToolbar`，页面仍显式消费 `ScheduleToolbar` 和各个业务 handler。
- 性能：拆分不改变渲染层级中的状态数量、网络请求或事件监听；组件只随父层状态正常重渲染。

### 排班页面飞书弹窗边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleShareDialog.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleLarkSettingsDialog.jsx`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续持有分享确认、飞书群配置开关和 handler；发送确认弹窗与飞书群配置弹窗的表单结构、标签、按钮和状态文案分别集中到两个展示组件。
- 幂等性：本轮不改变提交逻辑；两个弹窗只调用父层传入的 `onSubmit` / `onClose` / `onChange`，不直接写 API、不维护本地业务状态。
- 低耦合高内聚：飞书分享副作用留在 `useScheduleShare`，弹窗 UI 留在 `schedule/components`，页面只负责把状态和 handler 串起来。
- 失败隔离：发送失败、保存失败仍由 hook 的 `shareFeedback` 反馈；弹窗布局或文案出错可定位组件，不影响时间轴、工具栏、导出和排班编辑。
- 演进友好：后续要把飞书群配置改成更多字段、发送确认增加预览或拆成抽屉，可以先改对应组件，不触碰分享 API 和排班动作。
- 可读性：`ScheduleView.jsx` 从 990 行降到 873 行，移除两段弹窗 JSX，页面尾部更接近“弹窗组件组合”而不是长表单堆叠。
- 健壮性：契约测试迁移断言，固定发送确认和飞书群配置文案位于对应组件，页面不再直接持有这些弹窗文案。
- 性能：拆分不改变弹窗显示条件、网络请求次数和表单提交路径；组件未新增轮询、全局监听或额外数据遍历。

### 排班页面导出弹窗边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleExportDialog.jsx`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续持有导出开关和 handler；导出弹窗的表单结构、月份/范围切换、直播间范围选择、错误提示和按钮状态集中到 `ScheduleExportDialog`。
- 幂等性：本轮不改变提交逻辑；弹窗只调用父层传入的 `onSubmit` / `onClose` / `onChange`，不直接写 API、不维护本地业务状态。
- 低耦合高内聚：导出副作用留在 `useScheduleExport`，导出 UI 留在 `schedule/components`，页面只负责把状态和 handler 串起来。
- 失败隔离：导出失败仍由 hook 的 `exportError` 反馈；弹窗布局或文案出错可定位组件，不影响时间轴、飞书发送、复制粘贴和排班编辑。
- 演进友好：后续要调整导出字段说明、月份/日期控件或直播间范围选项，可以先改展示组件，不触碰导出 API 和文件保存逻辑。
- 可读性：`ScheduleView.jsx` 从 873 行降到 739 行，页面尾部进一步收敛为弹窗组件组合，减少长表单 JSX 对排班主流程的干扰。
- 健壮性：契约测试迁移断言，固定导出弹窗文案位于 `ScheduleExportDialog`，页面不再直接持有导出表单文案和 input id。
- 性能：拆分不改变弹窗显示条件、网络请求次数和表单提交路径；组件未新增轮询、全局监听或额外数据遍历。

### 排班页面帮助弹窗边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/components/ScheduleHelpDialog.jsx`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续持有帮助弹窗开关；快捷操作说明、弹窗结构、关闭按钮和可访问性属性集中到 `ScheduleHelpDialog`。
- 幂等性：本轮不改变任何业务动作；帮助弹窗只读 `isOpen` 并调用 `onClose`，不写 API、不改变排班状态。
- 低耦合高内聚：快捷说明文案不再散落在排班主页面，后续调整提示文本只改展示组件和契约测试。
- 失败隔离：帮助弹窗显示或文案异常不会影响时间轴、复制粘贴、飞书发送、导出和编辑器状态。
- 演进友好：后续如果快捷操作继续变化，可以先在 `ScheduleHelpDialog` 更新 `HELP_ITEMS`，再同步行为契约测试，不必触碰主页面。
- 可读性：`ScheduleView.jsx` 从 739 行降到 706 行，页面尾部只保留弹窗组件挂载，不再堆叠说明文案。
- 健壮性：契约测试迁移断言，固定帮助文案位于 `ScheduleHelpDialog`，页面不再直接持有“排班快捷操作”和具体快捷说明。
- 性能：拆分不改变弹窗显示条件、事件监听或网络请求；帮助项为静态数组，渲染成本可忽略。

### 排班页面动作编排边界

涉及文件：

- `frontend/dashboard/src/views/ScheduleView.jsx`
- `frontend/dashboard/src/schedule/hooks/useScheduleActions.js`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ScheduleView.jsx` 继续做页面组合和弹窗挂载；编辑器状态、选择集、剪贴板、粘贴锚点、撤销栈、操作反馈、右键菜单和排班动作 handler 集中到 `useScheduleActions`。
- 幂等性：本轮不改变排班动作语义；粘贴仍保留创建项和改动项回滚，删除仍走确认，快捷键仍按当前选中、剪贴板和右键状态触发。
- 低耦合高内聚：时间轴重排仍在 `@/lib/timeline`，快捷键解析仍在 `keyboard-shortcuts`，动作 hook 只编排 UI 状态、API 副作用和反馈文案。
- 失败隔离：移动、resize、粘贴、删除失败仍只影响本次操作，并通过 alert / feedback / refresh 恢复；粘贴失败继续回滚已创建和已修改的排班块。
- 演进友好：后续调整复制粘贴、撤销、右键菜单或快捷键行为，可以先改 action hook 和契约测试，不再进入主页面 JSX。
- 可读性：`ScheduleView.jsx` 从 706 行降到 375 行，页面主体更接近“取状态 -> 渲染区域 -> 挂弹窗/菜单”。
- 健壮性：契约测试固定快捷键、副作用 API、复制/粘贴清理和右键菜单监听位于 `useScheduleActions`，并断言页面不再直接持有时间轴纯计算工具。
- 性能：拆分不改变 API 请求次数、拖拽重排复杂度或全局监听语义；只把原页面内的动作编排封装到 hook。

### 排班时间轴展示卡片边界

涉及文件：

- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`
- `frontend/dashboard/src/schedule/components/TimelineCards.jsx`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`TimelineGrid.jsx` 继续负责周视图、hover anchor、pointer session、拖拽、resize、创建、框选和预览编排；`TimelineCards.jsx` 负责班次卡、粘贴/顺延预览卡、创建预览卡和时间引导线的展示。
- 幂等性：本轮只搬迁展示组件，不改拖拽、顺延、创建、粘贴、右键、选择和 resize 的状态流转；同一输入 segments 仍渲染同一视觉结果。
- 低耦合高内聚：班次卡片的时长、账号、中控接班、跨日“接上日”和选中态样式集中到展示组件；时间轴主体不再知道卡片内部排版细节。
- 失败隔离：后续卡片样式、tooltip、resize handle 或预览卡文案异常，可先定位 `TimelineCards.jsx`；拖拽和 pointer 会话问题仍定位 `TimelineGrid.jsx` / timeline lib。
- 演进友好：后续要调整卡片密度、增加字段或优化跨日展示，只改展示组件和契约测试，不需要触碰时间轴 pointer 逻辑。
- 可读性：`TimelineGrid.jsx` 从 865 行降到 653 行，展示卡片细节移入 220 行的独立组件文件。
- 健壮性：契约测试新增 `timelineCards` 读取，固定 resize handle、选中态、接上日、中控接班和顺延预览文案属于展示组件，时间轴主体只保留组件调用。
- 性能：拆分不改变渲染层级、数据遍历次数或全局监听；展示组件仍按原 segments 和 preview segments 渲染。

### 排班编辑器表单展示边界

涉及文件：

- `frontend/dashboard/src/schedule/components/ShiftEditor.jsx`
- `frontend/dashboard/src/schedule/components/ShiftEditorSections.jsx`
- `test/schedule-frontend-contract.test.js`

审查结果：

- 单一职责：已改善。`ShiftEditor.jsx` 继续负责草稿初始化、账号模式、时间换算、校验、保存、删除和字段 handler；`ShiftEditorSections.jsx` 负责标题、日期/直播间、时间段、主播、账号/中控、备注和底部动作区展示。
- 幂等性：本轮只搬迁表单 JSX，不改保存 payload、删除确认、校验条件、接班时间换算、账号自定义和主播过滤行为。
- 低耦合高内聚：表单布局、标签、输入控件和错误展示集中到 sections；主编辑器只通过命名 props 传入字段值和回调。
- 失败隔离：后续控件样式、标签、错误展示或表单布局异常可先定位 `ShiftEditorSections.jsx`；保存失败、删除失败和校验错误仍定位 `ShiftEditor.jsx`。
- 演进友好：后续要调整时间块、账号/中控或主播选择交互，可以先改对应 section；如果要改业务校验，再改主编辑器或抽 model。
- 可读性：`ShiftEditor.jsx` 从 611 行降到 363 行，表单展示移入 370 行的独立组件文件。
- 健壮性：契约测试新增 `shiftEditorSections` 读取，固定 UI 文案属于 sections，保存、校验、接班和主播过滤 handler 仍在主编辑器。
- 性能：拆分不改变状态数量、API 请求、校验频率或列表遍历；表单 sections 只随父组件状态正常重渲染。

### 整体架构复盘

扫描范围：

- 服务层：`src/services/*.js`
- 仓库层：`src/db/repositories/*.js`
- 前端页面与组件：`frontend/dashboard/src/**/*.js(x)`
- 审查记录：`docs/plans/2026-07-04-code-quality-audit.md`

当前数据流：

```mermaid
flowchart LR
  A["插件采集 / OCR 上传 / 手工录入"] --> B["service 编排与校验"]
  B --> C["repository SQL 与事务"]
  C --> D["model/lib 纯规则"]
  D --> E["页面状态编排"]
  E --> F["components 展示与交互"]
```

审查结果：

- 单一职责：P0/P1 的核心规则已经明显下沉，素材列表/详情读取 hook、素材父子行表格和详情明细表、排班导出 hook、排班飞书分享 hook、排班动作编排 hook、排班时间轴展示卡片、排班编辑器表单块、排班工具栏组件、导出弹窗组件、帮助弹窗组件和飞书弹窗组件也已从主页面拆出；`QianchuanMaterialsView.jsx` 主要剩余风险是同时导出列表页和详情页。
- 幂等性：数据导入、素材分析和多数前端模型已用纯函数或事务保护；素材同任务同 tab 重复上传、同采集时间 payload 重复上传已复用既有 batch；飞书分享页面副作用已收敛到 hook，但服务层发送记录、缺少采集时间 payload 的防重策略和重复采集日志仍需单独设计。
- 低耦合高内聚：repository 事务、素材窗口、素材分析、排班分享、排班导出、主播候选、数据单生命周期都已经有稳定入口；剩余耦合主要来自大页面同时知道 API 参数、筛选状态、弹窗状态和展示结构。
- 失败隔离：仓库事务 helper 已统一回滚路径，排班多组导入已先校验再写入；后续需要继续把外部接口失败和局部 tab 采集失败做成明确的可恢复状态。
- 演进友好：数据口径模块化后，改公式优先改 model/lib 和测试；但素材页、排班页的 UI 状态仍偏集中，未来加筛选、弹窗或表格列容易出现“大文件局部改动互相影响”。
- 可读性：当前最大文件为 `QianchuanMaterialsView.jsx` 756 行、`schedule-service.js` 738 行、`TimelineGrid.jsx` 653 行、`qianchuan-material-service.js` 415 行；`ShiftEditor.jsx` 已降到 363 行，不再是排班页最大的维护风险。
- 健壮性：已覆盖跨日、累计转增量、异常排除、归档主播、导入事务、同任务同 tab 重复上传、同采集时间 payload 重复上传等高风险边界；旧插件 payload、重复飞书发送、缺少采集时间 payload 和大表格空值列仍应补契约测试。
- 性能：目前主要计算仍是线性扫描；大表格和素材趋势如果数据量继续增长，优先考虑分页/虚拟滚动/按范围缓存，而不是在页面组件里继续堆 `useMemo`。

模块依赖风险：

- `QianchuanMaterialsView.jsx` 已移出列表/详情读取 hook、素材父子行表格和详情明细表，但仍同时承担列表页和详情页两个页面导出；后续如继续增长，可按页面导出拆文件。
- `ScheduleView.jsx` 已移出导出副作用、飞书分享副作用、动作编排、顶部工具栏 JSX、导出弹窗 JSX、帮助弹窗 JSX 和飞书弹窗 JSX；当前剩余内联风险主要是 `RoomTab` 改名逻辑和右键菜单展示，后续如继续压缩可拆 `RoomTab` / `ScheduleContextMenu`。
- `TimelineGrid.jsx` 已移出展示卡片，但仍集中承担 pointer session、拖拽、resize、创建、框选和 hover anchor 编排；后续如果继续压缩，优先拆可测试的 day column / hour rail 展示，不先动 pointer 状态机。
- `ShiftEditor.jsx` 已移出表单展示块，当前保留草稿状态、校验和保存/删除副作用；后续只有在校验继续增长时再抽 `shift-editor-model`，避免过早抽象。
- `qianchuan-material-service.js` 已拆出 analytics/window/import/query/tasks/idempotency，并补了同任务同 tab、同采集时间 payload 复用；当前主要保留上下文匹配、批次写入编排和少量 repository 编排；下一轮可评估缺少采集时间 payload 的边界和外部副作用记录。
- 数据单 repository 行映射仍分别散落在直播、千川和素材仓库，后续如果字段继续扩展，可以抽出 mapper，但当前不急于大重写。
- 飞书发送和插件采集属于外部副作用，幂等策略不应藏在 UI 按钮里，应放到 service 层或 repository 记录里统一处理。

下一轮优先级：

1. 直播数据单：梳理上传、识别保存、确认、未开播、接播扣减、状态流转和详情页展示口径。
2. 千川数据单：梳理 OCR 保存、人工修正、确认、接播扣减、消耗/ROI/订单口径和运营模板复用规则。
3. 数据单共享规则：只抽直播和千川已经重复的状态判断、字段口径、接播扣减和确认前校验，不为了未来场景预留复杂抽象。
4. 数据对比与主播详情：等数据单口径稳定后，再回看汇总、异常排除、大小号拆分和主播维度统计。

### 待审查模块队列

按当前体量和业务风险优先级：

1. 直播数据单服务与前端 model：先确认现有共享生命周期 helper 是否已经够清爽，继续拆明显重复的状态和口径规则。
2. 千川数据单服务与前端 model：优先处理 OCR 不完整、接播扣减、确认保存和派生指标口径，避免服务层和页面重复计算。
3. 数据单共享规则测试：补最小必要的重复确认、缺字段、跨日、接播链和扣减后负数边界测试。
4. 数据对比与主播详情：只在数据单规则稳定后处理汇总读取，避免上游口径没稳就改展示。

## 下一步

进入 P0 数据单收口：

- 素材模块先暂停，除非发现会污染直播/千川数据单结果。
- 下一步先审查直播数据单和千川数据单现有 service、workflow、model 和测试，找出已经重复或职责混杂的规则。
- 继续遵守“小步拆分 + 最小必要测试”的节奏；达到 MVP 开发要求即可停止，不做一次性大重写。
- 每完成一个拆分点，继续在本文档追加审查记录和验证证据。
