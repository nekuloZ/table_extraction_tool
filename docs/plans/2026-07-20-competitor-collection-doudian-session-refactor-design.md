---
status: CONFIRMED
date: 2026-07-20
feature: competitor-collection-doudian-session-refactor
supersedes:
  - docs/plans/2026-07-19-competitor-collection-management-flow-and-table-design.md
  - docs/plans/2026-07-19-competitor-collection-live-data-isolation-decision.md
---

# 同行采集：抖店独立会话重构设计

## 结论

同行采集的唯一可绑定对象是**已登录抖店的独立浏览器会话**，而不是精选联盟或抖音罗盘页面。

- 达人号任务在该会话中自动走精选联盟 `buyin` 路径。
- 企业号任务在该会话中自动走抖音罗盘 `compass` 路径，并使用同行的唯一主品类。
- `buyin` / `compass` 是任务内部的执行路由和诊断上下文，不再出现在网页的“浏览器来源”选择器中。
- 千川实时采集不在本次改动范围；它保持现有行为和数据不变。同行采集只要求使用专属独立容器，不能占用已用于千川实时采集的容器。

这次不是给旧“固定页面来源”换一个显示名，而是把同行模块的持久化模型、任务领取、插件绑定和网页管理都改成同一个用户心智模型。

## 已确认决策

| ID | 决策 | 结果 |
| --- | --- | --- |
| D1 | 会话建模 | 新增一等对象 `competitor_collection_session`，不再让目标绑定 `buyin/compass` 页面连接。 |
| D2 | 评审深度 | 按完整设计、错误、迁移、测试和上线复核。 |
| D3 | 范围策略 | 选择性扩展；核心范围固定，额外能力逐项确认。 |
| D4 | 自动备用会话 | 本期不做；异常后暂停并由人手动切换会话。 |
| D5 | 同账号多会话 | 允许多个；同行目标明确绑定一个会话，多个会话分别排队。 |
| D6 | 07:00 错过 | 仅在 07:00–07:15 对临时终端/网络错误重试；之后记录缺口，不自动补抓。 |
| D7 | 页面可用性 | 绑定只验证抖店登录；按目标类型提供非阻断的按需预检。 |
| D8 | 空结果 | 仅确认找到目标且历史为空时保存空快照；其他空结果保留旧快照并失败。 |
| D9 | Web 操作边界 | 本期为内部共享 Web：所有内部用户均可管理同行目标、查看全部会话、发起手动任务；浏览器登录态和实际执行权始终只在绑定电脑的插件/runtime 中。 |
| D10 | 手动采集去重 | 相同“目标 + 会话”的活跃手动任务合并，返回原手动任务；每日 07:00 计划任务始终独立建档。 |
| D11 | 千川改动 | 不重构千川为通用会话中心；同行只新增独立领域对象，复用底层容器能力。 |
| D12 | 外部页面验收 | CI 使用模拟契约；发布后用真实会话分别做达人、企业路径冒烟。 |
| D13 | 并发 | 每台采集电脑同时只执行一个同行任务；不同电脑可并行。 |
| D14 | 可观测性 | 先做 Web 内采集健康视图和任务时间线，不接站外通知。 |
| D15 | 旧配置迁移 | 双读兼容；仅迁移能唯一映射的旧同行记录，模糊记录要求重新绑定。 |
| D16 | 数据保留 | 结构化每日快照保留 24 个月；`evidence_snapshot` 上限 256 KiB、保留 90 天，到期仅清证据而不删结果。 |
| D17 | 登录与角色 | 本期不新增 Web 身份、角色或 `owner_user_id`；未来需要账号隔离时再单独建设，已记录于 `TODOS.md`。 |
| D18 | 执行期租约 | run 自身持有 `executor_device_id + claim_expires_at + claim_token`；不新建设备 lease 表。所有回传必须匹配 token，防止迟到任务覆盖新尝试。 |
| D19 | 容器隔离 | 新会话只能绑定无页面连接的 `isolated` 容器；迁移期才可受控接管同设备、身份已验证的旧 `buyin/compass` 容器。 |
| D20 | 调度与读模型 | scheduler 每分钟做数据库对账；Web 用按业务日的健康摘要接口，不从最近 N 条 run 在浏览器端推导全量健康。 |

## 用户心智模型与信息架构

用户只需要理解三层对象：

```text
抖店访问账号
  └─ 同行采集会话（某台电脑上的一个独立浏览器容器，保存该抖店登录态）
       └─ 同行目标（抖音号 + 类型 + 企业号主品类）
            └─ 每日或手动采集任务
```

网页的日常顺序是“今天是否采到 → 哪些同行需处理 → 哪个抖店会话负责”，而不是“先看页面来源”。插件负责新建、登录和绑定本机会话；网页负责查看、选择、调度和审计。

### 采集管理页

首屏保留状态账本带、添加同行入口和同行目标表，但将原“终端与固定来源”改为“已绑定抖店同行采集会话”。

每个会话只显示人能理解的字段：

```text
万家豪业精选
  同行采集会话 · 运营电脑-01 · 在线
  上次成功：今天 07:03 · 可用性：达人已验证 / 企业待检查
  操作：检查可用性 / 打开登录会话 / 重新绑定
```

`containerId`、`deviceId`、租约和原始错误码仅放在详情或任务时间线中。不得再显示“抖音罗盘 · 小号”这类页面来源卡片，也不得要求用户先绑定罗盘才能创建达人同行。

