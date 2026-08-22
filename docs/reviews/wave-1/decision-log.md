# Wave 1 决策记录

更新日期：2026-08-12

## D-W1-001：将 Wave 1 拆为四个顺序子波次

状态：`approved`<br>
级别：P0<br>
decision owner：用户

### 已确认发现

Wave 1 初步发现约 60 个代码、测试和文档候选文件，并包含以下明显超过单一职责审查阈值的文件：

- `src/services/schedule-service.js`：1226 行。
- `src/db/repositories/schedule-repository.js`：896 行。
- `frontend/dashboard/src/schedule/components/TimelineGrid.jsx`：787 行。
- `frontend/dashboard/src/views/ScheduleView.jsx`：767 行。

整体实施会同时跨越后端事实源、数据库事务、中控计算、飞书副作用、复杂指针交互和主播管理投影，超过路线图规定的 2 个业务切片和 8 个核心文件上限。

### 已批准方案

按依赖顺序拆分：

1. **W1.a**：排班/主播事实源、事务、锁定与历史引用。
2. **W1.b**：中控值班、导出、飞书发送与失败隔离。
3. **W1.c**：排班时间轴、拖拽/resize/复制粘贴状态机。
4. **W1.d**：主播管理前端投影、筛选与归档交互。

用户于 2026-08-12 选择方案 A。W1.a 是后三个子波次的共享契约前置；共享后端大文件只允许顺序修改，不在多个并行切片中同时拆分。

## D-W1-002：排班提交与派生数据单同步解耦

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

`schedule-service.js` 在 repository 写入已经完成后才调用 `syncDataSheets`；`server.js` 又顺序执行直播数据单与千川数据单的 `ensureDay`。任一同步失败都会让 API 返回失败，但排班事实已经提交，并可能只同步其中一种数据单。当前测试验证了同步调用存在，没有验证失败后的持久化恢复。

### 已批准方案

- 排班数据库提交是事实源成功边界，不因派生数据单同步失败伪装为“保存失败”。
- 在同一排班事务内持久化受影响业务日期的待同步 outbox/dirty-date 记录。
- reconcile 使用既有幂等 `ensureDay`，分别记录直播与千川投影结果，可重试且进程重启后不丢失。
- API 明确返回排班保存结果与投影同步状态；前端不得诱导用户重复创建同一排班。
- 不采用跨排班、直播数据单和千川数据单的大事务。

具体 schema、状态字段、重试入口和 Gate 在 W1.a Delivery Slice 计划中落定；未经 PostgreSQL fixture 验证不得实施完成。

## D-W1-003：由 PostgreSQL 强制排班时间不重叠

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

`schedule-service.js` 先调用 `repository.findOverlap`，之后才调用独立的 create/update 写入。两个并发请求可以同时通过预检查；现有 migration 没有同直播间时间范围的数据库排他约束，因此并发下可能生成重叠排班。

### 已批准方案

- 使用 PostgreSQL 可延迟 exclusion constraint，将同直播间的绝对时间范围不重叠提升为数据库不变量。
- 批量移动、导入和复制在同一事务中延迟检查，允许中间状态短暂相交，但提交态必须合法。
- migration 前扫描历史重叠数据；存在脏数据时 hard-fail 并给出可定位清单，不自动删除或合并。
- 将 constraint violation 映射为现有可读的 409 冲突错误。
- W1A-PG1 必须覆盖并发插入、并发更新、跨日重叠、边界相接、批量顺延和重复 migration。

若目标 PostgreSQL 环境不允许启用所需扩展，Delivery 不得静默降级为应用层预检查；必须回到决策记录选择 advisory lock 方案。

## D-W1-004：所有排班修改统一使用 revision 乐观锁

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

批量操作与已开播修正已经原子校验 `revision`，普通更新和普通删除却只按 `id` 写入。旧页面因此能静默覆盖或删除其他会话刚更新的排班。

### 已批准方案

- 普通更新、普通删除、批量操作与已开播修正统一要求客户端提交当前 `revision`。
- repository 在同一 SQL/事务内按 `id + revision` 修改；不使用“写前再查一次”代替原子条件。
- revision 不匹配统一映射为 409 和可行动提示，前端保留草稿并引导刷新，不自动覆盖。
- API contract 与前端调用同时迁移，不保留无限期 optional revision 兼容路径。
- PostgreSQL Gate 使用两个独立连接证明旧 revision 的 update/delete 不会成功。

## D-W1-005：主播使用稳定 ID，名称保留为快照与别名

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

当前主播表虽然有 `id`，排班和下游投影却用可变 `name` 作为身份。改名事务直接重写全部 `schedule_entries.host_names`，没有保存旧名称映射，也不会原子更新已经生成的数据单；同名不同人与同人旧名都无法可靠区分。

### 已批准方案

