# T3b6b-1：普通资料编辑与生命周期隔离

日期：2026-09-23。状态：`T3B6B1_LOCAL_VERIFIED`（续批已补齐旧 gate），不是全生命周期已完成或已发布。

实施树：`E:\Seafile\Jarvis\projects\table-extraction-tool\.runtime\streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，累计基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。保留累计未提交改动，没有清树、提交或部署。

## 范围与变更

T3b6b 旧入口切换按可验证边界拆批。本批实际修改 8 个源码/测试文件，以及根 TODO 和本记录；冻结清单中的 `verify-streamer-eligibility-postgres.js` 未修改。

- `src/domain/streamer-lifecycle.js`：新增 `normalizeStreamerBasicUpdate`，校验姓名、备注、品；同值的旧阶段/日期/归档字段允许携带但不产生写字段。实际变化返回 `400 STREAMER_LIFECYCLE_ACTION_REQUIRED`。旧 `trial_abandoned` 不能借同为 trialing 的显示投影偷偷归档。
- `src/services/schedule-service.js`：普通编辑不再调用带有默认全职、日期及房间推断的旧创建归一化；保留原版本冲突优先检查。原请求的兼容字段仍传至仓储锁内复核。
- `src/db/repositories/schedule-streamer-repository.js`：资格独占锁及行锁内再校验版本与字段；SQL 只写姓名、备注、revision，品另用既有同事务保护。旧房间引用、生命周期投影、期间及操作留痕不由普通编辑改写。保留别名、改品未来排班冲突与回滚规则，移除失去调用的旧房间编辑助手。
- `test/streamer-basic-update.test.js`：新增 10 项服务回归。`test/schedule-service.test.js`：旧“普通编辑改变日期”的期望改为同值兼容，仓储替身保留非基本字段。
- `scripts/verify-streamer-lifecycle-api-postgres.js`：追加 6 组真实 HTTP/认证中间件/服务/仓储/PG 场景，覆盖保存、旧投影、直接仓储绕过、CAS、先读取后发生生命周期变化、末步 SQL 故障回滚、认证与别名冲突。
- `scripts/verify-streamer-lifecycle-create-postgres.js`：更新报告范围。
- `scripts/verify-wave-1.5-readiness-guards.js`：旧房间输入不再实际移除主播房间；账号设置夹具改用现有稳定 accountIds / futureFrom。此附加 gate 尚未验证完成，见下方失败记录。

未改创建、归档、恢复和预览入口；这些旧写入口仍待下一小批统一。未改前端、认证规则、采集、原数据单、公式或工作量；不自动 legacy_import、不执行生产映射。测试中仅插入明确的合成旧状态档案，检查普通编辑不会自动生成其期间。

## 验证证据

以下路径相对实施树。通过数不相互累加。

| 验证 | 结果 / 日志 |
| --- | --- |
| 修复前新增回归 | 10 项中 9 失败、1 通过；`.runtime/t3b6b1-red.log` |
| 初次相邻回归 | 55 通过、1 失败；旧测试仍要求普通编辑改变日期，按已确认契约修正；`.runtime/t3b6b1-focused-initial.log` |
| 编辑及相邻专项 | **56/56**，退出 0；`.runtime/t3b6b1-focused.log` |
| 命令＋HTTP PostgreSQL | **54/54**，退出 0；`.runtime/t3b6b1-command-postgres-final.log`；报告 `.runtime/streamer-lifecycle-create-7720f3ca-9119-4deb-ab2c-722f02908bb6.json` |
| 原映射/资格/期间 PostgreSQL | **39/39**，退出 0；`.runtime/t3b6b1-existing-postgres.log`；报告 `.runtime/streamer-product-mapping-da6f8a4b-5587-4df5-993d-54cb21b1e78b.json` |
| 旧主播身份 PostgreSQL | 退出 0；`.runtime/t3b6b1-legacy-identity-postgres.log` |
| Chrome 全量串行（含构建） | **2736 通过、0 失败、2 条件跳过**，共 2738 项，220.22 秒，退出 0；`.runtime/t3b6b1-full-serial.log` |
| 静态检查 | 8 文件 Node 语法、严格 UTF-8 无 BOM 通过；4 个已跟踪修改文件 diff-check 通过 |

全量跳过的是独立 PostgreSQL route/service/domain gate 和截图备份 PostgreSQL/encryption gate；未计通过。本批另跑主播专项不能替代这两项。无本批 UI 改动，不把全量中的原组件测试当作新生命周期页面验收。

命令 PG 首轮在不存在的品断言写成 HTTP 400；真实既有契约是 `409 SCHEDULE_PRODUCT_CONFLICT`（assertProductIdsExist）。修正测试预期后通过，未改变生产规则；首轮日志 `.runtime/t3b6b1-command-postgres.log` 保留。预期注入的 `gate lifecycle audit failure` / `gate basic product failure` 日志对应真实回滚断言，不是成功路径故障。

## 首轮暂停点：附加旧 readiness gate（续批已解决）

1. `.runtime/t3b6b1-legacy-readiness-postgres.log`：旧脚本向仓储传 `accountNames`，现有入口使用 `accountIds`，因此未发生预期的账号移除拒绝。失败在主播编辑之前。
2. 同文件夹具改用稳定账号 ID 后，账号占用拒绝已通过，但 `.runtime/t3b6b1-legacy-readiness-final.log` 仍退出 1：第 174 行断言旧 `account_names` 为两项，实际该旧列仅一项。只读核对 `findRoomById` 同时返回旧列和按 `schedule_room_accounts` 生成的 `live_accounts`；当前 updateRoom 写关系表，不回填旧列。
3. 按 executing-plans 的重复验证失败停止规则暂停，不继续修改断言来强行通过。后续需核对并改为稳定账号关系的读回断言（同时验证拒绝前后关系未变），再完成该脚本剩余主播编辑/归档/恢复步骤。本批未将此 gate 标为通过。

这属于目前定位到的过期验收脚本契约，不据此断言线上账号丢失，也不改房间生产实现。该脚本在本批之前已使用旧字段；当前修改未完成验收，应与本功能一起留在实施树，不可作为发布依据。

## 用户确认后的续批结果

用户确认“继续下一步”后，仅修改既有 `scripts/verify-wave-1.5-readiness-guards.js` 与根 TODO/本记录，没有修改业务源码或迁移。先验证拒绝前 `live_accounts` 的稳定 ID、名称与关系表对应，再比较拒绝前后完整房间投影（含 revision 和旧列）、关系表行及全部排班行均不变。不是删除账号占用断言，也不是把旧列强制回填成测试期望。

- 旧 readiness PostgreSQL 完整脚本退出 0，继续执行到主播编辑、归档和恢复断言：`.runtime/t3b6b1-legacy-readiness-resumed.log`。这里只证明尚未切换的旧归档/恢复行为未被本批编辑改动破坏，不代表它们已转接生命周期命令。
- 主播编辑及相邻专项再次 **56/56**，退出 0：`.runtime/t3b6b1-resumed-focused.log`。
- 命令＋HTTP PostgreSQL 再次 **54/54**，退出 0：`.runtime/t3b6b1-resumed-command-postgres.log`；报告 `.runtime/streamer-lifecycle-create-289c58cc-d8d9-4ea5-96f3-4b366441f374.json`。
- 原资格/期间 PostgreSQL 再次 **39/39**，退出 0：`.runtime/t3b6b1-resumed-existing-postgres.log`；报告 `.runtime/streamer-product-mapping-7f75ab57-5c97-47b4-a4e3-51e541cb083a.json`。
- 脚本 Node 语法、UTF-8 无 BOM、diff-check 均通过；脚本 SHA-256 `e3e3053a0a9b708d9aa3b360500b4711aa2378cf326dcaab33a97fc88415f6a9`。
- 续批未重跑全量构建/浏览器；上表 **2736/0/2** 是首轮记录，不冒充本次新运行。续批只有测试脚本变更，生产源码未变，两份迁移指纹重新核对一致。

KISS/DRY：沿用实际 repository 返回和同一关系读取，不新建验收框架；拒绝后数据保持不变的断言比只比较名称更完整。前述失败日志保留，暂停点已解除。

## 下一步与不变边界

继续 T3b6b 后半的创建/归档/恢复入口统一；页面和工作量仍在后续计划中。自动旧档案留痕继续暂停，需原先要求的明确授权；不因本批测试通过而放行生产。未提交或部署，累计工作树保留。

两份迁移未改：`migrations.js` SHA-256 `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6`；`streamer-lifecycle-migrations.js` `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。

KISS/YAGNI：只收窄基本编辑，不另造状态机或整体重写。DRY：服务与锁内复用同一规则，沿用资格事务和别名保护。SRP：领域判字段、服务适配错误、仓储负责锁与持久化；普通保存不再承担生命周期变更。
