# Wave 1 Delivery Slice Manifest

冻结日期：2026-08-12<br>
状态：`wave_1_delivery_complete`
后续状态：`w1_5_frontend_design_pending_user_direction`<br>
Wave 2 Gate：`blocked_pending_w1_5_frontend_design_completion`

## 目标与边界

Wave 1 只把排班和主播管理变为可并发写入、可恢复投影、可追溯身份的事实源；不改直播/千川数据单内部生命周期，不引入消息队列或独立 worker 服务。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

此前的 `W1.a–W1.d` 是模块范围简称。本文件以实际可交付、可回归的顺序切片为准：`1.a1 → 1.a2 → 1.b → 1.c → 1.d`。其中 `1.a1 + 1.a2` 共同完成原 W1.a 的后端事实源边界；原 W1.b 的中控/飞书进入 `1.c`；原 W1.c/W1.d 的前端范围在 `1.d` 仅做已冻结契约的恢复反馈与浏览器验收。若 `1.d` 发现需要修改超过一个独立页面或超过 8 个核心文件，必须再次拆片，不能把 UI 修复混入后端切片。

## Wave 1.5 前端设计重构边界

- Wave 1.5 先确认首批页面、主任务、状态矩阵与视觉/组件边界，再拆分 UI 实施切片；在用户确认前不直接改动前端实现。
- 已完成的恢复路径不得回退：前端按 `code/details` 恢复、冲突后保留草稿、投影待处理独立呈现、身份歧义由用户人工确认。
- 本阶段不重开 Wave 1 后端事实源；数据单只作为排班契约的下游消费者，不开启或修改其服务、状态机、字段、SQL、UI，也不纳入仍未完整开发的素材数据、千川素材和评论分析模块。
- Wave 2 仅在 Wave 1.5 的设计 brief、变更路径测试、dashboard build、桌面及 `390x844` 浏览器验收获确认后解锁。

### 已确认现状与目标契约

| 项目 | 已确认现状 | 本 Wave 冻结契约 |
| --- | --- | --- |
| 房间身份 | `schedule_rooms.slot_index` 稳定，但排班以可变 `room_name` 关联 | 复用 `slot_index` 为 `room_id`；保留 `room_name_snapshot`，按 Wave dual-read/dual-write |
| 主播身份 | 排班只存 `host_names`，改名会回写历史 | 使用 `streamer_id` 与 `host_name_snapshot`；别名仅作追溯，歧义人工确认 |
| 并发写入 | 预检查与整组 delete/rebuild 分离 | 事务内按已排序的 `room_id + covered_date` advisory lock，重读后再写入 |
| 时间重叠 | 应用层 `SELECT` 后写入 | PostgreSQL `EXCLUDE` 承担最终 `[start,end)` 不重叠；历史脏数据或扩展不可用 hard-fail |
| 下游投影 | 请求中直接 `ensureDay()`，失败可丢失 | 同一事实事务 upsert 按业务日期、投影类型去重的持久任务；逐目标恢复 |
| 错误恢复 | HTTP 409 仅有中文文案 | `scheduleError(message, status, code, details)`；前端只按 `code` 决定恢复动作 |

## 串行关系与不可并行原因

```text
1.a1 schedule fact + locks + revision + task upsert
  -> 1.a2 task claim/lease/reconcile
    -> 1.b streamer identity migration/API projection
      -> 1.c control-shift resolver + Lark delivery isolation
        -> 1.d UI recovery feedback + browser matrix
```

当前没有安全的业务代码并行机会：`src/db/migrations.js`、schedule facade、route contract 与 PostgreSQL fixture 都是前序切片共享的契约。`1.d` 只可在其依赖 API contract 稳定后开始；不得为提速同时修改共享的 service/repository 文件。

## 1.a1：排班写入完整性

**目的：** 让每一次 create/update/delete/correction/import/copy 都拥有同一原子写入边界；数据库承接时间不变量，提交事实不会被后续整组替换静默丢失。

**冻结范围：**

- 新增 `room_id`、`room_name_snapshot` 的排班侧迁移与历史映射；旧 `room_name` 在兼容期保留。
- 以绝对时间范围 `[schedule_date + start_minute, schedule_date + end_minute)` 建立可延迟的 PostgreSQL exclusion constraint；先运行历史重叠/房间映射 preflight，要求 `btree_gist`，失败即阻断 migration。
- `schedule-mutation-service` 作为命令/事务 owner；`createScheduleService()` 保持 facade 和现有 route 入口。
- 对覆盖到的所有业务日期，以 `(room_id, covered_date)` 排序获取 transaction advisory lock；在锁内重新读取锁定状态、`expectedRevision` 与冲突，再执行写入。
- 所有编辑、删除、修正、房间和主播配置写入统一 revision/409；route 输出 `{ error, code, details }`。
- 同一事务 upsert 受影响业务日期的 projection task；本切片只保证任务与事实原子落库，不在请求内依赖 `ensureDay()` 成功。
- 批量导入先按集合预取房间、主播、既有排班，内存校验并返回逐项错误；1/50/500 条输入的查询数量必须保持有界。

