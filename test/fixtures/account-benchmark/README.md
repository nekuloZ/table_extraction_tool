# 水泵对标计算夹具

2026-09-16 通过生产 PostgreSQL 的 BEGIN READ ONLY / ROLLBACK 提取，未修改业务数据。

- 范围：2026-09-09～15；自家 accountId=7、productId=1，同行 watchTargetId=7。两个 7 是不同命名空间；内部同名 accountId=9 不参与。
- water-pump.json 的 own 为 24 张 completed/recorded/has_actual_input 数据单；peer 为 14 条已关联同行场次。列名数组与元组一一对应。
- 只保留稳定来源 ID、时间、指标数值和观看/成交原始读数。真实 profile UID、URL、签名、头像、会话/浏览器信息均未带入。
- 测试中 fixture-peer-profile 是明确标记的替代关联键，不是实际 UID。自家经营期 accountId=7/productId=1/2026-06-01～无结束日经只读核查；测试将其作为输入。跨日、缺值、错误关联等变体是合成反例，不能称为线上故障。

## 独立期望值

expectedOwnDaily 来自按 business_date GROUP BY 的独立 SQL：
count(*)、sum(end_minute-start_minute)、sum((final_metrics->key->>'value')::numeric)。
key 分别是 cumulativeViewers、dealPeople、liveRevenue、refundAmount、qianchuanSpend。
没有从待测模块生成这些 expected 值，也没有用 raw 文本重新计算增量。

expectedPeerDaily 来自按 (live_started_at AT TIME ZONE 'Asia/Shanghai')::date GROUP BY 的独立 SQL：
count(*)、sum(duration_seconds)、sum(viewers)、sum(transaction_users)。
读取边界为 2026-09-09T00:00:00+08:00（含）到 2026-09-16T00:00:00+08:00（不含）。

独立日表加总：自家 4405 分钟、观看读数累计 112263、成交人数累计 302；
同行 484638 秒、观看读数累计 437600、成交人数累计 1137。
人数并非跨场去重；观看原文含“万”缩略数，因此这些是存储读数合计，不是已证明的精确平台人数。
1362 的浮点尾差 13600.000000000002 保留在输入；期望日值按既有 4 位小数精度归一为 25900。

## 已覆盖与未覆盖

包含真实原始读数/增量差异（1297 的观看 raw=1209、value=150）、上海凌晨和 03:00 数据单；
同行原始 rowByHeader 的观看文本有“暂无流量结构数据”后缀，不能截掉单位后冒称 exact。

测试执行真实 domain 及其共享公式、身份与日期依赖，未 mock 内部成功。
这些夹具和 SQL 对账不能替代新 repository 的隔离数据库验收、HTTP 全链验收、桌面/移动页面验收或上线验收。
