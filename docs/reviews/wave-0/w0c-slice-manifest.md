# Wave 0.c Delivery Slice Manifest

冻结日期：2026-08-11<br>
状态：`completed`

## 目标

建立可复用的本机 PostgreSQL gate harness，并用最小历史 schema fixture 验证完整 migration replay 与重复执行；禁止生产 URL，使用一次性 Docker 容器并自动清理。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## 0.c.1 冻结文件

1. `scripts/postgres-gate-harness.js`
2. `scripts/run-postgres-gate.js`
3. `scripts/verify-wave-0-postgres-gate.js`
4. `scripts/run-competitor-collection-postgres-gate.js`
5. `test/postgres-gate-harness.test.js`
6. `test/competitor-collection-postgres-gate.test.js`
7. `package.json`

本 manifest 不计入实现文件上限。此切片不改 `src/db/migrations.js`、任一业务 repository、业务 route、前端、插件或生产配置。

## 验证目标

- 单元测试证明 URL 只接受本机 `table_extraction_gate*` 数据库，且 verifier 路径不能逃出 `scripts/`。
- 本机 Docker smoke 使用 `--rm`、随机容器名和自动端口；无论 verifier 成功或失败都尝试停止容器。
- Wave 0 verifier 从最小历史 `snapshots` schema 升级，确认数据 backfill、生效的当前 schema 和重复 migration replay。

## 0.c.1 交付证据

- 新增通用 `postgres-gate-harness`，集中本机 URL 校验、受限 verifier 路径、Docker 启动、随机容器名、自动端口与 finally 清理。
- 同行采集 local gate 已迁移到该 harness，既有业务 verifier 保持不变。
- Wave 0 verifier 从历史 `snapshots` schema 创建一条旧数据，运行完整 migration、断言 `captured_at` backfill 与当前分组表存在后再次 replay。
- 验证：14 个 gate、migration group、transaction shape 目标测试通过；`npm run verify:postgres:local` 通过。

## 0.c.2 冻结文件

1. `docs/plans/2026-08-11-other-modules-full-architecture-review-roadmap.md`
2. `docs/reviews/wave-0/README.md`
3. `docs/reviews/wave-0/module-coverage-matrix.md`
4. `docs/reviews/wave-0/scope-manifest.md`
5. `docs/reviews/wave-0/gate-manifest.md`
6. `docs/reviews/wave-0/w0c-slice-manifest.md`
7. `docs/testing.md`
8. `output/reviews/wave-0/README.md`

## 0.c.2 交付证据

- Gate Manifest、测试矩阵、覆盖矩阵、路线图和 Wave 0 入口已回写 W0.c 的实际命令、证据、限制与完成状态。
- 延期模块仍保持 `deferred_pending_development`，未被本次测试基础设施交付重新纳入 Review。