- `schedule_entries` 使用稳定 `streamer_id` 外键关联 `schedule_streamers.id`，继续保存不可变 `host_name_snapshot` 作为当时显示证据。
- 主播当前名称变更不覆盖历史快照；查询当前身份时按 ID，展示历史时可同时呈现当前名称和当时名称。
- 建立 alias/history 记录保存旧名来源与变更时间；alias 不作为无条件自动合并依据。
- migration 只自动回填唯一可判定的名称；同名、历史“（试播）”和其他歧义输出人工确认清单并阻塞相关记录的自动合并。
- Wave 2 复核两类数据单投影，Wave 6 复核主播详情与汇总；W1.a 不越界重写其内部状态机。
- 删除主播由外键和“归档优先”共同保护，不再依赖按名称扫描 JSON。

## D-W1-006：直播间使用固定 slot_index 作为稳定身份

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

`schedule_rooms.slot_index` 已经是固定五槽位的稳定主键，但排班、数据单、会话绑定和多个下游模块仍使用可变 `room_name` 作为身份。改名事务只重写排班和主播房间 JSON，无法与全系统历史记录原子同步。

### 已批准方案

- 复用 `schedule_rooms.slot_index` 作为稳定 `room_id`，不新增 UUID 身份体系。
- 排班及后续消费者保存稳定 room ID，并保留不可变 `room_name_snapshot` 作为当时显示证据。
- W1 建立排班侧 dual-read/dual-write 与迁移映射；W2 迁移两类数据单，W3 迁移浏览器会话/终端绑定，其他 Wave 在各自范围内迁移。
- 迁移期间 API 显式同时返回 ID 与名称；新代码不得继续只按名称建立外键式关系。
- Wave 8 在全部消费者有证据后收口名称身份兼容路径；此前不删除旧字段，不进行一次性全系统重写。
- 历史名称无法唯一映射到槽位时生成阻塞清单，不按字符串相似度猜测。

## D-W1-007：整组排班写入使用稳定范围锁

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

导入和复制在 service 层先读取并检查目标排班，随后 repository 在另一个事务中按日期或日期+直播间整体删除。检查完成后出现的新修改可能被整组替换静默删除；exclusion constraint 只能防重叠，不能防止丢失更新。

### 已批准方案

- 所有排班写入按稳定 `room_id + covered_date` 生成锁键，排序后获取 PostgreSQL transaction advisory lock，避免多键死锁。
- 在持有范围锁的同一事务内重新读取目标行、判断锁定状态与 revision，再执行 create/update/delete/import/copy 和 outbox 写入。
- 普通单条写入也遵守同一锁协议，不能让新增入口绕过整组替换的串行化边界。
- advisory lock 负责整组替换串行化；D-W1-003 的 exclusion constraint 独立负责提交态不重叠，两者不可互相替代。
- PostgreSQL Gate 使用两个连接复现“检查后新增”和“复制/导入删除”竞争，证明新修改不会被静默覆盖。

## D-W1-008：房间与主播配置统一使用 revision 乐观锁

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

`schedule_rooms` 与 `schedule_streamers` 已有 `revision` 字段，写入也会递增 revision，但查询结果不返回 revision，更新和删除只按稳定 ID 定位。旧页面因此可以静默覆盖直播间飞书群、账号配置、主播状态等较新的修改。

### 已批准方案

- 房间和主播的查询/API 响应统一暴露 `revision`。
- 更新房间、更新主播和删除主播必须提交 `expectedRevision`，repository 使用稳定 ID + revision 作为同一条 SQL 的原子条件。
- revision 冲突统一返回 409；前端保留未提交草稿，显示当前记录已变化并提供刷新动作，不自动覆盖。
- 不只保护名称字段；`lark_chat_id`、`account_names`、`room_names`、合作状态、日期、备注和归档状态都属于同一聚合版本。
- 与 D-W1-004 共用错误语义和测试辅助，避免为排班、房间、主播各造一套并发协议。
- PostgreSQL Gate 使用两个连接覆盖 update/update、update/delete 和陈旧删除竞争。

## D-W1-009：使用持久 outbox 持续驱动排班投影补偿

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

排班事实提交后只在当前请求中调用 `ensureDay()`。同步失败不会留下可持续消费的任务；现有每小时预生成只覆盖今天和明天，也没有按业务日期、按投影记录状态，因此历史日期或进程重启前的失败可能永久滞留。

### 已批准方案

- 排班事务在同一数据库事务内写入按 `business_date + projection_type` 去重的 outbox/dirty-date；事实提交成功不因投影失败回滚。
- 提交后立即 best-effort 消费一次，以保持正常请求的低延迟体验。
- 服务启动时恢复未完成任务，并使用轻量短周期定时器继续消费；不为当前规模引入 Redis、Kafka 或独立 worker 服务。
- live 与 qianchuan 投影分别记录 pending/running/succeeded/retrying/failed、attempt、last_error、next_attempt_at，单个投影失败不阻塞另一个投影。
- 消费者使用数据库 claim/lease 防止多实例重复执行；`ensureDay()` 保持幂等，重试采用有上限的退避并保留可人工重试的失败状态。
- API 返回事实写入结果和投影状态，并提供只读状态查询及显式手动重试入口；不得把“已保存但投影待补偿”伪装成整体失败。
- PostgreSQL Gate 覆盖事务原子性、重启恢复、多实例 claim、租约过期回收、逐投影隔离、幂等重放和手动重试。

