# 横向底座收敛：工程评审后的实施计划

> 状态：已完成工程评审，等待独立反证审查；不授权业务模块实施或部署。
>
> 日期：2026-08-01
>
> 适用范围：浏览器 Profile、终端、插件、服务端任务与 Web 工作台之间的共性边界。

## 1. 目标与边界

本计划先收敛横向底座，再按既定顺序逐模块实施与验收。目标不是创建一个新的“统一业务平台”，而是让各业务模块复用少量、明确且可验证的基础契约：Profile 生命周期、任务领取/回传、状态投影、错误协议、稳定身份和版本兼容。

### 本计划必须达成

- Web 只读写服务端命令/查询；不得把业务状态当作客户端真相写回。
- Profile 生命周期的权威在服务端；终端执行 ProfileAgent；插件不得创建、重绑或退休 Profile。
- 任务页面和目标由服务端运行快照指定；终端只打开指定 Profile/页面，插件只执行指定页面适配器。
- 所有可恢复异步副作用由 PostgreSQL outbox 驱动，具有租约、幂等、退避、可观测状态。
- 工作台通过领域 `OperationsProjection` 读取状态，实时事件只触发重新查询。
- 平台身份模型固定为两个 Profile scope：`giant`（巨量百应、巨量千川可共用）与 `doudian`（精选联盟、电商罗盘共用）。

### 明确不做（NOT scope）

- 不引入 Redis、RabbitMQ、Kafka、全局事件总线或通用“万能任务表”。
- 不创建通用账户系统、权限中心或全局业务错误枚举。
- 不在本 Wave 重做数据单/数据对比视觉设计，不重写 Capture Lab 为正式生产执行器。
- 不把历史 `compass` 全局改名；仅在同行采集域将旧 `buyin/compass` 归一为 `selected_alliance/ecommerce_compass`。
- 不长期保留双写或双状态机；每个兼容层都必须有删除条件和结束 Wave。

## 2. 最终依赖方向与权威边界

```text
Web Workbench
  ├─ command/query → Server domain APIs
  └─ refresh event ← Collaboration notifier

Server domain services
  ├─ owns: domain state, run snapshot, profile binding, projections
  ├─ task command → CollectionTerminal
  └─ profile command → ProfileAgent

CollectionTerminal
  ├─ owns: device lease, claim, local delivery/outbox, report retry
  └─ execute(pageRoute, target, profile) → Plugin

ProfileAgent
  └─ owns: create/open/delete/pair isolated browser Profiles

Plugin
  └─ owns: page adapter DOM operation and PageResult facts only
```

Profile 生命周期的权威字段携带三重 fencing：`collectionSessionId + expectedContainerId + installationId`；`deviceCredential` 只用于认证、绝不充当业务身份。每个 run 的领取还携带递增 `claimEpoch`，所有 heartbeat/progress/complete/fail 都以 `(runId, claimEpoch)` CAS 更新。任何迟到、重复或身份不匹配的回传只能成为审计事件，不得覆盖当前绑定或运行状态。

## 3. 共享契约

### 3.1 Control plane

- 使用 `WORKBENCH_OPERATOR_TOKEN` 保护所有浏览器会话控制面写操作（创建、打开、删除、配对、绑定、退休）。Web 以会话范围保存/发送；设备和终端继续使用设备凭据。
- 复用 `src/routes/middleware/internal-write-token.js` 的结构，不为此引入用户账户系统。
- token 只来自部署环境变量，只在 Web `sessionStorage` 保留到浏览器关闭；禁止进入 bundle、日志、错误详情与 evidence。所有控制写路由默认拒绝，未授权请求既不得写库，也不得调用 ProfileAgent；轮换通过部署环境变量完成。

### 3.2 Profile lifecycle

- 不新建泛化 `ProfileLifecycle` 服务；在既有 browser-session/competitor service 中显式维持状态机。
- 退休、重绑、延迟回调一律比较三重 fencing；`SESSION_CONTAINER_RETIRED` 才允许由恢复逻辑重新入队。
- `installationId` 是可登记、可撤销、带最近上报时间的安装实例；`deviceCredential` 是认证材料。重装/换设备提升 binding 或 `claimEpoch`，旧实例只能审计。

