# 主播全生命周期：T3b2 转阶段与再次合作

日期：2026-09-23。状态：`T3B2_TRANSITIONS_LOCAL_VERIFIED_LEGACY_IMPORT_PAUSED`。T3 及整体仍 `in_progress`。未开放 HTTP/页面，不可单独发布。

## 范围与授权边界

独立实施树：`.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。沿 executing-plans 分批推进，保留前批累计未提交修改。

原定三项为旧档案一次 `legacy_import`、`change_stage`、`resume_cooperation`。安全审核拒绝了自动旧档案留痕迁移的写代码操作，相关补丁未执行；已向用户请求明确授权“仅本地开发及隔离测试，生产另行确认”。在收到答复前，该项暂停，不重试绕过。不修改既有迁移，也不声称本批完成旧档案留痕。

继续完成与其独立的两个命令，限定 5 个源码/测试文件，另更新根目录本文和 TODOS。不接结束合作、历史更正、撤销，不切 API/页面，不改采集或工作量。数据库测试中的固定归档/未知日期样本仅构造前置条件，不是旧档案迁移或结束合作命令验收。

## 实际变更

1. `src/domain/streamer-lifecycle.js`：就地复用 UUID、品 ID 规范化；新增两个动作的严格输入与纯期间规则。转阶段限当前开放合作段，生效日前一天结束旧阶段；同日、倒序、同阶段及未知当前历史拒绝，不猜日期。再次合作只接受已关闭合作，新增明确起点，旧未知日期继续标待核对。拒绝额外姓名、归档开关或客户端 actor。
2. `src/db/repositories/schedule-streamer-repository.js`：两个命令沿资格独占锁、主播行锁和同一事务保存。复用创建命令的回执读取、新合作段插入与操作留痕；同 UUID 同规范化请求先回放原回执，不用旧数据覆盖新资料。不同内容拒绝，陈旧版本拒绝。再次合作只更换显式品归属、更新当前生命周期投影，保留旧期间、备注与现有未来排班，返回待查看排班。回执日期使用数据库 `to_char`，避免 DATE 被 JSON 时区转换错日；旧读取默认行为不变。
3. `test/streamer-lifecycle-transition.test.js`：24 项真实纯规则回归，涵盖日边界、闰年、目标归属、未知历史、活动状态、重叠、必填/额外字段和输入不可变。
4. `scripts/verify-streamer-transitions-postgres.js`：在现有新建 gate 的新鲜隔离库追加 9 组真实 SQL/仓储验证，不把核心保存步骤 mock 成成功。不同请求同版本竞争只提交一次；末步操作记录 INSERT 注入 SQL 失败，检验转阶段及再次合作的档案、品、期间和回执全部回滚，原请求随后可重试。
5. `scripts/verify-streamer-lifecycle-create-postgres.js`：组合原 11 组创建与新增 9 组流转验证，共 20 组，复用同一隔离库装配与报告。

目前仍是未接路由的内部命令。旧普通保存、归档、恢复入口要在 T3 后续统一切换；认证操作者由服务层传入、完整 HTTP 断连与重试均未验收，不把数据库回执测试当作 API 验收。

## 验证与证据

下列路径相对实施树。

- 规则及结构：`node --test test/streamer-lifecycle-transition.test.js test/streamer-lifecycle-create.test.js test/streamer-lifecycle-domain.test.js test/db-shape.test.js test/migration-groups.test.js`，**90/90** 通过，日志 `.runtime/t3b2-focused.log`。
- 创建及流转 PG：`node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-create-postgres.js`，**20/20** 通过、退出码 0；日志 `.runtime/t3b2-transitions-postgres.log`，报告 `.runtime/streamer-lifecycle-create-5f3129a7-bdd9-40fa-80aa-8e30d699d1b8.json`。
- 原 T1–T3a PG：`node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-postgres.js`，**39/39** 通过、退出码 0；日志 `.runtime/t3b2-existing-postgres.log`，报告 `.runtime/streamer-product-mapping-39265304-1ceb-47d6-b9e9-94834bb52557.json`。
- 全量 Chrome 串行回归 `npm run test:serial`：**2637 通过 / 0 失败 / 2 条件跳过**，共 2639 tests，退出码 0，约 210.4 秒；日志 `.runtime/t3b2-full-serial.log`。两项跳过为账号对标、截图备份的专用 PG 条件测试，不声称本批执行了这两套独立 gate；主播相关两套 PG 已如上单独通过。
- 五个本批文件 Node 语法、严格 UTF-8 无 BOM 检查通过；`git diff --check` 通过。本批没有前端变更，不声称做了新的视觉或构建验收。

首轮 PG 测试在新增未来排班夹具因遗漏 `room_name_snapshot` 必填列失败；按原表契约同时补齐房间和主播名称快照后重跑通过，没有放宽数据库约束或修改业务逻辑掩盖失败。

专项验证还包括：重放旧回执不改后来基本资料、不同目标不能复用 UUID、缺品无半写、未知旧闭合历史不被补假日期、未来排班原行不变、完整启动迁移重复两次不改新命令结果。没有执行旧数据自动迁移，没有连接生产库。

## 本批指纹（SHA-256）

| 文件 | SHA-256 |
| --- | --- |
| src/domain/streamer-lifecycle.js | `c4d825fa7d83ef783c23b6f117efa655f6daf437759c7b21aaa997a73d82a514` |
| src/db/repositories/schedule-streamer-repository.js | `d722e968810965ef9b6d969a7ff7f9c434dc2369989d2b5f92d0703db34f8a6d` |
| test/streamer-lifecycle-transition.test.js | `95ad9d60783343a2f38a9528541dc8f82848e52e9152c491ad3ab44c91e7bb5c` |
| scripts/verify-streamer-transitions-postgres.js | `df035ed39580bf36e6612df7399163121ecc5baedd4e8f45615574b82bccd0b0` |
| scripts/verify-streamer-lifecycle-create-postgres.js | `f71519aca9c776397cfdd6b6fd74c0d4ef933946cf8153abd43ccd9cb3c0a052` |

旧 `streamer-lifecycle-migrations.js` 指纹仍为 `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`，与 T3b1 相同。

## 原则及下一步

KISS/DRY：在原仓储复用事务、身份保护、品校验和回执，不新建命令框架。SRP/SOLID：期间规则独立纯函数，仓储负责原子持久化。YAGNI：不增加工资、自动生效任务或采集准入；保留未知而非补造历史。

下一批继续结束合作/归档的实际数据单冲突检查，再处理历史更正、撤销及统一旧入口。旧档案自动留痕单独等待明确开发授权；生产迁移、映射、部署仍须另行确认。本批未提交、未部署，工作树保留累计实现，不宣称干净；根目录 docs 被 ignore，交付时须显式纳入。