### 创建同行抽屉

1. 输入抖音号，选择达人号或企业号。
2. 选择抖店访问账号。
3. 显示该账号下可用的同行采集会话：只有一个时自动选中，多个时展示“设备 + 会话名 + 状态”供人工选择。
4. 企业号选择一个主品类；达人号不显示品类必填，但仍可保留其业务分类作为展示元数据。
5. 创建后目标表显示“绑定会话、下次 07:00、最近结果和唯一下一步”。

页面永远不让用户选择精选联盟或罗盘。目标类型决定内部 `pageRoute`：`creator → buyin`、`enterprise → compass`。

### 插件绑定流

```text
插件“账号会话”
  → 新建独立会话并命名
  → 在该窗口手动登录抖店
  → 选择“绑定为同行采集会话”及抖店访问账号
  → 服务端登记会话归属
  → 可选：按目标类型执行可用性检查
  → 网页立即显示该会话
```

绑定只证明“这个本机容器保存着该抖店账号登录态”。预检只在用户准备采集特定目标类型时运行：达人预检访问精选联盟，企业预检访问罗盘和指定主品类。预检失败不会删除会话或清除登录态。

## 系统架构

```text
                         ┌─────────────────────────────┐
                         │ Web：同行采集管理             │
                         │ 账号 / 会话 / 目标 / 健康视图 │
                         └──────────────┬──────────────┘
                                        │ HTTPS API
                                        ▼
┌───────────────────┐    ┌─────────────────────────────┐
│ 插件 + Native Host │◀──▶│ 同行采集服务                 │
│ 本机独立容器       │    │ session / target / run / 健康 │
└─────────┬─────────┘    └──────────────┬──────────────┘
          │                              │
          │ localhost RPC                │ 07:00 Asia/Shanghai
          ▼                              ▼
┌───────────────────┐    ┌─────────────────────────────┐
│ Collector Runtime │◀──▶│ Scheduler + Repository        │
│ 每台电脑单任务     │    │ 原子领取 / 快照 / 审计        │
└─────────┬─────────┘    └─────────────────────────────┘
          │
          ├── 达人任务：同一 Profile 打开 buyin 搜索
          └── 企业任务：同一 Profile 打开 compass 搜索
```

### 组件边界

| 组件 | 职责 | 不负责 |
| --- | --- | --- |
| Web | 内部共享的账号、会话、目标、健康和历史管理视图；创建目标和手动任务 | 登录抖店、读取 Cookie、直接操作 DOM、取得浏览器执行权 |
| 插件 | 创建/打开独立会话、抖店最小登录校验、登记本机会话，并向 runtime 转发采集动作 | 存储 Cookie/密码、把页面来源登记为同行会话、自行排程 |
| Collector Runtime | 唯一持有本机容器、电脑凭据、任务领取和浏览器启动权 | 决定业务权限或保存网页结果 |
| Service | 校验领域规则、会话归属、任务幂等和状态转换 | 持有 Cookie、浏览器 Profile 路径 |
| Scheduler | 每日 07:00 建立任务并控制 15 分钟重试窗口 | 自动切换备用会话 |

`competitor_collection_session` 是同行领域对象；现有 `browser_session_connections` 继续服务已有直播/千川页面连接。二者只复用底层的“设备、容器、授权、Native Host”能力，不共享“页面来源是业务对象”的错误语义。新建同行会话必须使用无任何页面连接的 `isolated` 容器；只有迁移期，已验证身份且同设备的旧 `buyin/compass` 连接可被标记为 `legacy_adopted` 并受设备单任务规则保护。

### 已存在能力与复用边界

- 已有 `browser_session_containers`、设备安装/凭据与容器启动能力；本期只为同行增加会话业务层，绝不复制 Profile 或 Cookie 管理。
- Native Host 已有 protocol version、健康检查和 action registry；在该通道增加同行能力协商，不新建平行通信栈。
- `buyin`、`compass` DOM adapter、`FOR UPDATE SKIP LOCKED` 领取和 `DataTable` 已存在；分别复用于页面执行、数据库原子领取和 Web 展示。
- 现有 runtime 的来源配置与 `Promise.all` 轮询只留给 v1 兼容；v2 会话调度必须逐任务领取，不能把旧并发模型复制过来。

### 可维护性约束

- `collectionSession` 只属于同行模块；不要把它抽成“所有浏览器业务共享来源”的大模型，更不能改写千川实时链路。
- `creator → buyin`、`enterprise → compass` 由一个纯函数解析为 `pageRoute`；adapter 只接收任务，不再接收 Web 传来的 URL 或 `sourceType`。
- run/session 状态迁移、错误码重试分类和审计事件各有唯一规则源；route 仅做输入/输出适配，repository 仅做事务与查询，runtime 仅做浏览器执行。
- v1 与 v2 使用分离的配置键、RPC 名称和 payload schema。观察期可以双读，但不得在同一函数中根据是否存在字段猜测协议版本。

## 数据模型与状态机

### 新增/调整实体

