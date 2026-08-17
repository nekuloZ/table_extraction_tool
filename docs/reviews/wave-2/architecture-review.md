# Wave 2 Architecture Review

更新日期：2026-08-17
状态：`complete_deployed_1.1.171`

## 收口结论

本页保留的是 Discovery 阶段发现的风险，不再表示待确认状态。相关状态、revision、日投影、无效人工 CRUD 与职责边界已按后续确认的 Wave 2 决策和 Delivery Gate 收口；本 Wave 没有未决架构决策。

当前生产版本为 `1.1.171`（release commit `0bc6351`）。该版本包含接播数据单在 `waiting_predecessor` 时仍可创建/采用插件、OCR 与人工候选，以及候选创建后返回最新 `sheet.revision` 的 P0 修复；生产 manifest、Docker health 与公开 `/health` 已核对通过。

## 已确认事实

1. 排班为基础事实：`ensureDay()` 从 `scheduleRepository.listEntries()` 生成或同步两类数据单；无截图的排班孤儿可删除，有截图的孤儿只读保留。
2. 千川实际单依赖直播实际分段：`qianchuan-data-sheet-service` 在可用时从直播单建立 `live_data_sheet_id` 关联，`live-actual-segment-repository` 对实际信息和千川同步使用 `withTransaction`。
3. 共享状态为 `pending → processing → needs_review/completed`，接播前序未完成进入 `waiting_predecessor`；`not_started` 是终止处理分支，`reset` 回到 `pending` 并保留截图版本。
4. 指标基础值、派生值、最终值和人工修正分别落在 raw/normalized/calculated/final/manual 字段；公式仍由各自 domain 所有。

## Discovery 阶段发现与冻结处理

| ID | 级别 | 证据 | 风险与最小处理方向 |
| --- | --- | --- | --- |
| `W2-P0-01` | P0 | 直播前端确认请求传 `expectedRevision`；`live-data-sheet-service.confirm()` 调用 `repository.confirmSheet()` 时未传该字段；repository SQL 虽已支持 `revision` 条件。直播的 `markNotStarted`、`reset`、`saveActualInfo`、截图切换也未从前端带入该前置。识别路径的 `markProcessing`、直播 `saveRecognition`、依赖 `saveRecalculation` 没有统一 revision fence；千川 `saveRecognition` 虽支持可选 revision，`sheet-workflow` 未传入。 | 陈旧确认或迟到识别可能覆盖更新后的事实或状态。建立唯一的 mutation precondition：交互命令以读取 revision 写入，自动输入以操作 token + 读取 revision 写入；失败返回稳定冲突语义，自动输入不得把新状态复活。 |
| `W2-P1-01` | P1 | 两个前端 hook 均提供 `POST /api/*-data-sheets`、`PUT /:id` 和/或 `DELETE /:id`；两个实际 route 都没有这些端点。`SheetList` 的新建/编辑/删除入口会打开 `SheetFormDialog` 并触发不存在的 API。 | 用户可进入必然 404 的工作流，且与“排班是数据单事实源”冲突。默认最小方案是移除无效人工 CRUD 与表单，而非新增绕过排班的写入口。 |
| `W2-P1-02` | P1 | 两个 `ensureDay()` 依次执行孤儿清理、创建/更新、接播链接和重算；核心 data-sheet repository 未使用 `withTransaction`。实际分段同步已有独立事务，反衬日同步缺少相同边界。 | 中途失败或并发日同步会暴露部分生成、部分接播/重算的日视图。按单个 business date 设计原子同步边界和 PostgreSQL 回滚/重复执行 Gate。 |
| `W2-P1-03` | P1 | `docs/modules/live-data.md` 把完成状态写为 `confirmed`，schema、共享流程、API/UI 实现使用 `completed`。 | 文档与真实状态机不一致，会误导后续功能和测试。把文档、状态表、前端 meta 与迁移约束收敛到同一命名。 |
| `W2-P1-04` | P1 | `sheet-workflow.js` 同时持有序列化、孤儿清理、接播匹配、计算、识别、确认、上下文、重置、依赖递归等独立变化轴（788 行）。直播 service 还混合输入、实际分段、导出和快照管理（805 行）。 | 测试虽通过，未来任一状态变化仍需要穿透多个不相干职责。先稳定 mutation 合同，再按“生命周期命令 / 接播依赖 / 输入版本”拆纯规则和编排边界，保持协议不变。 |

## 历史验收状态

- 真实生产历史数据不进行直接写入迁移；Wave 2 以脱敏本地回放替代，并已通过正常成交、消耗无成交与接播三类样本验收。
- 结构化千川输入的终端/插件运行时兼容仍属于 Wave 3/4；Wave 2 只确认数据单的消费、版本与审计合同。

## 不在本 Wave 的结论

千川素材通知 topic 和结构化导入周边不构成素材模块 Review；素材持久化、素材页面、采集插件及评论分析均维持用户明确的延期状态。
