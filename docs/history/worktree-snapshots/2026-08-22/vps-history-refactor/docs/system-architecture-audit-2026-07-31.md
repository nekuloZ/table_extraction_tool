# 系统级架构审查报告

日期：2026-07-31  
状态：审查完成；未部署；待确认整改顺序

## 结论

系统已有可复用的分层基础，但还不是可以安全“像积木一样拆装”的状态。主要障碍不是文件数量，而是四类边界没有收口：

1. 控制面写操作缺少统一的操作者授权边界。
2. 浏览器 Profile、业务连接、插件页面与任务执行仍有多处状态源。
3. 部分 `GET` 请求会派生数据或创建任务，读写边界不清。
4. 排班、数据单、素材、执行器、评论、计划等运营链路在页面层各自完整，但没有形成一个可观察的闭环。

因此，本次不建议上线当前两类 Profile 候选改动，也不建议继续按页面逐个修补。先按本报告完成共享底座的 P0 整改设计，再按模块逐项实施和验收。

## 审查范围与原则

- 范围：服务端组合根、Web 工作台、浏览器扩展、本机 Native Host / 采集终端、六个业务模块及其跨模块接口。
- 不包含：重算全部指标口径、替换单体部署、引入消息队列、建设多租户账号体系。
- 原则：保持单体与本机执行模式；每个领域只保留一个业务真相；模块之间只通过明确命令、查询或事件协作。

## 目标模块边界

```mermaid
flowchart TB
  UI[Web 工作台\n只读模型 + 用户命令]
  Core[业务核心\n排班 / 数据单 / 素材 / 同行]
  Jobs[任务域\n创建、领取、租约、结果、事件]
  Edge[本机边缘\nProfile Agent + Collection Terminal]
  Plugin[浏览器插件\n页面 Adapter + UI]
  External[外部平台 / OCR / R2 / 飞书]

  UI --> Core
  UI --> Jobs
  Core --> Jobs
  Jobs --> Edge
  Edge --> Plugin
  Plugin --> External
  Core --> External
```

### 必须遵守的责任划分

| 层级 | 唯一职责 | 不应承担 |
| --- | --- | --- |
| 排班 | 场次、账号、主播、直播间与时间边界的唯一事实 | 经营指标、浏览器状态、采集页面逻辑 |
| 数据单 | 对应场次的原始证据、规则计算、人工确认与结果事实 | 排班创建、浏览器登录、页面路由 |
| 任务域 | 创建、领取、租约、完成事实、失败与事件 | DOM 解析、Web 组件状态 |
| Browser Profile Agent | 本机 Profile 创建、打开、配对、删除 | 业务连接、任务状态、页面采集规则 |
| Collection Terminal | 本机领取、执行、回传与本地重报 | 登录态配置、页面业务解释 |
| 插件 Adapter | 指定页面的检测、导航、DOM 读取和最小结果 | 业务任务调度、跨模块全局状态 |
| Web | 查询投影、用户命令、恢复指引 | 推断采集结果、维护本机状态 |

### 浏览器登录态模型

Profile、账号连接和页面能力必须分层：

| Profile | 内部业务对象 | 可用页面能力 |
| --- | --- | --- |
| 巨量 Profile | 巨量百应账号连接、巨量千川账号连接 | 百应直播数据、千川数据 / 素材 |
| 抖店 Profile | 一个抖店登录态 | 精选联盟达人同行采集、电商罗盘企业同行采集 |

页面权限失败只影响对应 `pageRoute`；只有基础抖店登录失效才影响整个抖店 Profile。任何任务必须按服务端给定的 `profileScope + pageRoute` 执行，不能根据当前 tab 推断。

## 五个关键模块的控制面边界核验

这一节区分“必要的本机缓存”与“重复的业务状态”。本机 Profile 路径、当前 tab、未上报结果可以本地存在；它们不是业务真相。只要被 Web 用来显示“已绑定 / 可执行 / 已完成”，或可反向覆盖服务端事实，就属于状态重复。

