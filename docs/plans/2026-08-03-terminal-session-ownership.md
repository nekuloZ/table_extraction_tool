# 会话职责收敛：终端拥有本机登录态，服务端拥有业务任务

**状态：** Engineering reviewed — ready for implementation
**日期：** 2026-08-03  
**范围：** 浏览器会话代理、采集终端、插件、同行采集服务与 Web 工作台。

## 目标

把“登录一个抖店并让同行任务可执行”变成终端内的完整动作，而不是让用户在插件、Web 与终端之间完成多次绑定。

用户只需要：在终端创建会话 → 启动登录 → 登录平台。工作台随后能选择这个可用会话并配置同行目标。

## 当前问题

当前同一会话有四份局部状态：

1. `browser-session-launcher` 管理浏览器容器与 Profile。
2. `collector-runtime-sessions.v2.json` 保存终端可执行会话与凭据。
3. 插件 `chrome.storage.local` 保存 `competitorCollectionSessionV2` 绑定。
4. 服务端 `competitor_collection_sessions` 保存远端登记、健康与任务关联。

这使插件承担了“设为抖店采集会话”的会话管理职责，Web 又提示用户通过插件完成绑定。登录态、会话生命周期和业务目标因此跨层重复。

## 术语与事实来源

| 名称 | 含义 | 唯一事实来源 |
|---|---|---|
| 浏览器容器 | 本机独立 Profile 与目录 | 会话终端 |
| 本机会话 | 一个容器对应的平台、名称、登录状态、最近验证与本机生命周期 | 会话终端 |
| 远端会话登记 | 由设备与容器映射出的可调度会话、健康与服务端 ID | 服务端 |
| 品类权限档案 | 可搜索的一级/细分品类覆盖范围，不含密码、Cookie 或平台身份 | 服务端 |
| 同行目标 | 抖音号、行业、品类、选定的远端会话 | 服务端 |
| 页面执行上下文 | 当前 tab、页面路由、DOM 结果与登录结论 | 插件（短暂） |

本机会话与远端会话登记是一对一映射，但不是两套可编辑配置：终端发起登记，服务端保存调度事实。`containerId` 必须是终端创建的全局 UUID；首次登记后服务端锁定其 `ownerDeviceId`，其他设备提交同一 ID 必须拒绝。远端会话按全局 `containerId` 唯一映射，`ownerDeviceId` 仅用于授权校验；旧 `accessAccountId` 不能再作为登录身份或会话重绑键。

## 模块职责

| 模块 | 唯一职责 | 输入 | 输出 | 禁止事项 |
|---|---|---|---|---|
| 会话终端 | 管理本机 Profile 与登录态 | 用户操作、本机容器、插件页面结论 | 会话列表、打开浏览器、容器投影与远端状态上报 | 不管理同行目标、品类和调度规则 |
| 浏览器会话代理 / Native Host | 终端与浏览器的本机桥接 | 终端命令、插件最小请求 | 容器上下文、打开/关闭能力 | 不保存业务绑定，不提供第二套会话配置 |
| 插件 | 在当前页验证、导航、采集 DOM | 终端分派的容器/任务 | 登录结论、采集结果、页面证据 | 不创建/删除/绑定会话，不保存会话 ID |
| 服务端 | 保存业务目标、远端会话登记、品类权限档案、队列、结果和审计 | 终端登记/心跳、Web 配置 | 可调度任务、远端状态、历史 | 不读取 Cookie，不启动本机浏览器 |
| Web 工作台 | 配置业务目标与查看执行事实 | 服务端投影 | 目标配置、会话可用列表、证据 | 不创建 Profile，不要求“当前页绑定” |

插件不直接向服务端发送会话心跳；它仅通过 Native Host 向终端报告容器与页面能力。终端是服务端唯一的心跳和容器投影发布者，并按设备合并为单一心跳、按变化上报容器投影。平台登录态自动验证每 7 天一次；终端以 5 分钟轻量心跳维持可调度性，容器变化、启动和恢复联网时立即上报，服务端不可达时使用有上限的退避并在恢复后补报。服务端连续 15 分钟没有收到终端心跳才将设备与其会话投影为 `offline`。

