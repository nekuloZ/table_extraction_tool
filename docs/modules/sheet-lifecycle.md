# 数据单共享生命周期

更新日期：2026-08-21

## 1. 模块职责

本模块定义直播与千川数据单共用的身份、版本、候选审核、确认和历史只读边界；它不把两个领域的输入或指标公式混成一套数据。

只负责：

- 排班只创建和更新直播主场数据单；每张直播数据单在同一事务创建唯一千川子单，千川只消费父直播单的稳定场次上下文。
- 为插件自动输入签发稳定目标、短期 token 和目标 `revision`；实际续播目标以 `sheetId` 为准，不要求存在 `scheduleEntryId`。
- 保存不可变的输入版本、metric version、候选审核事件和证据引用。
- 驱动 `needs_review` / `completed` 生命周期、revision 冲突、完成下游影响范围和历史只读。

不负责：

- 在读取时 `ensureDay`、OCR、重试或修复历史记录。
- 提供跨领域通用候选写接口、通用数据单 CRUD，或按名称/时间猜测输入归属。
- 定义直播与千川的指标字段、来源或公式。

## 2. 状态矩阵

| 状态/动作 | 当前版本 | 确认版本 | 可写性 | 说明 |
| --- | --- | --- | --- | --- |
| `pending` | 无或初始化版本 | 无 | 可写 | 等待插件输入、OCR 补录或人工核算补录 |
| `processing` | 输入处理中的临时版本 | 上次确认版本（如有） | 受限 | 不能把处理中结果确认 |
| `waiting_predecessor` | 待确认版本 | 上次确认版本（如有） | 可补录，不可确认 | 接播前序未完成 |
| `needs_review` | 页面主指标 | 上次确认版本对照 | 可审核 | 缺失字段时可保留，不可确认 |
| `completed` | 确认版本 | 同当前 | 常规写入禁用 | 汇总/导出唯一可读版本 |
| `not_started` | 无业务可见结果 | 可为空 | 不可写、不可提交 | 排班删除的最高优先级终态；仅保留后端审计，不在业务前端显示 |
| `failed` | 失败输入/证据仍保留 | 上次确认版本（如有） | 可重新补录 | 不把失败伪装为零值 |
| `reset` | 动作，回到 `pending` | 保留历史确认版本 | 需 `expectedRevision` | 不是状态 |

`confirmed` 不是运行时状态；旧完成记录在版本时间线中用 `legacy_snapshot` 明示，不将其作为新的输入来源。

## 3. 输入、候选与证据

```text
排班投影
  └─ 直播主场数据单
       └─ 千川子数据单（唯一 `liveDataSheetId`，不直接关联排班）
            └─ 插件自动输入（token + stable target + revision）
       ├─ 可自动采用 → current metric version → needs_review
       └─ 目标未解析 → 保留未归属 plugin root
            → 领域内人工按稳定数据单 ID 归属 → input candidate

OCR 人工兜底
   上传证据 → OCR 预览（原文 + 字段补丁）
   → 显式提交 candidate → 显式采用 → current metric version → needs_review

无截图人工核算
   填写基础字段 + 核算原因 → `manual_calculated` candidate → 显式采用 → current metric version → needs_review

needs_review + 无 completionBlockers → confirm → confirmed metric version → completed
```

- 插件是正常输入；有截图时 OCR 用于插件失败、缺失或人工纠正；截图也缺失时允许人工核算补录。OCR 预览、字段补丁和人工核算都绝不直接覆盖当前指标。
- 每个候选保留来源、schema version、原始 payload、字段补丁和 review event；OCR/插件候选另保留证据引用，人工核算候选必须保留核算原因。忽略必须带原因和二次确认，只从待处理队列移除。
- 未归属队列只返回同领域、尚未生成子候选且未被忽略的 `plugin_auto` 根输入。操作人必须从可写数据单中明确选择稳定 `sheetId` 与其 `expectedRevision`；归属只创建候选，绝不自动采用，也绝不按主播、直播间、名称或时间猜测目标。
- 自动上传、手动上传和重试拿到签发目标后，必须持续使用该 `sheetId`，不能在客户端回退为按排班 ID 查单。这样排班主场和 `schedule_entry_id = NULL` 的实际续播使用同一套版本输入链。
- 已完成单或已完成下游存在时，普通采用禁止；“整链重开并采用”一次性核对全部最新 revision 并原子提交。
- 证据不可读时返回 `EVIDENCE_UNAVAILABLE`，保留数据但禁用采用。输入 schema 不支持时返回 `SHEET_INPUT_SCHEMA_UNSUPPORTED`，可新建 OCR 或带核算原因的人工候选，不能强制映射。

## 4. 指标与数据所有权

| 层 | 所有权 | 规则 |
| --- | --- | --- |
| 排班/实际场次 | 排班投影与直播领域事实操作 | 排班只生成直播主场；直播主场和续播各自创建唯一千川子单，续播、实际结束等是直播场次操作 |
| 基础指标 | 各自插件、人工 OCR 或人工核算候选 | 直播与千川不得复用来源或相互兜底 |
| 派生指标 | 各领域 `metricRegistry` 与公式 | 前端只渲染 API contract，不能硬编码规则 |
| 当前结果 | current metric version | `needs_review` 页面主指标；不进入正式统计 |
| 正式结果 | confirmed metric version | 仅 `completed` 用于导出和经营汇总 |
| 证据 | snapshot 对象 + input version 引用 | 仅受控读取，不再构成数据单截图池主流程 |

直播实际信息始终同步到其唯一千川子单的场次上下文和系统重算版本；同步不转移直播基础指标、人工修正、证据或确认版本。千川接播扣减始终使用千川自身的前序确认版本，不读取直播侧指标；非接播不取前序值。