| 模块 | 应负责的职责 | 输入 | 输出 | 唯一可拥有的状态 | 允许依赖 | 当前核验结果 |
| --- | --- | --- | --- | --- | --- | --- |
| Web 工作台 | 展示服务端投影；提交用户意图 | Dashboard/read API、用户操作 | 创建/停止目标、触发手动 run、打开恢复指引 | 抽屉、筛选、刷新等纯 UI 状态 | 服务端 HTTP API | **部分通过**：同行管理页主要读取服务端会话投影；但浏览器会话管理写操作未受服务端操作者授权，UI 实际成为高权限控制面。 |
| 服务端任务域 | `CollectionSession`、`CollectionRun`、租约、事件和恢复状态的唯一业务真相 | Web 命令、终端带设备凭据的命令、调度器 | read model、可领取 run、稳定错误码 | 会话/运行状态、claim token、事件、业务连接归属 | repository、授权设备校验、纯领域规则 | **部分通过**：run 与会话已落库并有状态转换；但页面路由/结果归属校验不完整，且浏览器会话管理接口没有统一 operator guard。 |
| Collection Terminal | 本机领取、串行执行、持久化待重报结果 | Native Host / 本机 RPC、服务端分配的 run | 已签名的 progress/result/failure 报告 | 当前执行锁、待重报 outbox、终端健康 | 服务端任务 API；本机 Profile Agent 的“打开指定 Profile / URL”能力 | **不通过**：runtime 仍直接引入 launcher；Native Host 也直接暴露终端 RPC，Profile 生命周期与任务执行没有清晰隔离。 |
| Browser Profile Agent | 本机 Profile 的创建、打开、配对、删除；本机 retire outbox | Native Messaging 的 Profile 命令 | `containerId`、本机状态、一次性配对结果 | Profile 路径、pairing attempt、pending retire | OS/Chrome；向 Terminal 投递 retire/reconcile 事件 | **不通过**：同一个 Native Host action 面同时代理容器、配对、数据连接、任务领取、结果回传和同行会话验证。 |
| 插件 | 指定 tab 的页面检测、导航、DOM Adapter、用户提示 | 浏览器 tab、Terminal 分派的 run | `PageResult` / 页面健康信号；不包含 Cookie | tab-local UI、短暂 adapter 执行上下文 | Native Messaging facade；content script | **不通过**：`background.js` 同时承担绑定编排、Profile context、同行任务领取、直播数据、素材、评论与消息分派；并持久化会被当作业务绑定状态的 context / wizard state。 |

### 当前状态归属判定

| 状态 | 正确所有者 | 当前副本 | 判定 |
| --- | --- | --- | --- |
| Profile 本地路径、Chrome 进程、删除结果 | Browser Profile Agent | launcher 配置、Native Host | 合理；不得上传服务端或由 Web 推断登录态。 |
| 当前打开的 tab / 页面 URL | 插件 | tab URL、插件内存 | 合理；只能作为 Adapter 的现场证据，不能决定任务类型。 |
| 配对尝试码、过期时间 | Browser Profile Agent | launcher `pairings` | 合理的短生命周期状态；必须有 purpose、幂等消费与过期清理。 |
| 浏览器数据连接 / 容器归属 | 服务端 | server connection、launcher binding intent、插件 current context | **重复且混淆**：服务端应为唯一已提交事实；本机 intent 仅能表示未完成尝试，插件 context 不能显示为已绑定。 |
| 同行会话健康、页面能力、运行租约、完成结果 | 服务端任务域 | server session/run、Terminal active task、插件 validation / tab queue | 必须分层：服务端是业务真相；Terminal 仅保留可重放执行状态；插件仅报告页面事实。当前“当前页决定 route”仍越权。 |
| Web 页面上的恢复状态 | Web | React state | 合理，只能由服务端投影推导，不能自行把会话改为 ready / needs_login。 |

### 依赖方向判定

正确方向应当是：

