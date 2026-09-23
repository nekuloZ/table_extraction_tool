# 主播全生命周期：T3b3 结束合作与归档

日期：2026-09-23。状态 `T3B3_END_LOCAL_VERIFIED`。独立树 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`。保留前批累计未提交内容；未部署、未连接生产，未开放 HTTP/页面。

## 本批边界及实现

本轮冻结 5 个源码/测试文件，不改迁移、采集上传、数据单写入或工作量口径。此前被安全审核拒绝的旧档案自动 `legacy_import` 仍暂停，未重试其补丁。

- `src/domain/streamer-lifecycle.js`：沿原命令规范化及期间校验增加 `end_cooperation`，字段为 cooperationId/endDate/endType。技术枚举 `trial_abandoned` 表达试播不录用、`cooperation_ended` 表达结束合作；前者限当前试播阶段。关闭日期可等于阶段起日但不可早于当前阶段；缺失当前历史不猜起点。只读预览复用相同期间规则。
- 同一领域文件新增实际开播日期证据比较：结束日当天开播不冲突，不看结束时间；明确后续合作的来源排除，未知日期或归属返回待核对，不伪造成零或已确认无冲突。旧未知闭合历史不得掩盖已知当前开放合作的真实冲突。
- `src/db/repositories/schedule-streamer-repository.js`：新增内部 `previewStreamerEnd`，短只读一致快照、不申请资格锁；提交复用原资格锁、主播行锁和回执，在事务内重新读取实际数据单。按 `actual_streamer_id` 与 `recorded OR (waiting AND has_actual_input)` 选来源，不 JOIN 排班、不要求指标完成。SQL 先折算 business_date + start_minute，读取最小字段。冲突返回 `STREAMER_END_DATE_CONFLICT`；无可见冲突时原子关闭合作段/末阶段、更新归档投影和版本并写回执；保留品、备注、未来排班及数据单。查询失败传播，不当作空集。
- `test/streamer-lifecycle-end.test.js`：新增 21 项规则验证。
- `scripts/verify-streamer-end-postgres.js`：新增 7 组隔离数据库场景，接入原 `scripts/verify-streamer-lifecycle-create-postgres.js`，保留前批 20 组。

只有内部命令已接入。HTTP、认证操作者、旧归档/恢复入口统一切换、历史更正和撤销尚未实现；D21 归档后新事实的详情展示仍属后续 T6。实际单据在归档检查后提交仍可能出现，不能宣称一次检查永久无冲突；本轮不以人事归档拦截采集。

## 首轮验证记录（保留失败，不替换为成功）

- 创建/期间/流转/结束四组纯规则：`node --test test/streamer-lifecycle-end.test.js test/streamer-lifecycle-transition.test.js test/streamer-lifecycle-create.test.js test/streamer-lifecycle-domain.test.js`，**104/104** 通过。
- 组合 PG：前批 20 组及新增前 6 组通过，最后 1 组在完整 migrate 重跑断言失败；总计 **26 组通过 / 1 组失败**，退出码 1。日志 `.runtime/t3b3-end-postgres.log`。未运行本批全量回归，不引用前批通过结果充数。
- 已通过的新增真实 SQL 场景：只读预览无写入；结束日跨夜单保留；稳定 ID/状态/分钟跨日过滤；预览后新增冲突被提交复核拒绝；实际 SQL 读取失败传播且无半写；同请求并发去重与陈旧版本拒绝；末步回执 SQL 失败使档案/两个期间完整回滚，原号随后可重试。
- 最后一组的归档后原仓储 `updateContext` 更正、结束后再次合作断言已经执行通过，但整组随后重启比较失败，不能计为通过场景。

## 失败与暂停原因

首轮新增排班夹具和 T3b2 夹具同房间/同日期/同时段，触发 `schedule_entries_room_time_excl`。已将新场景换到专属 2099-02-01；保留约束，不改生产代码放行。

第二轮失败来自测试直接 INSERT 的来源配套字段：统一用 pending 状态、未填 confirmed_at、空 schedule_context，但部分场景又指定 recorded/not_started。完整启动会触发现有 `src/db/migrations.js` 的原有行为：

1. 4487–4499 按 status/confirmed_at 重算 occurrence_state；
2. 3669–3680 补空 schedule_context。

实际 `live-data-sheet-repository.js` 的 confirmSheet 同时保存 completed、recorded 与 confirmed_at（约 550–568 行）；已完成单后续待复核仍保留确认时间。故本次失败首先证明合成夹具不符合原流程配套数据，**不证明线上归档损坏实际记录**。不通过删除启动断言或改生产迁移掩盖差异。

按 executing-plans 对重复验证失败的暂停要求，本轮停止进一步改动并请求确认下一步：仅修正本批夹具，使 recorded/not_started/待播来源及上下文遵守现有保存契约，保留未审核实际单覆盖及启动不变断言，再重跑隔离 PG 和全量回归。不扩大到修改原数据单迁移。

## 用户确认后的验证续批

用户“继续下一步”确认仅修正测试数据、保留原检查并重跑。本次只编辑 `scripts/verify-streamer-end-postgres.js` 及本文/TODOS；没有修改生产业务代码或迁移。

- 原图景按来源状态分别造数：recorded 样本调用真实 `confirmSheet` 再调用 `markUpstreamChanged`，形成带 confirmed_at 的 needs_review 实际单；not_started 样本调用真实 `markNotStarted`；waiting 样本保留有/无实际输入两种。这样不是手工篡改状态去迎合断言，而是复用原仓储状态流转。
- 初始化必要 schedule_context 快照，之后原 `updateContext` 更正仍保留原快照；不借 migrate 重跑先修正样本再取基线，不删除或放宽完整快照比较。
- 冲突断言明确同时包含 needs_review 的 recorded 单和 pending 的 waiting 实际单，仍证明“不要求指标完成”，而非把所有测试源改为 completed。
- 创建/流转/结束组合 PG **27/27** 通过，退出码 0；日志 `.runtime/t3b3-end-postgres-verified.log`，报告 `.runtime/streamer-lifecycle-create-f025c4e5-7ff1-4101-80ae-06b77b647010.json`。
- 原映射/资格/期间 PG **39/39** 通过，退出码 0；日志 `.runtime/t3b3-existing-postgres.log`，报告 `.runtime/streamer-product-mapping-ea48e1e5-777f-4134-a8e0-2f641585503c.json`。
- 规则及结构专项 **111/111** 通过；日志 `.runtime/t3b3-focused.log`。包含上述原 104 项和 db-shape/migration-groups，不重复相加计数。
- 全量 Chrome 串行回归 `npm run test:serial`：**2658 通过 / 0 失败 / 2 条件跳过**，共 2660 tests，退出码 0，约 211.6 秒；日志 `.runtime/t3b3-full-serial.log`。跳过项仍为账号对标、截图备份的专用 PG 条件测试，本轮未执行这两个独立 gate，不作其数据库验收声明。主播相关两套 PG 已单独通过。
- 本批 5 个源码/测试文件严格 UTF-8 无 BOM、Node 语法检查通过；已跟踪仓储文件 `git diff --check` 通过。无前端修改，未新增视觉或构建验收。

两份迁移指纹与 T3b1 相同：`src/db/migrations.js` 为 `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6`，`src/db/streamer-lifecycle-migrations.js` 为 `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。

| 本批文件 | SHA-256 |
| --- | --- |
| src/domain/streamer-lifecycle.js | `40ab0cc9346ce4dba463ce55aebcc27875543d4a03fb9d525b1c441723a152f1` |
| src/db/repositories/schedule-streamer-repository.js | `2c02e13fbe798b2d6d7076ce7150b65fd03def2c50d56f4f18376e34cc4a4c99` |
| test/streamer-lifecycle-end.test.js | `de362c10e4fe149884fc14b8a0aa77cace26a0dbb5ece93ad3bfe6039a99b04c` |
| scripts/verify-streamer-end-postgres.js | `b421f2c844e945d096b465c88024ded82be902ad56a945e6b8d69c6261c2ffb9` |
| scripts/verify-streamer-lifecycle-create-postgres.js | `3740364c4071ae30195ede34602f4a0607f5c27b01d34b5451bc1de6d43eb961` |

KISS/DRY：原命令、期间校验及回执就地复用，测试也复用原数据单状态保存；SRP：来源读取归仓储、日期判断归纯规则；YAGNI：不引入自动归档、工资或新的采集准入。后续仍需历史更正、撤销及统一入口，当前内部命令不可单独发布。
