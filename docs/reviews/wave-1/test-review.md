# Wave 1 Test Review

更新日期：2026-08-12<br>
状态：`review_complete_gates_pending_delivery`

## 已确认的当前覆盖

`baseline-evidence.md` 记录了当前 19 个 Wave 1 目标测试的 143/143 通过，以及 dashboard build 通过。现有测试已覆盖排班锁定时间边界、解析、导入/复制遇到已开播排班的拒绝、已开播修正、部分 repository transaction shape、时间线纯交互和主播 roster 的当前行为。

这些结果只说明当前实现没有在已有测试中回归，不证明新的并发、身份与恢复契约已经存在。

## 必须补齐的 Gate

| ID | 级别 | 缺口 | 当前证据 | 所属 Delivery | 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| T-W1-001 | P1 | 没有真实 PostgreSQL 排他约束、跨日范围、范围锁竞争或历史 migration replay | `W1A-PG1` 尚未创建；repository 测试只用 fake client | 1.a1 | 两连接竞争、跨日、首尾相接、replace/copy TOCTOU、脏数据 hard-fail、重复 migration 通过 |
| T-W1-002 | P1 | 普通 update/delete、房间/主播配置没有完整的陈旧 revision contract 测试 | 现有 correction/batch 仅覆盖局部 revision | 1.a1 / 1.b | 每类 update/update、update/delete、陈旧 delete 以真实数据库和 route code/details 验证 |
| T-W1-003 | P1 | 没有 outbox 原子性、逐投影状态、lease 回收、generation fencing 或手动重试测试 | 当前仅断言 `ensureDay()` 在请求链被调用 | 1.a1 / 1.a2 | 事实+任务同事务、多实例 claim、崩溃/过期恢复、live/qianchuan 隔离、幂等重放通过 |
| T-W1-004 | P1 | 主播/房间历史映射没有唯一回填、歧义清单、改名快照和 alias contract 测试 | 当前仍以名称和 JSON fixture 为主 | 1.a1 / 1.b | 唯一回填、歧义 hard-fail、改名不改历史、归档拒删、ID 优先读取通过 |
| T-W1-005 | P1 | 飞书发送没有逐目标失败隔离测试 | 现有测试只验证成功发送；撤回已有逐条成功/失败测试 | 1.c | 两目标 one-success/one-failure、all-failed、messageId 保留、无自动重发、未配置 503 通过 |
| T-W1-006 | P1 | UI 尚未用 machine-readable code 验证草稿保留、投影待同步、身份歧义和手动重试 | 当前前端测试主要锁定交互与文案结构 | 1.d | route contract + 前端 state test + 桌面/窄屏浏览器 checklist 均有证据 |

## 测试矩阵

| 场景 | 单元 / route | PostgreSQL fixture | 浏览器 |
| --- | --- | --- | --- |
| 时间计算、锁定、解析 | 必须 | 不必 | 不必 |
| 排班 mutation、revision、错误码 | 必须 | 必须 | 由 1.d 验收 |
| room/streamer ID 与历史快照 | 必须 | 必须 | streamer 恢复路径 |
| projection task | 必须 | 必须 | pending/retry 展示 |
| control-shift 与 Lark | 必须 | Lark adapter 改动时按需 | 发送反馈 |
| 时间线/主播页面交互 | 必须 | 不必 | 桌面 + `390x844` |

## 性能回归约束

批量导入和复制必须增加 1、50、500 条 fixture 的 repository call/query-count 断言。此处断言的是查询数量有界、预取后内存校验和 worker 单 tick 有上限；不把本机绝对耗时当作跨环境承诺。

## 结论

测试审查结论为 **当前基线可用、Delivery Gate 尚未具备**。任何涉及 SQL、事务、迁移、投影恢复或 API 错误恢复的实现，在对应表中 P1 关闭前不得标记 gated 或 complete。
