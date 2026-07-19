# 同行定时采集与直播异常标记：工程复核报告

> 日期：2026-07-19
> 对应定版：[工程复核定版](2026-07-19-competitor-scheduled-collection-and-live-alerts-engineering-reconfirmed.md)
> 对应验收：[测试与验收计划](2026-07-19-competitor-scheduled-collection-and-live-alerts-test-plan.md)

## GSTACK REVIEW REPORT

- 范围：P0 同行定时采集、collector-runtime/Electron/扩展边界、P1 直播异常标记；千川素材和站外通知明确不在本期。
- 架构：固定采集来源保留为目标直接字段，并直接关联现有 `browser_session_connection_id`，复用既有 lease；不存在第二套锁或第二个 Profile owner。
- 发布：扩展独立发布并保持固定 extension ID；旧本地 alarm 和旧命令一次性迁移清理，服务器为唯一正式排程入口。
- P1：消费 P75 且 ROI 或 GMV 增量 P25 才是效率信号；黄/红均按同信号连续的相邻两窗判断；基线按指标独立建立，过期数据不判新异常。
- 性能：实时计算只查当前场次和同直播间最多 12 场已结束场次；队列使用数据库原子 claim、精确来源索引与定时 run 部分唯一索引。
- 测试：迁移、repository、route、runtime、扩展迁移/ID、P1 规则矩阵及真实 Buyin/Compass 页面验收均已列入发布门禁。
- 独立反方审查已完成；发现的旧 alarm 双跑、P1 草稿偏差、全表查询、Profile 双管理、扩展 ID 以及审计删除风险均已纳入定版。
- 当前环境无 `gstack-review-log`、`gstack-decision-log`、`gstack-review-read` 和 `jq`，无法写入外部 gstack JSONL 账本；以上本地 Markdown 文件为可审计替代产物。

NO UNRESOLVED DECISIONS.
