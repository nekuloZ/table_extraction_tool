# Wave 1 Architecture Review

更新日期：2026-08-12<br>
状态：`reviewing_w1a`

## W1.a 已确认问题

### A-W1-001：排班提交与派生数据单同步没有可靠交接

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-002）
- 代码证据：
  - `src/services/schedule-service.js:1077-1078`：`repository.createEntry` 完成后才 `await synchronizeDataSheets([created])`。
  - `src/services/schedule-service.js:1095-1096`：更新完成后才同步旧、新日期。
  - `src/services/schedule-service.js:984-999`：导入事务完成后才同步。
  - `server.js:164-168`：同一日期依次执行直播与千川数据单 `ensureDay`，后一步失败可留下部分投影。
- 生产失败场景：排班已提交，千川数据单同步暂时失败；API 返回错误，用户重试新增后遇到重叠冲突，而进程重启后没有持久化待同步工作。
- 决策：使用持久化 outbox/dirty-date + 幂等 reconcile；排班提交是事实源成功边界。
- 必要测试：事务内 outbox 写入、重复日期去重、单投影失败、进程重启恢复、重复 reconcile 幂等、API partial 状态。

## 数据流目标

```text
schedule mutation
  -> validate
  -> one PostgreSQL transaction
       -> write schedule fact
       -> upsert affected business dates into sync outbox
  -> commit = schedule success
  -> reconcile outbox
       -> live ensureDay(date)
       -> qianchuan ensureDay(date)
       -> mark each projection result
       -> retry only unfinished projection
```

### A-W1-002：排班重叠约束存在并发竞争窗口

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-003）
- 代码证据：
  - `src/services/schedule-service.js:1073-1077`：先 `findOverlap`，再调用独立的 `createEntry`。
  - `src/db/repositories/schedule-repository.js:492-520`：重叠检查是普通 `SELECT`，没有锁住不存在的时间范围。
  - `src/db/repositories/schedule-repository.js:523-549`：新增是独立 `INSERT`，数据库没有排他约束承接应用层检查。
- 生产失败场景：两个页面同时在同一直播间创建相交班次，两次预检查均返回空，两条记录均提交。
- 决策：增加 PostgreSQL deferred exclusion constraint；历史脏数据扫描 hard-fail，不自动修复。
- 必要测试：并发插入/更新只能成功一个、跨日相交拒绝、首尾相接允许、批量最终态合法、migration replay 幂等。

### A-W1-003：普通编辑和删除绕过既有 revision 并发控制

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-004）
- 代码证据：
  - `src/db/repositories/schedule-repository.js:552-585`：普通更新只使用 `WHERE id = $11`，虽然会递增 revision，却不校验调用方 revision。
  - `src/db/repositories/schedule-repository.js:676-681`：普通删除只按 id 删除。
  - `src/db/repositories/schedule-repository.js:690-739`：批量更新和删除已经使用 `id + revision`，证明项目已有正确机制。
- 生产失败场景：页面 A、B 同时打开同一排班；A 保存 revision 2 后，B 仍用旧内容普通保存或删除，数据库接受陈旧请求。
- 决策：所有修改路径统一原子校验 revision；冲突返回 409，前端保留草稿并引导刷新。
- 必要测试：普通 update/delete 陈旧 revision、两个连接竞争、409 route contract、前端草稿保留与刷新提示。

### A-W1-004：主播以可变名称充当跨模块身份

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-005）
- 代码证据：
  - `src/db/migrations.js:195-213`：`schedule_streamers` 有稳定 id，但 `schedule_entries` 没有主播外键。
  - `src/db/repositories/schedule-repository.js:243-274`：主播改名直接重写所有排班 JSON 名称。
  - `src/services/sheet-workflow.js:90-103`：数据单快照继续从排班 `host_names` 取字符串身份。
  - `src/db/repositories/schedule-repository.js:308-324`：是否被使用也通过名称扫描判断，而不是外键。
- 生产失败场景：主播改名后，排班名称被覆盖但既有数据单仍保留旧名；主播详情按名称查询时历史被拆开，或者旧名恰好与另一个人相同而误归并。
- 决策：稳定 `streamer_id` + 不可变名称快照 + alias/history；歧义迁移必须人工确认。
- 必要测试：唯一回填、歧义 hard-fail、改名不覆盖快照、归档保持历史、同名不同人不合并、跨 W2/W6 契约。

