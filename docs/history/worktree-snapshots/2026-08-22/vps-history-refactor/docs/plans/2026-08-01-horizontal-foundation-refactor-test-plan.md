# 横向底座收敛：测试与发布验收计划

> 关联计划：[横向底座收敛：工程评审后的实施计划](./2026-08-01-horizontal-foundation-refactor-engineering-reviewed.md)

## 测试金字塔

```text
真实平台烟测（仅受影响平台）
  百应 / 千川 / 精选联盟 / 电商罗盘
              ↑
Node 集成与契约测试
  Web API ↔ Server ↔ Terminal bridge ↔ PluginPort
              ↑
单元测试
  状态转换 / fencing / 授权 / 映射 / 错误序列化
```

## 自动化矩阵

| 能力 | 单元 | 集成/契约 | 验收断言 |
| --- | --- | --- | --- |
| Control plane | token guard、过期/缺失 token | Web 命令到 route/service | 未授权不改变 Profile 绑定 |
| Profile lifecycle | 三重 fencing、安装实例撤销、迟到退休、幂等 | 绑定/退休/恢复完整链路 | 仅 `SESSION_CONTAINER_RETIRED` 可恢复 |
| Run snapshot | scope/route/targetSnapshot/hash/revision 校验 | claim → execute → report | tab 路由或后续目标编辑不能改变任务语义 |
| TaskKernel | claim/progress/complete/fail 状态矩阵、lease、claimEpoch CAS | 两终端竞争领取、过期抢占、旧回传 | 旧领取代次永不覆盖新代次 |
| Terminal journal | journal 写入顺序、发送状态、清理 | 页面成功后崩溃、启动重报 | `operationId` 幂等回报，不丢结果 |
| Outbox | operationId、backoff、attempt、dead-letter | effect 成功/ack 前崩溃、重放 | 不重复副作用、不无限重试 |
| CQS/derived sync | GET 无写入、idempotencyKey、业务唯一键 | command → outbox → worker → projection | 重放命令或 GET 不产生重复派生 |
| OperationsProjection | 序列化、revision、sourceRevision、错误字段 | notifier 乱序/重复/丢失 → cursor/watermark 补读 | Web 仅刷新读模型，最终收敛 |
| 身份/语义 | legacy normalizer、stable ID mapper | 旧历史 run 读取 | 旧同行语义不进入新派发 |
| 版本门禁 | manifest 一致性、capability 比较 | 终端/插件上报 | 不兼容投影为 `NEEDS_UPGRADE` |

## 真实平台烟测

每个改动只验收受影响的平台，并在验收记录中保存：`runId`、`profileScope`、`pageRoute`、目标标识、结果、截图/结构化 evidenceRef 和执行版本。

| 改动影响 | 必须烟测 |
| --- | --- |
| 巨量百应 adapter | 百应直播数据 |
| 巨量千川 adapter 或素材任务 | 千川页面/素材或数据链路 |
| 抖店 Profile 或精选联盟 adapter | 精选联盟同行采集 |
| 电商罗盘 adapter | 企业同行采集 |

`ecommerce_compass` 在真实 DOM 冒烟通过并由人工接受前，不允许自动派发。

## 发布门禁

1. `npm test` 通过，新增契约测试不允许降低覆盖的关键状态转换。
2. 真实 PostgreSQL 集成套件通过：并发 claim、lease/claimEpoch 抢占、`FOR UPDATE SKIP LOCKED`、`operationId` 崩溃重放、dead-letter 恢复、CQS 命令重试。
3. dashboard build 和 extension/terminal package manifest 校验通过；在途 run 版本 drain 规则通过。
4. 受影响平台烟测通过；失败只能以明确 `errorCode`、`evidenceRef` 和 `nextAction` 进入工作台。
5. 新旧投影在灰度窗口对账；无未解释差异才可 Contract 清理。
6. 每个临时兼容层达到删除条件后必须在承诺 Wave 删除。