### 3.3 TaskKernel（协议，不是万能表）

- 域保留自己的任务表与 repository adapter。
- 共用纯状态转换：`claim`、`progress`、`complete`、`fail`；共用字段：`leaseUntil`、`claimEpoch`、`attempt`、`errorCode`、`outbox`。
- 首批迁移：同行采集和千川素材。Capture Lab 保持实验性，不被强行接入正式链路。

### 3.4 运行快照与页面语义

- Run 创建时冻结 `profileScope`、`pageRoute`、`targetId`、不可变 `targetSnapshot`、`targetRevision`、payload hash 与 `bindingRevision`。
- 服务端在 `progress/complete/fail` 校验该快照与 fencing。
- 新同行采集语义：`selected_alliance`、`ecommerce_compass`；旧值仅用于数据迁移与历史归一。
- `ecommerce_compass` 在真实 DOM 烟测被接受前，不允许自动派发。

### 3.5 CQS、outbox 和投影

- GET 保持纯读；排程/命令事务内写入 `derived_sync` outbox，由进程 worker 执行直播/千川数据表派生工作。
- outbox 使用有限批量、`FOR UPDATE SKIP LOCKED`、租约、指数退避、最大尝试及 dead-letter 状态。
- 每个 outbox item 有稳定 `operationId`；消费者以唯一键在同一事务中落接收回执/结果，重复 `operationId` 返回首次结果。命令则以 `idempotencyKey` 加业务自然键唯一约束防止重复创建 outbox。
- 各领域自己提供 `OperationsProjection`，至少含：`status`、`errorCode`、`updatedAt`、`nextAction`、`retryAt`、`evidenceRef`、`revision`。
- 投影查询固定排序，支持 `cursor/sinceRevision` 并返回 `watermark`；协作事件仅提示 Web 重新查询，不携带或写入客户端业务真相。Web 对丢失提示按 watermark 低频补读。
- 命令响应返回权威 `runId`、`revision` 和 `projectionPending`；投影保存 `sourceRevision`。未追平时 Web 显示处理中，不能依据旧 `nextAction` 再发业务命令。

### 3.6 身份、错误与版本

- 逐步引入 `roomId/accountId/streamerId/sheetId/runId`，名字只作为展示快照；旧名称查找只留临时 compatibility adapter。
- 全 HTTP 错误 envelope：`{ error, errorCode, retryable, details? }`；领域继续拥有自己的错误目录。
- 单一 build manifest 声明 extension、terminal、protocol 与 required capabilities；不满足时投影为 `NEEDS_UPGRADE`，不做自动更新系统。
- run 冻结 `requiredProtocol/requiredCapabilities`。不兼容实例禁止新 claim/dispatch；在途 run 只能在 drain deadline 内按冻结协议回报，超时则释放 claim、递增 `claimEpoch` 并重入队。版本上报绑定 `installationId + reportedAt`。

### 3.7 终端 journal 与恢复协议

- CollectionTerminal 在页面动作完成后，先将最小 durable journal 落盘，再上报服务端；journal 仅含 `runId`、`claimEpoch`、`operationId`、`PageResult/evidenceRef` 与发送状态。
- 服务端按 `operationId` 幂等确认后终端才清理 journal；启动时自动重报未确认项。
- journal 不是业务状态机，不领取/决定任务、不保存领域投影；它只封住“页面成功至服务端确认”之间的本地崩溃窗口。

## 4. 实施 Waves

### Wave A：安全、Profile fencing 与不变量

1. 将 control plane 写操作接入 `WORKBENCH_OPERATOR_TOKEN` 中间件，并补 Web 请求注入与未授权投影。
2. 固化三重 fencing、`installationId` 生命周期及迟到回传幂等规则；只恢复 `SESSION_CONTAINER_RETIRED`。
3. Run 创建与回传端校验 `profileScope/pageRoute/targetSnapshot/bindingRevision/claimEpoch`。
4. 迁移同行采集页面语义，封住 `ecommerce_compass` 自动派发。

