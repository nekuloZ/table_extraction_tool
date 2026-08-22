# Wave 1 Gate Manifest

更新日期：2026-08-12<br>
状态：`delivery_slices_frozen_baseline_passed`（专用 PostgreSQL Gate 仍为条件性缺口）

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## 通用规则

- 每个命令从当前 worktree 根目录执行。
- Discovery 基线失败不会被解释为本轮引入的回归；必须记录首个失败用例和当前 commit。
- Delivery 后同一 Gate 必须再次通过，且运行受影响子波次之前已通过的累计回归。
- 任何 SQL、事务或 migration 行为变更都必须补 Wave 1 模块 PostgreSQL fixture；通用 W0 harness 通过不能替代模块断言。
- 时间轴或主播页面交互变更必须执行浏览器 checklist，不能只依赖静态前端契约测试。

## Delivery Slice 对应关系

| Delivery | 必须先通过的 Gate | 当前状态 |
| --- | --- | --- |
| `1.a1` 排班写入完整性 | `W1A-U1` 的扩展、专用历史 migration / 锁 / exclusion / revision Gate | 未创建，blocking |
| `1.a2` 投影恢复 | projection worker 单元测试、专用 claim/lease/generation PostgreSQL Gate | 未创建，blocking |
| `1.b` 主播身份 | streamer identity 单元/API 测试、历史回填 PostgreSQL Gate | 未创建，blocking |
| `1.c` 中控/Lark | `W1B-U1` 扩展；外部 Lark contract 变动时 `W1B-E1` | 未创建，blocking |
| `1.d` 前端恢复 | `W1C-U1`、`W1D-U1`、dashboard build、适用浏览器 checklist | 基线通过；Delivery 证据未产生 |

## W1.a Gate

| Gate ID | 命令或步骤 | 环境与数据 | 通过标准 | 证据路径 | Blocking |
| --- | --- | --- | --- | --- | --- |
| `W1A-U1` | `node --test test\schedule-lock.test.js test\schedule-parser.test.js test\schedule-repository.test.js test\schedule-service.test.js test\schedules-route.test.js test\streamers-lib.test.js` | Node.js；测试内 fixture/fake repository | exit code 0；锁定、冲突、跨日、导入、复制、修正、主播引用和错误路径通过 | `output/reviews/wave-1/w1a-unit.log` | yes |
| `W1A-PG0` | `npm run verify:postgres:local` | 本机可丢弃 PostgreSQL | harness hard-fail 生产 URL、自动清理和 migration replay smoke 通过 | `output/reviews/wave-1/w1a-pg-harness.log` | yes |
| `W1A-PG1` | 在首个涉及 SQL/事务/migration 的 Delivery Slice 前新增并运行 `node scripts/run-postgres-gate.js scripts/verify-wave-1-schedule-postgres-gate.js` | 本机可丢弃 PostgreSQL；历史 schedule schema fixture | 批量导入原子性、冲突回滚、主播历史引用、重复 migration 和清理全部通过 | `output/reviews/wave-1/w1a-schedule-pg.log` | conditional blocking；当前脚本尚未创建，因此任何 SQL/事务 Delivery 不得关闭 |

## W1.b Gate

| Gate ID | 命令或步骤 | 环境与数据 | 通过标准 | 证据路径 | Blocking |
| --- | --- | --- | --- | --- | --- |
| `W1B-U1` | `node --test test\control-shift-service.test.js test\schedule-export.test.js test\lark-openapi-service.test.js test\schedule-service.test.js test\schedules-route.test.js test\schedule-frontend-contract.test.js` | Node.js；固定排班、快照、人工覆盖和 Lark fake | 人工覆盖 > 快照 > 自动计算优先级、跨日导出、发送/撤回局部失败和累计契约通过 | `output/reviews/wave-1/w1b-unit.log` | yes |
| `W1B-E1` | 若 Delivery 改动真实 Lark 请求/响应契约：使用非生产测试群执行“发送一天排班 → 验证逐群结果 → 撤回本次消息” checklist | 测试群、脱敏排班；acceptance owner：用户 | 保存结果不受发送失败影响；成功/失败逐群可见；仅撤回本页面返回的 message ID | `output/reviews/wave-1/w1b-lark-checklist.md` | conditional blocking；未改外部契约时 not_applicable |

## W1.c Gate

| Gate ID | 命令或步骤 | 环境与数据 | 通过标准 | 证据路径 | Blocking |
| --- | --- | --- | --- | --- | --- |
| `W1C-U1` | `node --test test\schedule-frontend-contract.test.js test\schedule-keyboard.test.js test\schedule-live-workflow-frontend-contract.test.js test\schedule-month-calendar.test.js test\schedule-pointer-session.test.js test\schedule-timeline.test.js test\schedule-timeline-interactions.test.js test\schedule-timeline-rendering.test.js` | Node.js；固定前端规则 fixture | 拖拽、resize、框选、多选、复制粘贴、锁定和跨日边界全部通过 | `output/reviews/wave-1/w1c-unit.log` | yes |
| `W1C-B1` | `npm run build:dashboard` | dashboard production build | exit code 0 | `output/reviews/wave-1/w1c-build.log` | yes |
| `W1C-B2` | 浏览器打开 `/schedule`，分别使用桌面视口和 `390x844`：创建、编辑、拖拽、resize、跨日、冲突、复制粘贴、锁定修正、空状态和 API 失败恢复 | 本地服务；脱敏 fixture；acceptance owner：Codex，最终业务确认：用户 | 主任务可完成；loading/empty/error/success 清晰；移动端可访问且不丢失主播、时间、账号 | `output/reviews/wave-1/w1c-browser-checklist.md` | 仅当 Delivery 改 UI/交互时 yes |

## W1.d Gate

| Gate ID | 命令或步骤 | 环境与数据 | 通过标准 | 证据路径 | Blocking |
| --- | --- | --- | --- | --- | --- |
| `W1D-U1` | `node --test test\streamer-roster.test.js test\streamers-frontend-contract.test.js test\streamers-lib.test.js test\schedule-service.test.js test\schedules-route.test.js` | Node.js；主播/房间 fixture | 录用、归档、阶段、房间过滤、重名保护、历史引用拒删和 API 错误通过 | `output/reviews/wave-1/w1d-unit.log` | yes |
| `W1D-B1` | `npm run build:dashboard` | dashboard production build | exit code 0 | `output/reviews/wave-1/w1d-build.log` | yes |
| `W1D-B2` | 浏览器打开 `/streamers`，分别使用桌面视口和 `390x844`：新增、编辑、筛选、花名册/表格切换、归档、拒绝删除已引用主播、空状态和 API 失败恢复 | 本地服务；脱敏 fixture；acceptance owner：Codex，最终业务确认：用户 | 历史引用不丢失；候选状态一致；错误可恢复；移动端仍能完成主任务 | `output/reviews/wave-1/w1d-browser-checklist.md` | 仅当 Delivery 改 UI/交互时 yes |

## Wave 1 关闭 Gate

1. W1.a-W1.d 的 blocking Gate 均通过或明确 `not_applicable`，不能保留 `conditional blocking` 未决项。
2. `docs/modules/schedule.md`、`docs/modules/streamers.md`、`docs/api-contract.md` 和 `docs/testing.md` 与已确认行为一致。
3. `git diff --check` 通过；所有新增/修改文本为 UTF-8 无 BOM。
4. 复评给出可靠性、可维护性、可测试性、职责边界、开发体验五项证据化评分。
5. Wave 1 关闭报告列出未实施 P2 和明确不做的生产级事项。