```text
competitor_access_accounts                  # 复用现有账号表，不新建第二套账号体系
  id, name, categories[], active
  shop_identity_fingerprint, identity_verified_at

competitor_collection_sessions              # 新增
  id, access_account_id, owner_device_id, container_id, label
  status, verified_at, last_heartbeat_at, last_success_at, last_error_code
  protocol_version, legacy_source_scope, legacy_adopted_at
  created_at, updated_at
  UNIQUE(owner_device_id, container_id)     # 一个本机容器不能绑定两个抖店账号
  UNIQUE(id, access_account_id)             # 供目标的复合外键使用

competitor_watch_targets                    # 调整
  id, access_account_id, collection_session_id
  douyin_id, target_kind, primary_category, active
  # 删除对 page-level browser connection / sourceType 的持久绑定
  FOREIGN KEY (collection_session_id, access_account_id)
    REFERENCES competitor_collection_sessions(id, access_account_id)

competitor_collection_runs                  # 调整
  id, watch_target_id, collection_session_id, page_route
  trigger_type, scheduled_for, started_at, captured_at, status
  attempt_count, next_attempt_at, retry_deadline_at
  executor_device_id, claim_expires_at, claim_token
  result_snapshot, evidence_snapshot, evidence_state, snapshot_state
  error_code, error_message
```

`page_route` 是一次任务的历史事实，允许保存 `buyin` 或 `compass`；它不是会话选择器，也不是会话的身份。`claim_token` 是每次领取新生成的随机 fencing token：完成、失败、超时清理和重试均必须匹配该 token。`busy` 不是持久化会话状态，而是由该会话存在未过期的 `claimed/running` run 推导，避免 session 与 run 出现双写分裂。

### 索引与读模型边界

数据库迁移将建立目的专用索引，而不是用一次大范围 `recent runs` 查询支撑所有页面：

- `runs_ready_claim_idx`：待领取/可重试 run 的 `collection_session_id, next_attempt_at, scheduled_for` partial index；
- `runs_active_device_idx`：`executor_device_id, claim_expires_at`，仅 `claimed/running`，用于单设备占用检查；
- `runs_target_business_date_idx`：`watch_target_id, business_date, scheduled_for DESC`，用于目标历史；
- `runs_evidence_expiry_idx`：证据未过期记录的 `evidence_expires_at` partial index，供 retention 分批扫描；
- `runs_active_manual_unique`：`(watch_target_id, collection_session_id)`，仅活跃 `manual` run，作为数据库级去重最终防线。

`GET /health` 由后端按“启用目标 + 当日最新 run”聚合成功/缺口/登录/协议状态及原因计数；列表、时间线与证据详情分别分页。请求不得先插入后对每个 target/run 逐条 hydrate，scheduler 返回创建、跳过、`missed`、重试等汇总计数。

### 同行采集会话状态机

```text
unbound ──绑定成功──▶ ready ──心跳超时──▶ offline
   ▲                     │                    │
   │                     └──LOGIN_REQUIRED──▶ needs_login
重新绑定                                         │
   │              心跳恢复且登录验证成功         │ 登录验证成功
   └─────────────────────────── ready ◀─────────┘

displayBusy(session) = 存在该会话且 claim 未过期的 claimed/running run
任何持久状态 ──显式解绑──▶ unbound

禁止：将已用于千川实时采集的容器绑定为同行会话；
禁止：将非 isolated 或含页面连接的容器作为新同行会话；
禁止：一个会话被两个抖店访问账号同时绑定；
禁止：同一 run 的旧 claim_token 改写新尝试结果。
```

`TERMINAL_OFFLINE`、`LOGIN_REQUIRED`、`ROUTE_UNAVAILABLE` 和 `PARSE_FAILED` 均是任务错误码，不是会话状态。`route_unavailable` 仅是某次 `buyin` 或 `compass` 预检/执行的结果；会话仍可用于另一种目标类型，避免“罗盘不可用”误显示成“抖店会话不存在”。

| 当前状态 | 触发事件 | 允许迁移到 | 持久化变化 | 执行者 |
| --- | --- | --- | --- | --- |
| `unbound` | 有效绑定完成 | `ready` | 保存账号、设备、容器、登录验证时间和协议版本 | 已授权插件 |
| `ready` | 心跳超时 | `offline` | `last_error_code=TERMINAL_OFFLINE` | 服务端健康检查 |
| `ready` | 原子领取成功 | `ready` | run 写入 device、到期时间和 `claim_token`；展示态变 busy | 服务端 claim |
| `ready` | `LOGIN_REQUIRED` | `needs_login` | 暂停该会话待领取任务 | runtime 回传 |
| `offline` | 心跳恢复且登录校验通过 | `ready` | 更新心跳、清除离线错误 | 本机 runtime |
| `needs_login` | 登录校验通过 | `ready` | 更新登录验证时间 | 本机预检 |

所有其他状态转换拒绝并记录 `INVALID_SESSION_TRANSITION`；尤其禁止由另一个任务将 `busy` 会话直接抢回 `ready`。会话和 run 的每一次状态变更必须经过一个中心 domain transition 函数；route、scheduler、repository 都不能各自手写状态条件，从而把 `claim_token`、错误码重试属性和审计事件保持在一个规则源中。

### 采集任务状态机

```text
scheduled/manual ──创建──▶ queued ──原子领取──▶ claimed ──执行──▶ succeeded
                             │                    │                 │
                             │                    │                 ├─ snapshot_state=records
                             │                    │                 └─ snapshot_state=confirmed_empty
                             │                    │
                             │                    ├─ login_required ─▶ paused_for_login
                             │                    ├─ terminal_offline ─▶ retrying (仅 07:15 前)
                             │                    └─ route/parse/not_found ─▶ failed
                             │
                             └─ 07:15 未完成 ──▶ missed

queued/claimed ──目标停用或删除──▶ canceled
```

