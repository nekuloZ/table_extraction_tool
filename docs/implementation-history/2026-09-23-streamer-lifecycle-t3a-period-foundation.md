# 主播全生命周期：T3a 期间与留痕存储基础

日期：2026-09-23。状态 `T3A_PERIOD_FOUNDATION_LOCAL_VERIFIED`；T3 与整体目标仍 `in_progress`，本批不可单独发布。

## 边界与实际变更

用户“继续下一步”后，按 executing-plans 执行已批准实施契约。工作树仍为 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。保留 T1/T2 全部未提交修改，不搬动或覆盖其他工作树。

本批仅 5 个源码/测试文件，另更新本记录及根目录 TODOS：

1. `src/db/streamer-lifecycle-migrations.js`：沿既有迁移组追加合作段、阶段段、操作记录三表；组合外键保持阶段与主播归属一致，禁止级联删除记录。日期范围排斥采用闭区间，同一天相接算重叠，次日可接续；同主体最多一个 open 段。未知遗留边界明确保留 NULL，不按无限区间抢占后续日期。操作 UUID、结果版本和每主播一次 legacy_import 有数据库唯一约束，普通操作版本只加一，legacy_import 保持版本。
2. `src/domain/streamer-lifecycle.js`：纯日期、身份、期间重叠与父段包含校验；规范化到新对象、不修改输入；缺历史有明确 `STREAMER_HISTORY_INCOMPLETE`，不猜日期或把当前阶段套到历史。未知 legacy 标志由后续受控迁移/命令决定，本函数不是让客户端自由标记未知的接口。
3. `test/streamer-lifecycle-domain.test.js`：真实函数执行，覆盖严格日期、闰年、首末年、同日边界、阶段归属、重叠、当前段、未知历史、无副作用及非法输入。
4. `scripts/verify-streamer-periods-postgres.js`：在现有 fresh-isolated-database gate 内验证真实约束、迁移重放、事务失败与 SQL 读回到领域校验。不新增数据库环境或认证绕过。
5. `scripts/verify-streamer-lifecycle-postgres.js`：接入上述专属验证并明确输出范围；保留 T1/T2 既有验证。

没有切换旧创建/基本资料/归档/恢复 API，没有写 legacy_import 回填，没有推断旧合作日期，没有修改页面、采集、公式或工作量查询。结构中存在操作表不等于请求重试业务已实现：同内容重放、不同内容拒绝、提交结果未知、撤销归档仍需 T3b 实际命令验收。

## 分层验证

以下路径均相对实施工作树，除非明确注明根目录文档。

- 纯规则 `node --test test/streamer-lifecycle-domain.test.js`：**34/34** 通过。
- 相关回归 `node --test test/streamer*.test.js test/schedule*.test.js test/db-shape.test.js test/migration-groups.test.js`：**511/511** 通过，无跳过；日志 `.runtime/t3a-focused.log`。浏览器变量固定 Google Chrome，沿用已可执行的测试环境。
- 首轮隔离 PG 在第 6 个新场景的测试夹具创建处失败：只提供 name 的合成主播违反旧 `schedule_streamers_room_ids_check`。给测试夹具补齐 `room_ids=ARRAY[1]`，未改业务约束。失败日志 `.runtime/t3a-postgres.log` 与 JSON `streamer-product-mapping-49208e64-5861-4c15-b010-23f0e6fe27f8.json` 保留。
- 修正夹具后 PG **38/38** 通过，日志 `.runtime/t3a-postgres-rerun.log`。随后补真实 SQL 读回与行锁内领域校验，最终命令 `node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-postgres.js`：**39/39** 通过、退出码 0，含原 29 组 + 本批 10 组。最终日志 `.runtime/t3a-postgres-final.log`，机器报告 `.runtime/streamer-product-mapping-67f51cc3-24be-4f2b-96d4-18cdf0f911fc.json`。
- 全量 Chrome 串行回归 `npm run test:serial`：**2588 通过 / 0 失败 / 2 条件跳过**，总计 2590 tests，退出码 0，约 227.8 秒；日志 `.runtime/t3a-full-tests-chrome.log`。跳过的是未提供专用 PG URL 的账号对标与截图备份测试，本批未执行这两个独立 PG gate，不能将其算作通过；主播生命周期 PG 已在上述专用 harness 独立运行。
- `git diff --check` 通过；本批 5 文件严格 UTF-8 解码、无 BOM/行尾空白检查通过。新文件未跟踪，故额外执行字节及行尾检查，不仅依靠 git diff。

数据库验证分别包含：启动不伪造历史；闭区间排斥；阶段组合外键与禁止删除；未知历史与 open 唯一性；必填/无穷日期/阶段枚举；操作 UUID/版本/legacy 唯一性；档案、合作、阶段、留痕写入后 SQL 失败全部回滚；可延迟排斥在 COMMIT 失败后回滚；真实 SQL 日期及 BIGINT ID 交给纯规则，阶段越出父段后行锁事务回滚；完整迁移重放两次保留已有期间、档案、排班与品映射。

阶段日期包含父段、open 父子状态的一致性不是跨表 CHECK，必须由后续命令在同一档案行锁内调用纯规则；本批验证了该组合，但**没有**接入旧保存链路。合成 SQL 通过不等于生命周期 HTTP、浏览器或生产业务验收。本批无 UI 改动，未另做视觉检查/前端构建，不引用上批视觉结果冒充本批新验收。

## 文件指纹

均为 SHA-256，记录未提交实现的确切内容：

| 文件 | SHA-256 |
| --- | --- |
| src/db/streamer-lifecycle-migrations.js | `02e3159b816e4e3ff546c169b1207d72a9a6e878abc9ac74d56860132a1824e8` |
| src/domain/streamer-lifecycle.js | `802537a1e828e79d8f57cdda6d717e4e436a4d344ff13ed55594d6a5ddc714bb` |
| test/streamer-lifecycle-domain.test.js | `156aaa7462eb2d362822b2ab55daf7c4628af86e0826d6ab00fef58ff2c819f9` |
| scripts/verify-streamer-periods-postgres.js | `3d57f2be9e14f305560a52b217f3c215522d847788000f46c7a67ca2ccba6f98` |
| scripts/verify-streamer-lifecycle-postgres.js | `81363366a194c2f7767ba0d7b3915145d2068fa918efa53593da38de5d70a326` |

## 原则、风险与下一步

KISS/DRY：复用原迁移 runner、事务及 PG harness，不建立通用历史平台。SRP/SOLID：SQL 负责持久约束、纯领域函数负责日期和归属规则，后续命令只编排一次事务。YAGNI：不加工资、排班工时或采集准入逻辑。

下一批 T3b：接一次遗留状态留痕与原子命令；保持历史日期未知、不按旧字段名猜测；统一创建、转阶段、结束、再次合作、更正、撤销和旧兼容入口，补齐版本/请求重试、并发、结束日事实冲突及响应丢失测试。再接 T4 页面和草稿基准。工作量始终按实际数据单，不能改为排班统计。

未提交、未生产映射或部署；现有工作树仍包含累计实现，不宣称干净。根目录规范文档仍受 ignore 影响，统一发布时必须显式纳入交付。
