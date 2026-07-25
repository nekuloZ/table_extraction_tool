# 同行采集目标架构 — 阶段 2 实施计划（执行与容量基础）

更新日期：2026-07-25（实施完成，881 测试全过）
状态：代码完成，待部署
依据：docs/designs/competitor-collection-target-architecture.md §12.2、§3、§4.2、§5.1、§7

## 阶段范围

会话状态机、事件时间线、投影状态、SLA 队列。
本阶段不改：dashboard 聚合读模型与工作台三个工作面（阶段 3）、adapter 拆分（阶段 4）、v1 代码删除（阶段 5）。
capability gate：协议版本/插件版本上报与 needs_upgrade 判定已存在（阶段 1 已验证），本阶段不重建，事件时间线顺带落版本信息即可。

## 现状调研结论（2026-07-25 实测）

| 项 | 现状 | 差距 |
|---|---|---|
| 会话状态 | 枚举已有（unbound/ready/offline/needs_login/disabled），但状态写入散落在 repository SQL 4 处 + service 3 处，无统一转换断言 | 设计 §3.1 要求 `assertSessionTransition` 唯一入口 |
| 调度 | 12:00-12:14 建任务，12:15 全量标 missed（`markExpiredCollectionRuns` 写死 "未在 12:15 前完成"） | 设计 §7：12:00 是建单时间不是硬失败线；missed 按会话级 SLA |
| 事件 | 无任何事件表 | 设计 §5.1 `competitor_collection_run_events` 只追加 |
| 投影 | 阶段 1 后 projection 失败仍只 console.error（eng-review M4 遗留） | 设计 §4.2 要求 projection=failed + 待处理事件 |
| run 列 | outcome/snapshot_state 已有 | 缺 queue_entered_at / execution_sla_at / projection_status |

## 实施项

### E. 会话状态机（设计 §3.1）

- [x] E1 域层 `SESSION_TRANSITIONS` + `assertSessionTransition(from, to)`：
  unbound→ready（绑定）、ready→offline（设备离线）、ready→needs_login（独立验证）、ready→disabled（运维）、offline/needs_login→ready（真实验证成功）、disabled→ready（启用+验证）
- [x] E2 service 三个入口走断言：registerSession（unbound→ready）、reportSessionValidation（ready→needs_login / *→ready）、retireSession（→unbound 豁免：退役不是状态机转换而是生命周期终结）
- [x] E3 保持既有规则：单条 run 错误不改写共享会话（阶段 1 已落实，补注释锚定状态机）

### F. 事件时间线（设计 §5.1、§11）

- [x] F1 迁移：`competitor_collection_run_events`（id, run_id, event_type, occurred_at, target_id, collection_session_id, device_id, adapter, outcome, error_code, payload JSONB 脱敏）
- [x] F2 repository：`appendRunEvent()`（只追加）+ `listRunEvents({runId/targetId, cursor, limit})`（cursor 分页，设计 §5.2）
- [x] F3 service 写入点：run 创建(queued)、领取(claimed)、进度(environment_ready/dispatched/capturing/reported)、完成(succeeded:records/no_data)、失败(failed/retrying/login_required/missed)、投影(projection_succeeded/failed/skipped)、会话转换(session_ready/needs_login/unbound)
- [x] F4 脱敏：payload 只留业务字段（outcome/errorCode/进度/版本），禁止 Cookie、凭据、页面全文

### G. 投影状态（设计 §4.2、§5.1）

- [x] G1 迁移：runs + `projection_status TEXT`（pending/succeeded/failed/skipped_no_data/skipped_no_profile）+ `projection_error TEXT`
- [x] G2 completeRun：投影成功→succeeded；失败→failed + 写 projection_error + 追加 projection_failed 事件（待处理）；no_data/无 profile→skipped_*。run 本体保持 succeeded
- [x] G3 失败事件出现在事件时间线（替代 console.error 成为可见信号）

### H. SLA 队列（设计 §7）

- [x] H1 迁移：runs + `queue_entered_at TIMESTAMPTZ`、`execution_sla_at TIMESTAMPTZ`；取消 12:15 硬失败线语义（retry_deadline_at 保留列但不再作为全局截止）
- [x] H2 域层 schedule-policy：`sessionExecutionSlaAt({queueEnteredAt, position, avgDurationSeconds})` = queue_entered_at + position × 近期平均执行耗时（下限保护）
- [x] H3 reconcileScheduledRuns：12:00 后随时可建单（去掉 12:14 窗口与 markMissed）；建单写 queue_entered_at + 初始 execution_sla_at（按当时队位估算）
- [x] H4 markExpiredCollectionRuns 改按 execution_sla_at：超时才 missed，errorCode 改 `SESSION_SLA_EXCEEDED`
- [x] H5 领取与读模型：claim 按 queue_entered_at 升序（已是 scheduled_for 序）；serializeCollectionRun 增加 queueEnteredAt/executionSlaAt/projectionStatus；listDailyHealth 增加每会话队位与预计完成时间
- [x] H6 平均耗时：repository 统计该会话近 7 天 succeeded run 的平均执行时长（captured_at - claimed_at），无样本时默认 5 分钟

### I. 测试与验证

- [x] I1 域层：assertSessionTransition 全转换表、SLA 计算
- [x] I2 service：事件写入点覆盖（创建/领取/完成/失败/投影失败）、投影状态三种走向、12:15 后建单不 missed、SLA 超时标 missed
- [x] I3 迁移演练：生产库事务内验证新表/新列 + 回滚
- [ ] I4 全量 npm test + 前端构建 + 部署后生产核对

## 实施顺序

E（域层状态机）→ F（事件表+写入）→ G（投影状态）→ H（SLA）→ I（测试验证）
每步独立可测，最后一起 commit + deploy。

## 风险与开放问题

- H 的 SLA 估算依赖历史执行耗时，冷启动（无样本）期全部按默认值；估算偏差不阻塞执行，只影响预计完成展示与 missed 时机
- H3 去掉 12:14 窗口后，scheduler 每分钟 tick 会在 12:00 后立即建单，行为与现状一致（现状 12:00-12:14）；12:15 后补建的单不再直接 missed，而是正常排队
- 事件表只追加不清理：量小（每天几件事/目标），阶段 5 评估保留策略
- 计划变更记录：实施中发现与本文冲突时直接改本文并注明日期


## 2026-07-25 实施偏差记录

- 会话状态机断言落在 service 三个入口（register/validation/retire），repository SQL 保持 dumb；退役（→unbound）纳入转换表
- SLA 用「recompute 重算」而非建单时 SQL 内联估算：创建/领取/完成/失败后按会话重算全队列 execution_sla_at，估算逻辑只在域层定义一次
- 事件写入全部走 service 层 emitRunEvent（payload 统一脱敏），repository 只提供 append/list；事件写失败不影响主流程
- 读取端点 `GET /api/competitors/collection/events`（cursor 分页）已加，工作台展示在阶段 3 接
- 旧测试「12:15 后建单标 missed」按新语义改写：12:15 后正常排队，missed 由会话级 SLA 触发
- I4 部署验证待完成