“目标未找到”“页面未加载完成”“DOM 结构不符合预期”和“确认找到目标但列表为空”必须是不同的结果。只有最后一种写入空快照。

### 07:00 重试的可执行规则

- 定时 run 创建时固定 `retry_deadline_at = 当日 Asia/Shanghai 07:15:00`，`attempt_count = 0`。
- 仅 `TERMINAL_OFFLINE`、受控网络超时和本机 runtime 暂不可达可重试；`LOGIN_REQUIRED`、`ROUTE_UNAVAILABLE`、`TARGET_NOT_FOUND`、解析错误和权限错误都立即结束，不进入重试。
- 首次失败后以受控退避（例如 1、3、5 分钟）设置 `next_attempt_at`，且不得晚于截止时间；每分钟 scheduler sweep 只选择 `next_attempt_at <= now < retry_deadline_at` 的任务。
- 07:15 sweep 原子将仍为 `queued`、`claimed`、`running` 或 `retrying` 的当日定时任务转为 `missed`，同时释放会话/设备领取锁；runtime 的执行 deadline 取本机页面超时与 `retry_deadline_at` 的较早值。
- 07:15 后不再创建新尝试；若已经开始的页面操作无法在 deadline 前返回，也写入 `missed`，不以晚到数据替代 07:00 快照。

## 任务、并发与数据流

### 正常路径与影子路径

```text
目标配置 ─▶ 校验账号/会话可用性 ─▶ 保存目标 ─▶ 07:00 对账建任务 ─▶ 本机领取 ─▶ 页面采集 ─▶ 保存快照
   │                 │                │              │                 │               │              │
   │                 │                │              │                 │               │              ├─ confirmed_empty：保存空快照
   │                 │                │              │                 │               │              └─ parse/not_found：失败，保留旧快照
   │                 │                │              │                 │               └─ login_required：暂停该会话
   │                 │                │              │                 └─ 未领取至 07:15：missed
   │                 │                │              └─ 重复定时：幂等返回同一 run
   │                 │                └─ 冲突：拒绝，不写半成品
   │                 └─ 会话离线/需升级：明确提示，不创建不可执行目标
   └─ nil/空/非法抖音号：字段级校验，草稿保留
```

### 并发规则

- 相同 `targetId + collectionSessionId` 的活跃**手动**任务（`queued`、`claimed`、`running`、`retrying`）去重，返回原手动任务 ID；每日任务始终按 `targetId + businessDate` 独立幂等创建，即使有手动任务也不省略。
- 同一 `collectionSessionId` 永远串行。
- 同一 `owner_device_id` 的所有同行会话也串行；不同采集电脑可以并行。
- scheduler 在服务启动和每分钟执行数据库对账：07:00–07:15 补齐尚未创建的当日计划任务；07:15 后发现缺失任务只写 `missed`，不补抓。临时网络/终端异常可在 07:15 前重试；登录失效和路由不可用不重试。
- 07:15 后仍未成功的定时任务为 `missed`，设备恢复后不自动补抓。用户可从 Web 明确触发新的 `manual` 任务。

### 设备级原子领取算法

同一设备多会话不能靠前端状态或 runtime 的 `Promise.all` 自觉串行，必须由服务端保证：

```text
runtime 带 deviceCredential 与支持的 collection protocol version 请求 claim
  → 服务端验证设备、绑定容器、会话归属和 protocol version
  → 同一数据库事务取得 owner_device_id 对应的 advisory lock
  → 若该设备有未过期的执行期 run（只可能属于 claimed/running）：不发新任务
  → 否则 SELECT 一个属于本设备、符合时间窗口的 queued run，或 next_attempt_at 已到的 retrying run FOR UPDATE SKIP LOCKED
  → 写 run=claimed、executor_device_id、claim_expires_at、随机 claim_token
  → 提交；runtime 只收到这一条任务及 claim_token
完成 / 失败 / 截止 sweep
  → 必须同时匹配 run id + claim_token；才可转换状态或释放执行期占用
```

`queued` 是候选任务，不持有 lease；等待退避的 `retrying` 同样不持有 lease，到了 `next_attempt_at` 才重新参与候选。锁键只由同行领域的 `owner_device_id` 组成，不读取或修改千川连接租约；不同设备的锁键不同，因此可并行。run 自身是唯一 lease 记录，避免设备 lease 与 run 状态双写失配；迟到回调因 `claim_token` 不匹配而被拒绝。runtime 领取接口改为“一次至多一条任务”，不得再对同一设备的多个来源并行 `Promise.all` 领取。

## API 与本机协议调整

### Web API