```text
Web → 服务端命令 / 查询
服务端任务域 → Terminal（领取结果）
Terminal → Profile Agent（打开指定 Profile 与 URL）
Terminal → 插件（执行指定 pageRoute Adapter）
插件 → 外部页面
插件 / Terminal → 服务端（进度与结果事件）
```

当前存在三条反向或横向越权：

1. 插件通过 Native Host 间接领取和完成任务，同时也掌握 Profile / 连接绑定编排；它既是 Adapter 又是调度入口。
2. Native Host 同时调用 launcher 与 collector runtime；它既是本机 Profile 管理器又是任务终端 gateway。
3. 任务执行用当前 tab 的 `pageRoute` 补写 task source，而不是先由服务端 run 决定 route，再要求 Terminal 打开该 route；页面现场反向定义业务任务。

### 收敛后的最小接口

为保持 KISS，不需要增加服务或消息队列，只收敛为四组接口：

| 调用方 → 被调用方 | 仅保留的接口 |
| --- | --- |
| Web → 服务端 | `Command`（配置、手动执行、恢复申请）与 `Query`（dashboard、证据、状态） |
| Terminal → Profile Agent | `openProfile(profileScope, url)`、`create/open/deleteProfile`、`consumePairing` |
| Terminal → 插件 | `execute(runId, pageRoute, target)`、`validate(profileScope, pageRoute)` |
| Terminal / 插件 → 服务端 | `claim`、`progress`、`complete`、`fail`、`reportPageCapability`；所有调用均带 installation/device 与 run 围栏 |

插件不再直接管理连接业务状态，不再决定任务 route；Native Host 不再暴露 task action；Web 不再直接操作未授权设备或本机容器。

## 业务模块职责、输入输出与依赖方向核验

| 业务模块 | 输入 | 输出 | 唯一业务状态归属 | 允许依赖方向 | 当前结论 |
| --- | --- | --- | --- | --- | --- |
| 排班 / 主播 | 运营编辑、导入、固定直播间槽位、主播字典 | 场次变更事件 / 可读排班 | `Schedule`、`Room`、`Streamer` | 仅依赖自身 repository、通知；向数据单发布“场次已变更” | **不通过**：批量操作未复用重叠不变量；直接回调两个数据单 `ensureDay`，没有可恢复的派生结果。 |
| 直播数据单 | 排班场次、截图/OCR、人工修正 | 场次指标事实、确认结果、可供对比的读模型 | 单场 raw/normalized/final metrics、revision、workflow status | 读取排班与快照；发布已确认事实 | **部分通过**：数据口径集中；但 `GET listDay` 含补生成/清理写入，确认没有完整 revision 围栏。 |
| 千川数据单 | 排班场次、千川截图/结构化导入、人工修正 | 千川场次事实、素材任务的上游锚点 | 单场指标、证据、revision、workflow status | 读取排班/快照；向素材任务域发布可采集事实 | **部分通过**：与直播数据单共享生命周期但在读路径做迁移/写入；不应拿直播数据单作隐式兜底。 |
| 千川素材 / Capture Lab / 执行器 | 已确认/可采集的千川数据单、明确创建的采集任务、插件上传批次 | 素材累计/增量记录、任务状态、失败/重试事件 | `CaptureTask`、执行器健康、素材 batch / item | 依赖千川数据单 ID；通过任务域调用终端/插件 | **不通过**：任务列表读取时隐式创建任务；正式工作台没有执行器入口，素材页无法观察派单、领取、失败与重试闭环。 |
| 数据对比 / 主播详情 | 已确认的直播/千川数据单、排班/主播只读维度 | 比较视图、分享结果、解释请求 | 不拥有经营原始事实，只拥有展示筛选和分享任务 | 只读数据单与维度；不得反向修改数据单/采集 | **基本通过**：应继续禁止用千川缺失数据回填直播口径；分享失败不得影响原始事实。 |
| 同行采集 / 同行对比 | 抖店访问账号、同行目标、服务端 run、抖店 Profile 页面能力 | 同行页面最小证据、run outcome、同行分析读模型 | `AccessAccount`、`WatchTarget`、`CollectionSession`、`CollectionRun` | 依赖任务域与抖店 Profile；分析页只读结果 | **不通过**：企业 Adapter 未实现，route 执行与回传归属未完全受服务端 run 约束；候选两类 Profile 修复只覆盖其中一部分。 |
| 评论采集 / 评论分析 | 插件采集的评论批次、人工输入 | 评论批次、分析/回复建议、无匹配记录 | 评论批次与分析结果；回复建议不应改变采集事实 | 插件上传到服务端评论域；分析页查询批次 | **不通过**：评论留在 `chrome.storage.local` 后还需手工导出/粘贴，工作台无法按场次、来源、时间追溯；失败时还可能错误提示“已记录”。 |
| 千川计划 | 外部计划链接、稳定的账号/直播间实体 | 明确的计划登记或可执行计划任务 | 若只是登记，仅为链接记录；若驱动采集，应是 `Plan` 领域事实 | 只能依赖稳定 account/room ID | **未定型**：当前没有消费者，且使用可编辑名称关联。必须先决定它是“计划链接”还是任务域上游。 |

