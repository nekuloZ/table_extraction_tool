# 同行采集目标架构 — 阶段 5 实施计划（v1 清退与迁移完成）

更新日期：2026-07-29  
状态：工程评审已完成；依赖 phase 4 通过后实施  
依据：[目标架构](../designs/competitor-collection-target-architecture.md) §9、§12.5、[阶段 4 计划](2026-07-29-competitor-collection-phase4-modularity-and-verification.md)

## 阶段目标

删除同行采集 v1 `source` 的执行代码与配置写入，保留历史读取、迁移审计和数据库兼容。删除依据是 capability 与真实使用数据，不以“当前看起来没报错”代替迁移证明。

## 清退前置门槛

以下条件必须同时满足，才允许开始删除提交：

- [ ] 每个活跃绑定会话在最近 24 小时内有 capability heartbeat。
- [ ] 每个活跃绑定会话的 Agent、插件和 protocol 均达到发布清单最低版本。
- [ ] 连续 14 天 v1 source 注册、领取、回传调用数为 0。
- [ ] Buyin、Compass、`no_data` 三条真实冒烟在目标发布版本通过。
- [ ] phase 4 全量测试、迁移契约、系统测试、打包契约均通过。
- [ ] `INTERNAL_WRITE_TOKEN` 已在生产配置并通过维护接口拒绝匿名写入验证。

## 实施任务

### A. 先冻结，再删除

- [ ] A1 发布一个兼容版本：显式拒绝所有 v1 source 写操作并记录结构化兼容指标；旧端看到明确“需升级”，不允许静默回退。
- [ ] A2 在发布记录中保存 capability census、v1 调用计数、冒烟结果和回滚版本，作为删除审计证据。
- [ ] A3 若观察期内出现旧端，停止删除，先升级该端并重新开始 14 天观察期。

### B. 删除执行代码

- [ ] B1 runtime 删除 `/v1/sources`、`registerSource`、`claimForSource`、`takeNextTask`、source 配置读写及 `COMPETITOR_V1_EXECUTION` 回滚开关。
- [ ] B2 插件删除 v1 source 启动登记、旧 tab handler、`registerCollectorSource/takeCollectorTask/completeCollectorTask/failCollectorTask` client 方法和旧 message 分支。
- [ ] B3 删除仅服务 v1 执行的测试 fixture、打包项和文案；保留历史 run 的读模型、事件和迁移审计。
- [ ] B4 删除后确认没有任何代码路径在启动、心跳、tab complete 或手动操作时访问 v1 source 配置。

### C. 回滚与数据策略

- [ ] C1 数据库不做破坏性 schema 删除；历史 v1 run 继续可读、可审计。
- [ ] C2 若发现 phase 5 新代码问题，只回滚应用/插件版本，不回滚 schema；恢复到 A1 兼容版本而非重新打开 v1 执行。
- [ ] C3 旧本机 source 配置文件仅提供一次性导出/清理工具，不再被运行时加载。

### D. 验收

- [ ] D1 代码搜索与打包检查：不存在 v1 source HTTP 路由、领取、tab 监听、配置写入和运行开关。
- [ ] D2 自动化：旧 v1 请求明确拒绝；v2 会话完整链路仍通过；历史 v1 记录仍可读取。
- [ ] D3 部署后：所有活跃会话 capability 达标，dashboard 不出现无归因的 `needs_upgrade`，三条平台冒烟复跑通过。

## 回滚边界

```text
phase 5 删除后发现问题
  → 回滚到 A1 兼容发布版本
  → 保持 v2 会话与数据库 schema
  → 修复并重新跑 capability / 14 天观察期

禁止：仅通过设置 COMPETITOR_V1_EXECUTION 恢复旧执行
原因：phase 5 后该开关和执行链路已经删除，避免双模型复活。
```

## 不在本阶段范围

- 不删除历史表、不迁移历史 run 语义、不重写 dashboard。
- 不建设多电脑自动分配；该项在 `TODOS.md` 中待 phase 5 稳定数据后评估。
- 不增加新的平台 adapter；仅保证 Buyin 和 Compass 的 v2 边界稳定。

