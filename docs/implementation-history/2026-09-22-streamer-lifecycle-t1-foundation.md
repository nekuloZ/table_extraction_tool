# 主播全生命周期：T1 品关联与映射基础

日期：2026-09-22。状态：`T1_FOUNDATION_LOCAL_VERIFIED`，整体 `in_progress`；不是 T1–T2 整批完成，不可单独发布。

## 基线与范围

- 独立工作树：`E:/Seafile/Jarvis/projects/table-extraction-tool/.runtime/streamer-lifecycle-20260922`。
- 分支 `codex/streamer-lifecycle-20260922`，起始 `131d1585da3e1971104e302efdd72f7a41bd4e8f`；无本轮提交。保留 1.1.300 实时刷新、旧 OCR 草稿和账号迁移重放修复。
- 根目录仍为旧 `codex/ocr-data-fixes` / `10d922a`，无关未跟踪文件及所有其他工作树均保留。规范文档只改项目根 docs，不复制任务树文档。
- 执行 `executing-plans`，顺序实施、不使用并行代理。新任务树写入需受控升级权限；使用 apply_patch，不改变全局 ACL/Git 配置；node_modules junction 复用本机已有依赖。

源码/测试共 9 文件：

1. `src/db/streamer-lifecycle-migrations.js`：仅追加品关系、房间可空品外键、一次映射回执及唯一约束。
2. `src/db/migrations.js`：在依赖之后追加迁移组，不修改旧迁移。
3. `src/domain/streamer-product-mapping.js`：严格完整 manifest、稳定排序/摘要、源集合和字段差异；不按姓名/旧房间推断。
4. `src/db/repositories/streamer-product-mapping-repository.js`：复用 withTransaction，默认只读；资格锁→配置表短锁→最新核对→映射/revision/回执同事务。
5. `scripts/apply-streamer-product-mapping.js`：默认 dry-run，显式 apply、UUID、确认摘要；独立环境变量，不自动读取生产 DATABASE_URL、不跑迁移、不输出凭据。
6. `scripts/verify-streamer-lifecycle-postgres.js`：复用已有临时库 harness，合成 42 主播（26 归档）、5 房间和 2 品。
7. `test/streamer-product-mapping.test.js`：真实规则与 CLI 参数测试。
8–9. `test/migration-groups.test.js`、`test/db-shape.test.js`：同步新组期望，保留既有断言。

## 验证

```powershell
node --test test/streamer-product-mapping.test.js test/migration-groups.test.js test/db-shape.test.js test/migrate.test.js test/schedule-repository.test.js test/schedule-service.test.js test/schedule-streamer-identity.test.js test/schedule-readiness.test.js test/account-product-period.test.js
node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-postgres.js
node scripts/apply-streamer-product-mapping.js --help
```

- 定向回归 98/98，0 失败、0 跳过；CLI help 成功。不等于全量测试。
- PostgreSQL 10 组通过：旧结构升级、默认只读并实际拒绝写、源新增/缺少/版本/名称差异、目标已经初始化、真实中途 SQL 失败回滚、旧配置写入等待后重验、资格锁超时、同请求并发一次提交、原请求恢复及新请求不能再次初始化、真实外键/关系唯一/一次初始化约束、完整 migrate 重跑两次不覆盖映射或后改资料。
- 两连接竞争通过 pg_stat_activity 观察真实 Lock 等待，不用固定 sleep 模拟锁成功。T2 全部写入口协调仍未接入，不据此宣称排班并发资格已全部修复。
- 首次 PG 9 组通过，第 10 组精确比较失败：样本插入旧 `room_ids` 却未填 `room_names`，旧启动迁移按原规则补缓存并更新 updated_at。修正样本到旧 API 的正常字段形状后 10 组通过；没有删精确断言或改旧迁移。首轮报告 `streamer-product-mapping-postgres.json` 保留；最终 `streamer-product-mapping-4d5a80f4-d653-4ed3-b241-fa1c885a3b5c.json` 位于任务树 `.runtime/`。
- 数据未变断言包含主播/房间全部字段、映射/回执，以及已存在的排班与历史截图。尚未在此 gate 装配真实工作量查询、采集或新页面；这些由后续批次验证，不扩大本次证据含义。
- 临时 PostgreSQL 由 harness 结束清理，不读取/写入生产。新增测试起初仅因新模块未创建而失败，不称为线上故障复现。

## 使用与未完成边界

- dry-run 的完整源字段为 ID、名称、主播当前阶段/归档/旧房间、revision、房间原品文本及完整品字典；不读取工资、备注或认证凭据。任何范围对象增删、这些字段/revision 变化均停止。
- apply 使用原 manifest 和独立 operationId，并要求匹配 dry-run 摘要；数据库内重新核对，预览不授权免检。启动迁移不执行映射。已提交同 ID/摘要只返回原回执（`replayed=true`），它不是当前资料；同 ID 不同内容拒绝。再次初始化即使换 UUID 也拒绝。
- 原文本品列和主播旧房间列暂保留；T2 统一消费者后才切换新规则。房间 5 可空并保留历史，但本子批尚未实现空品排班禁用。
- 正式 42 位已确认清单还需转换为严格 manifest 并核对原始阶段字段与源版本；合成样本不是它的替代，不猜中文阶段标签对应的历史 enum。
- 下一步：完成上述正式清单核对，接 T2 的字段读取、前后端候选/readiness、改品影响检查和所有排班保存入口同事务校验。已知旧迁移仍要求非空 room_ids，切换新建按品档案时必须一并核对其兼容边界，不能仅去掉表单控件。
- 合作期间与遗留状态留痕在 T3 追加，详情/工作量在 T5–T6；本轮无新 HTTP、无前端视觉、无完整构建/浏览器、无工资公式/采集修改、无生产映射或部署。

KISS/YAGNI：仅本模块一次初始化，不造迁移平台；DRY：复用迁移 runner 和事务/PG harness；SRP：规则、SQL 和命令行分开。规范根文档仍受已有 ignore 规则影响，未纳入 Git 提交，交付前必须显式处理。