### 业务依赖的最终方向

```text
排班 / 主播 ──场次事件──▶ 直播数据单、千川数据单
千川数据单 ──明确任务命令──▶ 素材 / Capture Lab
直播数据单、千川数据单 ──只读──▶ 数据对比 / 主播详情
抖店 Profile + 同行目标 ──任务──▶ 同行采集 ──只读──▶ 同行对比
插件评论批次 ──上传──▶ 评论分析
```

禁止的方向：数据对比反写数据单；素材页读取时创建任务；浏览器页面决定业务任务类别；计划链接在没有明确消费者时假装驱动采集；评论分析直接依赖插件本地存储。

## 当前架构判断

| 模块 | 边界判断 | 主要问题 |
| --- | --- | --- |
| 浏览器会话 / 终端 / 插件 | 高风险共享底座 | 控制面无统一授权；绑定状态分散；Native Host 与插件后台职责过宽。 |
| 同行采集 | 目标模型已明确，执行链仍未闭合 | 企业罗盘 DOM Adapter 未实现；领取任务尚未强制匹配任务页面路由；回传结果缺少路由归属校验。 |
| 排班 | 应是场次唯一来源 | 批量写入可绕过重叠校验；页面暴露无后端支持的房间增删。 |
| 直播 / 千川数据单 | 生命周期相似但指标领域应独立 | 读接口含写副作用；直播确认缺 optimistic concurrency；前端保留无效 CRUD。 |
| 千川素材 / Capture Lab | 执行器能力存在但运营路径断裂 | 执行器页面未注册入口；读取任务时隐式派单；素材页看不到任务和失败闭环。 |
| 对比 / 评论 / 主播 / 计划 | 页面功能多于领域闭环 | 评论需要手工搬运；计划只是外链登记；身份主要靠可编辑名称关联。 |

## 需要先阻断的 P0

### A-01 控制面缺少操作者授权

`/api/browser-sessions` 的设备授权、撤销、删除和连接删除可直接调用；部分连接写操作也允许缺少设备凭据。它们可改变本机登录容器和数据连接归属，不能继续依赖“工作台页面可见”作为授权。

整改目标：为运营维护命令建立单一管理员授权边界；设备/插件写操作一律要求授权设备凭据与 owner 校验。读取工作台数据不受影响。

### A-02 Profile 删除、退役与重绑不是原子生命周期

旧容器异步退役、已重绑新容器、暂停任务恢复三者没有同一个围栏条件。延迟的旧 retire 事件可能退役新绑定；`unbound` 会话也可能不能复用，导致目标和任务断链。

整改目标：以 `sessionId + expectedContainerId + installationId` 作为退役围栏；重绑优先复用仍被目标引用的 `unbound` 会话；只恢复由容器退役暂停的任务；本机删除后通过持久化 outbox 幂等上报。

### A-03 企业同行采集对用户可见，但执行能力未完成

