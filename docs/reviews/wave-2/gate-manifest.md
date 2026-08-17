# Wave 2 Gate Manifest

更新日期：2026-08-17  
状态：`complete_deployed_1.1.171`

生产验证：初始完整 Delivery 的 `1.1.163`（commit `5c104e1`）已通过 manifest、应用容器、公开 `/health` 及两条数据单路由访问检查。当前 `1.1.171`（release commit `0bc6351`）已通过 manifest、Docker health 和公开 `/health` 核对。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

| Gate ID | 命令或步骤 | 环境与数据 | 通过标准 | Blocking |
| --- | --- | --- | --- | --- |
| `W2-U1` | `npm run test:serial` | Node 固定 fixture | 生命周期、接播、孤儿、实际分段、候选和页面模型回归通过 | yes |
| `W2-U2` | 数据单 route / adoption / evidence / versioning 合同测试 | Node fake repository | 所有会写状态的命令传 revision；直接人工覆盖被拒绝；归属必须稳定 ID；证据不可读不写入 | yes |
| `W2-PG1` | `npm run verify:wave-2:sheet-lifecycle:local` | 一次性本机 PostgreSQL；历史 sheet schema fixture | migration replay、根提交真实并发幂等、内容冲突保留、跨领域拒绝、未归属 root 归属后退出队列、证据不可读零写入、完成下游保护及整链回滚通过 | yes |
| `W2-PG2` | `npm run verify:wave-2:day-projection:local` | 一次性本机 PostgreSQL；日投影 fixture | 排班事实变更、事实冲突保留和重投影不丢失既有数据 | yes |
| `W2-B1` | `npm run build:dashboard` + `npm run verify:frontend-design:smoke` | 本地脱敏 fixture | dashboard 构建通过；24 个桌面/移动场景无基础视觉回归。待归属动态队列仍须在 `W2-E1` 真实样本中验收 | yes（涉及 UI 时） |
| `W2-E1` | 三条脱敏真实数据样本：正常成交、消耗无成交、接播或跨日 | 生产历史只读筛选后，在隔离本地库脱敏回放 | 原始输入、计算结果、状态与页面展示逐项一致 | 已通过，见 [验收记录](w2-e1-historical-replay-acceptance-2026-08-15.md) |

所有 Wave 2 Delivery Gate 已通过；当前生产发布已完成。

## 当前门槛

- `W2-U1` 已随当前发布包重跑为 1167/1167；`W2-PG1`、`W2-PG2` 和 `W2-E1` 已通过；`W2-E1` 同时发现并修复了直播输入字段注册表未公开的 P0 契约缺口。
- 外部 Google Font 依赖已移除并以系统字体栈回退；主题合同测试通过，`W2-B1` 已重跑并通过 24/24。
- Wave 2 已满足本地、脱敏历史回放与完整 Chromium 前端验收 Gate；当前 `1.1.171` 已完成线上版本、current release、Docker health 与 `/health` 验证。最新前端 smoke 为 24/24 通过。