基础字段缺失为“待补录”，派生指标依赖缺失为“不可计算/待补录”，真实 `0` 保持为零值。`completionBlockers[]` 由领域详情接口返回，前端不能复制必填规则。

## 5. 历史、并发与待处理消息

- 排班删除优先级最高：关联直播数据单及其千川子单统一转为 `not_started`，并从业务前端、详情、插件提交目标、自动任务、确认入口和关联候选中移除。后端保留版本、输入和证据时间线用于审计，但不得重绑、恢复、补录、归属、采用、忽略、重开或确认；后续新排班必定创建新的直播/千川单对。
- 其他排班事实冲突或无法证明父子关系的历史记录保持历史只读：返回 `readOnlyReason`，无补录、归属、采用、忽略、重开或确认入口。
- 任一写操作都使用 `expectedRevision`（插件另有 token + revision）。收到 `409 SHEET_REVISION_CONFLICT` 时，前端清除旧确认状态并刷新详情；不得自动重试。
- `GET /api/data-sheet-pending-messages` 只聚合已归属候选和每张 `needs_review` 数据单的一条摘要：领域、原因码、创建时间、阻断项和深链。消息没有写按钮；进入详情后必须按候选 ID 取最新状态，已采用、已忽略或已不存在则显示“已处理”并刷新摘要。待归属输入不进入全局消息气泡；它只在直播或千川数据单页面的领域内队列处理。

## 6. 迁移 runbook

1. 使用可丢弃 PostgreSQL 执行 migration replay、预检和回填；生产库不在此操作范围。
2. 既有完成单只新增 `legacy_snapshot` 确认版本；原主表字段、原始证据和完成结果不可改写或丢弃。
3. 身份、证据或输入无法唯一回填时，主版本零写入并输出清单；不按同名、首条或时间相邻回退。
4. 比对迁移前后每张单的数量、确认值、证据引用和版本时间线；未完成迁移不切换正式汇总读取。
5. 新写入只经插件输入、OCR 预览→候选→采用，或截图缺失时人工核算→候选→采用。删除旧一步写入口后，不以平行旧路径做兼容回退。
6. 临时 PostgreSQL Gate 通过后，再以三条用户提供的脱敏真实样本逐项核验输入、计算、状态和页面。`W2-E1` 当前 `blocked_external`，未完成前 Wave 2 不可完成或部署。

### 6.1 旧排班直连千川单的分级修复

旧记录只能通过离线维护脚本 `scripts/repair-qianchuan-legacy-parentage.js` 处理，不提供 API 或页面“手动关联”入口：

1. `migrate-deterministic`：千川单未冻结、未绑定父单，且旧 `schedule_entry_id` 只对应一张活跃直播单时，原子迁移为 `live_data_sheet_id` 子单、清空旧排班外键，再按直播实际上下文追加系统重算版本。原始指标、截图、人工修正、备注和旧版本均保留。
2. `create-missing`：活跃直播单没有任何千川子单、也没有旧千川候选时，创建新的空白子单。不会凭名称、时间或相邻记录寻找指标来源。
3. 多个活跃直播候选、找不到父直播、已有其他子单或被冻结的记录不写入，保留历史只读和候选清单，等待人工基于证据确认。

每次必须先 dry-run，生产应用分批执行后重新盘点；删除排班得到的 `not_started` 记录永不进入任何修复阶段。

## 7. 实现边界与验证

| 层 | 位置 |
| --- | --- |
| 生命周期/错误 | `src/services/sheet-workflow.js`、`src/services/sheet-errors.js` |
| 输入与采用 | `src/services/sheet-input-adoption-service.js`、`src/services/sheet-input-versioning.js`、`src/services/sheet-input-evidence.js` |
| 详情读模型 | `src/services/sheet-review-presentation.js` |
| 全局待处理摘要 | `src/services/sheet-pending-message-service.js`、`src/routes/sheet-pending-messages.js` |
| 版本/证据存储 | `src/db/repositories/sheet-input-version-repository.js`、`sheet-metric-version-repository.js`、`sheet-ocr-preview-repository.js` |
| 前端审核 | `frontend/dashboard/src/sheets/useSheetReview.js`、`useUnresolvedPluginInputs.js`、`UnresolvedPluginInputsPanel.jsx`、`OcrSupplementFlow.jsx`、`ManualCalculationFlow.jsx`、`SheetReviewPanel.jsx` |

```powershell
node --test test\sheet-workflow.test.js test\sheet-input-adoption-service.test.js test\sheet-input-versioning.test.js test\sheet-lifecycle-transaction.test.js test\metric-registry.test.js
node --test test\live-data-sheet-service.test.js test\qianchuan-data-sheet-service.test.js test\live-data-sheets-route.test.js test\qianchuan-data-sheets-route.test.js
node --test test\sheet-pending-message-service.test.js test\sheet-pending-messages-route.test.js
npm run build:dashboard
npm run verify:wave-2:sheet-lifecycle:local
npm run verify:wave-2:day-projection:local
```

## 8. Review 决议

| 分类 | 结论 |
| --- | --- |
| 复用 | 排班到直播的投影、直播到千川的一对一子单创建、领域公式、revision 事务、受控证据存储 |
| 替换 | 单表直写、一步 OCR、`confirmed` 混用、页面硬编码字段规则 |
| 删除 | 排班直接投影千川、通用人工 CRUD、按名称/时间回退归属、读取时隐式写入、跨领域输入复用和旧写入口兼容链路 |

目标是审完后明确复用、替换和删除项；数据和证据保留不是为旧设计叠加补丁。
