# Wave 0 Scope Manifest

冻结日期：2026-08-11<br>
状态：`documenting`

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## Entry points

- `server.js`
- `src/app.js`
- `src/db/index.js`
- `src/db/migrations.js`
- `src/db/repositories/transaction.js`
- `frontend/dashboard/src/main.jsx`
- `frontend/dashboard/src/App.jsx`
- `frontend/dashboard/src/api.js`
- `frontend/dashboard/src/comparison/components/DataTable.jsx`
- `extensions/qianchuan-material-capture/content-script.js`
- `extensions/qianchuan-material-capture/background.js`
- `extensions/qianchuan-material-capture/popup.js`
- `desktop/collector/collector-runtime.js`

## Documents and evidence in scope

- `README.md`
- `AGENTS.md`
- `docs/README.md`
- `docs/architecture.md`
- `docs/data-contract.md`
- `docs/api-contract.md`
- `docs/api-ports-and-agent-integration.md`
- `docs/plugin-contract.md`
- `docs/testing.md`
- `docs/deployment.md`
- `docs/modules/capture-and-snapshots.md`
- `docs/modules/competitor-collection.md`
- `docs/modules/live-comment-capture.md`
- `docs/modules/live-comparison.md`
- `docs/modules/live-data.md`
- `docs/modules/qianchuan-comparison.md`
- `docs/modules/qianchuan-data.md`
- `docs/modules/qianchuan-materials.md`
- `docs/modules/schedule.md`
- `docs/modules/streamers.md`
- `docs/modules/browser-session-and-terminal.md`
- `docs/modules/sheet-lifecycle.md`
- `docs/modules/database-and-migrations.md`
- `docs/modules/frontend-foundation.md`
- `docs/modules/qianchuan-plans.md`
- `docs/modules/comment-analysis-and-quick-replies.md`
- `docs/modules/collaboration-and-audit.md`
- `package.json`
- `docs/reviews/wave-0/README.md`
- `docs/reviews/wave-0/scope-manifest.md`
- `docs/reviews/wave-0/module-coverage-matrix.md`
- `docs/reviews/wave-0/state-machine-register.md`
- `docs/reviews/wave-0/file-responsibility-register.md`
- `docs/reviews/wave-0/shared-infrastructure-ledger.md`
- `docs/reviews/wave-0/gate-manifest.md`
- `docs/reviews/wave-0/decision-log.md`
- `docs/reviews/wave-0/w0b-slice-manifest.md`
- `docs/reviews/wave-0/w0c-slice-manifest.md`

## Read-only discovery inventories

`src/routes/`、`src/services/`、`src/domain/`、`src/db/repositories/`、`frontend/dashboard/src/`、`extensions/qianchuan-material-capture/`、`desktop/collector/` 与 `test/` 仅用于建立现状映射，均不是 Wave 0.a 的修改目标。后续每个业务 Wave 会在自己的 Scope Manifest 逐一记录实际修改文件。

## Scope outcomes

1. 以实际 route、service、domain、repository、前端 view、插件和终端文件建立模块清单。
2. 建立模块文档覆盖矩阵、状态机登记表、文件责任清单和共享基础设施审查账本。
3. 记录稳定文档的已确认漂移与 `unknown`，为 Wave 0.b 冻结实际文档修订清单。
4. 为 Wave 0.c 定义不改业务行为的 PostgreSQL gate harness 与 migration replay prerequisite。

## Explicitly excluded

- 业务规则、数据库 schema、API 行为、前端交互和插件协议修改。
- 生产部署、真实账号登录、真实数据上传和生产数据库连接。
- 已关闭的同行采集模块内部完整 review；仅保留其共享基础设施依赖证据。
- 千川素材、评论分析与快捷回复的业务架构级 Review；用户已确认它们开发未完成，待开发完成后重新冻结独立 Delivery Slice（D-W0-002）。
- 未经用户确认而将新发现模块分配至后续业务 Wave。

## Scope change rule

新发现的文件或模块必须写入 `decision-log.md`，说明发现入口、影响 Wave、是否阻塞“所有其他模块 complete”成功标准。只有用户确认后才更新路线图的业务 Wave 范围。