### A-W1-005：直播间已有稳定槽位，但下游仍以可变名称关联

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-006）
- 代码证据：
  - `src/db/migrations.js:126-134`：`schedule_rooms.slot_index` 已是固定 1-5 的主键。
  - `src/db/repositories/schedule-repository.js:100-137`：改名只重写排班 `room_name` 和主播 `room_names` JSON。
  - `src/db/migrations.js` 中数据单、素材、计划、浏览器会话等多处继续以 `room_name` 建索引或组合键。
- 生产失败场景：固定槽位从“直播间 1”改为业务名称后，排班已更新，但会话绑定或历史数据单仍使用旧名称，同一直播间被系统视为两个身份。
- 决策：复用 slot_index 作为稳定 room ID，保留名称快照；按 W1/W2/W3/后续 Wave dual-read/dual-write 迁移，W8 收口。
- 必要测试：唯一回填、歧义 hard-fail、改名不改历史快照、新旧客户端兼容、各 Wave 消费者 ID 优先级。

### A-W1-006：整组导入和复制可覆盖检查后的并发修改

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-007）
- 代码证据：
  - `src/services/schedule-service.js:491-546`：导入/复制锁定检查发生在 repository 事务之前。
  - `src/db/repositories/schedule-repository.js:3-39`：导入按日期+直播间直接删除后重建。
  - `src/db/repositories/schedule-repository.js:795-888`：复制日/周按目标日期范围直接删除，没有范围锁或 expected revision。
- 生产失败场景：复制前检查目标日为空；另一页面随后新增班次；复制事务再删除整日，新班次无冲突提示地消失。
- 决策：所有写路径使用排序后的 `room_id + covered_date` transaction advisory lock，并在锁内重检、写入和记录 outbox。
- 必要测试：两个连接竞争、锁顺序无死锁、跨日覆盖日期、锁定行不被整组替换、outbox 与事实同事务。

### A-W1-007：房间与主播配置的 revision 存在但未形成并发契约

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-008）
- 代码证据：
  - `src/db/migrations.js:830-835`：房间和主播表均已有 `revision BIGINT NOT NULL DEFAULT 1`。
  - `src/db/repositories/schedule-repository.js:52-82`：房间查询没有返回 revision。
  - `src/db/repositories/schedule-repository.js:141-148`：房间更新递增 revision，但只按 `slot_index` 更新且不返回 revision。
  - `src/db/repositories/schedule-repository.js:287-291`：主播更新递增 revision，但只按 id 更新且不返回 revision。
  - `src/db/repositories/schedule-repository.js:328-334`：主播删除只按 id 删除。
- 生产失败场景：两个管理页面同时编辑同一房间；后保存的旧页面把新的飞书群或账号列表覆盖。主播归档/删除也可能清除另一个页面刚保存的新状态。
- 决策：房间和主播查询暴露 revision，所有更新/删除按稳定 ID + expected revision 原子执行；冲突返回 409 并保留前端草稿。
- 必要测试：双连接 update/update、update/delete、陈旧 delete、409 route contract、前端草稿保留和刷新提示。

### A-W1-008：投影失败没有可持续消费的补偿任务

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-009）
- 代码证据：
  - `src/services/schedule-service.js:549-564`：同步只在当前调用栈中直接执行 `syncDataSheets()`。
  - `server.js:164-168`：live 与 qianchuan 的 `ensureDay()` 串行执行，前者失败会阻止后者。
  - `server.js:312-324`：现有周期预生成仅覆盖今天和明天，没有消费任意失败业务日期的持久队列。
- 生产失败场景：修改历史排班后 live 投影成功、qianchuan 暂时失败；请求报错但事实已保存。之后没有访问该日期，也没有持久任务，两个投影长期不一致。
- 决策：事务内写去重 outbox；提交后立即尝试，服务启动和短周期定时消费；逐投影状态、数据库 claim/lease、有限退避、查询和手动重试。
- 必要测试：事实与 outbox 原子提交、重启恢复、多实例 claim、lease 回收、逐投影失败隔离、幂等重放、人工重试。