| 接口 | 变化 |
| --- | --- |
| `GET /api/competitors/collection/sessions` | 新增；返回内部共享 Web 可管理的全部抖店同行采集会话、设备友好名、协议状态、最近结果和可用性摘要。 |
| `POST /api/competitors/collection/sessions` | 新增；仅本机插件/runtime 以设备凭据登记 `accessAccountId + deviceId + containerId + protocolVersion + verifyResult`；不接收 Cookie 或 Profile 路径。 |
| `PATCH /api/competitors/collection/sessions/:id` | 新增；内部共享 Web 可重命名、启用、停用或发起解绑。解绑只解除服务关联，不删除本机 Profile；本机删除必须在插件中显式执行。 |
| `POST /api/competitors/collection/sessions/:id/availability-checks` | 新增；按 `targetKind` 与企业主品类创建一次非阻断预检任务。 |
| `POST /api/competitors/collection/targets` | 改为要求 `collectionSessionId`；服务端锁定会话并校验其 `accessAccountId` 与目标相同，不再接收 `sourceType` 或页面级 `browserSessionConnectionId`。 |
| `POST /api/competitors/collection/targets/:id/manual-runs` | 改为按目标会话去重；所有内部 Web 使用者都可发起，数据库活跃唯一约束冲突时返回既有 run。 |
| `POST /api/competitors/collection/runs/claim` | 改为由本机声明可领取的 `collectionSessionId + protocolVersion`；服务端返回内部 `pageRoute` 与 `claimToken`。 |
| `POST /api/competitors/collection/runs/:id/{complete,fail}` | 保留，但回传必须带 `claimToken`，失败结果使用服务端受控错误码和上下文。 |
| `GET /api/competitors/collection/health?businessDate=` | 新增；一次返回该业务日全部启用目标的成功/缺口/需登录/待升级摘要和原因计数；历史列表另分页读取。 |

### 本机 RPC / 插件

`registerCollectorSource`、`takeCollectorTask` 和 UI 中的“来源”改为会话语义，例如 `registerCollectionSession`、`takeCollectionTask`。任务返回 `pageRoute`，runtime 在同一独立容器里打开相应页面并执行。插件不需要、也不允许把两个网页分别绑定为两个同行来源。

会话登记前，本机 runtime 执行 `verifyDoudianLogin(containerId)`：仅验证受控抖店页面是否处于登录状态，并回传 `verifiedAt`、最小账号指纹（展示名或不可逆标识）及受控错误码；不上传 Cookie、密码、token、页面 HTML 或 Profile 路径。`competitor_access_accounts.shop_identity_fingerprint` 是服务端可比对的预期身份：首次由插件在已登录容器中显式完成绑定时写入并审计；后续绑定必须匹配，不匹配即拒绝。更换账号身份必须由共享 Web 显式解绑后，再由该设备插件重新验证并登记。旧访问账号没有该字段时不得自动回填，只能重新绑定。

Native Host 已有协议版本与健康检查能力，本期在其上增加 `competitorCollectionProtocolVersion` 能力协商：插件绑定、runtime 领取和服务端登记都声明版本。服务端版本不兼容时返回 `SESSION_PROTOCOL_MISMATCH`，Web 将该会话显示为“采集器需升级”，且不投递任务；不以静默降级或旧来源协议替代。

旧 `buyin/compass` 页面适配器继续存在；仅其注册、领取和显示入口改变。这样复用已有 DOM 采集能力，避免复制搜索、分页、上传和错误处理。

## 错误与救援登记

| 代码路径 | 失败类别 | 救援动作 | 用户看到什么 | 是否重试 |
| --- | --- | --- | --- | --- |
| 绑定会话 | `SESSION_ACCOUNT_CONFLICT` | 拒绝绑定并保留本机登录态 | “此会话已绑定其他抖店账号” | 否 |
| 协议协商 | `SESSION_PROTOCOL_MISMATCH` | 不投递任务，保留上次结果 | “采集器需升级” | 升级后重试 |
| 心跳/领取 | `TERMINAL_OFFLINE` | 写 `attempt_count/next_attempt_at`，07:15 前有限重试，之后 `missed` | “07:00 未采集：采集电脑离线” | 仅临时错误 |
| 页面登录 | `LOGIN_REQUIRED` | 暂停该会话待领取任务 | “需在运营电脑-01重新登录抖店” | 否 |
| 路由预检 | `ROUTE_UNAVAILABLE` | 记录目标类型和主品类，不改变会话存在性 | “企业号路径不可用：检查罗盘/主品类” | 用户触发 |
| 搜索 | `TARGET_NOT_FOUND` | 任务失败，保留上一快照 | “未找到该抖音号，请核对” | 否 |
| 页面解析 | `DOM_ADAPTER_UNVERIFIED` / `PARSE_FAILED` | 保存证据摘要和受控错误 | “页面结构变化，未覆盖旧数据” | 否 |
| 保存快照 | `SNAPSHOT_CONFLICT` | 依据 run id 幂等提交，冲突返回既有结果 | “本次任务已完成” | 幂等重试 |
| 手动触发 | `DUPLICATE_RUN` | 对活跃手动状态返回既有 run | “已在采集队列中” | 不新建 |
| 迟到回传 | `STALE_CLAIM_TOKEN` | 拒绝写入，不改变现有结果 | “本次任务已过期，未覆盖新结果” | 否 |
| 证据过大 | `EVIDENCE_TRUNCATED` | 保留结构化结果，截断诊断证据并标记 | “已采集，排障证据已截断” | 否 |

错误码由服务端集中定义并标注 `retryable`、`terminal`、`userAction`；runtime、插件与 Web 只能引用该目录，不能自行创造可重试语义。所有失败事件必须包含 `runId`、`targetId`、`collectionSessionId`、`deviceId`、`pageRoute`（若已确定）、触发类型和时间；绝不包含 Cookie、密码、token 或本机 Profile 路径。

## 本期访问边界、安全与审计