**核心文件上限（不含测试和文档）：** `src/db/migrations.js`、schedule command repository（新增或从组合 repository 拆出）、`src/services/schedule-mutation-service.js`、`src/services/schedule-service.js`、`src/services/schedule-core.js`、`src/routes/schedules.js`。超过 8 个须重新冻结。

**必过 Gate：**

```powershell
node --test test\schedule-mutation-service.test.js test\schedule-repository.test.js test\schedules-route.test.js
node scripts/run-postgres-gate.js scripts/verify-wave-1-schedule-write-integrity.js
```

第二个命令是 Delivery 目标，当前尚未创建，不得把通用 Wave 0 PostgreSQL smoke 作为替代。它必须覆盖历史 schema replay、`btree_gist`、重叠预扫描 hard-fail、跨日/首尾相接、两连接竞争、整组替换竞争、陈旧 update/delete 与事实+task 原子提交。

## 1.a2：数据表投影恢复

**目的：** 将“排班已保存、数据单待同步”变为可查询、可恢复且逐投影隔离的状态，而不是请求失败或一次性后台调用。

**冻结范围：**

- 使用 1.a1 创建的持久任务，唯一键为 `business_date + projection_type`；任务保留 `generation`、claim token、lease、attempt、next_attempt_at、last_error 和单目标状态。
- 任务 upsert 在新的事实变更时推进 generation；worker 仅能以匹配的 token 和 generation 将任务标记完成，旧 worker 不得覆盖后到的 dirty 状态。
- bounded consumer 使用 `FOR UPDATE SKIP LOCKED` 领取有限数量任务；启动恢复过期 lease，按有限退避重试，保留人工重试入口。
- 每个 live/qianchuan 投影独立调用既有幂等 `ensureDay()`；一个成功、另一个失败时只重试失败目标，绝不回滚排班事实或重发成功目标。
- 请求提交后可 best-effort 触发一次，但 API 的成功边界是排班 commit；返回 `PROJECTION_PENDING` / `PROJECTION_RETRYING` 的结构化状态供 UI 展示。

**核心文件上限（不含测试和文档）：** projection-task repository、projection worker/service、`server.js` 的启动/短周期装配、schedule facade 的状态查询入口、`src/routes/schedules.js`。不修改两类数据单内部状态机。

**必过 Gate：**

```powershell
node --test test\schedule-projection-worker.test.js test\schedule-service.test.js test\schedules-route.test.js
node scripts/run-postgres-gate.js scripts/verify-wave-1-schedule-projection-recovery.js
```

必须覆盖双目标隔离、claim 竞争、lease 过期回收、worker 崩溃后恢复、generation fencing、幂等重放、退避上限和人工重试。

## 1.b：主播稳定身份与历史投影

**目的：** 消除主播名称作为关系键的隐式合并；改名、归档和历史展示均可追溯。

**冻结范围：**

- 增加 `schedule_entries.streamer_id` 与不可变 `host_name_snapshot`；保留旧 `host_names` 仅作兼容读路径，禁止继续作为新关系键。
- 建立 alias/history；只回填唯一可判定的历史名称，产生歧义清单并阻断自动合并。
- 主播改名只更新目录和 alias/history，不回写排班快照或已生成数据单。
- 主播 API 返回稳定 ID、当前名称、历史快照与 revision；主播前端仅为上述恢复/展示契约做最小投影，不重写主播详情或经营汇总。

**核心文件上限（不含测试和文档）：** `src/db/migrations.js`、streamer catalog repository、`src/services/schedule-service.js` facade/streamer service、`src/routes/schedules.js`、`frontend/dashboard/src/views/StreamersView.jsx` 及一个 streamer draft/model 文件。Wave 2/6 只做 downstream compatibility check。

**必过 Gate：**

```powershell
node --test test\schedule-streamer-identity.test.js test\schedule-service.test.js test\schedules-route.test.js
node scripts/run-postgres-gate.js scripts/verify-wave-1-streamer-identity.js
```

必须覆盖唯一回填、歧义清单、改名不回写快照、归档保留引用、陈旧主播写入 409、API code/details、历史 migration replay。

