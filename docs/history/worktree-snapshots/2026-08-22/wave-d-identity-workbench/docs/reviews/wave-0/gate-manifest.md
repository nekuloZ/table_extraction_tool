# Wave 0 Gate Manifest

更新日期：2026-08-11  
状态：W0.a/W0.b 文档基线与 W0.c PostgreSQL gate 均已验证；Wave 0 可标记 `complete`，延期模块不计入完成度。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

| Gate ID | 命令或步骤 | 环境与数据 | 通过标准 | 证据路径 | Blocking |
| --- | --- | --- | --- | --- | --- |
| `W0-D1` | 人工核对本目录清单中的所有文件路径与 `package.json` scripts | 当前 worktree，只读 | 清单中每个标为 `code_confirmed` 的路径存在；缺失项标为 `unknown` | `module-coverage-matrix.md` | yes |
| `W0-D2` | 对 `AGENTS.md`、`docs/README.md`、`docs/architecture.md`、`docs/api-ports-and-agent-integration.md` 执行文档事实核对 | 当前 worktree，只读 | 已确认漂移列入 W0.b；未确认项不伪装为事实 | `module-coverage-matrix.md` | yes |
| `W0-D3` | 核对路线图的 17 个大文件候选及其当前行数 | 当前 worktree，只读 | 文件责任清单与当前文件一致；仅记录拆分候选 | `file-responsibility-register.md` | yes |
| `W0-PG0` | `npm run verify:postgres:local` | 本机可丢弃 PostgreSQL；生产 URL hard-fail | runner 自动清理、拒绝生产 URL、最小历史 `snapshots` schema upgrade replay 与重复 migration replay 通过 | [W0.c gate evidence](../../../output/reviews/wave-0/README.md) | yes |
