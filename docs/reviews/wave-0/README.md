# Wave 0 审查基线

更新日期：2026-08-11<br>
路线图：[其他模块完整架构级 Review 路线图](../../plans/2026-08-11-other-modules-full-architecture-review-roadmap.md)<br>
状态：`historical_baseline__complete`

> 状态更新（2026-08-22）：本文保留 2026-08-11 的 Wave 0 基线与当时延期项；当前模块边界和实现状态以 [文档入口](../../README.md) 中的稳定契约为准。

本目录是 Wave 0 的唯一审查记录入口。这里记录的是已由代码或现有文档证实的当前事实；没有代码证据的内容一律标记为 `unknown` 或 `revalidate`，不把目标设计写成现状。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## 已建立的记录

| 记录 | 用途 | 当前状态 |
| --- | --- | --- |
| [Scope Manifest](scope-manifest.md) | Wave 0 的冻结范围、排除项与文件入口 | 已建立 |
| [模块文档覆盖矩阵](module-coverage-matrix.md) | 模块、稳定文档、代码/测试证据与未知项 | 已建立 |
| [状态机登记表](state-machine-register.md) | 状态所有者、存储与待验证项 | 已建立 |
| [文件责任清单](file-responsibility-register.md) | 大文件候选、职责与拆分判定入口 | 已建立 |
| [共享基础设施审查账本](shared-infrastructure-ledger.md) | 首次审查 Wave 与后续复查方式 | 已建立 |
| [Gate Manifest](gate-manifest.md) | Wave 0 的文档、测试基础设施与关闭 gate | W0.c 通用 PostgreSQL gate 已验证 |
| [决策记录](decision-log.md) | 需由用户确认的范围变更 | D-W0-001、D-W0-002 已确认 |
| [0.b Delivery Slice Manifest](w0b-slice-manifest.md) | 文档切片边界、冻结文件与验证证据 | 0.b.1、0.b.2、0.b.3.1、0.b.3.2 已完成 |
| [0.c Delivery Slice Manifest](w0c-slice-manifest.md) | PostgreSQL harness、历史 schema replay 与关闭证据 | 0.c.1、0.c.2 已完成 |

## 当前依赖图（已确认入口）

```text
排班 / 主播 / 中控
  ├─ 直播数据单 ──────────┐
  └─ 千川数据单 ─ 千川素材（开发未完成，Review 延期） ├─ 数据对比 / 主播详情
                           └─ 千川计划（W5）

截图 / OCR / R2 / 自动上传 / Capture Lab / Live Monitor
  └─ 为数据单与素材提供输入，不能反向依赖业务页面

浏览器会话代理 / 插件 / Native Host / Electron 采集终端
  └─ 为页面采集与来源身份提供本机能力

协作事件 / 审计
  └─ 横切 route、service 与前端刷新（W8）
```

## Wave 0.b 与 0.c 的边界

- **0.b**：稳定文档与开发入口修订已完成，不改变业务行为；千川素材、评论分析与快捷回复的 0.b 文档仅为源码快照，不构成已完成业务 Review。
- **0.c**：已提供通用 PostgreSQL gate harness 和历史 migration fixture smoke gate，不改变业务行为；后续业务 Wave 仍须针对自身 migration 运行 fixture。
- 用户已确认 [D-W0-001](decision-log.md) 与 [D-W0-002](decision-log.md)；后续业务 Wave 仍须各自冻结 Delivery Slice，延期模块须先满足开发完成前置条件。