- 浏览器登录态只留在本机独立容器；服务端、网页、Electron renderer 和日志不可读取或回显它。
- 本期是公司内部共享 Web：不新增 Web 登录、`owner_user_id` 或角色过滤。任何内部 Web 使用者都能管理同行目标、查看全部会话和手动发起任务；浏览器启动、领取与实际执行始终只由拥有该容器的本机 runtime 完成。
- 会话登记、登录验证、领取、完成和失败回传均要求设备安装凭据、当前容器归属、`claim_token`（回传时）和协议版本匹配。Web 的“手动采集”只创建数据库任务，不能直接打开任意浏览器页面。
- 所有会话绑定、解绑、预检发起、手动采集、协议拒绝、迟到回传和迁移结果写审计事件，记录设备友好名与 run，而不记录浏览器凭据。
- Web 身份与会话级角色权限作为后续独立能力，已记录于 `TODOS.md`；不得在本期用临时 `owner_user_id` 或前端隐藏按钮伪造权限边界。
- 输入限制：抖音号、会话名、主品类和目标类型均采用白名单/长度校验；所有页面 URL 仍由本机 adapter 生成并校验 host，不接受网页传入任意 URL。

## 采集健康与设计状态

Web 内新增“采集健康”视图，不接站外通知。它应先回答：今天 07:00 是否完整、哪些目标存在缺口、缺口为什么发生、谁可以处理。

| 工作面 | Loading | Empty | Error | Success | Partial |
| --- | --- | --- | --- | --- |
| 会话列表 | 保留账号卡骨架 | 引导到插件创建并登录独立会话 | 保留旧状态和最近成功时间 | 显示在线、上次成功、按需预检 | 某条路径未验证不等同会话失效 |
| 创建同行 | 局部提交并禁用重复按钮 | 无会话时说明“先在插件绑定抖店会话” | 保留草稿和字段值 | 定位新行并显示下次 07:00 | 多会话时必须由用户明确选择 |
| 每日健康 | 保留昨日结果 | 无目标时显示可开始添加同行 | 不把未知显示为成功 | 成功/缺口/需登录分组 | 成功与失败混合时显示“部分完成” |
| 任务时间线 | 行级骨架 | 无运行记录明确说明 | 保留最近成功快照 | 展示计划/实际时间、路径和结果 | 原始日志过期时仍保留结果摘要 |

响应式和无障碍要求沿用 `design.md`：主表使用共享 `DataTable`，首列固定；状态必须同时有文字、图标和语义色；抽屉焦点可控；窄屏以横向滚动和详情抽屉呈现技术证据，而不是删掉关键信息。

## 数据保留

结构化 `result_snapshot` / 指标摘要是老板查看趋势和时间线的依据，保留 24 个月；其内容必须足以显示计划时间、实际时间、结果数量、`snapshot_state`、受控错误码和会话/目标友好名。

`evidence_snapshot` 仅存原始页面响应的最小诊断摘要、DOM 证据链接和受控调试字段，单次上限 256 KiB；超过上限时保留 `result_snapshot`，写 `EVIDENCE_TRUNCATED` 和 `evidence_state=truncated`，不让证据体积影响正常结果。证据保留 90 天，到期后只清空 `evidence_snapshot` 并置 `evidence_state=expired`，保留结构化摘要；24 个月后再按批次清理结构化快照与已归档任务详情。retention job 依据目的专用 partial index 分页删除，清理失败记录为运维错误并在下一次任务重试，绝不因清理失败删除当天数据。

## 迁移、部署与回滚

### 安全迁移顺序

```text
1. 迁移数据库：新增 session 表、run 的 `executor_device_id + claim_expires_at + claim_token`、结构化/证据快照字段、活跃手动 partial unique index 与领取/健康/retention 索引；旧字段仍保留可读。
2. 部署服务端双读和中心状态转换：旧目标可读；新目标优先走 `collectionSession`，并提供 `GET health` 的按日读模型。
3. 发布插件/runtime v2：`collector-runtime-sources.v1.json` 与会话 v2 配置、RPC、协议版本协商完全分开；旧 `buyin/compass` 来源协议只服务已有记录，不能创建 v2 会话。
4. 验证型回填：新会话必须绑定无页面连接的 `isolated` 容器。仅迁移期可接管同设备、身份已验证、且能唯一识别的旧 `buyin/compass` 容器，写 `legacy_adopted_at`；其他记录标为“需重新绑定”。
5. 发布 Web：只展示抖店同行会话与按日健康；旧映射不明确时展示“需重新绑定”，不显示页面来源选择器。
6. 冒烟验收后，停止为新目标写旧页面来源；保留旧读取至观察期结束。
7. 观察期结束后另行批准删除旧同行引用字段和 v1 配置读取。
```

### 回滚

- 新 Web 出问题：回退前端，旧目标仍可由双读服务返回。
- 新 runtime 不可用或协议不兼容：目标显示“采集器需要升级/离线”，不伪报已采集；旧页面来源不被删除。
- 回填出现异常：停用新写入开关，保留原始映射和迁移审计，人工处理“需重新绑定”项。
- 本期不删除千川记录、不迁移千川连接、不修改千川页面或任务。

### 上线验证

前 5 分钟：健康检查、数据库迁移检查、一个账号下会话列表、协议状态与共享 Web 操作边界。

首小时：用真实会话完成一条达人目标与一条企业目标的按需预检和手动采集；确认会话串行、不同电脑并行、重复点击去重、空快照保护和健康视图。

