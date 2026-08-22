# Wave 1 Performance Review

更新日期：2026-08-12<br>
状态：`review_complete_requirements_frozen`

## 结论

未发现需要在 Review 阶段立即做的吞吐量优化；但当前写入与同步链存在会随着导入规模、失败重试或并发编辑放大的 N+1 / 请求内阻塞风险。以下要求属于正确性与开发体验门禁，而不是提前做容量平台。

## 发现与处理

| ID | 级别 | 代码证据 | 风险 | 冻结处理 |
| --- | --- | --- | --- | --- |
| P-W1-001 | P1 | `schedule-service.js` 的导入校验按 group 逐次 `listEntries` / 引用验证 | 导入行数增加时数据库往返线性增长，且校验与写入不在同一并发边界 | 1.a1 以集合预取房间、主播、既有排班；用 1/50/500 fixture 锁定查询数量 |
| P-W1-002 | P1 | `replaceGroups`、copy-day/week 使用整组 delete/rebuild | 大输入会持锁更久，且无稳定范围锁时可覆盖并发更新 | 1.a1 先取得排序范围锁，限定一次 mutation 的日期/房间集合；事务内只做必要的重读与写入 |
| P-W1-003 | P1 | 当前请求直接顺序 `await live.ensureDay()` 再 `await qianchuan.ensureDay()` | 一项外部/下游缓慢或失败拉长保存响应，后续投影不执行 | 1.a2 将 reconcile 移至有界 consumer；提交后 best-effort 不改变事实成功语义 |
| P-W1-004 | P1 | 现有定时预生成只关注今天/明天，不能消费任意历史失败日期 | 重启或历史日期失败积压不可见，也可能多实例重复处理 | 1.a2 以 `SKIP LOCKED`、claim/lease、有限 batch、退避和 generation fencing 消费；不引入新队列平台 |
| P-W1-005 | P2 | `schedule-service.js`、repository 均为大型多职责组合 | 未来每次加字段需修改多条 SQL/流程，增加 review 和回归成本 | 1.a1/1.a2 保留 facade，按 command、catalog、projection 变化原因拆分；不进行机械全文件重写 |

## 验证要求

- batch validation：比较 1、50、500 行 fixture 的 query/repository call 数；除固定集合预取外不得逐行查库。
- mutation：两个连接竞争时等待来自 advisory lock，不用 retry loop 伪造正确性；记录成功/409 的确定结果。
- projection worker：每 tick 固定 claim 上限；单 task 失败不得阻塞下一 task 或另一投影；过期 lease 可被恢复。
- UI：保存响应不能因下游投影慢而长期 pending；页面在 `PROJECTION_PENDING`、`PROJECTION_RETRYING`、`REVISION_CONFLICT` 下有可执行下一步。

## 明确不做

不在 Wave 1 引入压测平台、缓存层、消息队列、横向扩容策略、SLO 告警或全量历史重算。若真实数据量或 Gate 证据显示有需要，再在相应 Wave 单独冻结。
