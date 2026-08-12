# Wave 1.5 排班与主播可靠性、前端设计 Delivery

更新日期：2026-08-13
路线图：[其他模块完整架构级 Review 路线图](../../plans/2026-08-11-other-modules-full-architecture-review-roadmap.md)
状态：`complete`

本目录记录 Wave 1 之后、Wave 2 之前的排班与主播增量。它关闭稳定 room/streamer identity、排班外发事实、readiness 保护，以及前端待处理和恢复路径；不扩展到数据单内部生命周期。

## 已关闭的范围

- 排班与主播使用稳定身份，历史名称仅作展示快照；并发写入、revision 和投影任务保持原子边界。
- 飞书排班外发为 record-first 模型，包含不可变快照、逐目标投递状态、撤回状态与可恢复 worker。
- 账号移除、主播归档或移除直播间归属，会返回受影响的未来排班；readiness 同时服务待处理投影和发送门槛。
- 排班、主播页面提供草稿保护、错误码恢复、定位受影响排班、飞书目标配置和“发送最新版本”的明确入口。
- 月视图只展示排班密度、待处理和外发概览；中控交接细节保留在周视图，避免月视图承担控制操作。

## 排除项

- Wave 2 的直播数据单、千川数据单生命周期与字段归属。
- 千川素材、直播素材数据、评论分析和快捷回复；这些模块仍为 `deferred_pending_development`。
- 生产部署、真实飞书目标发送、真实业务账号验收，以及生产数据库写入。

## 完成证据

详见 [Gate Manifest](gate-manifest.md) 与 [关闭报告](closure-report.md)。自动化 Gate 全部通过；本 Wave 解除了 Wave 2 的“前端设计重构完成并获确认”前置，Wave 2 从 Discovery 开始，尚不代表已授权其 Delivery。