次日 07:00：验证一次成功、一次可控临时重试，以及 07:15 后 `missed` 的显示和不自动补抓语义。

## 测试计划

| 层级 | 必测行为 |
| --- | --- |
| Domain / unit | 会话唯一性、目标类型到 `pageRoute`、品类校验、中心状态机非法转换、空快照分类、活跃手动任务去重键、`claim_token` fencing。 |
| Repository / PostgreSQL integration | 原子领取、run 持有 lease、每设备单并发、07:00 幂等、服务重启后的对账补齐/`missed`、重试退避与 07:15 截止 sweep、双读迁移、24/90 天 retention。该 suite 可选本地运行，但 CI/release 必须执行真实 PostgreSQL。 |
| Route / API | 共享 Web 会话列表、任何内部 Web 使用者跨会话手动运行、健康摘要分页边界、预检和受控错误码格式、协议不兼容、迟到 token 回传拒绝。 |
| Plugin / runtime contract | 跨层版本协商、会话登记、抖店登录最小验证、任务返回内部 route 与 token、同一容器打开两类页面、不得上传凭据、v1/v2 协议隔离。 |
| 千川回归 | 对现有千川实时连接、租约、上传和数据单导入做 characterization test，确认新 collection-session 消息只影响同行协议。 |
| Frontend workflow | Playwright 对本地 mock API 验证：绑定会话为空、单/多会话选择、企业主品类、创建/重复手动触发、健康缺口、协议需升级、时间线证据过期；不连接第三方页面。 |
| 脱敏契约 | 覆盖插件请求、runtime payload、服务持久化/API 响应、日志与时间线；断言 Cookie、password、token、Profile 路径和页面 HTML 均不出现。 |
| 发布冒烟 | 已登录真实会话分别完成达人和企业采集；第三方 DOM 不进入 CI。 |

详细的可执行测试矩阵存放于 `C:\Users\nekulo\.gstack\projects\nekuloZ-table_extraction_tool\nekulo-codex-vps-history-refactor-eng-review-test-plan-20260720-141507.md`。所有以浏览器或 Native Host 为边界的测试使用自有 mock/fixture；真实抖店页面仅作为上线人工冒烟。

## 失败模式与上线门槛

| 失败模式 | 防线 | 上线前证明 |
| --- | --- | --- |
| 旧 runtime/插件协议不匹配 | 三方版本协商，`SESSION_PROTOCOL_MISMATCH` 不投递 | contract suite 覆盖绑定、claim、complete 三个方向 |
| runtime 重启后迟到回传 | run fencing token 必须匹配 | PostgreSQL integration 覆盖过期 claim 后新 claim 再回传 |
| 07:00 服务重启或 scheduler 漏 tick | 启动 + 每分钟数据库对账，07:15 后只记 `missed` | 时间冻结 integration 覆盖 06:59、07:05、07:16 |
| 第三方 DOM 改版或目标不存在 | 受控错误码、保留旧结构化快照 | adapter fixture + empty/not-found/parse 分类单测 |
| 诊断证据膨胀 | 256 KiB cap、截断标记、90 天到期清理 | payload 边界 + retention batch 测试 |
| 旧页面连接与新会话混用 | 新绑定强制 isolated；迁移仅受控 adopt | migration fixture 覆盖合法接管、歧义重绑、含连接容器拒绝 |

以下不是发布阻塞，但必须在发布记录中确认：`EXPLAIN` 使用目标索引、单日健康接口不产生 N+1、不同设备仍可并行。任何上述防线失败都禁止切换 Web 默认创建流。

## 实施任务

- [ ] **T1 (P1, human: ~3.5h / CC: ~25min)** — 领域、迁移与索引。新增 session/run 约束、partial unique/index、`claim_token`，实现唯一的状态转换函数与安全双读迁移。
  - Files: `src/db/migrations.js`, `src/domain/competitor-collection.js`, `src/db/repositories/competitor-collection-repository.js`.
  - Verify: domain unit + PostgreSQL migration/claim/rollback suite。
- [ ] **T2 (P1, human: ~4h / CC: ~35min)** — 服务、调度与健康读模型。实现 v2 会话 CRUD、错误码目录、每天 07:00–07:15 数据库对账、run lease、幂等 manual、分页历史和健康摘要。
  - Files: `src/routes/competitor-collection.js`, `src/services/competitor-collection-service.js`, `src/services/competitor-collection-scheduler.js`, 对应 `test/competitor-collection-*.test.js`.
  - Verify: real PostgreSQL suite、时间冻结 scheduler test、`EXPLAIN` 索引检查。
- [ ] **T3 (P1, human: ~4h / CC: ~35min)** — Native Host、runtime 与插件协议。实现 v1/v2 配置隔离、版本协商、isolated 容器门禁、最小登录验证和按 token 完成/失败回传。
  - Files: `desktop/collector/collector-runtime.js`, `desktop/collector/renderer/*`, `extensions/qianchuan-material-capture/background.js`, `content-script.js`, `browser-session-launcher-client.js`.
  - Verify: Native Host/runtime/plugin cross-layer contract、redaction contract、collector runtime tests。
- [ ] **T4 (P1, human: ~3h / CC: ~25min)** — 共享 Web 管理与健康流程。将来源面板替换为“抖店同行采集会话”，提供可用性预检、手动采集、协议需升级/需登录引导、按日健康和分页时间线。
  - Files: `frontend/dashboard/src/competitors/collection/CompetitorCollectionManagement.jsx`, `collectionModel.js`, `test/competitor-collection-frontend.test.js`.
  - Verify: Playwright + local mock API，`npm run verify:frontend-design:smoke`，320/768/1024/1440px。