设备凭据只保存在终端/Native Host 的受限本机存储；插件不得读取、持久化或使用它调用终端专用服务端接口。插件的每次执行仅取得终端签发的短期执行上下文，绑定 `containerId + attemptId + revision + expiry`，到期即失效。

## 最小状态机

### 本机会话（终端唯一写入）

```text
created → login_required → verifying → ready ⇄ busy
                         ↘ needs_login
ready / needs_login → retiring → retired（本机）
```

- `created`：已创建 Profile，尚未启动登录。
- `login_required`：终端已打开正确平台，等待用户登录。
- `verifying`：终端请求插件验证当前页面。
- `ready`：终端确认可执行；可被服务端调度。
- `busy`：当前正在执行任务；任务完成后回到 `ready`。
- `needs_login`：插件确认真实登录页，终端提示重新登录。
- `retiring/retired`：删除 Profile 或容器缺失时的终端回收流程。
- 抖店登录态只回答“是否登录”。所有已登录抖店都具备精选联盟入口；“可搜索品类不同”属于服务端品类权限档案与目标匹配，绝不把品类不匹配写成 `needs_login`。

### 远端会话登记（服务端唯一写入）

远端仅投影终端状态并附加调度信息：`ready`、`needs_login`、`offline`、`needs_upgrade`、`disabled`。服务端不可自行把会话从未登录改为已登录。品类不覆盖是目标配置错误 `category_not_covered`，不是会话状态。

任务状态继续独立于会话状态：`queued → claimed → running → succeeded/failed/login_required`。

每次验证或采集领取必须附带终端签发的 `attemptId + revision`。插件完成回传时原样携带；终端只接受当前租约，延迟 tab、重复消息或旧插件的结果只记录审计，不能覆盖更新的登录结论。

终端向服务端回传验证或任务结果时同样携带 `attemptId + revision`：服务端以原子条件只接受更新 revision，并按 `(remoteSessionId, attemptId)` 幂等处理重试。重复或过期回传只返回既有处理结果/审计，不重复暂停队列、写入事件或覆盖更新状态。

终端注册表持久化当前 attempt：`issued → dispatched → accepted → finalized/expired`。终端必须先写入 `issued` 再打开页面；服务端 claim 绑定相同 `attemptId` 和 TTL。终端重启时读取未完成 attempt，未过期则恢复等待或查询回执，过期则按服务端状态释放或结束，不能直接重新领取。

终端注册表还维护最小持久化 outbox：容器投影、会话 upsert 与 `retire` 都携带 revision。删除 Profile 前先写入 `retire` tombstone；服务端只单调应用更新，收到确认后终端才压缩对应 outbox 项。断网、重启、乱序重放或同 ID 重建都不能复活已删除会话。

登录失效采用白名单证据：插件只有在当前容器确认为平台登录页（登录路由或固定的扫码/账号认证 DOM 证据）时才回传 `login_confirmed`，终端才可迁移到 `needs_login`。搜索为空、品类不覆盖、权限提示、业务路由不可用、DOM 变化、网络失败及证据不足一律只作为目标或任务诊断，不能改变本机会话登录态。

## 用户流程

1. 在终端的“抖店”平台卡片点击“添加会话”。
2. 输入可读名称，例如“水泵抖店”；终端创建独立容器。
3. 点击“启动登录”；终端打开精选联盟或电商罗盘。
4. 用户完成登录；插件自动回传带租约的页面结论，终端将会话显示为“可采集”。
5. 工作台创建同行目标时选择行业/品类；服务端按“品类权限档案”筛选可用会话，不匹配时提示换会话或调整档案，不提示重新登录。
6. 服务端派发任务；终端打开同一容器；插件采集并回传结果。

