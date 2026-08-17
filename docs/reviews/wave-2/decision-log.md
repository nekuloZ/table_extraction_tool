# Wave 2 决策记录

更新日期：2026-08-17
状态：`confirmed_and_implemented`

## D-W2-001：数据单写入使用统一 revision precondition

**问题：** 当前两类数据单都有 `revision` 列，但只有部分命令真正把它用于 SQL 条件；直播确认和多个交互命令会忽略前端已读取的 revision，识别/重算路径也可能迟到写回。

**建议：确认。** 不新增队列、事件溯源或通用锁服务。每个数据单命令保留现有 route/service/repository 分层，并采用以下最小契约：

| 命令类型 | 前置 | 冲突处理 |
| --- | --- | --- |
| 页面交互：确认、未开播、重置、上下文/实际信息、接播、截图切换与重跑 OCR | 客户端传当前 `expectedRevision`；所有最终 SQL 写入都以它或同一事务内已推进的后继 revision 为条件 | `409 SHEET_REVISION_CONFLICT`，前端刷新后让用户重新核对，不自动重放 |
| 自动输入：自动上传、结构化导入、识别结果 | service 在开始处理时读取 revision；`processing → terminal` 使用衔接 revision | 冲突时不覆盖、不自动重试；保留既有输入/证据并返回可分类的 `stale` 结果 |
| 依赖重算 | 读取依赖单当前 revision 后条件更新 | 冲突时重新读取当前事实后再计算；不使用旧计算结果落库 |

### 原子边界

- 当前截图版本保存与其后的重置/截图切换必须在一个命令边界内推进 revision，不能在陈旧命令被拒绝后只留下半个“版本已保存”的副作用。
- 已有的直播实际信息—千川同步继续复用 `live-actual-segment-repository` 的 `withTransaction`；仅补齐其请求前置和冲突返回。
- 本切片不改指标公式、不改排班事实源、不改素材持久化，也不让自动输入在冲突后盲重试。

### 验收

1. 同一 revision 的两次确认只有一次成功；失败方不改 `final_metrics`、状态或 revision。
2. 用户确认或重置后，迟到识别不得改回 `needs_review`、`pending` 或覆盖人工修正。
3. 直播和千川的交互命令都返回相同稳定 code；前端显示刷新/重新核对入口。
4. 专用 PostgreSQL gate 覆盖并发确认、迟到识别、重置与截图版本、依赖重算以及直播—千川实际信息同步。

**取舍：** 以一次显式刷新替代静默覆盖；自动输入在冲突时保守停止而非猜测重放，确保数据事实优先于吞吐。

**Decision owner：** 用户（已确认）  
**Implementation owner：** Codex（已实施并通过 Wave 2 Delivery Gate）

发布状态：初始完整 Delivery 发布为 `1.1.163`（`5c104e1`）；当前生产版本为 `1.1.171`（release commit `0bc6351`），已核对 manifest、Docker health 与公开 `/health`。
