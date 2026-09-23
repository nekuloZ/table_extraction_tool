# 主播全生命周期：T2b 兼容写入口收口

日期：2026-09-23。状态 `T2B_COMPATIBILITY_WRITE_LOCAL_VERIFIED`；整体仍 `in_progress`，不可单独发布。

## 授权与边界

用户在上一批“是否把旧兼容入口统一转接原子保存链、删除重复 SQL”的推荐方案之后确认“继续下一步”。本批按 executing-plans 顺序实施，代码仅在 `.runtime/streamer-lifecycle-20260922` / `codex/streamer-lifecycle-20260922`，保留前批未提交修改；不动根旧分支业务代码。

未修改前端候选、readiness 判定、生命周期新命令、实际工作量、采集上传、字段公式；未提交、生产映射或部署。

## 6 个代码/测试文件

1. `src/db/repositories/schedule-repository.js`：移除重复新建/更新/更正/批量/替换/复制 SQL，兼容方法转接现有 mutation 命令。保留返回结构、导入 source、更新原 source、缺记录返回空、显式 revision 冲突、空来源不清目标；复制传递 streamer_id/account_id 及显示快照，不按姓名补身份。日/周复制共用最小适配函数，先取得全部源行再替换目标。
2. `src/db/repositories/schedule-mutation-repository.js`：兼容整日复制在同一连接读取房间并建立来源/目标全天范围锁；按 entry ID 取锁之后再读取原范围。原删除命令增加 `deleteAssociatedSheets` 选项，默认保留主链原行为，兼容入口显式 false，不能因复用扩大到删除实际数据单。
3. `test/schedule-repository.test.js`：同步稳定 ID 和事务锁夹具，保留原导入回滚、空复制、修正审计、展示改名不动归属断言。
4. `test/schedule-deletion-contract.test.js`：修正旧文本测试的函数签名定位；新增两个实际命令执行测试，分别验证默认关联删除顺序、兼容入口不删除数据单。
5. `scripts/verify-streamer-eligibility-postgres.js`：追加 6 组真实兼容入口场景，未 mock 内部 SQL 成功。
6. `scripts/verify-streamer-lifecycle-postgres.js`：报告范围更新为主链和兼容仓储已验证，明确 HTTP、前端/readiness 未验收。

## 验证与问题处理

- 旧 mock 首轮未识别新锁 SQL，补齐精确夹具后仓储测试通过；未放宽生产资格规则。
- 相邻回归曾为 446/447：唯一失败是旧删除测试用 `async deleteEntry(id, expectedRevision)` 全签名找不到增加参数后的函数。修正定位，并增加实际执行断言，最终 **449/449，0 失败、0 跳过**。
- 执行范围：`test/schedule*.test.js`、`test/streamer*.test.js`、`test/db-shape.test.js`、`test/migration-groups.test.js`。没有声称全量 npm test 通过。
- 隔离数据库最终 **28 组通过**，保留前批 22 组。报告为任务树 `.runtime/streamer-product-mapping-90489b3f-8f9d-421f-994e-14e2ae2a7462.json`。
- 新场景覆盖直接仓储新建/更新/更正、稳定 ID 与审计；旧版本和不符合资格拒绝；批量删除后新增失败整体恢复；导入替换失败恢复原行；日/周复制字段保持、空来源与归档拒绝；单独及批量删除排班后实际直播数据单仍在、仅按原 FK 置空 schedule_entry_id；复制等待配置独占锁后读取新归档状态。
- `git diff --check` 通过；任务树累计 24 个变动源码/测试文件 UTF-8 无 BOM。核查 schedule-repository 已无排班 INSERT/UPDATE/DELETE SQL，相关写入集中在现有 mutation 模块。
- 未运行实际 HTTP、前端构建、桌面/手机浏览器或生产业务验收；合成隔离样本不是正式主播映射已生效。

## 原则与后续

DRY/KISS：兼容层只保留参数和返回值适配，事务、资格和写 SQL 复用原实现。SRP：适配与命令分工清楚。YAGNI：没有新建通用写入框架或重写服务。关键挑战是两种删除入口历史语义不同，因此显式保留差异并用真实数据单验证，而非机械替换。

下一批继续 T2 的 readiness 与前端候选，复用已建品资格契约样本，保护历史归档回显和发送配置。随后仍需按原计划完成按品创建约束、T3–T7、正式映射复核及统一发布验收；本批不代表主播全生命周期已经交付。