工作台不再有“绑定当前会话”，插件不再有“设为抖店采集会话”。

## 契约收敛

### 终端本地接口

```text
POST   /local/sessions                 创建本机会话
GET    /local/sessions                 读取终端管理的会话列表
POST   /local/sessions/:id/open-login  打开登录页
POST   /local/sessions/:id/open         打开当前会话
POST   /local/sessions/:id/verify       请求插件验证
DELETE /local/sessions/:id              退役本地容器并发起远端退役
```

本地接口只由终端 UI 与 Native Host 使用，不暴露为工作台业务 API。

### 服务端接口

终端先幂等发布容器投影（`deviceId`、`containerId`、`isolated` 模式、代理 capabilities 与心跳），再通过设备凭据执行会话 upsert。服务端只缓存该投影以做设备授权、隔离和占用校验，不能创建或删除本机 Profile。服务端以全局 `containerId` 的数据库唯一约束执行原子 upsert，首次写入锁定 `ownerDeviceId`，并返回 `remoteSessionId`；终端保存该映射。插件领取任务时只传 `containerId`、协议版本与 capabilities，由终端解析成 `remoteSessionId`。终端专用接口与 Web 业务接口严格分离：前者只允许设备凭据进行登记、状态投影和退役，后者只能维护品类权限档案与同行目标；删除通用 `updateSession`、按访问账号重绑容器和 Web 修改容器/登录状态的路径。

服务端保留“品类权限档案”（现有抖店访问账号的业务能力），但改名并移除身份指纹/Cookie 语义。每个远端会话关联一个档案；同行目标选择品类后只能选择覆盖该品类的会话。

## 实施波次

### Wave A：会话终端底座

- 将本机会话目录、标签、平台、状态、远端 ID 与当前 `attemptId/revision` 收敛进终端单一存储。
- 新建 `terminal-session-registry`：唯一负责本机会话的 CRUD、状态迁移、持久化、旧数据迁移和容器存在性校验；它不领取任务、不调用插件。
- 新建 `collection-execution-coordinator`：唯一负责任务领取、验证/采集租约与 `attemptId/revision` 栅栏；它只能经由注册表读取会话，不能自行写本机登录状态。
- 协调器将 attempt 生命周期持久化并在启动时恢复；覆盖 claim 已成功、页面未打开、插件回传、服务端回执丢失等崩溃点，不以“重启即重领”恢复。
- 本次明确一台终端的执行并发度为 `1`：协调器按会话公平轮转验证与采集，验证不抢占进行中的采集。多容器并行是后续独立容量议题，不在本次迁移中隐式开启。
- 将 `collector-runtime` 收窄为 HTTP/Native Host/插件消息的组装层：注入 registry 与 coordinator，不再维护平行 `v2` 会话文件或业务状态机。
- 为终端提供平台卡片会话管理 UI；浏览器会话代理退为桥接组件。
- 发布容器投影后再登记会话；以全局 UUID `containerId` 建立唯一约束和原子 upsert，首次登记锁定 `ownerDeviceId`。

### Wave B：插件去绑定化

