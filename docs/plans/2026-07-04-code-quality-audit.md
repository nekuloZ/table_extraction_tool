---
title: 代码质量分模块审查
date: 2026-07-04
tags:
  - maintainability
  - refactor
  - frontend
---

# 代码质量分模块审查

目标：按模块分别检查，再做整体架构复盘。检查维度包括单一职责、幂等性、低耦合高内聚、失败隔离、演进友好、可读性、可维护性、健壮性和资源效率。

## 当前结论

本轮先处理体量和风险较高的素材数据、排班服务和排班仓库。`QianchuanMaterialsView.jsx` 原来同时负责页面状态、接口请求、渲染、素材聚合、趋势分桶、明细分桶和格式化。`qianchuan-material-service.js` 同时承载入库编排和素材分析口径。`schedule-service.js` 与 `schedule-repository.js` 则分别存在飞书分享构造、时间格式化和事务样板重复的问题。

已完成的调整：

- 新增 `frontend/dashboard/src/qianchuan-data/lib/materials.js`，集中承载素材数据页的纯计算逻辑。
- `QianchuanMaterialsView.jsx` 只保留请求、状态和 UI 组合，继续复用原有展示行为。
- `test/qianchuan-materials-frontend-contract.test.js` 改为验证页面依赖工具模块，并新增纯函数聚合测试。
- 新增 `src/services/qianchuan-material-analytics.js`，集中承载素材累计扣减、资产池占比、趋势汇总和范围汇总。
- 新增 `src/services/schedule-formatters.js` 与 `src/services/schedule-share.js`，把排班展示格式和飞书分享卡片从服务主体拆出。
- 新增 `src/db/repositories/transaction.js`，统一 repository 事务提交、失败回滚和连接释放。
- `qianchuan-material-repository.js` 复用共享事务 helper，并为素材批次范围查询补充复合索引。
- 新增 `frontend/dashboard/src/schedule/lib/keyboard-shortcuts.js` 与 `useScheduleKeyboardShortcuts.js`，把排班全局快捷键规则从页面组件中拆出。
- 新增 `frontend/dashboard/src/schedule/lib/timeline-interactions.js`，把时间轴拖拽、resize、创建和框选预览计算从 `TimelineGrid.jsx` 中拆出。
- 新增 `frontend/dashboard/src/schedule/lib/timeline-rendering.js`，把时间轴展示段、粘贴预览段和 guide label 组装从 `TimelineGrid.jsx` 中拆出。

验证证据：

- `node --test test/qianchuan-materials-frontend-contract.test.js`：8/8 通过。
- `node --test test/qianchuan-materials.test.js`：20/20 通过。
- `node --test test/schedule-service.test.js test/schedules-route.test.js`：26/26 通过。
- `node --test test/schedule-repository.test.js`：2/2 通过。
- `node --test test/db-shape.test.js test/qianchuan-material-repository.test.js test/schedule-repository.test.js`：7/7 通过。
- `node --test test/schedule-keyboard.test.js test/schedule-frontend-contract.test.js`：19/19 通过。
- `node --test test/schedule-timeline-interactions.test.js test/schedule-timeline.test.js test/schedule-frontend-contract.test.js`：38/38 通过。
- `node --test test/schedule-timeline-rendering.test.js test/schedule-timeline-interactions.test.js test/schedule-timeline.test.js test/schedule-frontend-contract.test.js`：43/43 通过。
- `npm run build:dashboard`：通过。
- `npm test`：247/247 通过。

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
- `src/services/qianchuan-material-analytics.js`
- `test/qianchuan-materials.test.js`

审查结果：

- 单一职责：已改善。服务层保留上下文匹配、任务兼容、repository 编排和输入校验；素材累计扣减、资产池占比、趋势点和范围汇总移入 analytics 模块。
- 幂等性：本轮不改变入库写入语义；分析函数按输入 history / batches 纯计算，重复读取不会写状态。
- 低耦合高内聚：数据口径集中到 `qianchuan-material-analytics.js`，服务层只依赖 `applyAssetPoolShares`、`buildAssetRows`、`buildScopeSummary`、`buildTrendPoints` 四个入口。
- 失败隔离：素材分析口径可以独立测试；插件上传、任务领取和数据库保存仍在服务层，避免一个公式调整牵动入库流程。
- 演进友好：后续调整 baseline、半小时累计扣减、直播间画面/视频素材占比时，优先改 analytics 模块和对应测试。
- 可读性：`qianchuan-material-service.js` 从约 1290 行降到约 984 行，素材分析逻辑从服务主体中移出。
- 健壮性：新增测试覆盖累计抓取转增量、资产池占比、范围汇总和趋势汇总；既有测试继续覆盖回退、倒退累计、AIGC 标签、插件上传等路径。
- 性能：本次只做职责拆分，算法复杂度不变；后续再按真实素材规模评估批量聚合成本。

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

### 待审查模块队列

按当前体量和业务风险优先级：

1. `frontend/dashboard/src/views/StreamersView.jsx`：主播管理页面仍偏大，需检查筛选、编辑抽屉、花名册/表格视图是否可进一步分层。
2. `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`：继续检查指针事件监听注册/清理是否能抽成 hook。
3. `src/db/migrations.js` 与 repositories：迁移文件增长较快，需检查 schema 演进、索引策略和仓库职责边界。
4. 整体复盘：检查服务层、仓库层、前端页面层的边界是否稳定，整理后续重构路线。

## 下一步

继续从 `frontend/dashboard/src/views/StreamersView.jsx` 开始，检查主播管理剩余页面职责：

- 筛选、编辑抽屉、花名册和表格视图是否能拆成更小的组件。
- 录用/归档/合作阶段状态是否有单一数据口径。
- 批量操作先删除后，是否还残留无效 UI 状态。
- 现有前端契约测试是否覆盖关键工作流。
