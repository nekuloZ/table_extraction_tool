# 主播全生命周期：T3b5 合作历史更正

日期：2026-09-23。状态 `T3B5_HISTORY_LOCAL_VERIFIED`。T3 和整体仍 in_progress；内部仓储命令尚未接 HTTP/页面，未提交、未部署。

## 批次与实际变更

按 executing-plans 延续已确认 D5/D8/D11/D21/D23。实施树 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。保留累计未提交修改；本批仅 5 个源码/测试文件，根目录另维护本文和 TODOS。

1. `src/domain/streamer-lifecycle.js`：原规范化入口增加 `correct_history`，新增 `planStreamerHistoryCorrection`。使用最新完整期间快照和明确目标 ID 校验字段补丁；拒绝错误归属、交叉、阶段越界、已核实期间缺口、空操作及把已核实状态退回未知。相邻阶段边界必须显式一起修改，不猜测另一段日期。允许人工明确补齐未核实摘要，不推断日期、创建旧档案摘要或运行自动导入。
2. `src/db/repositories/schedule-streamer-repository.js`：复用资格独占锁、档案行锁、版本及原请求回执。按补丁更新目标期间；相邻日期调整仅在本事务延迟现有两个排斥约束，保存留痕前恢复即时检查。涉及 open 状态切换时先关后开，同组按 ID 排序，不绕过单一 open 唯一约束。最新合作段更正同步兼容投影；较早段只增加档案版本，不覆盖后来经历和当前投影。姓名、备注、品、排班、实际单据均不在更正更新范围。
3. `test/streamer-lifecycle-history.test.js`：新增 41 项规则测试，覆盖输入边界、同日录错、相邻边界、阶段完整覆盖、旧段隔离、显式恢复及未核实日期。
4. `scripts/verify-streamer-history-postgres.js`：新增 8 组真实 SQL/仓储场景，包括后改基本资料保留、旧回执重放、旧段与再合作隔离、实际结束日期冲突、受控遗留摘要补全、归属/重叠拒绝、最终留痕失败回滚、并发版本冲突。
5. `scripts/verify-streamer-lifecycle-create-postgres.js`：沿现有新建本地库装配追加本批 gate，总命令场景由 33 增至 41。

## 内部输入细化与边界

沿定稿 `correct_history` 的目标 ID 和拟更正字段语义，内部格式为：

```text
action, expectedRevision, requestId, reason, cooperationId
cooperationChanges?: {startDate, endDate, state, endType, legacyUnverified}
stageChanges?: [{stagePeriodId, changes:{startDate, endDate, state, stage, legacyUnverified}}]
```

每个 changes 只传拟修改字段；两类至少一类非空。合作 ID、阶段 ID 不可更换归属，不接受 name/productIds/isActive 等旧快照字段。stageChanges 按阶段 ID 规范化，重复 ID 拒绝，等价顺序重试返回原回执。`legacyUnverified` 仅接受显式 false；需要核实的日期/阶段缺失时不能标成完整。open 的 endDate/endType 必须为空，closed 的已核实段须有明确结束类型；试播不录用不能挂在非试播末阶段。

当前/最近合作段使用同一档案锁下 create/resume 单调追加的合作 ID 确认，不因修改日期把旧段变成当前段。已知日期还检查创建顺序，避免把早期合作移到后续已结束合作之后。未知旧边界保留待核对。当前完整期间的阶段/开始日期/试播开始日期从该段重新计算；旧段更正不修改后来段投影。未核实的未知阶段不猜成新的当前标签。

最近一次快捷撤销仍走 `undo_archive`；历史更正保留独立原因及前后值，不伪造归档回放。只有最新合作段可显式改回 open，必须同时补齐必要期间并通过完整校验；不会新增合作经历。较早段不允许跨过后续合作重新打开。

