# Wave 3 Performance Review

更新日期：2026-08-17<br>
状态：`historical_review__implemented_in_1.1.220`

> 状态更新（2026-08-22）：下文保留交付前的性能边界。相关实现已在后续生产基线交付；当前查询与性能规则以稳定契约为准。

## 结论

不引入缓存平台、消息队列或预聚合。以已有数据单 `room_id` 时序索引做服务端范围查询，并把版本审计延后到用户展开具体场次时读取。

| ID | 级别 | 证据 | 已确认处理 |
| --- | --- | --- | --- |
| P-W3-001 | P1 | 旧 `fetchSheets()` 虽可取日期范围，但 `filterSheets()` 才在内存处理房间；`migrations.js:3029-3035` 已建立两类数据单 `(room_id, business_date, start_minute, end_minute, id)` 索引。 | repository 新增来源专属的 `source + startDate + endDate + roomId` SQL 查询，禁止取全量后过滤。 |
| P-W3-002 | P1 | 审计版本、截图和字段来源比总览行重得多。 | `chains` 初始响应只返回建树、状态、final metrics 与引用；具体场次审计在展开时惰性读取。 |
| P-W3-003 | P1 | `comparisonState.createComparisonCacheKey()` 只含来源/日期，不含直播间，且版本变更没有失效契约。 | 不缓存数据响应；仅保留排序/展开等 UI 状态和同 key 的进行中请求去重。每次筛选重新取服务端结果。 |
| P-W3-004 | P1 | 实际续播拓扑需读取范围内直播数据单的 `scheduleEntryId` 与 `predecessorSheetId`，不能逐链回查。 | 在同一受限范围查询中取齐拓扑字段并在服务端构图；禁止 N+1 前序查询或以时间连续替代查询。 |

## 验证要求

- repository/route 测试断言 SQL scope 使用 source、日期范围、roomId；不得回退至“查全量后过滤”。
- 用三条黄金样本和一个多日、多链 fixture 验证查询数量有界、链不跨页拆分。
- 展开一个场次时才请求其审计；展开失败显示该场次错误，不影响同链其他证据。

## 明确不做

- 不做 response TTL、版本事件失效、Redis/内存长期缓存。
- 不对原始场次先分页；分页若未来需要，必须以完整 `liveChain` 为边界另行设计。