- 删除 `competitorCollectionSessionV2` 的持久化绑定。
- 删除“设为抖店采集会话”按钮。
- 插件根据当前 `containerId` 向终端请求执行上下文；只回传带 `attemptId/revision` 的验证/采集结果。
- 移除插件 `chrome.storage.local` 中的设备凭据与服务端终端接口调用；改为 Native Host 向插件签发短期执行上下文。
- 将插件验证结果收敛为 `ready`、`login_confirmed` 与 `failed`：只有 `login_confirmed` 附带页面证据才能降级本机会话；删除把 `access_restricted` 等泛化异常写为 `needs_login` 的路径。
- 提取无 Chrome 依赖的 `collector-session-verification` 纯模块：输入页面 URL、标题和 DOM 证据，输出验证结论与证据；由 Node 单测覆盖，`background.js` 只收集证据并执行导航/回传。
- 新增 `terminalSessionRegistry` capability；插件在创建、打开、验证和领取任务前检查，旧终端明确显示“需升级”而不回退至插件绑定。
- 删除插件直连服务端的浏览器会话心跳；终端按设备合并每 5 分钟心跳与容器投影，避免插件/终端双写在线状态；平台登录态自动验证由 5 天调整为 7 天，且不抢占采集。
- 新增仓库内兼容性清单，作为终端包、Native Host、插件包与服务端要求协议版本/capabilities 的唯一发布来源；构建校验三端嵌入值一致，运行时按 capability 提前阻断不兼容组合，不设计旧绑定降级路径。
- 固定发布顺序：服务端先发布兼容性识别与只读迁移，再发布终端和 Native Host 暴露 `terminalSessionRegistry` capability，最后发布插件；插件遇旧终端显示“需升级”且不走旧绑定。回滚按反向顺序，服务端迁移保持 additive，旧会话仅只读可见、不可新建任务。

### Wave C：服务端与 Web 迁移

- 将服务端登记改为终端发起的全局 `containerId` upsert，并锁定其 `ownerDeviceId`。
- 移除服务端按访问账号寻找旧会话并重绑容器的逻辑，以及通用会话更新接口；容器、登录状态和退役只能由终端设备凭据上报。
- 将“抖店访问账号”改为“品类权限档案”，保留其品类覆盖配置，移除其登录身份含义；远端会话关联一个档案。
- Web 仅显示服务端会话投影，并按目标品类筛选 `remoteSessionId`。
- 把“请在插件中绑定”文案改为“在采集终端创建并登录会话”。

### Wave D：兼容清理与验收

- 一次性迁移旧插件绑定和旧终端 v2 文件：迁移函数先校验并备份旧文件，再原子写入注册表与迁移标记；成功后允许只读恢复，不继续双写。旧文件损坏或无法归属到容器时停在“需修复”，不得自动重新绑定或删除用户数据。
- 删除访问账号作为会话身份、会话重绑键与身份指纹的遗留写路径；保留并迁移品类权限档案。
- 本机 Profile 删除后，远端会话使用既有 `unbound` 逻辑退役并保留目标、任务与审计；不新增服务端 `retired` 枚举。
- 注册表 outbox 在删除 Profile 前持久化 `retire` tombstone，并在服务端确认后压缩；验收断网删除、重启、乱序重放与同 ID 重建。
- 终端发现旧全局 `containerId` 但本机设备身份已失效时，显示“需要恢复管理权”；管理员显式批准后服务端仅迁移 `ownerDeviceId`，终端重新验证。全新电脑没有旧 Profile 时必须新建会话并重新登录。空品类权限档案不参与调度，冲突档案必须人工选择。
- 通过多电脑、重装插件、会话删除、登录失效、达人/企业双路由进行真实验收。
- 新增 `test:terminal-session-ownership` 聚焦门禁：覆盖终端注册表 CRUD/迁移/损坏修复、`attemptId + revision` 栅栏与重试幂等、全局 UUID `containerId` 原子 upsert 与所有权锁定、终端/Web 权限边界、真实登录页证据与兼容性清单一致性。每个 Wave 运行该门禁；发布前再运行完整 `npm test` 与双电脑真实链路验收。
- 自动测试只使用假 Native Host、假插件回传和固定页面证据夹具；不保存真实 Cookie、账号或验证码。真实电脑按短验收清单覆盖新建/登录、刷新或重装插件、双电脑、登录失效、容器删除与达人/企业双路由。

## 验收标准