企业号任务可以创建，但电商罗盘路径当前只识别页面，未完成真实 DOM 读取；同时任务领取仍可用当前 tab 的路由补写来源，企业任务可能在精选联盟页执行。即使采集到结果，服务端完成回传也缺少 `pageRoute` 与目标归属核验。

整改目标：在真实 DOM Adapter 完成前禁用企业创建/手动采集入口并明确提示；实现后，领取、导航、执行、完成回传全部以 run 快照的 `pageRoute` 为准，任何不一致必须拒绝。

### A-04 排班会破坏下游数据单不变量

批量排班没有与单条写入相同的重叠校验；而排班变更后的直播、千川数据单同步又是跨服务的顺序调用。重叠或部分同步会使“一个场次一个数据单”和接播计算失真。

整改目标：批量写入在同一事务中验证所有最终时段；排班提交后记录明确的派生同步结果 / 可重试事件，而不是让用户刷新时补齐。

## P1：共享底座的整改项

1. **读写分离**：数据单列表 `GET` 和素材任务 `GET` 目前会执行 `ensure` 或派单。将派生、迁移、调度改为显式命令或服务端定时任务，读模型只读。
2. **任务可靠回传**：采集成功但远端回传失败时，本机 active task 会长时间卡住。终端需保存待重报结果、释放执行槽并提供可观测错误，不能吞掉二次回传失败。
3. **插件 / Native Host 分层**：拆为 `SessionProfileAgent`（容器生命周期）和 `CollectionTerminal`（领取与回传）两个 facade；插件后台仅负责启动、消息路由和各域 controller 挂载。
4. **统一错误契约**：HTTP 错误响应应保留稳定 `errorCode`，插件和 Web 不得依赖中文错误文案正则判断状态。
5. **连接绑定真相收敛**：服务端持久化 `ConnectionBinding`，本机只保存短生命周期配对意图，插件仅渲染投影；不要三端同步多个业务 status。
6. **运营链路闭环**：素材页可见任务、执行器、失败与重试；评论分析可选择已采集批次；计划明确为“外链登记”或建立实际消费者。

## P2：在 P0/P1 稳定后处理

- 直播与千川数据单复用生命周期 shell、状态转换和路由 factory，但保持各自指标领域独立。
- 计划、素材、执行器、主播与排班统一使用稳定实体 ID；名称仅做展示。
- dashboard 队列改为有界摘要与 cursor 详情，避免全量轮询。
- 明确历史 v1 采集链的观察期与删除门槛，再做物理清退。

## 文档漂移

`docs/architecture.md`、`docs/data-contract.md` 和 `docs/deployment.md` 仍将同行页面路由描述为旧 `buyin/compass`，并将“抖音罗盘”与巨量百应 / 电商罗盘混用。它们必须在 P0 边界确认后统一为：

- `selected_alliance`：精选联盟；
- `ecommerce_compass`：电商罗盘；
- 巨量百应：巨量 Profile 内的直播数据账号连接；
- 巨量千川：巨量 Profile 内的千川账号连接。

未完成文档同步前，禁止将当前候选实现发布为正式协议。

## 建议实施与验收顺序

1. 先完成 A-01、A-02 的设计与服务端契约测试，封住控制面和容器生命周期。
2. 完成 A-03 的产品决策：企业同行暂时下线，或先交付真实 Adapter；两者不可并存为“看似可用”。
3. 完成 A-04 与数据单派生的一致性设计，确认排班是唯一上游事实。
4. 整改 P1 的读写分离、任务重报、facade 与错误协议。
5. 按业务模块实施：浏览器会话 → 直播/千川数据单 → 排班 → 素材/执行器 → 对比/评论/主播/计划。
6. 每个模块仅在“结构契约测试 + 跨端集成测试 + 真实平台验收”全部通过后进入发布候选。

## 后续逐模块审查协议

从本报告起，后续不再以“页面已能打开”作为模块完成标准。每个模块固定按以下模板出具审查卡：

