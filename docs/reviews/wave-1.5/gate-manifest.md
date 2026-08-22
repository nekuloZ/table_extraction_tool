# Wave 1.5 Gate Manifest

更新日期：2026-08-13
状态：`passed`

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

| Gate ID | 命令或步骤 | 通过标准 | 结果 |
| --- | --- | --- | --- |
| `W15-U1` | `npm test` | production dashboard build 成功；全量测试 exit code 0 | 通过，1138/1138 |
| `W15-PG1` | `node scripts/run-postgres-gate.js scripts/verify-wave-1.5-room-identity.js` | room/streamer identity 及历史回填断言通过 | 通过 |
| `W15-PG2` | `node scripts/run-postgres-gate.js scripts/verify-wave-1.5-share-integrity.js` | 外发 record、投递、撤回和副作用围栏断言通过 | 通过 |
| `W15-PG3` | `node scripts/run-postgres-gate.js scripts/verify-wave-1.5-readiness-guards.js` | readiness 与账号/主播跨域保护断言通过 | 通过 |
| `W15-B1` | `npm run verify:frontend-design:smoke` | 排班、主播等 24 个 desktop/mobile 状态可构建并渲染 | 通过，24/24 |
| `W15-C1` | `git diff --check` | 无空白错误 | 通过 |

## 外部 Gate

本 Wave 没有改变真实飞书的调用协议，也未得到生产外发授权。因此真实飞书发送/撤回和生产验收为 `not_run_by_scope`，不得被解释为已上线或已验证真实账号结果。