## D-W1-010：保持 facade 的职责化渐进拆分

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

`schedule-service.js` 已达到 1226 行、约 60 个函数，`schedule-repository.js` 达到 896 行、35 个 repository 方法。它们同时承担目录、查询、命令事务、投影同步以及中控/分享/导出职责，W1.a 新增锁、revision 和 outbox 后会进一步扩大变更碰撞面。

### 已批准方案

- 保留 `createScheduleService()` 及现有 route 调用契约作为兼容 facade，不一次性重写调用方。
- W1.a 内部拆出 room/streamer catalog、schedule query、schedule command/transaction 和 projection outbox 职责。
- repository 按 catalog、schedule entry、projection outbox 拆分，由组合入口负责装配，不复制 SQL、事务包装器或错误映射。
- control shift、share、export 在 W1.b 顺序迁出，不在 W1.a 越界同时重构。
- 拆分以可独立测试和单一事务 owner 为完成标准，不以机械行数阈值制造空壳文件。
- 每个迁移步骤保持现有 API contract 通过，避免大爆炸式重写。

## D-W1-011：建立稳定的排班业务错误代码契约

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

当前 `scheduleError()` 只暴露 HTTP status 和中文 message。revision 冲突、时间重叠、已开播锁定、投影待补偿和身份歧义可能共享 409，前端若匹配文案就无法形成可靠、可演进的恢复交互。

### 已批准方案

- 扩展统一的 `scheduleError(message, status, code, details)`，建立范围有限的排班错误代码目录。
- route 统一输出 `{ error, code, details }`；message 面向用户，code 面向程序，details 只携带恢复动作所需的脱敏结构化信息。
- PostgreSQL unique/exclusion/FK/revision 条件失败只在 repository/service 边界映射一次，禁止各 route 重复解析数据库错误文本。
- 第一批稳定代码至少覆盖 `REVISION_CONFLICT`、`SCHEDULE_OVERLAP`、`SCHEDULE_LOCKED`、`PROJECTION_PENDING`、`PROJECTION_RETRYING` 和 `AMBIGUOUS_IDENTITY`。
- 前端按 code 决定保留草稿、刷新、修改时间、人工确认或重试投影；不得匹配中文 message。
- route contract 测试固定 status/code/details，不锁死可改进的中文文案。

## D-W1-012：必需 repository port 在 service 构造时 fail-fast

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

当前 service 通过 `if (!repository.method) return` 或方法存在性三元分支兼容不完整 repository。这样会静默跳过已开播锁定、复制覆盖、主播房间引用等关键校验，使装配错误或测试 mock 缺失演变为安全规则自动降级。

### 已批准方案

- 每个拆分后的 service 明确声明必需 repository port，并在创建时统一校验；缺失时直接 fail-fast，错误指出 service 和方法名。
- 生产路径不再用 capability probing 跳过业务校验，也不保留旧写方法作为隐式 fallback。
- 测试提供按职责构建的完整 fake repository builder，单个测试只覆盖需要的数据行为，但接口形状保持完整。
- 飞书等真正可选的外部能力使用显式 feature/capability 配置关闭；“未配置”和“运行失败”是不同状态。
- 可选能力在 API 上返回稳定的 capability unavailable 错误，不静默伪装成成功。

## D-W1-013：将 W1.a 拆为写入完整性与投影恢复两个 Delivery Slice

状态：`approved`<br>
级别：P1<br>
decision owner：用户

### 已确认问题

W1.a 同时包含稳定身份、范围锁、排他约束、revision、事实提交和下游恢复。若将它们放在同一 Delivery 中，会同时变更 migration、事务写路径、HTTP contract、worker 生命周期和数据单适配，超出单一可回归切片的边界。

### 已批准方案

1. `1.a1` 只负责排班写入完整性：稳定 room ID、历史快照、范围锁、排他约束、revision/error contract、批量预取，以及事实与 projection task 的同事务 upsert。
2. `1.a2` 只负责任务领取、lease 恢复、generation fencing、逐投影 `ensureDay()`、退避、查询与手动重试。
3. `1.a2` 不得重新定义排班事实或重叠规则；`1.a1` 不得用请求内 `ensureDay()` 成功代替持久任务。
4. 任务 generation/claim token 是 D-W1-009 的必要实现保障：旧 worker 只能完成自己领取且仍为当前 generation 的任务，不能把新写入的 dirty 状态覆盖为成功。
