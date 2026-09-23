# T4c1：生命周期只读历程接口，本地验证完成

日期：2026-09-23。实施树 `.runtime/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。未提交/部署。

当前状态：用户确认续批后，隔离数据库验证全部通过，暂停解除。下方失败记录保留为历史，最终结果见末尾；页面及完整生命周期模块仍未完成，不能单独发布后端。

## 发现与范围

接生命周期按钮前核对到：显式写命令已有，但计划中的 `GET /api/schedules/streamers/:id` 尚不存在；原归档预览也没有提交合作段/结束日，不能直接把当前标签当历史身份。故先实现既定只读前置接口，不新做页面，不猜段 ID。

冻结 7 文件：`src/domain/streamer-lifecycle.js`、`src/db/repositories/schedule-streamer-repository.js`、`src/services/schedule-service.js`、`src/routes/schedules.js`、`test/streamer-lifecycle-detail.test.js`、`scripts/verify-streamer-detail-postgres.js`、`scripts/verify-streamer-lifecycle-create-postgres.js`。根目录另更新 API 契约/TODO/本记录。

## 实现

- GET 按稳定 ID，复用既有员工读取认证、资料序列化、期间读取及事务工具。
- 一个短 REPEATABLE READ READ ONLY 事务读取资料、期间、操作和最小实际日期；实际来源只查询一次，不增加排班/采集资格锁。
- 复用既有结束日实际事实检查，D21 后补日期冲突列入 historyIssues；后续已核实合作拥有其自己的实际记录，历史不完整明确提示。查询失败不当无冲突。
- 操作历史仅最小字段与员工 type/id/name，不带请求内容、完整前后快照和凭据；缺期间不自动 legacy_import，不自动恢复归档。
- KISS/DRY/SRP：同一资料/事务/结束日规则，仅抽出已被两条读取路径使用的最小实际日期查询，不新建历史平台；YAGNI：不添加工资、工作量计算、UI 表单或自动修正。

## 已执行证据

- `.runtime/t4c1-red.log`：7 条新增测试因函数/接口缺失失败。首次无权限写日志的 shell 未执行测试，不计失败基线。
- `.runtime/t4c1-focused.log`：新增规则/仓储/HTTP 与原生命周期、结束/认证专项 **82/82**，0 失败。
- `.runtime/t4c1-build.log`：dashboard 构建通过；保留原大 chunk 警告。本批无视觉改动，不将前批 31/31 写成本批新视觉验收。
- 7 文件 Node 语法与严格 UTF-8 无 BOM 检查通过；diff-check 退出 0。
- 两份迁移哈希不变：`migrations.js` 为 `D5307A42DF072D6B8251905A6F8CD023D1405EB576D1E827AB06E81B9E5BD9F6`；`streamer-lifecycle-migrations.js` 为 `AFB5EA38AF138C07134D3BF2E2A9F112912904AB4BE99E34A74F6ACC1E339AB9`。

## PostgreSQL gate 失败与暂停

运行 `node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-create-postgres.js`，使用既有 harness 新建并自动清理临时本地容器，不加载生产数据库。

1. `.runtime/t4c1-postgres.log`：原 62 项通过；新测试装配遗漏 employeeAuthRouter，应用在新增场景前拒绝启动。已按既有认证装配补齐，没有增加生产绕过。
2. `.runtime/t4c1-postgres-final.log`：**63 通过、1 失败**，新增 5 场景中第一项通过、第二项中途失败、后续 3 项未执行。失败为新建“后续合作实际单”样本漏填 `room_name_snapshot`，触发 PostgreSQL `23502`，不是已证明的只读实现故障，也不是可忽略失败。
3. 最新报告 `.runtime/streamer-lifecycle-create-62776796-d627-4095-bf54-6c0f944d1798.json`；此前装配失败报告 `.runtime/streamer-lifecycle-create-64f7e4e3-d914-4cc7-a5e5-f55964346c23.json`。注入旧写入回滚时出现 P0001 是原测试预期日志，非本次阻塞原因。

按 executing-plans 连续验证失败规则暂停新增修改，不删除数据库非空约束或删减断言。本批不能标完成。下一步只完善 `scripts/verify-streamer-detail-postgres.js` 的合成实际单必填上下文，优先复用本文件已完整的样本创建方式；重新验证后续合作排除、缺历史、并发一致读与数据库强制只读/SQL 失败，跑完全部 gate 后才接原页面。

完整串行 `.runtime/t4c1-full.log` 已退出 0：2787 总计，**2785 通过、0 失败、2 条件跳过**，248.06 秒。两项跳过为未配置 POSTGRES_GATE_URL 的既有 route/service/repository/domain gate 和截图备份 PG 测试，不计通过；本批显式运行的生命周期 PG 失败仍独立阻止验收，不能被全量绿灯覆盖。

两次临时数据库容器均由 harness 清理，只读核对未发现遗留 `table-extraction-gate-*` 容器。采集、迁移、真实数据、自动旧历史导入和生产部署均未改变。下一步范围见前述暂停说明，整体 T4 与页面未完成。

## 续验完成（2026-09-23）

仅改 `scripts/verify-streamer-detail-postgres.js`：将本文件已有的完整实际单 INSERT 提成局部 `actualSheet` 样本函数，首段与后续合作复用同一必填字段，保留 `room_name_snapshot`、`schedule_context` 和实际主播 ID；补数据库读回断言。没有改生产约束、历程规则、事务实现或源数据保存流程。此为已有重复代码的局部去重，不新增测试框架，符合 KISS/DRY/YAGNI。

| 本轮验证 | 结果 | 证据 |
| --- | --- | --- |
| 真实命令、认证 HTTP、PostgreSQL 组合 gate | **67/67**，退出 0 | `.runtime/t4c1-resumed-postgres.log` |
| 结构化 PG 报告 | 原 62 项加本批 5 项全部通过 | `.runtime/streamer-lifecycle-create-f8220065-527f-42b2-b54e-9349542f1e61.json` |
| 历程/期间/结束合作/认证专项 | **82/82**，0 失败，退出 0 | `.runtime/t4c1-resumed-focused.log` |
| 语法、严格 UTF-8 无 BOM、diff-check | 全部通过 | 本脚本 Node 检查及工作树差异检查 |
| 迁移指纹 | 两份均与前述哈希一致 | 本轮重新计算 SHA-256 |

本批 5 项证明：认证与最小操作历史无写入；后补实际开播日冲突提示且修正后刷新消失、后续明确合作不误报；缺旧历史不自动导入；真实并发修改下资料/期间/操作为同一快照；数据库强制只读及查询错误不会返回空成功。日志中的 `25006` 与 `22012` 为主动故障注入，均有错误码、HTTP 500 和数据不变断言，不是未处理的失败。

本轮未重跑完整串行、dashboard 构建或视觉测试：只变更隔离验证脚本；前轮全量 **2785/0/2 条件跳过** 和构建通过不标成新结果。两条既有条件跳过未计入本轮 PG 67 项。临时容器已自动清理，无遗留 gate 容器；没有访问生产、执行真实映射或部署。

下一批按已确认计划接原抽屉的生命周期操作及失败恢复，继续使用本只读入口取得合作段与当前版本；不从当前标签猜历史。独立详情、工作量与整体验收仍待后续。
