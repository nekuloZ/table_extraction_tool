# 优先三项重构执行计划

> ⚠️ **本计划已过时（superseded）**
>
> 本文档所列三项优先重构（共享 workflow、拆分 repositories、拆分 comparison pipeline）已实施完成。当前架构见 `docs/modules/` 下各模块文档与 `docs/architecture.md`。
>
> 本文档保留仅作历史参考，不应作为实现依据。
>

更新日期：2026-06-29

## 目标

按确认顺序实施三个优先治理点：

1. 抽 live / qianchuan 数据单共享 workflow，消除最高风险重复。
2. 拆分 `src/db/index.js` 为独立 repositories，保持 `createDatabase()` 对外接口不变。
3. 拆分 `live-comparison-interpret-service.js` 为 comparison pipeline，保持接口与输出不变。

## 执行原则

- 小步提交，每个阶段可单独回滚。
- 外部 API、数据库结构、前端行为默认不变。
- 先抽纯函数与共用流程，避免过早引入复杂继承或大工厂。
- 每个阶段至少跑相关测试，关键阶段跑全量 `npm test`。

## 阶段状态

| 阶段 | 状态 | 验收 |
|---|---|---|
| 1. 数据单 workflow 去重 | complete | live/qianchuan 数据单相关测试通过 |
| 2. DB repository 拆分 | complete | DB shape、schedule、sheet route/service 测试通过 |
| 3. comparison pipeline 拆分 | complete | comparison interpret + frontend contract 测试通过 |
| 4. 总体验证与提交 | complete | `npm test` 通过，diff 可审查 |

## 当前策略

### 阶段 1

先抽低风险共享模块：

- `sheetError`
- `normalizeDate`
- `dateText`
- `readField`
- `durationMinutes`
- `absoluteMinute`
- `scheduleSnapshot`
- `isScheduleContextOverridden`
- `scheduleContextChanged`
- `findAutomaticPredecessor`
- `recalculateDependents`

直播与千川差异通过配置传入，不做继承层级。

## 执行结果

- 新增 `src/services/sheet-workflow.js`：抽出数据单错误、日期、排班快照、自动接播、单场计算、依赖重算共用逻辑。
- 拆分 `src/db/index.js`：保留 `createDatabase()` 组装入口，将 repositories、迁移执行、上海日期拆到独立模块。
- 拆分 `live-comparison-interpret-service.js`：
  - `comparison/template-registry.js`
  - `comparison/sheet-metric-reader.js`
  - `comparison/insights.js`

## 验证记录

- `node --test test\live-data-sheet-service.test.js test\qianchuan-data-sheet-service.test.js test\live-data-sheet-metrics.test.js`：通过。
- `node --test` DB / route / schedule / sheet 相关测试组：通过。
- `node --test test\live-comparison-interpret.test.js test\comparison-frontend-contract.test.js`：通过。
- `npm test`：通过，168/168。