## 1.c：中控纯规则与飞书逐目标副作用

**目的：** 中控优先级只存在一处；飞书目标的单点失败不影响其他目标，也不影响已保存排班。

**冻结范围：**

- 提取无 I/O 的 control-shift resolver，唯一优先级为 `override > snapshot > automatic`；control 查询、Excel 和飞书共用该 resolver。
- 飞书发送返回每目标的 `sent` / `failed`、安全错误摘要和成功 `messageId`；无自动重发。显式未配置能力仍返回 503。
- 外部目标已有尝试结果时，响应以结构化 outcome 表示 `sent` / `partial` / `failed`；保存排班不依赖该调用。

**核心文件上限（不含测试和文档）：** control-shift resolver（新增）、`control-shift-service.js`、`schedule-share.js`、`schedule-export.js`、Lark adapter、schedule facade/route 的必要薄适配。不得把 1.a 的事务或身份迁移带入本切片。

**必过 Gate：** 同一 fixture 的三个消费者优先级一致；多个飞书目标的成功/失败组合、撤回局部失败、messageId 保留、外部能力未配置与脱敏错误契约。

## 1.d：前端恢复反馈与浏览器验收

**目的：** 让用户看得懂 revision 冲突、投影待同步、身份歧义和飞书逐目标结果；确认时间线现有复杂交互在桌面和窄屏不会退化。

**冻结范围：**

- Schedule 与 Streamers 页面只消费稳定 API code/details：保留草稿、刷新、人工确认或手动重试；不匹配中文文案。
- 覆盖拖拽、resize、复制粘贴、撤销、锁定修正、跨日和错误恢复的纯规则/契约测试。
- 使用脱敏 fixture 做桌面与 `390x844` 浏览器矩阵；若发现需要大范围交互重写，另开 Delivery Slice。

**必过 Gate：** 当前 W1.c/W1.d 单元测试、`npm run build:dashboard`、桌面与窄屏 checklist。验证而非改动本身不计为实现完成；没有浏览器证据不能关闭涉及 UI 的 Delivery。

**完成证据（2026-08-12）：**

- 前端恢复统一按 `code/details` 映射，覆盖 `REVISION_CONFLICT`、`SCHEDULE_LOCKED`、`AMBIGUOUS_IDENTITY`、投影状态及 `LARK_NOT_CONFIGURED`；编辑草稿不会在冲突后被重置。
- `node --test test/api-recovery.test.js test/schedule-frontend-contract.test.js test/streamers-frontend-contract.test.js`：31/31 通过；`npm test`：1112/1112 通过（含 dashboard build）。
- 脱敏 demo 使用真实 Edge 浏览器核验 `1440x900` 与 `390x844`：Schedule 与 Streamers 均无页面级横向溢出；窄屏保留时间轴横向容器，身份歧义和投影手动重试均可见。`agent-browser` 初始化时 CDP 通道中断，已以项目现有 `puppeteer-core` 驱动同一 Edge 完成等价页面验收。

## 延期与明确不做

- 直播模块·素材数据、千川素材相关 Review：`deferred_pending_development`。
- 分析模块·评论分析：`deferred_pending_development`。
- 直播/千川数据单内部状态机：Wave 2；主播详情与经营汇总：Wave 6；浏览器会话/终端绑定：Wave 3。
- 不引入 Redis、Kafka、独立队列进程、微服务或跨排班/数据单的大事务。

## 实施任务清单

1. `1.a1`、`1.a2`、`1.b`、`1.c` 与 `1.d` 均已通过各自冻结 Gate；Wave 1 Delivery 已完成。
2. `1.b` 已以稳定 `streamer_id`、不可变名称快照和显式 alias/history 为边界，未重新耦合数据表内部状态机。
3. `1.c` 已将中控优先级收敛为 `override > snapshot > automatic`，并将飞书逐目标副作用收敛为结构化 outcome；未影响排班提交事实。
4. `1.d` 已以契约测试和桌面/窄屏浏览器证据完成验收；后续新增业务边界需新开 Delivery Slice。

## KISS / YAGNI / DRY / SOLID

- **KISS/YAGNI：** 使用 PostgreSQL、现有 `withTransaction`、轻量 timer 和既有 `ensureDay()`，不新建消息基础设施。
- **DRY：** 唯一的时间重叠规则、control-shift resolver、错误码和写入锁协议，不在 route、service、UI 各复制一套。
- **SRP/DIP：** facade 保持兼容；命令事务、任务消费、目录查询和外部 Lark 发送按独立变化原因拆分，必需 repository port fail-fast。
