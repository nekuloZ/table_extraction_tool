# 同行采集目标架构 — 阶段 3 As-Built 验收记录

更新日期：2026-07-29  
状态：已实施，待随 phase 4 发布验证  
依据：[目标架构](../designs/competitor-collection-target-architecture.md) §5、§8、§12.3

## 目的

阶段 3 在没有独立计划文档的情况下分两次实现。本记录只补齐已发生的范围、验收标准和遗留验证，不新增功能，不重做阶段 1/2。

| 子阶段 | 提交 | 已交付 |
|---|---|---|
| 3.1 聚合读模型 | `d87b031` | 单一 dashboard 聚合、revision、队列/关注项/近期事件 |
| 3.2 三个工作面 | `018c44b` | 今日调度台、目标配置、运行证据、自适应轮询 |

## 已实现范围

- `GET /api/competitors/collection/dashboard` 统一读取当日健康、会话、队列、注意项和事件，前端不再拼接多个互相独立的状态源。
- 今日调度台按活跃任务自适应轮询；无 revision 变化时不重绘主要数据。
- 目标配置保留新增、编辑、停用和手动补抓；运行证据展示 run outcome、投影状态和事件时间线。
- `records`、`no_data`、阻塞、失败和投影失败均有面向业务的显示文案。

## 验收与遗留

- [x] dashboard read model 单测：revision、队列、attention、会话恢复、事件。
- [x] 前端契约测试：接口消费、轮询、Outcome/投影文案。
- [ ] phase 4 将 dashboard 队列改为有界摘要（前 20 条 + cursor 详情），避免全量队列轮询。
- [ ] phase 4/5 发布时用真实 Buyin、Compass、`no_data` 验证页面刷新和证据时间线。

## 不在本记录范围

- 不修改已上线的 UI 布局或视觉规范；如需 UI 变更，进入后续 `plan-design-review`。
- 不把阶段 3 已有 dashboard 改为 SSE/WebSocket；保持自适应轮询。

