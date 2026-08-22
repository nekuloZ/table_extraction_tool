# 同行采集目标架构 — As-Built 对账

更新日期：2026-07-29  
状态：基线已确认；phase 4/5 待工程评审与计划  
依据：[目标架构设计](../designs/competitor-collection-target-architecture.md)

## 目的

本文件将 2026-07-25 的目标架构与当前分支实际代码、实施计划和提交逐项对账。它不是新的功能方案；它用于避免 phase 4 模块拆分时重复建设、误删已实现能力或遗漏已上线迁移。

## 实施基线

| 阶段 | 状态 | 代码提交 | 计划文档 | 结论 |
|---|---|---|---|---|
| Phase 1：领域与安全 | 已实施 | `6575cdb` | `2026-07-25-competitor-collection-phase1-domain-security.md` | 代码完成；真实浏览器身份绑定和生产配置仍需发布验证。 |
| Phase 2：执行与容量 | 已实施 | `1a9daa8` | `2026-07-25-competitor-collection-phase2-execution-capacity.md` | 代码完成；计划中的全量测试/部署核对仍需确认。 |
| Phase 3.1：聚合读模型 | 已实施 | `d87b031` | 无 | 需补本文档作为 as-built 记录。 |
| Phase 3.2：三个工作面 | 已实施 | `018c44b` | 无 | 需在后续设计评审中检查交互与视觉门禁。 |
| Phase 4：模块拆分与测试 | 未开始 | — | 无 | 本次完整工程评审的主要范围。 |
| Phase 5：迁移完成与 v1 清退 | 未开始 | — | 无 | 与 phase 4 的兼容、灰度、回滚共同锁定。 |

## 目标架构逐项映射

| 目标架构决策 | 实际状态 | 证据 | 后续动作 |
|---|---|---|---|
| v1 `source` 不再参与同行任务执行 | 部分实现 | Runtime 已通过 `COMPETITOR_V1_EXECUTION` 默认关闭领取/注册；旧 source 数据结构、HTTP 路由、领取函数、插件 tab 监听仍存在。 | Phase 5 删除执行入口和配置读写，仅保留受控历史读取/清理。 |
| `no_data` 是完成结果 | 已实现 | `RUN_OUTCOMES`、`snapshotState`、`normalizeRunCompletion()`；Buyin 空搜索回传 `no_data`。 | Phase 4 为所有 adapter 建统一 Outcome 契约与真实页面回归。 |
| 会话绑定校验真实平台身份 | 已实现，待真实验证 | content script 读取抖店身份，插件以每安装 salt 哈希；旧伪指纹迁移清理。 | 发布后在真实独立会话复绑并记录冒烟结果。 |
| Web 最小写权限 | 已实现，待生产配置 | `INTERNAL_WRITE_TOKEN` 与 `X-Internal-Token` 守卫；设备端点使用设备凭据豁免。 | 生产配置 token、验证维护端点不可匿名调用。 |
| 会话状态机统一 | 已实现 | `assertSessionTransition()` 进入 register/validation/retire。 | Phase 4 将 runtime/插件的本地状态也收敛到相同转换语义。 |
| 事件时间线与投影状态 | 已实现 | `competitor_collection_run_events`、`emitRunEvent()`、projection status/error、cursor API。 | Phase 4 增加跨端系统测试与事件保留策略。 |
| 会话 SLA 队列 | 已实现 | `queue_entered_at`、`execution_sla_at`、基于近 7 天耗时的重算；12:15 不再硬截止。 | Phase 4 校准冷启动默认耗时与队列压力测试。 |
| 单一 dashboard 读模型 | 已实现 | `createCompetitorCollectionReadModel`、`GET /collection/dashboard`、revision。 | Phase 3 as-built 已记录；后续 design review 验证所有 UI 状态。 |
| 三个工作面 | 已实现 | `TodayDispatchBoard`、既有目标配置面、`RunEvidencePanel`；页面自适应轮询。 | 补 phase 3 plan，并做 plan-design-review。 |
| 清晰模块边界 | 未实现 | Runtime 仍约 1600 行，插件 background 仍同时承载绑定、v1/v2 分派及 adapter 流程。 | Phase 4 拆分 command/read-model/projection、runtime dispatcher、插件 adapter。 |
| 三件套 capability 灰度发布 | 部分实现 | 现有协议和插件版本上报、`needs_upgrade` 诊断。 | Phase 5 定义发布清单、capability 矩阵、按会话启用与回滚 gate。 |

## 重要代码现状

```text
已收敛的服务端核心
  domain：Outcome / run transition / session transition / SLA
  service：command、事件、投影状态
  repository：run、队列、事件、dashboard revision
  read model：单一 dashboard 聚合

仍待收敛的边缘执行面
  collector-runtime：v1 source 与 v2 session 的代码仍同文件共存
  plugin background：绑定、验证、v2 分派、v1 tab handler、Buyin/Compass adapter 共存
```

当前默认 gate 已避免 v1 执行；但“默认关闭”不是“已清退”。phase 5 必须在确认无存量依赖、完成迁移观察期和回滚演练后，删除 v1 的任务领取、tab 分派、本地 source 配置写入与相关测试分支。

## 当前未完成项

1. **Phase 1 发布验证**：真实抖店会话身份读取/重绑，`INTERNAL_WRITE_TOKEN` 生产配置与维护端点保护。
2. **Phase 2 发布验证**：全量测试、迁移演练/生产核对、SLA 实际耗时与事件数据检查。
3. **Phase 3 计划缺口**：将已实施的 read model、三个工作面、轮询与证据时间线补成正式计划和验收记录。
4. **Phase 4**：模块拆分、adapter Outcome 契约、跨端系统测试、真实页面冒烟。
5. **Phase 5**：capability 灰度、v1 删除、历史审计/保留、回滚与发布清单。

## 后续顺序

```text
本 as-built 对账
  → 对目标架构做完整 plan-eng-review（锁定 phase 4/5）
  → 补 phase 3 as-built/验收计划
  → 编写 phase 4、phase 5 实施计划
  → plan-design-review（今日调度台 / 目标配置 / 运行证据）
  → 再开始模块拆分或迁移删除
```

## 不在本次对账范围

- 不重新审计 2026-07-24 的会话退役/重绑/事件栅栏工程评审。
- 不修改当前已有的本地未提交插件、打包脚本和测试改动。
- 不执行部署、迁移或真实浏览器操作。
