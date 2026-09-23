# T3b6b-2：旧创建、归档、恢复及预览入口统一

日期：2026-09-23。状态：`T3B6B2_LOCAL_VERIFIED`（用户确认后的续批已完成验证）。仅本批后端入口本地通过，不代表新页面、全生命周期目标或生产验收已完成。

实施树：`E:\Seafile\Jarvis\projects\table-extraction-tool\.runtime\streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，累计基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。没有清理累计改动、提交、部署或连接生产数据库。

## 范围和实际变更

13 个源码/测试文件，以及根 TODO 和本记录：

- `src/routes/schedules.js`：创建、归档及恢复传入可信 `req.employee`，回执重放不重复发送通知；预览传递 `cooperationId` 和 `endDate` 查询参数。
- `src/services/schedule-service.js`：复用员工身份检查及生命周期结果序列化；删除仅供旧创建使用的 `prepareStreamer`，不再以默认全职或直播间推断代替明确创建输入。基本编辑维持上一批行为。
- `src/db/repositories/schedule-streamer-repository.js`：旧入口变为已有原子命令的薄适配。创建必须显式提供阶段、起始日期、品、请求编号；归档转 `end_cooperation`；恢复必须选择 `resume_cooperation` 或 `undo_archive`；预览复用只读证据查询。不再独立更新 `is_active`。
- `test/streamer-lifecycle-api.test.js`：新增 11 项参数、身份、重放与仓储旁路回归。
- `test/schedule-service.test.js`、`test/schedules-route.test.js`、`test/schedule-streamer-identity.test.js`：同步旧调用和预览的显式契约，保留相邻功能断言。
- `scripts/verify-streamer-lifecycle-api-postgres.js`：增加 8 组真实 HTTP/员工中间件/服务/仓储/PostgreSQL 场景；外部身份提供方仍用边界夹具，内部写入及事务不模拟成功。
- `scripts/verify-streamer-lifecycle-create-postgres.js`：更新报告范围，不把脚本名称或 scope 当作实际通过证据。
- `scripts/verify-streamer-eligibility-postgres.js`：仅为指定合成主播建立明确日期的测试期间，归档及恢复沿真实命令执行；保留原并发、资格、复制及回滚断言。
- `scripts/verify-wave-1-streamer-identity.js`、`scripts/verify-wave-1.5-readiness-guards.js`：旧创建夹具补明确品/日期/阶段；旧档案缺历史拒绝且不新增期间；另建已知历史的合成档案验证归档/撤销及未来班次不变。
- `scripts/verify-streamer-lifecycle-postgres.js`：测试装配额外一文件，只调整执行顺序，先断言升级后历史表为空，再写明确的资格测试期间；没有删除审计或降低空表断言。

未改前端、采集、实际数据单保存、公式、工作量口径、员工认证规则或数据库迁移。自动 `legacy_import` 开发仍暂停，没有推断旧历史、执行生产映射或放宽未知历史校验。

KISS/DRY：统一转接既有命令、事务、证据查询和序列化，不新建第二条状态保存链。YAGNI：不新增导入器或事件补偿平台。SRP：路由传上下文，服务做身份及展示适配，原仓储负责锁、期间与回执的原子持久化。

## 验证证据

以下日志路径相对实施树，通过数不相互累加：

| 验证 | 本批实际结果 |
| --- | --- |
| 新增回归修复前 | 新增 11 项均失败，原 9 项通过；`.runtime/t3b6b2-red.log` |
| 定向回归 | **91/91**，退出 0；`.runtime/t3b6b2-focused-green.log` |
| 原映射/期间/资格/并发 PostgreSQL | **39/39**，退出 0；`.runtime/t3b6b2-mapping-postgres.log`，报告 `.runtime/streamer-product-mapping-b320a003-bb4b-4ea5-8a8c-35e986ecda0c.json` |
| 旧主播身份 PostgreSQL | 退出 0；`.runtime/t3b6b2-identity.log` |
| 旧 readiness PostgreSQL | 退出 0；`.runtime/t3b6b2-readiness.log` |
| 命令与 HTTP PostgreSQL | **55 通过、1 失败、后续 6 组未执行**，退出 1；`.runtime/t3b6b2-command-postgres-verified.log`，报告 `.runtime/streamer-lifecycle-create-635f14b6-e896-43cd-9806-e84b5002edef.json`；文件名含 verified 不代表通过 |
| 全量串行 | **2746 通过、1 失败、2 条件跳过**，2749 项，201.42 秒，退出 1；`.runtime/t3b6b2-full-serial.log` |
| 单独构建 | 退出 0；`.runtime/t3b6b2-build.log`，保留大 chunk 提示，不擅自扩为拆包任务 |
| 静态检查 | 13 文件 Node 语法、严格 UTF-8 无 BOM 通过；累计 diff-check 通过，仅既有 LF/CRLF 提示 |

定向测试中曾有两个测试编辑问题：Express 查询对象为无原型对象，比较时转普通对象；替换测试区块误删的 `collectCardText` / `collectColumnWeights` 已按编辑前原文恢复，相邻排班分享测试通过。失败日志保留，不将这些问题描述成线上故障。

## 本批暂停点：新增 HTTP gate 的测试样本冲突

1. 首次命令/HTTP gate `.runtime/t3b6b2-command-postgres.log` 在新增创建场景的通知断言失败：HTTP 创建使用数字 `resourceId`，旧路径参数使用字符串。断言改为核对同一个数字 ID，并保留通知次数、回执、完整数据不变检查，未改业务代码。
2. 重跑创建场景通过：并发同请求只创建一档案/期间/审计并只通知一次；之后改备注，再重放旧创建，仍返回原回执而不覆盖当前资料。
3. 下一组在建立排班样本时触发 `23P01 schedule_entries_room_time_excl`。只读核对证实：`verify-streamer-end-postgres.js:42` 与新 `verify-streamer-lifecycle-api-postgres.js:263` 都插入房间 1、`2099-02-01`、60–120 分钟。前者先执行，后者未进入归档预览断言就被真实互斥约束拒绝。
4. 依据 executing-plans 的重复验证失败停止规则暂停修改。保留排班互斥约束和全部失败证据；当前不是后端已失败的结论，也不能把未执行的归档/恢复/冲突/认证/回执/回滚组合算通过。

下一批仅修正新场景的合成排班日期或时段，使其与已有夹具隔离，再重跑完整 HTTP PostgreSQL gate；不删除原场景、不改约束或生产规则。通过后才继续后续页面和工作量读取任务。

## 全量收尾发现：旧协作身份测试替身仍返回单个档案

全量唯一失败在 `test/collaboration-employee-audit.test.js:48`。该测试的 `createStreamer` 替身仍返回 `{id:77}`，路由现在读取 `data.operation.replayed`，因此抛出 `TypeError: Cannot read properties of undefined (reading 'replayed')`，预期 201 实为 500。该测试没有调用真实主播 service；本批真实创建 HTTP 已通过，因此当前证据指向旧测试返回契约遗漏，不据此声称线上创建或身份功能故障。

此文件未在本批冻结范围内，也未修改。下一批还需纳入该测试文件，同步完整回执形状，并保留/补强可信员工传递、客户端伪造不入审计、重放不重复通知的断言；不能用 optional chaining 静默接受坏响应来掩盖测试问题。届时仅需两个测试文件及根记录，不增加生产源码修改。

两条条件跳过分别是独立 PostgreSQL route/service/domain gate 和截图备份 PostgreSQL/encryption gate，未计通过。本批主播专用 PG 不能代替这两项。没有本批 UI 改动，不将构建或既有组件测试当作新主播页面验收。

## 发布边界

### 用户确认后的续批验证

用户确认继续后，仅修改实施树两个测试文件及根 TODO/本记录，没有修改生产源码：

- `scripts/verify-streamer-lifecycle-api-postgres.js`：新旧入口组合样本改用独立 `2099-02-02`，同时更新日期断言，保留真实排班互斥约束及全部事实不变断言。原结束合作样本仍为 `2099-02-01`。
- `test/collaboration-employee-audit.test.js`：创建替身返回完整结果结构，检查可信员工由服务上下文传递、伪造输入不进入协作审计；增加重放不重复审计/广播断言。明确这个测试只验中间件/通知，真实保存和重放由独立 PostgreSQL gate 证明。

本次新运行结果（不累加）：

| 验证 | 结果及日志 |
| --- | --- |
| 定向回归 | **96/96**，退出 0；`.runtime/t3b6b2-resumed-focused.log` |
| 完整命令/认证 HTTP/真实 PostgreSQL | **62/62**，退出 0；`.runtime/t3b6b2-resumed-command-postgres.log`；报告 `.runtime/streamer-lifecycle-create-b88ac7b5-a039-4f8e-aeef-59cafc1fa9c8.json` |
| 原映射/期间/资格/并发 PostgreSQL | **39/39**，退出 0；`.runtime/t3b6b2-resumed-existing-postgres.log`；报告 `.runtime/streamer-product-mapping-779054ae-f04b-431f-8cc9-bdb7980acebc.json` |
| 旧身份与 readiness PostgreSQL | 两项均退出 0；`.runtime/t3b6b2-resumed-identity.log`、`.runtime/t3b6b2-resumed-readiness.log` |
| Chrome 全量串行 | **2747 通过、0 失败、2 条件跳过**，2749 项，206.98 秒，退出 0；`.runtime/t3b6b2-resumed-full-serial.log` |
| 独立构建 | 退出 0；`.runtime/t3b6b2-resumed-build.log`，保留既有大 chunk 提示；`test:serial` 不触发 `pretest`，构建独立记录 |
| 静态检查 | 两文件 Node 语法、严格 UTF-8 无 BOM 通过，已跟踪测试 diff-check 通过；两份迁移指纹与上批相同 |

前述失败日志保留，暂停点已解除；SQL 故障注入的 `P0001` 日志对应已通过的整体回滚断言。两项条件跳过仍未计通过。本轮没有 UI 改动，也不把旧组件回归当新主播页面验收。

KISS/DRY/SRP：复用原组合脚本，区分通知层替身测试与真实保存测试，不新增框架；YAGNI：不借修测试调整业务约束或扩展生产范围。下一步按 T4 接既有主播创建/编辑及生命周期页面，保持草稿与基准版本同步，再按计划完成工作量读取与展示。旧历史自动留痕仍暂停。

旧前端表单尚未按本次明确字段与响应形状接线；即使后端 gate 后续通过，也不能单独上线后端使旧表单失效。自动旧档案留痕仍需先前要求的明确授权；缺历史档案不能用自动推断绕过。

两份迁移指纹保持不变：`migrations.js` SHA-256 `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6`；`streamer-lifecycle-migrations.js` `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。
