# 主播全生命周期：T2b 主保存链路与并发保护

日期：2026-09-23；状态 `T2B_PRIMARY_WRITE_LOCAL_VERIFIED`，整体仍 `in_progress`，不可单独发布。

## 范围与实现

代码仅在 `.runtime/streamer-lifecycle-20260922` / `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`；保留 T1/T2a 未提交修改。规范文档仍在根 docs。

- 新增 `schedule-eligibility-repository.js`，复用现有 `withTransaction`：排班共享锁、主播/房间配置独占锁，等待结束后使用同一连接重新读取品资格。真实锁等待超时返回 `SCHEDULE_ELIGIBILITY_BUSY`；回滚失败和提交结果未知保留原错误。
- `schedule-mutation-repository.js` 主原子链的新建、修改、更正统一资格检查；同一主播、房间、日期和起止时间的未取消原引用允许保留，变动位置则重新检查。
- 主播仓储新建/修改/归档/恢复/删除接配置锁；已映射主播的基本资料保存不再依赖旧房间绑定。改品和房间改品只阻止本次新造成的未来排班冲突；归档保留未来班次并返回提示。
- 房间 `productId` 写入校验字典及 `expectedRevision`；映射仓储复用同一锁键；service 透传相关字段，移除会提前否定按品资格的旧 roomIds 预检查。
- 补资格仓储单测，更新现有仓储/服务测试，扩展既有隔离 PG gate；未重写表单或新建测试平台。

## 验证证据

- 全部 `test/schedule*.test.js`、`test/streamer*.test.js` 加 `test/db-shape.test.js`、`test/migration-groups.test.js`：**447 通过、0 失败、0 跳过**。前期 mock 未识别新增锁 SQL、旧房间资格断言失败均已按新契约修正，未以放宽生产校验解决。
- `node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-postgres.js`：**22 组通过**，包含原 14 组。最终报告位于任务树 `.runtime/streamer-product-mapping-3a8addde-3700-457f-a84c-be3d65a69b7c.json`。
- 新 PG 场景实际调用 service create/importGroups/applyOperations/copyDay 与仓储：稳定身份保存、资格不符拒绝、批量与导入全量回滚（包括被替换原班次恢复）、两侧配置冲突、归档保留、等待后读取最新归档/未来班次、两个共享写事务并行且配置等待两者、真实 3 秒锁超时无插入。
- 并发测试通过 `pg_stat_activity` 确认真实锁等待，不用固定延迟冒充竞争，不 mock 核心 SQL 成功。全部为临时隔离数据库合成样本，不表示生产 42 位主播映射已生效。
- `git diff --check` 通过。未运行全量 npm test、构建、HTTP/浏览器和生产验收；未提交、未部署。

## 未完成与下一批

1. 旧 `schedule-repository.js` 仍有重复的 create/update/correct/replace/apply/copy 写 SQL；实际 service 主路径使用新原子链，但直接调用旧兼容入口仍未统一保护。已请求确认将这些入口转接到现有原子链、删除相应重复 SQL；确认前不重构或声称全部写入口通过。
2. readiness 判定与前端候选尚未切换；按品创建仍需处理旧 room_ids 非空约束，生命周期新命令、工作量、草稿和详情继续按 T3–T7 实施。
3. 采集、实际直播数据单、公式和人事工作量口径未修改。本批排班资格不是工时来源，也不接入采集准入。

KISS/YAGNI：本模块小型事务协调，不引入通用锁平台。DRY/SRP：复用事务与纯资格规则，持久化协调留在仓储；旧重复 SQL 尚未清除，不提前宣称复用收口完成。