1. 唯一职责；
2. 对外暴露的命令、查询与事件契约；
3. 输入、输出和允许依赖；
4. 每个状态的唯一所有者；
5. 跨层直连、状态双写、名称 / 身份混用；
6. 保留、拆分、删除项；
7. 结构独立、跨端契约、真实链路、非回归四项验收条件。

审查顺序固定为：

1. 浏览器会话 / 采集终端 / 插件；
2. 直播 / 千川数据单；
3. 排班；
4. 千川素材；
5. Capture Lab / 执行器；
6. 对比 / 评论 / 主播 / 计划。

规则：除数据错误、越权、任务丢失等 P0 止血外，审查期间不做局部架构改造。完成六张审查卡后，先汇总会话、任务、执行器、状态回传等共性耦合点，实施一次横向底座收敛；然后才逐模块实施和验收。

## 六模块汇总：横向基础改造清单

六张审查卡已完成：

1. `module-audit-01-browser-session-terminal-plugin-2026-07-31.md`
2. `module-audit-02-live-and-qianchuan-sheets-2026-07-31.md`
3. `module-audit-03-schedule-and-streamers-2026-07-31.md`
4. `module-audit-04-qianchuan-materials-2026-07-31.md`
5. `module-audit-05-capture-lab-and-executor-2026-07-31.md`
6. `module-audit-06-analysis-comments-streamers-plans-2026-07-31.md`

| 横向底座 | 影响模块 | 当前共性问题 | 收敛结果 |
| --- | --- | --- | --- |
| 控制面授权与 Profile 生命周期 | 1、同行、素材 | 浏览器容器/设备写操作无统一 operator guard；删容器、退役、重绑不是同一围栏流程 | 一个授权边界；Profile Agent 只管理本机容器；退役 outbox + server idempotency。 |
| TaskKernel | 1、4、5、同行 | 素材 token、Capture executor、同行 run 分别实现 claim、lease、retry、complete/fail | 一个最小任务内核：任务状态、租约、事件、重试、outbox；各业务只提供 Adapter。 |
| 命令 / 查询分离 | 2、3、4、5 | `GET` 会 ensure 数据单、创建素材任务或迁移旧数据；页面刷新改变业务事实 | 所有派生/迁移/派单为显式 command 或定时 job；read model 只读。 |
| 状态机与结果回传 | 1、2、3、4、5 | 前后端各自判断可操作性；本机成功、远端失败后卡住；同步部分失败无状态 | 服务端定义状态转换 / `errorCode`；Terminal 持久化待重报；业务服务返回可观察同步结果。 |
| 稳定身份与范围 | 2、3、4、6 | room/account/host 名称被当作主键；改名、重名、历史别名会断链 | 以 roomId/accountId/streamerId/sheetId/runId 关联；名称仅展示。 |
| 运营 read model | 4、5、6、同行 | 任务、执行器、评论批次、计划消费者缺少正式可达的投影 | 每个业务只读同一 revision 投影，能看到待办、失败、重试和证据。 |

### 横向实施波次

1. **Wave A：安全与围栏**：operator guard、设备 credential 强制、Profile 删除/退役/重绑幂等、稳定 `errorCode`。
2. **Wave B：任务与回传**：最小 `TaskKernel`、Terminal outbox、标准 claim/lease/progress/complete/fail 契约；Capture Lab 保持独立实验域。
3. **Wave C：命令/查询与派生**：排班场次事件、数据单同步结果、移除 `GET` 副作用、素材任务显式创建。
4. **Wave D：稳定身份与运行投影**：补齐 stable ID、任务/执行器/评论批次 read model；计划产品定位决定后接入或降级。

只有 Wave A-D 的契约与回归通过，才进入业务模块逐个实施。这样巨量、抖店、素材、同行不会分别发明 Profile、队列、状态机或重试机制。

## 本轮未做的事

- 未部署、未提交、未删除旧代码。
- 未把未完成的企业罗盘采集伪装为可用。
- 未引入消息队列、微服务或复杂账号体系。