- [ ] **T5 (P1, human: ~3h / CC: ~30min)** — 测试与兼容回归。接入 PostgreSQL CI/release suite，添加千川 characterization、v1/v2 compatibility、迁移歧义、证据 cap/retention 与 API 脱敏测试。
  - Files: `test/competitor-collection-*.test.js`, `test/collector-runtime.test.js`, `test/competitor-collection-extension.test.js`, CI/release 配置。
  - Verify: 关键测试矩阵全绿；失败模式表 6 项均有对应自动化证明。
- [ ] **T6 (P1, human: ~2h / CC: ~20min)** — 发布文档与观察期。输出迁移报告、协议兼容表、真实达人/企业人工冒烟记录、次日 07:00/07:15 观察记录和回滚步骤。
  - Files: `docs/api-contract.md`, `docs/data-contract.md`, `docs/modules/competitor-collection.md`, `docs/plugin-contract.md`, `docs/deployment.md`.
  - Verify: 无模糊自动映射；生产健康检查、两类真实目标和每日任务全部留痕。

### 可并行实施边界

| Lane | 工作 | 前置 | 可并行性 |
| --- | --- | --- | --- |
| A | T1 领域/数据库/协议常量 | 无 | 必须先锁定字段、状态和错误码，避免各层各自定义 |
| B | T2 服务与 scheduler | A 的迁移接口 | 可与 C、D 并行；合并前需使用 A 的 contract |
| C | T3 Native Host/runtime/plugin | A 的协议常量 | 可与 B 并行；不得改动千川消息协议 |
| D | T4 Web + mock workflow | A 的 API schema | 可与 B、C 并行，用 mock 固定接口 |
| E | T5/T6 integration、CI、文档与观察 | B/C/D 的输出 | 收尾执行，PostgreSQL/真实页面冒烟不与迁移切换并行 |

## 不在本期范围

- 自动故障切换到备用会话；当前异常暂停并手动处理，后续条件与边界见 [`TODOS.md`](../../TODOS.md)。
- Web 登录、用户身份与会话级角色权限；当前为内部共享 Web，后续需求已记录于 [`TODOS.md`](../../TODOS.md)。
- 批量添加同行或批量选择品类。
- 站外通知、短信、钉钉、邮件或移动推送。
- 将千川实时连接迁移为通用浏览器会话中心。
- 自动判断企业号跨品类适配性；企业目标继续由用户选择一个主品类。
- 删除旧页面来源字段和历史记录；仅在观察期结束后以独立变更处理。

## 12 个月目标与本期差距

```text
当前：页面连接被误当来源
  → 本期：抖店同行采集会话成为唯一绑定对象，内部按任务路由页面
  → 12 个月：可管理的会话池、明确的会话健康、可选人工指定备用会话与历史采集质量分析
```

本期刻意不做自动切换和大规模会话池。它先把“谁的抖店登录态在谁的电脑上、谁负责哪个同行、为什么今天没采到”变成可理解、可审计、可恢复的基础能力。

## Reviewer Concerns

本次 FULL engineering review 的 17 项发现均已写回方案：共享 Web 的访问边界、登录验证 adapter、数据库对账调度、协议版本协商、中心状态转换、run fencing token、isolated 容器门禁、v1/v2 隔离、结构化/证据快照分层、partial index、真实 PostgreSQL 契约测试、Playwright mock 流程和脱敏测试。

本地独立审阅额外指出两项 P1：运行期 lease 必须绑定 run 而非另建设备 lease 表；新会话不得直接复用已有页面连接容器。两项均已分别落入 D18、D19 与迁移/测试门槛。外部 Codex CLI 因安全策略未调用；本地独立 agent 作为 fallback，未引入任何代码或数据外传。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
| --- | --- | --- | --- | --- | --- |
| CEO Review | `/plan-ceo-review` | 范围与产品策略 | 1 | ISSUES OPEN (PLAN) | 1 项扩展提案，0 项采纳，1 项延期；三轮独立审稿已将关键实现约束写回方案。 |
| Codex Review | `/codex review` | 独立第二意见 | 1 | ISSUES FOUND → RESOLVED (local fallback) | 外部 CLI 因安全策略未调用；本地独立 agent 提出 run-level lease 与 isolated 容器两项 P1，均已纳入 D18/D19、迁移与测试门槛。 |
| Eng Review | `/plan-eng-review` | 架构与测试（必需） | 5 | CLEAR (FULL) | 2026-07-20 对当前方案完成 FULL review；17 项架构、代码质量、测试、性能发现已写回，0 unresolved、0 critical gaps。 |
| Design Review | `/plan-design-review` | UI/UX 缺口 | 3 | CLEAR (FULL, stale) | 最近一次为 2026-07-19，落后当前 HEAD 2 个提交，且本方案包含新的会话管理流程。 |
| DX Review | `/plan-devex-review` | 开发体验缺口 | 0 | — | 未运行。 |

**VERDICT:** 工程方案已清除阻塞项，可按 T1 → T6 实施。因共享 Web 的会话选择、健康视图和错误引导已显著变化，编码前应重新执行一次 `plan-design-review`；这不是工程阻塞。
NO UNRESOLVED DECISIONS
