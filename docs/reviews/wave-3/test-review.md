# Wave 3 Test Review

更新日期：2026-08-18<br>
状态：`historical_review__implemented_in_1.1.220`

> 状态更新（2026-08-22）：下文的 Gate 清单保留为原始验收依据。相关实现已在后续生产基线交付；当前测试入口见 [测试矩阵](../../testing.md)。

## 结论

当前 comparison 测试覆盖旧模板与部分千川指标，但不证明新链路层级、来源隔离或稳定身份。尤其 `test/comparison-frontend-contract.test.js` 直接断言旧 `/interpret` 与 `/streamers/:hostName`，必须随旧功能删除，而不是保留为兼容约束。

## 必须新增的行为 Gate

| ID | 场景 | 关闭条件 |
| --- | --- | --- |
| T-W3-001 | 双来源隔离 | 直播与千川分别只读取自身 `final_metrics`；任一侧缺值不会从另一侧补齐；前端没有公式。 |
| T-W3-002 | 直播链规则 | 仅有效 `predecessorSheetId` 前序边合链：时间相接但无前序必须拆链；有空档但有前序必须同链；同日两条链可独立比较。 |
| T-W3-003 | 双粒度结构 | 账号 -> 日期 -> liveChain -> 主播场次排序稳定；直播对比只选链，主播对比只选服务端 `hostSession`，两种粒度不混入同一矩阵。 |
| T-W3-004 | 不完整和身份事实 | `pending`、`needs_review`、`missing_source`、`topology_unconfirmed`、`identity_unresolved` 都可见并带数据单 ID；身份未确认保留链数据但禁用主播归因入口。 |
| T-W3-005 | stable ID 与主播对比 | `/streamers/:streamerId` 只返回该 ID 可归属的场次；同名不同 ID 不合并，改名不丢历史；同账号同日与跨日期的主播时段可独立比较。 |
| T-W3-006 | 审计 | 普通接播和人工修正都能展示版本链；关联另一来源只能导航，不能混合汇总。 |
| T-W3-007 | 删除验证 | 旧 interpret/share/name API、模板入口、浏览器 metric fallback 和旧 contract 测试不再存在。 |

## 黄金样本验收

从已确认的历史数据提取三条脱敏只读 fixture，并固定 source 原始值与期望树：

1. 连续接播：同账号/直播间的多位主播通过实际前序关系接续为一条 `liveChain`，前序值和系统扣减审计可追溯。
2. 时间相接重开：两个时段时间相接但无前序关系，形成两条独立可对比 `liveChain`。
3. 间隔续播：两个时段有时间空档但存在有效前序关系，仍是一条链并显示续播连接。
4. 不完整：一侧缺来源或主播身份未解析，树中仍可见状态与原始数据单引用，千川不回退直播 metrics。

历史生产库不写入、不回填；fixture 与期望 JSON 是可重复的本地验收依据。

## 前端验收

- 桌面、窄屏、移动端；Light/Dark 各一次。
- 直播/千川来源切换、roomId/日期筛选、链路展开、审计展开、身份未确认提示与详情跳转。
- 只验证比较与证据；不验收未纳入本 Wave 的评分、解释和建议。
