# 同行采集领取截止与状态收敛：测试计划

日期：2026-08-10
对应设计：[领取截止与状态收敛](./2026-08-10-competitor-collection-claim-deadline-state-convergence.md)

## Gate

以 `scripts/verify-competitor-collection-postgres.js` 为真实 PostgreSQL gate。它必须只连接可丢弃的本地 gate 数据库，运行 migration 后在真实事务、行锁与并发连接中执行本计划；mock 单元测试不可以替代这些断言。

## 单元测试

| 区域 | 用例 |
| --- | --- |
| domain | `queued/retrying -> failed` 合法；明确 `failed + TERMINAL_OFFLINE` 的 outcome 为 `failed`；`dispatched` 将 claimed 推进为 running。 |
| service | expiry-first 的 report 入口、receipt 幂等、旧 token 拒绝、manual retry 截止公式、重绑会话验证与自动事件 payload。 |
| repository | 单次 operation time、共用截止谓词、自动转移携带事件、manual 创建的 `created` 结果。 |
| migration | 新字段、两个 partial index、加法迁移兼容及 legacy queued/retrying 回填公式。 |

## 真实 PostgreSQL 场景

1. manual queued 到达 `claim_deadline_at` 后仅一次变为 `failed + TERMINAL_OFFLINE`，并原子写一条 `run_failed`。
2. manual 在截止前 claim 成功；过期扫描不能覆盖为 failed。
3. manual 首次 claim lease 到期转 retrying，并将新领取截止设为 `max(operation time, next_attempt_at) + 5 minutes`；第二次 lease 到期变 failed。
4. scheduled queued/retrying 超过 `execution_sla_at` 后变 missed，且 `late_report_claim_token` 为空。
5. scheduled 在 lease 到期但 SLA 未到时转 retrying；若 lease 在 SLA 前已失效、扫描发生在 SLA 后，变 missed 且不获得迟到资格。
6. scheduled 在 SLA 时仍持有有效 lease：post-SLA report 先原子写 `run_missed`，再按同 token 收敛为 succeeded 或 failed；事件顺序固定。
7. 同一 terminal receipt + 同一终态重放返回已保存 run；同 token 不同终态为 `TERMINAL_REPORT_CONFLICT`；旧/缺失 token 为 `STALE_CLAIM_TOKEN`。
8. 会话重绑后旧终端的 claim token 不能写入新会话任务，也不能使用 late receipt。
9. claim/expire 并发：expire 先锁行则 claim 无任务；claim 在截止前先锁行则成功；截止后 candidate 谓词拒绝。
10. report/expiry 并发：无论谁先开始，SLA 后有效 lease 的记录都产生一次 `run_missed` 后再产生相同业务终态。
11. 两个 scheduler/reconcile 同时扫描同一批到期 run，每条自动转移与其事件都只出现一次。
12. 两个并发 manual retry 请求返回同一 active run，且只有一个 `run_queued` 事件。
13. 升级到新 schema、回滚为旧应用写入、再升级：所有空 `claim_deadline_at` 的 queued/retrying manual 在首轮 reconcile 按正式公式回填；不执行 down migration。

## 通过条件

- `npm test` 通过。
- `node scripts/verify-competitor-collection-postgres.js` 通过。
- gate 断言的最终 run.status、receipt 字段和事件数量/顺序全部符合设计；任何失败都阻断发布。
