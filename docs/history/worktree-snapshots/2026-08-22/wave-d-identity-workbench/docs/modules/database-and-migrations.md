# 数据库与 migration

更新日期：2026-08-14

## 1. 模块职责

本模块管理 PostgreSQL 连接池、迁移组、repository 注入和事务边界，为业务模块提供持久化能力。

只负责：

- 创建 `pg` 连接池并注入各 repository。
- 按固定 migration group 顺序展平 SQL，并在单个事务中执行。
- 提供共享 `withTransaction(pool, operation)`，保证 `BEGIN`、`COMMIT`、失败 `ROLLBACK` 和 client release 成对发生。
- 维护 repository 的数据库形状约束和 migration 测试入口。

不负责：

- 计算业务指标、编排 HTTP 响应或承担前端状态。
- 将生产数据库连接串写入文档、测试或浏览器插件。
- 将“本地迁移命令执行”误报为生产发布完成。

## 2. 结构与边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| database factory | `src/db/index.js` | 创建最大 10 连接、30 秒 idle timeout 的 pool，并暴露 repository 集合 |
| migration definitions | `src/db/migrations.js` | 定义 migration group 和 SQL 列表 |
| group validator | `src/db/migration-groups.js` | 校验非空、唯一 group 名并展平迁移 |
| migration runner | `src/db/migrate.js` | 用共享事务按 `MIGRATIONS` 顺序执行 |
| transaction helper | `src/db/repositories/transaction.js` | 统一事务、回滚和连接释放 |
| repositories | `src/db/repositories/*` | SQL、行形状、并发条件和必要事务 |

当前 migration groups 为：`snapshots`、`schedule`、`live_data`、`daily_handoffs`、`qianchuan_data`、`qianchuan_materials`、`capture`、`browser_sessions`、`competitors`、`collaboration`、`quick_replies`、`sheet_lifecycle`、`sheet_input_versioning`、`sheet_day_projection`。

## 3. 核心规则

- migration group 名必须唯一、每组必须包含非空 SQL；`MIGRATIONS` 是按 group 顺序展平后的唯一执行序列。
- `migrate(pool)` 将整个序列交给 `withTransaction`。任一 SQL 失败时回滚，client 必须释放。
- repository 需要事务时必须复用 `src/db/repositories/transaction.js`，不能新增同名或手写的平行事务封装；`db-shape` 测试会检查该边界。
- 数据单等并发写入通过 repository 的 revision 条件完成，service 在条件更新未命中时返回冲突而不是静默覆盖。
- 数据单输入/指标版本分别存于 `sheet_input_versions`、`sheet_metric_versions`，OCR 预览存于 `sheet_ocr_previews`；旧完成记录以 `legacy_snapshot` 确认版本保留，不将它伪造为新插件或 OCR 输入。
- 数据单迁移必须先执行预检：无法唯一回填稳定身份、输入或证据归属时零写入主版本并输出清单；不得同名、首条或时间相邻回退匹配。
- 迁移定义应以可重放、兼容已有库为目标；新增或调整 migration 时必须用可丢弃数据库验证，不得指向生产库。

## 4. 测试与验证

```powershell
node --test test\db-shape.test.js test\migration-groups.test.js test\migrate.test.js
```

当前 Wave 2 还需完成临时 PostgreSQL Gate；本机可先运行：

```powershell
npm run verify:competitor-collection:postgres:local
```

`W2-PG1/PG2/PG4`、N/N-1 migration replay 与真实生产库验证均尚未完成；生产历史数据完整性为 `unknown`，不得把本地 migration 或 build 视为发布完成。

## 5. 新功能添加指南

1. 先确定数据属于既有 repository 还是新模块，并写清唯一键、外键、索引和保留策略。
2. 将 migration 放入对应 group；只有明确横切的 schema 才创建新 group，并同步 group 测试。
3. repository 只写 SQL 与持久化形状，事务通过共享 helper；业务校验留给 domain/service。
4. 添加 migration replay、失败回滚、repository 形状和相关业务模块测试，再更新模块/API 文档。

## 6. 已知风险

- 本轮未连接任何 PostgreSQL 实例；当前 schema 与线上实际 schema 是否完全一致：`unknown`。
- SQL 列表较长且所有 group 顺序都是兼容契约，随意重排或拆分可能破坏已有库升级路径。
