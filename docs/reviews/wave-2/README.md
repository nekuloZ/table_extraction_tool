# Wave 2 共享数据单生命周期、直播数据单与千川数据单 Review

更新日期：2026-08-17  
路线图：[其他模块完整架构级 Review 路线图](../../plans/2026-08-11-other-modules-full-architecture-review-roadmap.md)  
状态：`complete_deployed_1.1.171`

Wave 2 架构级 Review、授权范围内的 Delivery、脱敏历史回放、后端回归、完整前端视觉验收及生产发布均已完成。初始完整 Delivery 于 `1.1.163`（`5c104e1`）完成；后续接播补录解锁与 revision 回传 P0 修复已作为 `1.1.171`（`0bc6351`）上线。当前生产 manifest、容器健康状态和公开 `/health` 均已核对为 `1.1.171`。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## 已建立的记录

| 记录 | 用途 | 当前状态 |
| --- | --- | --- |
| [Scope Manifest](scope-manifest.md) | 冻结实际入口、依赖与用户明确排除项 | Delivery 与后续 P0 修复均已部署 |
| [Baseline Evidence](baseline-evidence.md) | 记录文档、文件职责和 122/122 离线基线 | 已完成 |
| [Architecture Review](architecture-review.md) | 记录状态、写入、事务、UI 和文档冷读发现 | 结论已确认并随 Delivery 收口 |
| [Decision Log](decision-log.md) | 记录 `D-W2-001` 的最小 revision 写入契约 | 已确认、实施并发布 |
| [Gate Manifest](gate-manifest.md) | 定义 Delivery 前必须实现的可执行验证 | 本地、真实样本与完整前端 Gate 已通过 |
| [Wave 2.a Discovery 决议与 Delivery Gate](wave-2a-discovery-resolution-2026-08-13.md) | 汇总用户已确认的状态、并发、身份、版本、性能与 UI 边界 | 已冻结；后续 Delivery 必须逐片重新授权 |
| [后端方案冻结清单](backend-freeze.md) | 锁定 Wave 2 后端合同与前端设计边界 | 实施完成；仅允许阻塞缺陷例外 |

## 当前结论

- 排班是两类数据单的事实源；千川单在实际分段存在时以 `live_data_sheet_id` 追踪直播实际单。
- 已落地不可变 input/metric version、根提交幂等、revision fence、跨领域拒绝、证据可读性校验、完成下游保护与整链重开原子回滚。
- 插件是主路径；OCR 只作有截图时的人工辅助，截图缺失时使用带原因的 `manual_calculated` 候选。两者都必须显式采用和确认。
- 未归属插件输入保留在同领域队列中，必须由人选择稳定 `sheetId` 归属为候选；不进入全局待处理消息，且绝不按名称或时间猜测。
- 千川素材业务、素材页面与素材仓储不属于本 Wave。
- [W2-E1 脱敏历史回放验收](w2-e1-historical-replay-acceptance-2026-08-15.md) 已通过正常成交、消耗无成交和接播三条真实来源样本；回放发现并修复了直播基础字段被错误判为 schema 不支持的注册表契约缺口。

## 发布下一步

1. 仅打包 Wave 2 数据中心范围，排除浏览器会话、同行采集、排班/主播、素材与评论分析的并行未提交改动。
2. 部署后核对发布版本、当前 release 与 `/health`，再进行生产环境最小回归。
