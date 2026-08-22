# Wave 1 Discovery 基线证据

采集时间：2026-08-12 00:51:51（Asia/Shanghai）<br>
范围：当前 worktree，未修改业务行为

## 结果

| Evidence ID | 命令 | 结果 |
| --- | --- | --- |
| `W1-BASE-U1` | Wave 1 的 19 个目标 `node --test` 文件 | 143 tests，143 pass，0 fail，约 1.46s |
| `W1-BASE-B1` | `npm run build:dashboard` | 通过；Vite 3616 modules transformed，约 11.86s |
| `W1-BASE-PG0` | `npm run verify:postgres:local` | 沙盒内 Docker `exit code 125`；获得本机 Docker 权限后重跑通过：`Wave 0 PostgreSQL migration replay gate passed` |
| `W1-BASE-D1` | Scope 路径、UTF-8 BOM、路线图末尾 Review Report 与 `git diff --check` | 路径漂移已修正；新增文档无 BOM；路线图最后一级标题仍为 `GSTACK REVIEW REPORT`，最后一行为 `NO UNRESOLVED DECISIONS` |

## 解释边界

- 这些结果只证明开始 W1.a 前的离线基线可运行，不证明架构、状态机、真实 PostgreSQL 业务断言或浏览器交互已经完成审查。
- dashboard build 存在既有 `index` chunk 超过 700 kB 的 warning；本次未修改前端产物，不将其判定为 Wave 1 回归。
- `W1A-PG1` 的 schedule 专用 PostgreSQL fixture 尚未创建。只有 Delivery 涉及 SQL、事务或 migration 时它才转为 blocking，但在该类 Delivery 关闭前必须补齐并通过。
