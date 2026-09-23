# 主播全生命周期：T3b4 最近一次误归档撤销

日期：2026-09-23。状态 `T3B4_UNDO_LOCAL_VERIFIED`。T3 及整体仍 in_progress。未提交、未部署、未接 HTTP/页面。

## 批次边界

按 executing-plans 继续已确认 D23。本批先闭合最近一次误归档撤销，历史更正留下一批单独实现，不削减整体范围。实施树 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`，保留前批累计修改。

冻结 5 个源码/测试文件，根目录另记本文与 TODOS。仍不改生产迁移、数据单/采集写入、工作量口径；旧档案自动 legacy_import 继续等待明确授权，未执行。

## 实际变更

1. `src/domain/streamer-lifecycle.js`：原输入规范化增加 `undo_archive`，必需 targetOperationId/expectedRevision/requestId/reason，拒绝顺带传入姓名、品或归档开关。新增纯规则 `planStreamerUndoArchive`，只接受当前仍归档且最新生命周期操作恰为所指结束的情形。核对操作归属、版本前后值、期间及投影；用原结束命令重算预期变化，验证留痕完整且当前期间未被改动。缺历史、后续生命周期动作、不同目标或期间不一致返回 `STREAMER_UNDO_ARCHIVE_NOT_ALLOWED`。
2. `src/db/repositories/schedule-streamer-repository.js`：沿原资格独占锁、主播行锁、版本检查与同请求回执；锁定并按 after_revision 读取最新生命周期操作。仅恢复该次归档影响的合作/阶段结束字段和当前归档投影，同一事务写新版本及撤销留痕。不删除旧归档记录、不新建合作段、不把前值整份覆盖姓名/备注/品/排班/实际单据。末步 SQL 出错全部回滚。
3. `test/streamer-lifecycle-transition.test.js`：沿现有文件新增 18 项撤销测试，旧“未知动作”样本改为真正 unknown_action；覆盖 UUID、额外字段、后改基本资料、试播拒绝恢复、缺前后值、错误归属、投影/期间变化及输入不变。
4. `scripts/verify-streamer-undo-postgres.js`：新增 6 组真实仓储/SQL 场景；不 mock 关键成功步骤。用原基本资料仓储修改姓名/备注/品，验证撤销保留这些新值。故意缺失审计前值与直接改期间的 SQL 仅为受控异常夹具，不是历史更正功能。
5. `scripts/verify-streamer-lifecycle-create-postgres.js`：在原 27 组命令场景后追加撤销验证，共 33 组，复用一次性本地 PG 装配及报告。

旧 restore/create/update/archive 路由尚未统一切换，认证操作者尚待接入；当前内部命令不能独立上线。没有实现任意历史撤销，也没有把再次合作自动改成撤销。

## 验证结果

路径相对实施树。

- 纯规则四组 **122/122**，日志 `.runtime/t3b4-rules.log`；再加结构两组的专项 **129/129**，日志 `.runtime/t3b4-focused.log`，不重复相加计数。
- 创建/转阶段/再合作/结束/撤销组合 PG **33/33**，退出码 0；日志 `.runtime/t3b4-undo-postgres.log`，报告 `.runtime/streamer-lifecycle-create-49a5d0a0-0bbe-4186-a12b-f93cb13f60e3.json`。
- 原映射/资格/期间 PG **39/39**，退出码 0；日志 `.runtime/t3b4-existing-postgres.log`，报告 `.runtime/streamer-product-mapping-361a428f-6d23-4091-a971-ff26f8e48273.json`。
- 全量 Chrome 串行回归退出码 0：**2676 通过、0 失败、2 跳过**，共 2678 项，耗时 198.28 秒；日志 `.runtime/t3b4-full-serial.log`。跳过项为需独立数据库配置的 `isolated PostgreSQL: real route/service/repository/domain gate` 与 `screenshot backup: actual routes/services/repositories, encryption and PostgreSQL boundaries`，不计为通过，也不声称本轮已执行这两项。上列 33/39 组为另行执行的主播专项 PG 验证，不替代这两个独立 gate。
- 本批 5 文件 Node 语法、严格 UTF-8 无 BOM 验证通过；已跟踪仓储文件 git diff --check 通过。无前端改动，不把旧视觉结果当作本批浏览器验收。

新增 6 组 PG 分别证明：恢复相同期间 ID 且保留后来基本资料/品/未来排班/单据及原归档回执；重放旧撤销回执不覆盖后改资料、错误内容/版本/再次撤销拒绝；两个不同请求竞争只能一次成功；后续再合作及新结束后旧目标拒绝而最新目标恢复自身合作段；缺前值和未经留痕的期间变化明确拒绝且不半写；最后回执 INSERT 注入 SQL 失败全回滚，原请求重试和并发重放只保存一次。

本批未注入真实 HTTP 断连，不将数据库回执重试当作完整 API/页面验收。全新数据库中的异常夹具不表示线上存在相同损坏。两份迁移指纹仍与 T3b1 相同，本轮未变：migrations.js 为 `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6`；streamer-lifecycle-migrations.js 为 `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。

## 指纹与下一步

| 文件 | SHA-256 |
| --- | --- |
| src/domain/streamer-lifecycle.js | `69965dc30faa07eccd48c11702bd6d048d7a25bd0f6a2f429162399f247084be` |
| src/db/repositories/schedule-streamer-repository.js | `8eac6d69095e68ee6a60afc907bd0457f352d127ae3d298bc6780096b9c44235` |
| test/streamer-lifecycle-transition.test.js | `fb4ee71dc18fd118a578f24239a257d613e054c9eccb97f93ccd4476cd16c3b2` |
| scripts/verify-streamer-undo-postgres.js | `e3666b47e958733b450742f1680da2a23484a657e55c97c1c3843d5916fdcd53` |
| scripts/verify-streamer-lifecycle-create-postgres.js | `dcfb69a9242c1ff0af598c0fb9911086497508ae19066045df21aa307d77f999` |

本批关键风险是把“恢复归档前状态”误实现为整份旧档案覆盖。通过只返回/更新结束字段、重新校验完整期间、保留当前基本资料并用真实后改样本验证处理。KISS/YAGNI：只撤销最近一次已证实结束，不造通用回放平台；DRY：复用规范化、结束规则、事务和回执；SRP：纯规则负责可否恢复，仓储负责原子 SQL。

下一批历史更正，然后统一兼容 API/操作者及页面草稿验证。生产迁移、映射与部署仍另行授权；工作树保留累计实现，不宣称干净。根目录 docs 仍须在交付时显式纳入。
