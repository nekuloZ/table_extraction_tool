# 文档入口

## 本地集成：主播全生命周期（2026-09-24，未部署）

本地升级入口为[主播模块说明](modules/streamers.md)、[实施契约](designs/streamer-lifecycle-implementation-contract.md)、[交付核对](implementation-history/2026-09-24-streamer-delivery-audit.md)及[任务状态](TODOS.md)。沿用1.1.300基线，不表示已部署或已应用生产分品。下方早期版本文字是历史文档基线，实际生产版本发布前另行核对。

更新日期：2026-08-22

本目录是“直播运营工作台”的长期开发文档入口。历史方案保留在 `docs/plans/`，后续开发优先阅读本页列出的稳定契约文档。

线上稳定代码基线为 `1.1.220` / `9cdd73b`；本地浏览器工具发布物的版本与校验方式见[浏览器会话代理部署](browser-session-agent-deployment.md)。历史 Review 的原始状态不等同于当前实施状态，统一从[审查记录入口](reviews/README.md)进入。

## 阅读顺序

1. [项目架构](architecture.md)：先理解模块边界、数据流和分层职责。
2. [数据口径契约](data-contract.md)：任何数据、指标、汇总、图表改动都先读。
3. [前端设计契约](../design.md)：任何页面、组件、布局、交互改动都先读。
4. [前端组件复用清单](frontend-component-reuse.md)：新增 UI 前先查，避免重复造组件。
5. [API 契约](api-contract.md)：接接口、外部 agent、插件或页面数据请求时阅读。
6. [API 端口与 Agent 接入说明](api-ports-and-agent-integration.md)：外部 client 的 Base URL、只读接入与预览隧道。
7. [插件契约](plugin-contract.md)：浏览器插件、CDP、定时、分页、去重和发布规则。
8. [测试矩阵](testing.md)：改模块后按这里选择最小但足够的验证。
9. [浏览器会话代理部署](browser-session-agent-deployment.md)：打包、安装与本机工具版本边界。
10. [部署与回滚](deployment.md)：上线、重试、回滚必须按这里执行。
11. [发布检查清单](release-checklist.md)：部署前最后核对。

## 模块文档

- [直播数据单](modules/live-data.md)
- [千川数据单](modules/qianchuan-data.md)
- [千川素材数据](modules/qianchuan-materials.md)
- [千川计划登记](modules/qianchuan-plans.md)
- [数据对比与主播详情](modules/live-comparison.md)
- [排班](modules/schedule.md)
- [主播管理](modules/streamers.md)
- [截图、OCR 与采集执行器](modules/capture-and-snapshots.md)
- [同行定时采集](modules/competitor-collection.md)
- [评论分析与快捷回复](modules/comment-analysis-and-quick-replies.md)
- [直播评论采集](modules/live-comment-capture.md)
- [协作事件与审计](modules/collaboration-and-audit.md)
- [浏览器会话与采集终端](modules/browser-session-and-terminal.md)
- [数据单共享生命周期](modules/sheet-lifecycle.md)
- [数据库与 migration](modules/database-and-migrations.md)
- [仪表盘前端基础设施](modules/frontend-foundation.md)
- [千川数据对比](modules/qianchuan-comparison.md)
- [主播数据对比](modules/streamer-comparison.md)
- [页面采集插件契约](plugin-contract.md)

## 历史审查记录

- [Wave 审查记录入口](reviews/README.md)：Wave 0、1、1.5、3 的历史决策、证据和当前适用边界。

## 新增功能怎么开始

1. 先定位功能属于哪个模块；如果跨模块，先写清楚主模块和被依赖模块。
2. 阅读对应模块文档的“模块边界”和“新功能添加指南”。
3. 涉及数据字段或公式时，先更新 `data-contract.md`，再改代码。
4. 涉及 API 时，同步更新 `api-contract.md`。
5. 涉及浏览器采集时，同步更新 `plugin-contract.md` 和插件 README。
6. 涉及 UI 时，同步检查 `design.md` 和 `frontend-component-reuse.md`。
7. 改完按 `testing.md` 跑模块测试；准备上线时按 `release-checklist.md`。

## 文档维护原则

- `docs/plans/` 是历史方案和阶段性审查，不作为开发入口。
- 模块规则只写一处：业务口径进 `data-contract.md`，模块边界进 `docs/modules/*`，插件规则进 `plugin-contract.md`。
- README 只保留产品总览和快速启动，不再承载完整 API 与细节规则。
- 文档发现过时就随代码一起修，尤其是公式、状态流转、部署命令、采集协议和测试命令。
- 模块覆盖与待补文档以 [Wave 0 覆盖矩阵](reviews/wave-0/module-coverage-matrix.md) 为历史证据；当前开发仍以本页链接的稳定契约为准。