完成条件：未授权控制面不能写入或调用 ProfileAgent；旧/错误 container 或旧 claimEpoch 的回传不可改变绑定/运行；当前浏览器 tab 不影响任务类型。

### Wave B：执行链路与插件控制器拆分

1. 先完成 `background.js` 全控制器抽取，零行为变化、全量回归。
2. 再将 installer 内的职责拆成 `ProfileAgent` 与 `CollectionTerminal` 的逻辑边界；保持单一安装包。
3. 建立 TaskKernel adapter、terminal durable journal 与 report retry；首迁同行采集及千川素材。
4. Plugin 收敛为接受 `execute(runId, pageRoute, target)` 并返回 `PageResult` 的页面适配器。

完成条件：插件不自行 claim/猜测 `sourceType`；终端离线或服务端短暂失败后可按 journal/outbox 恢复，且按 `operationId` 不重复完成任务。

### Wave C：命令查询分离、派生任务与操作投影

1. 移除 GET 中的 `ensure*` 副作用，改为命令事务的 `derived_sync` outbox。
2. 实现有界 worker、索引、积压指标、`operationId` 消费回执与 dead-letter 处置。
3. 为同行采集、直播/千川数据表提供领域 `OperationsProjection` 与统一错误 envelope。
4. Collaboration notifier 只发送 refresh hint；Web 统一重新查询投影。

完成条件：同一 GET 重放不再写库；同一 `idempotencyKey` 不重复派生；工作台可解释失败、下一步和证据，并在事件丢失时按 watermark 收敛。

### Wave D：稳定身份、版本门禁与收缩

1. 优先迁移浏览器连接、千川素材、计划/执行器的高风险名称关联为稳定 ID，并输出表级 source→target 映射、域限定、冲突处置与对账基线。
2. 增加 build manifest 校验、安装版本上报和 `NEEDS_UPGRADE` 投影。
3. 新旧投影对账、灰度终端/插件、完成历史运行归一。
4. 达到删除条件后移除旧路由别名、旧写入、临时 compatibility adapter 和 stale 文档术语。

完成条件：没有长期双写；生产中的终端/插件版本不兼容可见且不可误执行；历史迁移在样本和全量计数差异阈值内通过。

## 5. 迁移、失败模式与回滚

采用 Expand → Validate → Contract：先增加字段、契约版本和新投影；随后灰度和新旧投影对账；最后删除临时路径。每项兼容层记录 owner、观察指标、删除条件和最晚清除 Wave。

| 失败模式 | 处理 |
| --- | --- |
| 旧终端/插件调用新协议 | `NEEDS_UPGRADE`，拒绝执行，不修改运行状态 |
| terminal 领取后崩溃 | lease 到期后重新领取；旧 `claimEpoch` 仅审计 |
| 页面完成后终端崩溃 | durable journal 在启动时以 `operationId` 重报，服务端幂等确认 |
| 迟到的退休/完成回传 | fencing 或 `claimEpoch` 不匹配即拒绝状态写入，保留审计证据 |
| 平台路由无权限 | 返回领域 `route_unavailable/access_restricted`，不污染 Profile 登录态 |
| `ecommerce_compass` DOM 变化 | 停止自动派发，投影为需人工处理，保留 last evidence |
| outbox 长时间积压 | 退避、dead-letter、积压指标与明确 `nextAction`；重复消费按 `operationId` 返回原结果 |
| notifier 丢失/乱序 | Web 以 cursor/watermark 补读；事件只加速，不作为唯一真相 |
| 命令已成功但投影尚未更新 | 返回 `projectionPending` 与权威 revision，禁止按旧 nextAction 重复操作 |

回滚仅回滚新命令的流量开关或终端/插件版本，不回滚已验证的数据迁移；业务状态从稳定的领域表与投影重建。每项迁移必须先列 source field、target field、域范围、冲突状态、回填批次、样本/全量对账阈值及 compatibility adapter 的删除条件；禁止跨域泛化归一旧 `compass` 值。

## 6. 文档与契约同步

