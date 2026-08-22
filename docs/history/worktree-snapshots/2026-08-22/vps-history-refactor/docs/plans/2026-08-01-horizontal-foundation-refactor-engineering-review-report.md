# 横向底座收敛：工程评审报告

> 评审日期：2026-08-01
>
> 结论：**可进入横向底座实施准备，尚不可直接实施业务模块或部署。**

## 评审范围

- 浏览器 Profile、Native Host/终端、浏览器插件、服务端任务、Web 工作台的职责与依赖方向。
- 控制面鉴权、会话/运行状态机、跨端任务协议、CQS/outbox、读模型、稳定身份、版本/发布与平台验收。
- 现有 Node 测试基线、真实 PostgreSQL 集成测试缺口、真实平台 DOM 烟测门禁。

## 已确认设计

| 方面 | 结论 |
| --- | --- |
| 职责边界 | 单一安装包内逻辑拆为 ProfileAgent、CollectionTerminal 和页面适配插件；Web 不持有业务真相。 |
| Profile 模型 | `giant` 与 `doudian` 两个隔离 scope；百应/千川共享前者，精选联盟/电商罗盘共享后者。 |
| 状态安全 | Profile 用 `collectionSessionId + expectedContainerId + installationId`，run 用额外 `claimEpoch`。 |
| 任务协议 | TaskKernel 是领域 adapter 共用协议，不建万能任务表。 |
| 可靠性 | PostgreSQL outbox + `operationId`，终端最小 durable journal，命令另用 `idempotencyKey`。 |
| 读模型 | 领域 `OperationsProjection`，revision/watermark 收敛，事件只负责加速刷新。 |
| 迁移 | Expand → Validate → Contract，字段级映射、对账、带截止条件的兼容层。 |
| 平台验收 | 只测受影响平台，但测试 Profile、目标、读写边界和证据必须受控、可复核。 |

## 主要风险及处置

1. 迟到领取者覆盖新领取者：以 `claimEpoch` CAS 阻断。
2. outbox 处理后崩溃造成重复副作用：以 `operationId`、唯一回执和真实 PostgreSQL 测试阻断。
3. 页面已采完但终端崩溃造成结果丢失：以最小 durable journal 与幂等重报阻断。
4. 旧终端升级时卡住在途 run：冻结 required capability，采用 drain deadline 后回收重派。
5. GET 派生数据、投影滞后和丢 refresh：改为命令 outbox、idempotency key、watermark 补读与 `projectionPending`。

## 测试结论

- 现有 `node --test test/*.test.js` 覆盖了浏览器会话与同行采集的大量服务/页面路径，但不足以证明真实 PostgreSQL 锁、租约竞争和崩溃窗口。
- 后续 Wave 的发布门禁必须新增 PostgreSQL 并发套件与受影响平台的受控烟测，详见测试计划。
- 当前未因本评审修改业务代码、运行测试或部署。

## 准入条件

1. 先按 [实施计划](./2026-08-01-horizontal-foundation-refactor-engineering-reviewed.md) 完成 Wave A-D 的底座工作。
2. 每个 Wave 通过对应自动化、文档/契约与迁移对账条件。
3. 底座全部完成后，才依既定模块顺序逐个实施、真实验收和发布。

