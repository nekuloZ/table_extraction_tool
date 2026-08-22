# Wave 1 排班与主播管理 Review

更新日期：2026-08-12<br>
路线图：[其他模块完整架构级 Review 路线图](../../plans/2026-08-11-other-modules-full-architecture-review-roadmap.md)<br>
状态：`historical_review__delivery_completed_by_later_releases`

> 状态更新（2026-08-22）：本文的 `next_1a1`、`reviewing` 等表述保留为 2026-08-12 的 Review 快照。后续交付已进入生产稳定基线；当前规则以稳定契约和数据单、排班模块文档为准。

本目录是 Wave 1 的唯一审查记录入口。Wave 1 已按依赖和职责拆为四个顺序子波次；当前只完成 Discovery 的范围冻结，不代表代码审查、问题确认、实施或 Gate 已完成。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## 已建立的记录

| 记录 | 用途 | 当前状态 |
| --- | --- | --- |
| [Scope Manifest](scope-manifest.md) | 冻结 Wave 1 的实际代码、测试、文档与排除项 | 已冻结 |
| [Delivery Slice Manifest](delivery-slice-manifest.md) | 冻结 `1.a1 → 1.a2 → 1.b → 1.c → 1.d` 的写入、恢复、身份、副作用与 UI Gate | 已冻结；下一步 1.a1 |
| [Gate Manifest](gate-manifest.md) | 定义每个子波次的可执行验证与外部前置条件 | 已建立，离线基线已通过 |
| [Discovery 基线证据](baseline-evidence.md) | 保存目标测试、dashboard build 与 PostgreSQL harness 结果 | 已记录 |
| [决策记录](decision-log.md) | 保存拆分与顺序决策 | D-W1-001 已批准 |
| [Architecture Review](architecture-review.md) | 记录逐项代码证据、失败场景与用户决策 | W1.a reviewing；A-W1-001 已确认 |
| [Code Quality Review](code-quality-review.md) | 记录职责边界、重复规则与可维护性问题 | W1.a 决策已确认 |
| [Test Review](test-review.md) | 区分现有 143/143 基线与仍缺的事务、恢复、身份和 UI Gate | 已完成；Delivery 前置已冻结 |
| [Performance Review](performance-review.md) | 记录批量校验、整组写入和投影消费的有界性要求 | 已完成；Delivery 前置已冻结 |

## 子波次顺序

```text
1.a1 排班写入完整性
  -> 1.a2 数据表投影恢复
    -> 1.b 主播稳定身份与历史投影
      -> 1.c 中控纯规则与飞书逐目标副作用
        -> 1.d 前端恢复反馈与浏览器验收
```

共享 schema、schedule facade、route contract 与 PostgreSQL fixture 使这些切片必须顺序实施；不得并行修改 `schedule-service.js`、repository 或 `schedules.js`。前端发现超出小修范围的交互问题时，另开切片。

## 当前完成定义

- `scope_frozen`：仅表示实际路径、依赖、Gate 和排除项已登记。
- `reviewing`：正在冷读架构、状态机、事务、错误路径和测试。
- `decisions_confirmed`：P0/P1 与最小实施切片已由用户确认。
- `gated`：自动化 Gate 与适用的浏览器/外部验收均有证据。
- `complete`：全部 Delivery Slice 均 gated，文档和关闭评分已回写。
