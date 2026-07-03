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

验证证据：

- `node --test test/qianchuan-materials-frontend-contract.test.js`：8/8 通过。
- `node --test test/qianchuan-materials.test.js`：20/20 通过。
- `node --test test/schedule-service.test.js test/schedules-route.test.js`：26/26 通过。
- `node --test test/schedule-repository.test.js`：2/2 通过。
- `node --test test/db-shape.test.js test/qianchuan-material-repository.test.js test/schedule-repository.test.js`：7/7 通过。
- `npm test`：235/235 通过。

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

### 待审查模块队列

按当前体量和业务风险优先级：

1. `frontend/dashboard/src/views/ScheduleView.jsx` + `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`：排班交互复杂，需继续拆分拖拽/复制/顺延算法和 UI 状态。
2. `frontend/dashboard/src/views/StreamersView.jsx`：主播管理页面仍偏大，需检查筛选、编辑抽屉、花名册/表格视图是否可进一步分层。
3. `src/db/migrations.js` 与 repositories：迁移文件增长较快，需检查 schema 演进、索引策略和仓库职责边界。
4. 整体复盘：检查服务层、仓库层、前端页面层的边界是否稳定，整理后续重构路线。

## 下一步

继续从 `frontend/dashboard/src/views/ScheduleView.jsx` 和 `frontend/dashboard/src/schedule/components/TimelineGrid.jsx` 开始，先读测试覆盖，再沿排班交互路径检查：

- 拖拽、复制、粘贴、顺延算法是否能从页面状态中进一步拆成纯函数。
- 复杂指针事件失败时是否只影响当前交互，不污染已保存排班。
- 多选和单选状态是否存在隐藏副作用。
- UI 组件是否承载过多业务计算，能否向 `schedule/lib` 下沉。
- 现有前端契约测试是否覆盖关键工作流。