每个 Wave 同步更新 `docs/architecture.md`、`docs/api-contract.md`、`docs/plugin-contract.md`、`docs/deployment.md` 和扩展 README。新增契约关键词/API 测试，阻止旧 `buyin/compass` 同行语义、插件自选任务类型和多处版本号再次回流。

平台烟测使用固定隔离 Profile、最小权限目标与明确读写边界；验收记录必须含版本、runId、目标、必要 selector/结构化断言、截图时间戳、evidenceRef、签核人和有效期。无法安全烟测的平台默认禁止自动派发。

## 7. 后续模块实施与验收顺序

底座完成且验收后，再按既定顺序逐个实施：

1. 浏览器会话 / 采集终端 / 插件
2. 直播 / 千川数据单
3. 排班
4. 千川素材
5. Capture Lab / 执行器
6. 对比 / 评论 / 主播 / 计划

一个模块必须同时通过：职责独立、跨端契约一致、受影响真实平台链路可跑通、不破坏其他模块，才进入下一个模块。数据单与数据对比的视觉重设计在模块边界稳定后单独立项。

## 8. 实施任务与依赖

| ID | Wave | 任务 | 依赖 |
| --- | --- | --- | --- |
| HF-01 | A | control plane operator token 与授权投影 | 无 |
| HF-02 | A | Profile fencing、run snapshot、页面语义闸门 | HF-01 |
| HF-03 | B | 插件控制器零行为拆分与回归 | HF-02 |
| HF-04 | B | ProfileAgent/CollectionTerminal 边界与 TaskKernel adapter | HF-03 |
| HF-05 | C | CQS、`derived_sync` outbox、worker 与投影 | HF-04 |
| HF-06 | C | 错误 envelope、Web refresh/read projection 适配 | HF-05 |
| HF-07 | D | 稳定 ID、build manifest、版本门禁 | HF-06 |
| HF-08 | D | 灰度对账、收缩、文档和旧兼容路径清除 | HF-07 |

可并行的仅限同一 Wave 内无写入冲突的测试与文档工作；状态机、repository schema 和协议实现按上表串行推进。

## 9. 决策记录

- 1A control plane 使用 `WORKBENCH_OPERATOR_TOKEN`。
- 2A 既有服务内显式 lifecycle + 三重 fencing。
- 3A 单安装包，逻辑分为 ProfileAgent 与 CollectionTerminal。
- 4A 协议化 TaskKernel，不建万能任务表。
- 5A 服务端不可变 run snapshot；罗盘需 DOM gate。
- 6A CQS + PostgreSQL `derived_sync` outbox。
- 7A 渐进稳定 ID。
- 8A 领域 `OperationsProjection`。
- 9A 全局 HTTP envelope、领域错误目录。
- 10A 单 build manifest 与 `NEEDS_UPGRADE`。
- 11D 先 controller 零行为拆分，再单独变更行为。
- 12A 仅同行域采用 `selected_alliance/ecommerce_compass`。
- 13A 文档和契约测试随 Wave 更新。
- 14A 完整自动化跨端门禁 + 真实平台烟测。
- 15A 仅验收受影响平台。
- 16A PostgreSQL 有界队列与 outbox。
- 17A Expand → Validate → Contract。
- 18A 每次领取递增 `claimEpoch`，以 CAS 拒绝旧领取者回传。
- 19A 异步操作以稳定 `operationId` 去重并持久化消费者回执。
- 20A 终端使用最小 durable journal 可靠重报结果。
- 21A 真实 PostgreSQL 并发/恢复套件为发布门禁。
- 22A 环境 token + 会话输入 + 默认拒绝控制写路由。
- 23A run 冻结不可变 `targetSnapshot`。
- 24A 读模型使用 cursor/sinceRevision 与 watermark 收敛。
- 25A 命令 `idempotencyKey` 加业务唯一约束。
- 26A 版本门禁区分新任务拒绝与在途 run drain。
- 27A 按领域字段清单迁移和全量对账。
- 28A 受控、可复核的真实平台烟测规范。
- 29A 显式分离 `installationId` 与 `deviceCredential`。
- 30A 命令 revision 与投影 `sourceRevision` 显式追平。