结束边界改变、明确归档或核实结束日期时复用原实际数据单查询，冲突返回 `STREAMER_END_DATE_CONFLICT`，整笔拒绝。已明确属于后续合作的事实不误报为旧段冲突。工作量与原单上传仍独立；保存后新增事实由后续 T6 读取提示，本批不宣称一次校验永久无冲突。

## 验证

路径相对实施树，结果不相互重复累加。

- 新规则 **41/41**；全部生命周期纯规则 **163/163**，日志 `.runtime/t3b5-rules.log`。
- 加原结构测试后的专项 **170/170**，日志 `.runtime/t3b5-focused.log`。
- 命令 PostgreSQL **41/41**，退出码 0，日志 `.runtime/t3b5-history-postgres.log`；报告 `.runtime/streamer-lifecycle-create-08dd9d29-cb67-43c4-93f4-934e8bc48266.json`。
- 原映射/资格/期间 PostgreSQL **39/39**，退出码 0，日志 `.runtime/t3b5-existing-postgres.log`；报告 `.runtime/streamer-product-mapping-6bf9a956-d655-41fe-8206-e56aa5364cc4.json`。
- 全量串行 Chrome 回归退出码 0：**2717 通过、0 失败、2 条件跳过**，共 2719 项，耗时 216.72 秒；日志 `.runtime/t3b5-full-serial.log`。跳过项为需独立库配置的 `isolated PostgreSQL: real route/service/repository/domain gate` 和 `screenshot backup: actual routes/services/repositories, encryption and PostgreSQL boundaries`，未计通过。另跑的 41/39 组主播专项不替代这两项。
- 5 文件 Node 语法与严格 UTF-8 无 BOM 验证通过；已跟踪仓储文件 `git diff --check` 通过。

两份数据库 gate 均为 harness 创建的一次性 localhost 数据库。遗留形状样本为固定测试夹具，不是执行旧档案迁移；新命令暂无 HTTP 断连/认证操作者及页面验收。原结构 gate 的启动重放不等于新增历史更正记录已单独进行启动重放测试。

| 文件 | SHA-256 |
| --- | --- |
| src/domain/streamer-lifecycle.js | `e3cd1445badf6895796ad5374f8ac544304542e12ed19ec36f5345806b2414d5` |
| src/db/repositories/schedule-streamer-repository.js | `e611f48b00d2e8d0909e5b655edca60845f4104d0fbaa59a8cb5bc2aa7c8f5b0` |
| test/streamer-lifecycle-history.test.js | `58978e26f82254da22ae626a62282c68a2b233d654d517efd6aa9ebaaf9cac57` |
| scripts/verify-streamer-history-postgres.js | `a09734bc088457a05ddea72221069cd2efad0de90adcfd14ad0804fb8f3e200a` |
| scripts/verify-streamer-lifecycle-create-postgres.js | `f8094a984e55f97be217dfb6eb8cc4152ba6365be2bb1245dc7178d6a09885da` |

迁移文件保持原指纹：`src/db/migrations.js` 为 `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6`；`src/db/streamer-lifecycle-migrations.js` 为 `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。旧档案自动 legacy_import 仍暂停，未尝试绕过；生产映射、迁移、部署不在本批权限内。

## 收尾与下一步

本批关键点是相邻日期逐行更新会暂时交叉、整份旧快照可能覆盖新资料：前者以已有可延迟排斥约束与事务解决，后者通过显式字段补丁及当前快照解决。KISS/YAGNI：只更正本合作段，不做任意历史回放引擎；DRY：复用原规范化、期间校验、回执和实际记录读取；SRP：规则决定变更，仓储负责原子写入。

下一批统一服务/API 与旧 create/update/archive/restore 入口，接入现有认证操作者，防止裸状态字段绕过生命周期；随后继续草稿、详情及工作量验收。HTTP/页面尚未切换，不可单独发布。工作树仍包含前批累计实现，未宣称干净；根目录文档交付时须显式纳入。