- 创建/登录/删除会话只在终端完成，工作台和插件没有等价入口。
- 单个容器只存在一个终端本机会话和一个服务端远端登记。
- 终端每 5 分钟心跳且服务端连续 15 分钟未收到才显示离线；启动、恢复联网或容器变化立即补报，不发生周期性误离线。
- 插件清空本地存储、重新加载或升级后，不影响会话归属与登录态。
- 终端离线时，工作台显示“电脑离线”，而不是“需要重新绑定”。
- 真实登录页才产生 `needs_login`；权限/路由/DOM 失败不伪装成登录失效。
- 同一容器并发登记只能得到同一 `remoteSessionId`；旧验证回传不能完成或降级新的验证租约。
- 终端、Native Host 与插件 capability 不兼容时，用户在开始配置前就看到“需升级”，不会产生失败任务。

## GSTACK REVIEW REPORT

**结论：** 方案通过工程评审，可进入实施；本次只冻结设计与验收门禁，尚未开始代码实施或生产发布。

### 已锁定的边界

- `terminal-session-registry` 是本机会话、Profile 生命周期、迁移、attempt 和 outbox 的唯一写入者。
- `collection-execution-coordinator` 是领取、串行执行、租约与重试的唯一协调者；一台终端并发度固定为 `1`。
- Native Host 是终端与插件的本机桥接；插件没有会话 CRUD、业务绑定或长期设备凭据。
- 服务端只保存远端投影、品类权限档案、目标、任务、结果和审计；Web 只编辑业务配置。
- 全局 UUID `containerId` 是容器稳定身份，首次登记锁定 `ownerDeviceId`；品类权限档案不是登录身份。

### 实施任务

1. 新建兼容性清单和 `terminal-session-registry`，实现全局 UUID 校验、原子本机持久化、旧 v2 一次迁移、备份与“需修复”状态。
2. 新建 `collection-execution-coordinator`，持久化 `issued → dispatched → accepted → finalized/expired` attempt；实现单终端串行、公平轮转、TTL 与重启恢复。
3. 在 registry 中实现 revision 化 outbox：projection、upsert 和 `retire` tombstone；删除 Profile 前落盘，收到服务端确认才压缩。
4. 收窄 `collector-runtime` 为本地接口与桥接组装层，移除平行 v2 会话存储和隐式并发控制。
5. 更新 Native Host：设备凭据仅在终端/Host 的受限本机存储；为插件签发有时限的执行上下文。
6. 更新插件：移除 `chrome.storage.local` 中的会话绑定与设备凭据、服务端心跳和直连终端接口；提取 `collector-session-verification` 纯模块，只有登录页白名单证据才能产生 `login_confirmed`。
7. 更新服务端与迁移：全局 `containerId` 原子 upsert/所有权锁定、终端专用接口、revision/attempt 幂等回执、15 分钟离线 TTL、品类权限档案迁移和显式设备恢复批准。
8. 更新 Web：删除“当前页绑定/插件绑定”入口，只显示远端投影、品类匹配、恢复管理权和可执行状态。
9. 添加聚焦测试、完整回归和双电脑人工验收；按“服务端 → 终端/Native Host → 插件”顺序发布，回滚反向执行。

### 测试门禁

- `test:terminal-session-ownership`：注册表、迁移、损坏修复、容器所有权、attempt 崩溃点、outbox 乱序重放、终端/Web 权限、登录页证据和兼容性清单。
- 完整 `npm test`：发布前回归。
- 双电脑实测：新建/登录、插件刷新与重装、7 天验证模拟、15 分钟离线阈值、断网删除、重启恢复、设备身份恢复、达人/企业双路由。

### 不在本次范围

- 多容器并行采集、完整事件溯源、长期双协议自动降级。
- 跨电脑复制 Cookie、自动迁移登录态或让 Web/插件直接重绑容器。

### 独立复核纳入项

独立反驳式复核发现的 P0 是“5 分钟心跳与既有 2 分钟离线 TTL 冲突”；已改为 15 分钟离线阈值并加入门禁。其余 P1/P2（容器命名空间、凭据边界、attempt 崩溃恢复、删除 outbox、滚动发布与换机恢复）已逐项写入上述任务和验收。

END OF REVIEW REPORT
