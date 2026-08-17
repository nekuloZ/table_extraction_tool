# Wave 2.a Discovery 决议与 Delivery Gate

更新日期：2026-08-13  
状态：`discovery_frozen`  
范围：直播数据单、千川数据单与共享生命周期；不含千川素材、评论分析、浏览器/插件运行时。

## 评审目标与改造判断

本轮审查的交付物不是为现有设计持续叠加兼容补丁，而是在审完后形成清晰的实施方案：哪些能力可以复用、哪些边界必须替换、哪些功能应删除后按新需求重做。

- 只有当前职责、数据所有权和失败语义仍满足目标的能力才复用；复用不等于保留既有 API 或字段的全部兼容分支。
- 并发、事务、接播、数据所有权等基础边界错误时，采用最小的局部重设计，而非在原流程旁继续叠补丁。
- 已确认不符合用户需求的功能，明确移出本轮并在独立审查中删除重做；不为维持旧行为引入额外复杂度。
- 每个实施切片先写明复用、替换、删除与递延项，再进入 Delivery；“保证数据不丢失”优先于兼容过时设计。

## 已确认的生命周期契约

- 唯一状态集合：`pending`、`processing`、`needs_review`、`completed`、`waiting_predecessor`、`failed`、`not_started`。
- `completed` 是唯一完成状态；界面可展示“已确认”。`reset` 是回到 `pending` 的命令，不是状态。
- 排班是计划事实源；数据单保留实际信息和指标事实。无效的通用人工 CRUD 不再作为写入口。
- 插件自动上传是指标与采集证据的主输入；`raw`、`normalized`、`calculated` 是来源或公式层，`final_metrics` 和 `manual_overrides` 只能由显式确认命令写入。
- OCR 是插件故障、缺字段或需纠错时的人工兜底入口：人工上传截图、核对并编辑 OCR 结果后，可显式补录或修正基础数据。OCR 不能自行写入、自动采用版本或触发确认；截图、OCR 原文、人工编辑字段和操作者/时间必须保留为版本证据。

## 决议日志

| 决议 | 已确认结论 | 直接验收重点 |
| --- | --- | --- |
| D2 | 使用 `completed`，清理 `confirmed` 旧值与判断 | 前后端、文档、迁移与状态 meta 只保留一套语言 |
| D3 | 所有人工生命周期写入使用 `expectedRevision` | 陈旧交互返回 `409 SHEET_REVISION_CONFLICT`，不落库 |
| D4 | 主写入与可达接播闭包在同一事务提交 | 任一依赖重算失败时整体回滚；外部副作用提交后执行 |
| D5 | 完成态保护最终指标；后到插件输入只生成候选版本；人工 OCR 补录/修正经显式提交后重算并待再次确认 | 未显式采用、人工提交或重置时，不清空人工修正或 `final_metrics` |
| D6 | 直播/千川为薄领域 Facade，共享小能力 | 不引入通用工作流框架或消息队列 |
| D7 | 生命周期失败使用稳定机器错误码 | 前端按 code 提示刷新、等待前序、采用版本等恢复操作 |
| D8 | 共享状态矩阵 + 双领域 Adapter + 临时 PostgreSQL Gate | SQL revision、锁与回滚不只依赖内存仓库 |
| D9 | 日视图无 OCR/迁移等重副作用 | 历史修复可观察、可重试；日读取有查询数/延迟预算 |
| D10 | 版本历史迁为追加式子表 | 主表只保留当前版本引用和轻量摘要 |
| D11 | 删除绕过排班的人工新建/编辑/删除入口 | 页面不再发起不存在的 CRUD API |
| D12 | 接播边以稳定身份在事务内做合法性与无环校验 | 自动与手动均只验证同数据域、相同 `room_id`/账号、时间严格前序；唯一自动候选才连边，多个候选返回 `SHEET_PREDECESSOR_AMBIGUOUS`；允许跨日与 `not_started` 前序，不回退展示名称 |
| D13 | 数据单切换到稳定 `room_id` | 名称仅为展示快照；回填不唯一或缺失时迁移硬失败 |
| D14 | 排班快照与人工实际信息字段级分层 | 自动投影带来源版本/fingerprint，不覆盖人工实际字段 |
| D15 | 破坏性命令只保留最小恢复记录，不建设生命周期版本状态机 | 复用 `sheet_metric_versions`，允许 `snapshot_id` 为空；`reset` 前以事务内 `appendRecoveryRecord` 追加完整指标与截图引用，再清空指标及接播闭包；实际分段删除仅允许无事实的误建分段，存在事实时拒绝；`current_version_id` 表示最近可恢复的数据证据，而非当前页面状态 |

## 审查结论汇总：复用、替换、删除、递延

| 处理 | 能力或边界 | 进入 Delivery 的方式 |
| --- | --- | --- |
| 复用 | `sheet_metric_versions` 的追加式事实历史 | 改为唯一指标事实源；主数据单只保留版本指针，不再双写指标 JSON |
| 复用 | 直播/千川领域计算、房间解析、时段冲突检查与领域上下文 SQL | 作为薄领域策略接入共享事务和输入版本服务，不合并为通用数据源 |
| 复用 | `schedule_projection_tasks` 的租约、generation 与基础设施重试 | worker 改调 `sheet-day-projection.projectDay()`；事实冲突改为 `blocked`，不自动修复 |
| 替换 | 分散的生命周期/实际分段私有事务 | `sheet-lifecycle-transaction` 成为唯一事务、锁、revision fence 与闭包回滚持有者 |
| 替换 | 插件自动上传与 OCR 直接写指标 | 域内签名输入提交 + `sheet-input-versioning`；插件为主输入，OCR 为带证据的人工候选 |
| 替换 | 读取时 `ensureDay()` 与双 projection type 协作 | 单一原子 `data_sheets` 投影任务；所有日视图严格只读 |
| 替换 | 主表指标 JSON 与候选计数缓存 | 版本指针 + 批量读模型 + 只读待处理摘要；前端不自算领域规则 |
| 删除 | 两条 `/auto-upload`、旧 `sheet-auto-upload-service`、千川 `structured-import` 写入路由及直接调用 | 新域内输入提交契约完成并通过 Gate 后一次性删除，不保留 adapter |
| 删除 | `raw_metrics`、`calculated_metrics`、`final_metrics`、`manual_overrides` 的主表写入/兜底读取 | 一次性迁移、行数和字段 fingerprint 校验后删除，无兼容分支 |
| 删除 | 名称/时间容差匹配、`getByScheduleEntryId`、全量 `syncAutomaticContinuationLinks`、绕过排班的通用人工 CRUD | 以稳定 ID、显式人工命令和冻结事实边界替代 |
| 递延 | 千川素材、评论分析、浏览器/插件运行时、千川成交人数真实来源确认 | 不纳入本轮 Schema/迁移；来源确认前保持 `blocked_external` |
| 递延 | 直播异常监控 | 现设计不符合需求；在独立审查中删除后重做，不与 Wave 2 兼容拼接 |

## 目标状态图

```text
排班投影 ──> pending ──> processing ──> needs_review ──> completed
                           │                   │
                           └──> failed          └──> reset ──> pending

接播前序未完成 ──> waiting_predecessor ──(前序完成后重算)──> needs_review
显式未开播 ──────> not_started
```

## Wave 2.b-0 指标字段台账增量（已确认）

截图所列直播数据单指标中，除下列条目外均已有对应基础字段或派生公式。`成交人数`在两张截图中重复出现，按一个字段计算。

| 业务字段 | 目标层级 | 公式或来源 | 结论 |
| --- | --- | --- | --- |
| 千次曝光成本 | 派生 `calculated_metrics` | `千川消耗金额 / 曝光次数 × 1000` | 新增；不新增 OCR 原始字段；分母为空或为 0 时返回 `null` |
| 下播在线人数 | 基础、点时值 | 现有 `onlineViewers` | 实现已有，补齐数据契约；不作为累计值参与接播扣减 |
| 千川成交人数 | 基础、待确认来源 | 不能使用现有“整体成交订单数”替代 | 记录为需求；真实千川来源字段/截图别名尚未确认，迁移和公式在取得样本前保持 `blocked_external` |

已有且不重复新增的字段包括：GMV、净成交金额、千川消耗金额、支付 ROI、净成交 ROI、曝光进入率、观看成交率、GMV 客单价、成交人数、累计观看人数、曝光次数、退款金额、退款率、千次观看成交金额、成交件数。

### 补充 Gate

- `W2-U3`：千次曝光成本只由已完成接播扣减后的基础指标计算；校验正常值、分母为 0/缺失、接播和人工消耗修正。
- `W2-PG3`：历史版本回放和迁移后，`onlineViewers` 保持点时语义；千川成交人数在来源未确认时不得以订单数回填。

## Delivery 切片（需逐片再次确认后实施）

Delivery 按 Schema → 领域写入 → 投影/读模型 → 页面与文档的顺序分切片交付和测试；不分阶段上线。所有切片与 Gate 完成后才进行一次正式切换，生产环境不长期混合新旧路径。

### Wave 2.b：身份、版本与字段所有权 Schema

1. 先冻结本节的字段台账：千次曝光成本、下播在线人数与待确认的千川成交人数。
2. 给两类数据单引入 `room_id` 与名称快照；使用现有排班 room identity 的同等预检策略回填。无法唯一映射时必须在任何破坏性变更前失败退出并输出记录清单，不猜测名称/时间、不写入部分结果；人工修正后从头重跑。
3. 将 `snapshot_versions` JSONB 迁为追加式版本子表；主表存当前版本引用/摘要。
4. 拆分 `schedule_context` 与 `actual_context`，记录排班来源 revision 或稳定 fingerprint。
5. 迁移与回填必须在临时 PostgreSQL 上可重复执行，并验证旧历史不被静默改写。
6. 直播与千川各自维护领域 `metricRegistry`，同一份定义用于输入校验、计算、完成阻断项和 API 展示信息；前端仅按返回字段分组、标签和状态渲染，不硬编码或跨域复用字段来源。

#### 离线交付记录（2026-08-14）

- 已实现：稳定 `room_id`/名称快照、计划与实际上下文、排班来源 revision、`current_version_id` 与 `confirmed_version_id`；历史 `snapshot_versions` 与无截图指标均迁入追加式 `sheet_metric_versions`。
- 历史行统一标记为 `legacy_snapshot`，可保留原截图引用，也允许 `snapshot_id = NULL`，不会伪造成插件或 OCR 输入；完成态历史单回填最近确认版本指针。
- 已实现：直播、千川各自的 `metricRegistry`，以领域原有字段定义生成输入可写性、完成缺失项和 API 字段元数据；千川成交人数仍未被订单数替代。
- 已验证：临时 PostgreSQL 通过无法映射房间时的零写入预检、历史无截图版本、双指针回填和迁移重放；不代表生产切换完成。
- 明确递延：输入账本、插件候选/OCR 补录采用、生命周期事务、读模型和旧主表指标字段的单次最终删除，仍按 2.c/2.d/2.e 执行；本次未部署。

### Wave 2.c-1：生命周期事务与接播闭包（已确认 1A、6A）

1. 抽出内部共享 `sheet-lifecycle-transaction`；它只负责事务、稳定顺序锁、`expectedRevision` fence、稳定错误码与回滚，不承载字段映射或指标计算。全部人工生命周期命令必须携带 `expectedRevision`，缺失或陈旧时统一返回 `409 SHEET_REVISION_CONFLICT` 且不产生部分写入；`SHEET_PREDECESSOR_INVALID`、`SHEET_PREDECESSOR_CYCLE`、`SHEET_PREDECESSOR_PENDING` 用于分类接播恢复操作。按数据单 ID 的稳定顺序锁定当前与前序数据单，在同一事务中执行写入及可达接播闭包重算；直播/千川 Facade 继续提供各自的领域策略。
2. 手动接播边只能在锁定后的行上验证：同数据域、`room_id` 与账号一致、时间严格前序且无环；不满足时返回机器可读错误码且不落库。
3. OCR、插件采集及任何网络调用均在事务外完成；事务只接收已验证的输入，任一写入或下游重算失败即整体回滚。
4. `reset` 是需额外保全旧指标的破坏性命令：复用 `sheet_metric_versions`，将 `snapshot_id` 改为可空并新增接收 `client` 的 `appendRecoveryRecord` 小步骤；在同一事务先写入完整指标快照、可空原截图引用和 `reason: reset`，同步更新 `current_version_id`，再清空指标和重算闭包。既有按截图查询版本的路径只匹配非空 `snapshot_id`，不把恢复记录扩展为候选版本或生命周期状态机。
5. 替换 `actual-segment` 的整段私有事务入口：`sheet-lifecycle-transaction` 是唯一事务持有者，实际信息仓库改为接收 `client` 的小步骤；复用房间解析、时段冲突检查、直播/千川上下文 SQL 及各域计算策略。主写入、实际上下文同步、重算和接播闭包在同一事务提交；迁移调用方后删除 `updateLiveContextAndSyncQianchuan`，不保留兼容分支。
6. 实际分段新增以来源数据单的 `expectedRevision` 为条件，删除以被删分段的 `expectedRevision` 为条件；两者均在锁内复核，缺失或陈旧统一返回 `409 SHEET_REVISION_CONFLICT` 且不产生部分写入。复用时段规范化、排班级锁、冲突/依赖检查和直播至千川派生 SQL；替换无 revision 的私有方法，迁移后删除旧入口，不保留兼容分支。
7. 实际分段的硬删除只用于全新、无事实的误建分段：锁内确认无指标、人工覆盖、截图关联、版本、看板采集、素材记录和后续接播引用，才允许删除；否则返回 `409 SHEET_SEGMENT_HAS_FACTS`。不引入软删除、备份归档兼容或跨素材模块设计。
8. 所有现存人工事实写命令——确认、未开播、重置、实际信息、上下文、接播、截图选择及实际分段新增/删除——均必须收到正整数 `expectedRevision`；缺失或陈旧统一返回 `409 SHEET_REVISION_CONFLICT`。路由只透传，服务命令入口强制校验；旧内部调用和前端一次性迁移，不保留无 revision 兼容路径。插件自动上传和 OCR 异步留在 2.c-2，最终写入继续遵循各自的 revision 规则。
9. 全部人工生命周期命令迁入同一事务边界：`sheet-lifecycle-transaction` 只负责事务、锁、revision fence 与回滚，直播/千川服务继续保留领域规则和计算。仓库将既有 SQL 替换为接收 `client` 的小步骤；确认、未开播、重置、上下文、接播、截图选择和分段操作在同一事务内完成主写入、恢复记录或版本、下游闭包重算及千川看板采集失效。路由通知仅在提交成功后执行；不引入通用状态机或事务编排框架。
10. 接播关系以稳定身份建立：自动与手动均只验证同数据域、相同 `room_id`、相同账号和严格绝对时间前序，删除 `room_name`、主播名称和名称回退判断。自动候选仅在唯一时连边；零个不连，多个不猜测并返回/呈现 `SHEET_PREDECESSOR_AMBIGUOUS`，由人工选择；跨日按绝对时间判断。
11. 接播闭包采用连续性分区锁：每个生命周期命令按数据域、`room_id`、账号取得事务级咨询锁；实际信息改变分区时按规范顺序同时取得旧、新分区锁。锁内重新解析接播关系与完整下游闭包，按数据单 ID 升序 `FOR UPDATE` 锁定涉及行，再完成校验、主写入、闭包重算和版本/失效处理；自动接播关系写入使用同一锁契约。
12. 保持“临时下播 → 保存实际结束时间 → 新增续播”的实际分段路径：结束时间保存成功后返回新 revision，新增分段以该 revision 写入；只要与同一排班既有段不重叠，即允许断播间隔，并保留原排班关联和派生千川数据单。从某单新增续播本身是明确手动接播意图：同一事务内新直播分段关联该来源直播单、新派生千川单关联来源对应千川单，均写入 `manual_yes` 并各自重算下游闭包；仍需验证同域、`room_id`、账号和严格时间前序。
13. 错误契约一次性收口：共享 `sheetError(message, { status, code, details })` 替换位置参数工厂，实际分段复用该工厂并一次性迁移所有数据单命令错误。中文 `error` 仅供阅读，前端只按 `code` 分流，路由只序列化不从文案反推；至少覆盖 `SHEET_REVISION_CONFLICT`、`SHEET_PREDECESSOR_INVALID`、`SHEET_PREDECESSOR_CYCLE`、`SHEET_PREDECESSOR_PENDING`、`SHEET_PREDECESSOR_AMBIGUOUS` 和 `SHEET_SEGMENT_HAS_FACTS`。

### Wave 2.c-2：输入版本、插件候选与人工 OCR 兜底

1. 抽出 `sheet-input-versioning`：插件候选输入版本、显式采用、完成态保护；人工 OCR 补录/修正经显式提交后作为可追溯输入版本写入。
2. 插件自动输入使用操作 token 加读取 revision；冲突时保守停止并保留证据，不自动覆盖或盲重试。OCR 补录/修正属于人工写入，使用 `expectedRevision`，提交后进入常规重算与再次确认流程。
3. 删除千川旧 `structured-import` 写入 API（按排班与按数据单两条）；保留大屏采集记录为证据查询。插件输入由服务端签发目标千川单、operation token、base revision 与 submission key，插件只提交候选输入和证据，不以排班 ID 定位目标、也不直接写 `raw_metrics`。
4. 删除插件截图上传按直播间名称、账号和下播时间容差猜测目标的路径。插件只使用预签发的目标数据单、operation token、base revision 与 submission key；token 失效、目标已历史化或无法解析时，原始 payload 与证据以 `targetSheetId = null` 写入 `sheet-input-versioning` 账本并返回 `SHEET_INPUT_TARGET_UNRESOLVED`，零指标写入。人工选定目标后才创建关联候选输入版本。
5. 待归属输入复用追加式 `sheet-input-versioning` 账本，不新建 worker 或独立队列；允许初始 `targetSheetId = null`。以 `sourceType + submissionKey + payloadHash` 幂等：完全相同重传返回原记录；同一提交键而内容不同则全部保留并标记待人工核对。人工归属时基于原始记录创建关联候选输入版本，原始 payload、证据与归属操作永久保留；Wave 2 无自动物理清理，保留期和显式清理后续单独设计。
6. 不新建持久化 `sheet-input-operation` 表。插件使用无状态签名 `operation token`，绑定 `sheetId + baseRevision + sourceType + submissionKey + expiresAt`，服务端仅维护验签密钥；验签后才接受输入。验签成功但目标 revision 已变化时，保留 payload 与证据并返回 `SHEET_INPUT_REVISION_CONFLICT`，不得写指标；过期或目标无效仍按无目标输入账本处理。
7. 有效插件输入（token 验签成功、目标 revision 等于 `baseRevision`、数据单可编辑）在同一 `sheet-lifecycle-transaction` 内追加输入及证据、解析/计算指标、追加 `sheet_metric_versions` 并切换 `current_version_id`，作为带前置条件的自动采用。OCR 人工补录/修正、revision 冲突、无目标、同一 `submissionKey` 内容不同、以及已锁定/已确认的数据单只保留候选输入；人工采用必须携带 `expectedRevision`，且只追加新指标版本，不改写历史版本。
8. 新增不可变 `sheet_input_versions`：每次插件/OCR 输入记录原始 payload、规范化基础字段、证据引用、来源元数据、操作者与时间。新生成的 `sheet_metric_versions` 以 `input_version_id` 单向关联输入，一条输入至多采用一次；候选状态由不存在关联指标版本推导，不新建 adopted/status 状态机。人工修正创建新的 input version 并引用原输入；既有历史版本和 `reset` 恢复记录允许 `input_version_id = null`。
9. 插件与 OCR 输入均采用字段补丁契约：只声明本次实际提供的基础字段，字段缺失表示不修改，显式 `null` 才表示人工确认清空。采用时基于目标数据单最新已采用的基础输入快照合并补丁（不得以计算后/最终指标作基底），再统一重算接播扣减、派生指标和最终指标。payload 中的派生字段只作为原始证据保留，不直接写入指标；删除 `manual_overrides` 并行写路径，人工修正全部走新的 input version。
10. 若当前 `sheet_metric_version` 的 `input_version_id` 指向人工 OCR 修正输入，后续插件输入一律仅保留候选，不自动采用；用户携带 `expectedRevision` 显式采用插件候选后，新版本继续标为插件来源，后续满足第 7 条的插件输入恢复自动采用。无需新增锁表或状态机，直接由 `current_version_id → input_version_id → sourceType` 推导。
11. `sheet_input_versions` 使用单张共享表，保留 `sheet_type`，设置 `live_data_sheet_id` 与 `qianchuan_data_sheet_id` 两个可空外键。数据库 `CHECK` 保证：已归属时恰好一个外键非空且与 `sheet_type` 一致；未归属时两个外键均为空。禁止无真实 FK 的通用 `sheet_type + sheet_id` 多态关联。
12. 原待归属输入不可改写。人工选择目标时，必须携带目标数据单 `expectedRevision`，创建带 `parent_input_version_id` 的已归属候选输入；相同原输入与相同目标幂等返回既有候选，不同目标保留为独立候选供人工核对。归属过程不自动采用、不写指标。
13. 每条 `sheet_input_versions` 创建时固定 `sheet_type`，待归属输入也必须带明确数据域，人工归属只能选择同域数据单。直播与千川的数据来源不同，禁止跨域复用 input version，也禁止逻辑复用证据记录或证据引用；另一数据域必须独立采集或独立人工提交，生成新的输入与证据留痕。
14. `sourceType` 只表示原始采集来源，且仅允许 `plugin_auto`、`ocr_manual`，不设无证据的 `manual` 指标编辑来源。插件输入必须保存原始 payload、采集时间、插件版本/执行上下文；OCR 输入必须保存截图/文件、OCR 原文（包括识别失败或为空的结果）、人工字段补丁、操作者与时间。人工归属、采用等均为操作元数据，不得改变原始 `sourceType`。
15. 凡输入已持久化但未采用，插件接口统一返回 `202`、稳定 `code` 与 `inputVersionId`，插件不得自动重试。至少覆盖 `SHEET_INPUT_TARGET_UNRESOLVED`、`SHEET_INPUT_REVISION_CONFLICT`、`SHEET_INPUT_SUBMISSION_CONFLICT`、`SHEET_INPUT_MANUAL_REVIEW_REQUIRED`；相同 payload 重传返回既有记录，只有有效自动采用才返回成功。
16. 数据单允许在存在未采用候选时完成；`completed` 只冻结当前指标版本，不删除、不自动采用候选。页面必须显示待处理候选数量。完成后若要采用候选，必须显式重开/进入复核、携带 `expectedRevision`、重新计算并再次确认；候选不得自动改变完成态。
17. 不复用 `reset`。非完成态由 `adoptCandidate`，完成态由 `reopenAndAdoptCandidate` 专用显式命令处理；均携带 `expectedRevision`，在同一 `sheet-lifecycle-transaction` 内锁定候选和数据单、追加新指标版本、重算接播闭包，并进入 `needs_review` 等待再次确认。旧完成版本保留为历史，不走清空指标的破坏性恢复语义。
18. 新增极小、追加式 `sheet_input_review_events`，仅记录人工“忽略候选”决定、必填原因、操作者和时间。原 input 不改写、不删除；页面待处理数由“未采用且无忽略事件”推导。被忽略记录仍可在历史查看，必要时仍允许显式采用；该表不是状态机，只是不可变人工决策日志。
19. 忽略候选命令仅在事务中锁定 input，确认尚未被采用后追加忽略事件，不需要目标数据单 `expectedRevision`。与采用并发时由同一 input 锁串行：先采用则拒绝忽略并返回 `SHEET_INPUT_ALREADY_ADOPTED`；先忽略不阻止后续显式采用。忽略不改变数据单、指标或生命周期。
20. `payloadHash` 对原始业务内容的规范化序列计算 SHA-256：固定字段排序、保留字段值原样，纳入 `sourceType`、数据域、基础字段补丁、原始 payload，以及每个证据文件的内容摘要；排除接收时间、请求 ID 等传输元数据。完整原始 payload 始终保存，不因哈希规范化丢失细节。
21. 不回填伪造 `sheet_input_versions`。迁移后，旧 `sheet_metric_versions` 与 `reset` 恢复记录继续允许 `input_version_id = null`，保留既有截图/版本证据；仅切换后的新插件/OCR 输入才进入输入账本。禁止按旧截图、OCR 请求或 JSON 指标猜测回填来源。
22. 每个新 `sheet_metric_version` 记录 `calculation_version` 并保存当时完整计算结果。公式更新只影响后续采用，历史版本不自动重算；将来如需修正，只能另设显式“基于某 input 重新计算并追加版本”命令。禁止页面读取时按当前公式动态重算历史版本。
23. 每条 input 只保存本次字段补丁与原始证据；每条新 `sheet_metric_version` 额外固化本次采用后的完整 `base_metrics` 快照及计算结果。下次补丁直接读取当前版本的 `base_metrics` 合并，不遍历整条输入链；旧历史无需强行补全输入链。
24. 彻底替换指标双写。直播/千川主数据单只保留 `current_version_id`、`confirmed_version_id`、生命周期和轻量摘要；`sheet_metric_versions` 持有 `base_metrics`、计算结果、展示结果、`calculation_version` 与 `input_version_id`。读取批量关联当前版本；删除 `raw_metrics`、`calculated_metrics`、`final_metrics`、`manual_overrides` 的主表写入与兼容分支。
25. 一次性切换到版本单写。迁移优先复用已等价的当前指标版本；若主表仍有指标但没有等价版本，则追加标记 `legacy_snapshot` 的指标版本（`input_version_id = null`，不重新计算）。随后设置 `current_version_id`；已完成数据单同时设置 `confirmed_version_id`。完成行数/字段 fingerprint 校验通过后，才在同一切换流程删除主表指标列和全部兜底读取；校验失败则不删旧列、整体回滚或退出，不启用双写或双读兼容。
26. 由数据库约束保证 input 采用唯一性与目标一致性：对非空 `input_version_id` 建唯一约束；并用外键/约束验证该 input 与 `sheet_metric_version` 属于同一数据域、同一目标数据单。历史版本与 `legacy_snapshot` 的空 `input_version_id` 不受影响；禁止仅依赖服务层查询判断。
27. 仅由已持有稳定数据单上下文的服务端捕获编排发起 token 签发：在数据单 ID、当前 revision、数据域均明确时生成 token 并交给插件。插件只消费签发结果，不能拿房间名、账号、时间或自报 sheet ID 换取 token；推送/轮询等具体传输仍属插件运行时，不在本轮范围。
28. 先将截图/文件证据持久化，取得内容摘要与不可变存储引用并确认可读；之后才在同一数据库事务创建 input、引用证据、并按规则自动采用或保留候选。文件写入失败则不创建 input；数据库提交失败时文件仅为无引用存储对象，不生成不完整业务记录。
29. 服务端按数据域基础字段白名单校验。未知字段、派生字段、非法值或不兼容 schema 的输入，完整 payload 与证据照常保留为候选，返回 `202 SHEET_INPUT_SCHEMA_UNSUPPORTED`，不得自动采用；只有已知基础字段才进入字段补丁和计算。禁止静默忽略。
30. 每条输入必须携带并保存 `input_schema_version`。服务端按数据域维护受支持版本；插件 token 同时声明期望版本。未知版本依第 29 条保留为候选并返回 `SHEET_INPUT_SCHEMA_UNSUPPORTED`，不维护字段别名或旧格式自动转换。
31. 删除直播与千川两条 `/auto-upload` 路由、旧 `sheet-auto-upload-service` 和所有直接调用。按数据域分别提供新的签名输入提交 API，内部复用 `sheet-input-versioning`，只接收 token、`submissionKey`、`input_schema_version`、字段补丁与证据；不保留 adapter。
32. 对外提供两个领域输入提交入口，直播与千川各自使用 `input-submissions` 路由；路由只负责各域请求契约，内部复用 `sheet-input-versioning` 与生命周期事务。禁止一个通用 `/sheet-inputs` 通过请求体 `sheetType` 混合两域。
33. 输入采用触发接播闭包时，目标数据单追加 `origin = input_adoption` 的版本并关联 input。每个受影响下游单独追加 `origin = continuation_recompute` 的版本，`input_version_id = null`，以 `caused_by_metric_version_id` 指向本次上游版本；下游保留自身 `base_metrics`，只重算受接播影响的结果。禁止复用上游 `input_version_id` 到下游版本。
34. 采用上游候选若接播闭包存在已完成下游数据单，则保守阻断：候选继续保留，不写目标或任何下游指标，返回 `202 SHEET_DOWNSTREAM_COMPLETED_CONFLICT` 与受影响数据单列表。之后只能由人工显式“重开受影响链并采用”专用操作处理；禁止自动改写已完成下游，也禁止只更新部分下游。
35. 专用“重开受影响链并采用”命令提交目标候选 ID 和“受影响完成数据单 → expectedRevision”映射。服务端在同一 `sheet-lifecycle-transaction` 中按稳定顺序锁定候选、目标和完整闭包，复核链路与 revision；任一不匹配返回 `409 SHEET_REVISION_CONFLICT`、零写入。通过后目标与所有受影响完成下游一起进入 `needs_review`，追加版本并重算。
36. 人工归属时复用 `sheet-history-classifier`；目标为只读历史则不创建子候选，原待归属输入保持原样，返回 `SHEET_INPUT_TARGET_READ_ONLY`。完成但非历史的数据单仍可创建候选，后续按显式重开流程采用。
37. `confirmed_version_id` 定义为“最近一次已确认版本”。完成时指向当前版本；重开、采用候选和接播重算后仍保留该指针，直到下次确认才更新。只有 `status = completed` 时页面才将其视为当前最终版本。
38. 主数据单只保存版本指针、revision、生命周期、计划/实际上下文和时间戳；不缓存任何基础/派生/最终指标，也不存候选数量。日视图以批量查询关联当前版本与候选聚合，返回只读摘要。
39. 每条未采用候选在创建时保存不可变 `review_reason_code`：目标未解析、revision 冲突、内容冲突、OCR 人工复核、Schema 不支持、完成态/下游完成冲突或当前人工修正保护。待处理消息与页面摘要只按该码展示与深链，不从日志或当前关联临时猜测；忽略继续只追加 `sheet_input_review_events`，不改候选。
40. 插件/OCR 未提供的基础字段保持 `null`，不得以 `0` 或旧值补齐；真实 `0` 仍为零。依赖缺失基础字段的派生指标保持不可计算，不写入伪造数值；页面以“待补录/不可计算”展示。
41. 有截图时，OCR 人工补录/修正必须先持久化截图或文件证据，并在提交前展示 OCR 原文与字段补丁预览；提交仅创建带证据的 `ocr_manual` 候选，不直接改当前指标。截图也缺失时，可填写基础字段和核算原因创建无伪造证据的 `manual_calculated` 候选。两条路径后续都只能在候选详情中携带最新 `expectedRevision` 显式采用。
42. `SHEET_INPUT_SCHEMA_UNSUPPORTED` 候选只展示插件输入版本、原始证据与原因，不提供强制采用；人工可改用 OCR 补录生成新的受支持 `ocr_manual` 候选，插件修复后重新提交。禁止忽略未知字段或自动猜测字段映射。
43. 相同 `submissionKey + payloadHash` 的幂等重传只返回原输入，不新增版本、候选或待处理消息；同一提交键但内容不同则保留各自输入，并分别以内容冲突原因展示。
44. 已保存候选的证据文件后来不可读取时，保留候选与已知数据，返回并展示 `EVIDENCE_UNAVAILABLE`；在证据恢复或重新提交带证据的新输入前，阻止采用与确认，不删除任何记录。
45. 每个领域维护独立的完成必填字段集合；确认完成前列出缺失项与不可计算项。数据单可保留在 `needs_review`，但缺失或未知数据不得进入 `completed`。
46. 直播与千川各自的领域服务返回 `completionBlockers[]`（字段 code、原因码、展示信息）；前端仅展示，不维护必填清单或计算规则。
47. 只读待处理聚合除输入候选外，还返回“数据单待确认”摘要：每个 `needs_review` 数据单最多一条，含领域、阻断项摘要与深链；候选仍按输入版本单独计数。普通自动上传成功但无需人工动作时不产生消息。
48. 无插件/OCR 输入的既有历史指标迁移为 `legacy_snapshot`，明确标注“历史迁移快照”；可作为既有完成单确认版本参与正式统计，但不伪造 `plugin_auto`/`ocr_manual` 来源，也不能按新输入流程修改。

#### 本子切片实施记录（2026-08-14，未部署）

- 已复用 `sheet-input-versioning`、`sheet_metric_versions` 与 `sheet-lifecycle-transaction`：插件输入在 token、revision、schema、浏览器会话来源都通过后才在同一事务自动采用；任一前置条件不满足时保留不可变候选和证据，零指标写入。
- 已替换两域插件入口为服务端预签发目标列表 + `input-submissions`；插件不能通过房间名、账号、时间或自报数据单 ID 换取 token。来源校验失败同样保留候选，不降低会话归属约束。
- 已替换 OCR 上传为携带 `expectedRevision` 的人工候选创建；截图、OCR 原文（含失败或空结果）和字段补丁保留，但不会覆盖当前数据。前端和演示态均显示“候选已保存，未覆盖当前数据”。
- 已删除直播/千川旧 `/auto-upload`、千川 `structured-import` 路由、旧按名称/时间匹配的 `sheet-auto-upload-service`，以及来源不同的千川“结构化采集证据/5 分钟趋势”展示；不保留 adapter。
- 已验证：`npm run test:serial` 1151/1151、`npm run build:dashboard`、`npm run verify:wave-2:sheet-lifecycle:local` 均通过。最终主表指标单写、严格只读日视图、候选采用/忽略页面和历史截图直接写入链的删除，仍分别在 2.d/2.e 完成后才可切换上线。

### Wave 2.d：排班投影、修复与读取性能

1. 抽出 `sheet-day-projection` 作为计划层唯一写入口，以来源 revision/fingerprint 条件更新；由排班事实变更触发、可观察且可重试，同一 business date 的投影、孤儿判定、自动接播链接在事务内完成并使用连续性分区锁。
2. `GET /live-data-sheets` 与 `GET /qianchuan-data-sheets` 只做批量读取，不再调用会写入的 `ensureDay`；旧字段迁移移至可观察、可重试的 repair 流，不触发插件采集或 OCR。自动投影不得改 `manual_yes`、实际信息、指标事实或证据；失败保留状态，不在页面刷新时静默修复。排班删除后的数据单全部保留为只读历史孤儿，不由投影物理删除；历史清理如需存在，必须另行设计显式命令和保留规则。
3. 计划投影只更新纯计划单；已有实际信息、指标、截图、版本、人工状态或完成记录的数据单冻结 `business_date` 与原计划快照。此后同一排班发生结构性变化，投影任务返回 `SHEET_PROJECTION_FACTUAL_CONFLICT` 并保留旧事实，等待后续显式重排/迁移命令；不自动覆盖、不自动创建替代单、不随排班静默移动。
4. 复用现有 `schedule_projection_tasks`、租约和 generation，但 worker 改调 `sheet-day-projection.projectDay()`，不再调 `ensureDay()`。任务表补充 `last_error_code`、`last_error_details`；`SHEET_PROJECTION_FACTUAL_CONFLICT` 立即标为终态 `blocked` 且不自动重试，供后续显式重排定位；仅基础设施故障进入现有退避重试。
5. 将 task identity 作为投影事务的 fence，并统一排班写入与投影器的锁顺序：二者都先按稳定顺序取得连续性分区锁，再 `FOR UPDATE` 锁对应任务。`projectDay({ businessDate, projectionType, generation, claimToken })` 随即核验 `generation`、`claimToken` 与 `status='claimed'`；身份不匹配即返回 stale、零业务写入。核验通过才读取排班、写入投影，并在同一事务完成任务。排班变更 enqueue 与事实变更同事务；连续性分区锁先行避免与任务行锁形成反向等待，任务 fence 保证旧任务要么完整提交、随后由新 generation 重投影，要么因身份失效完全不写。
6. 保留 `schedule_projection_tasks` 的租约、generation 与重试，但将同一 business date 的 `live`、`qianchuan` 两条独立任务替换为唯一 `data_sheets` 任务。`sheet-day-projection` 在同一事务内先投影直播数据单，再创建/关联对应千川数据单；这是一项原子、可观察的计划投影。删除双 projection type、跨任务顺序假设和相应 `ensureDay` 调度入口，不增加依赖等待状态机。
7. 千川数据单以 `live_data_sheet_id` 一对一派生/关联，作为新建与当前写入的唯一身份锚点。`schedule_entry_id` 仅保留为可空的来源追溯字段，不参与身份查找、自动合并或回退；删除 `getByScheduleEntryId` 等路径。缺失 live 关联的历史千川单保留为只读历史孤儿，不自动猜测匹配；需要关联只能经后续显式人工迁移命令。
8. `SHEET_PROJECTION_FACTUAL_CONFLICT` 只由显式“保留事实并重新投影”命令解除：命令核验当前排班 revision、冲突 generation 与涉及数据单 revision map；将冻结的直播事实单及其千川派生单保留原计划快照、实际数据、指标、证据并转为只读历史，解除其投影占位，并在同一事务 enqueue 当前日期的新 `data_sheets` generation。Wave 2 不提供将已有事实改绑到新排班的通用迁移工具。
9. 自动接播仅在新建纯计划单时判定一次。数据单一旦有实际信息、指标、截图、版本、人工状态或完成记录，其 `predecessor_sheet_id` 即冻结（包括 `null`）；日投影、读取和 repair 均不得自动重判或重算事实单。后续接播调整只能经人工接播命令并使用 `expectedRevision` 与连续性分区锁；删除全量 `syncAutomaticContinuationLinks` 的投影/读取修复路径。
10. 新建共享、派生式 `sheet-fact-classifier`，不新增持久化 `is_factual` 状态机。直播单与千川单在存在实际信息、任一指标、截图/输入证据、任一指标版本、人工状态/人工接播、完成记录或关联素材/采集事实时均为 factual；日投影、冲突解除、分段删除、自动接播和历史孤儿查询批量读取同一份事实标记并复用该判定。
11. 自动接播候选仅覆盖同一 business date 或相邻自然日，且仍须唯一候选、同数据域、相同 `room_id`、相同账号与严格绝对时间前序；跨更长日期间隔不自动关联，保留未关联交由人工接播。人工接播允许任意时间间隔，但继续执行身份、时间、revision 与连续性分区锁校验。
12. 新建共享、派生式 `sheet-history-classifier`，不新增持久化历史状态：直播单 `schedule_entry_id = null` 即为只读历史；有 `live_data_sheet_id` 的千川单跟随直播源；缺失 live 关联的历史千川单一律只读历史。23A 通过解除直播单当前排班关联转历史，原计划快照不变。日视图、插件匹配、OCR、人工写入和导出复用判定并返回稳定 `readOnlyReason`。
13. 正常日视图只展示当前可工作数据单；历史孤儿进入明确的“历史/孤儿”筛选与计数，保留计划快照、`readOnlyReason`、版本和证据时间线。不混排，也不隐藏。
3. 对接播闭包批量加载并按稳定 ID 顺序写入，避免逐条 N+1。

### Wave 2.e：页面与文档收口

1. 删除不存在的通用人工 CRUD、`confirmed` 残留与依赖中文错误文案的分支。
2. 交付插件候选版本采用、OCR 补录与修正、截图缺失时带核算原因的人工候选、冲突刷新、前序等待、孤儿只读和修复状态的 loading/empty/error/success UI。
3. 更新状态矩阵、API contract、数据所有权与迁移 runbook。
4. 待处理消息气泡只读取全局待处理摘要聚合：返回需人工处理候选的领域、原因码、创建时间与深链，以及每个 `needs_review` 数据单至多一条的待确认摘要和阻断项；直播/千川的详情、采用、忽略与重开操作继续各自在领域路由内完成，聚合不混合或复用输入数据。
5. 待处理消息气泡仅展示摘要与领域深链，不提供采用、忽略或重开按钮。进入领域详情页后，详情接口以最新 revision、生命周期与候选状态计算可用操作；不增加跨域写接口或通用候选操作路由。
6. 用户经待处理消息进入详情页时，按候选 ID 拉取最新状态；候选已采用、已忽略或已不存在时显示“已处理”并刷新气泡，不提供任何写操作。禁止保留消息生成时的旧快照操作。
7. `completed` 时页面主指标显示当前已确认版本；进入 `needs_review` 后页面主指标显示当前待确认版本并显著标记“待确认”，同时提供“上次确认”对照。不得将旧最终值作为当前结果。
8. 基础字段缺失显示“待补录”，派生字段因依赖缺失显示“不可计算/待补录”；真实 `0` 单独显示为零，不以 `0` 或旧值伪装缺失数据。
9. OCR 补录/修正采用两步式流程：先上传证据并预览 OCR 原文与字段补丁，再提交为候选；截图也缺失时允许按人工核算填写基础字段与原因，创建 `manual_calculated` 候选。两条路径都不得直接覆盖当前指标，显式采用仍在候选详情页完成。
10. 忽略候选必须填写原因并二次确认，明确说明该操作仅从待处理队列移除、不删除证据或候选，后续仍可显式采用；确认只追加 review event。
11. 采用候选影响已完成下游时，页面展示完整受影响下游列表并禁止普通采用；只能进入“整链重开并采用”专用确认流程，重新读取每个数据单 revision 后一次性提交，不允许用户自行逐个重开重试。
12. 待归属插件输入仅在同域展示可写、非历史数据单，人工按稳定 ID 选择目标并携带 `expectedRevision` 提交；只创建保留原输入引用的子候选，不自动采用。名称与时间仅可作检索展示，不得作为自动匹配依据。
13. 历史数据单完整保留版本、输入与证据时间线，并明确显示只读原因；隐藏补录、归属、采用、忽略、重开等写操作入口，禁止在历史单直接修改。

#### Wave 2.d 实施记录（2026-08-14，未部署）

- 已复用 `schedule_projection_tasks` 的 lease/generation，并替换为唯一 `data_sheets` 任务和 `sheet-day-projection` 原子写入口；列表读取、素材读取与截图读取不再调用 `ensureDay`。
- 已替换事实冲突的旧式重试：`SHEET_PROJECTION_FACTUAL_CONFLICT` 只能通过 `preserve-facts-and-reproject` 显式解除，命令核对当前排班 revision、冲突 generation 和直播/千川数据单 revision；旧事实与证据不改写，仅将直播来源关联置空而转入只读历史，再入队新 generation。
- 已删除按 `schedule_entry_id` 回退匹配、读取时 OCR/旧字段修复、无截图孤儿删除和全量自动接播重算。自动接播只在投影新建的纯计划单上计算一次。
- 已让千川写入口复用历史判定：缺失直播源或直播源已转历史时，OCR、插件输入与人工写入均返回 `SHEET_HISTORICAL_READ_ONLY`；正常日与历史孤儿分开返回稳定 `readOnlyReason`。
14. 日视图将历史孤儿置于明确的“历史/孤儿”筛选与计数，不与当前可工作数据单混排；筛选内展示计划快照、只读原因及完整证据时间线。
15. 日视图请求严格只读；投影任务 `blocked` 或失败时仅展示状态与详情入口。修复只能由明确专用命令触发，页面刷新不得隐式 `ensureDay`、重试或改写数据。
16. `SHEET_PROJECTION_FACTUAL_CONFLICT` 页面展示冲突排班 revision、冻结事实数据单及其派生千川单；“保留事实并重新投影”走专用确认，明确旧单转为历史只读、当前排班生成新计划单后一次性提交。不得自动解除或无上下文重试。
17. 版本/证据时间线默认展示每次输入/指标版本的来源、时间、操作者、采用/忽略结果、原因码和证据入口；原始插件 payload、OCR 原文与完整字段补丁仅按需展开。
18. `SHEET_INPUT_SCHEMA_UNSUPPORTED` 候选展示输入版本、原始证据与原因，但不提供强制采用；可跳转到 OCR 补录，或在截图缺失时建立带核算原因的人工候选，禁止页面猜测字段映射或忽略未知字段。
19. 任一写操作收到 `409 SHEET_REVISION_CONFLICT` 时停止提交，刷新数据单、候选和影响范围，清除旧确认状态并要求用户重新核对；不得自动重试或沿用旧确认。
20. 待处理消息按唯一输入候选计数：幂等重传不增加候选或消息；同提交键内容冲突的独立输入分别展示为待处理项。
21. 候选证据不可读时展示 `EVIDENCE_UNAVAILABLE`，并禁用采用与确认；候选和已知数据仍保留，等待证据恢复或重新提交带证据的新输入。
22. 确认完成前按领域展示必填字段缺失和派生指标不可计算项；允许保留在 `needs_review`，但页面不得提交缺失或未知数据为 `completed`。
23. 完成阻断项由领域详情接口返回 `completionBlockers[]`；前端仅展示字段、原因和恢复提示，不复制必填或计算规则。
24. 待处理消息同时聚合输入候选与数据单待确认：每个 `needs_review` 数据单最多一条，携带领域、阻断项摘要与深链；普通自动上传成功但无需人工动作时不产生消息。
25. 已完成数据单自身存在候选且无完成态下游时，不显示普通采用；仅提供“重开并采用”专用确认，明确保留当前确认版本、追加新版本、切换 `needs_review` 并要求再次确认。
26. 常规导出与经营汇总只读取 `completed` 数据单的确认版本；`needs_review` 仅在数据单页面作为待确认结果查看，不混入正式统计。
27. 指标分组、标签、值状态和恢复提示由领域 `metricRegistry` 随详情接口返回；前端只渲染契约，不硬编码字段清单、必填规则或跨领域字段来源。
28. `legacy_snapshot` 在历史版本时间线中明确标注“历史迁移快照”；它可作为既有完成单确认版本参与正式统计，但不展示为插件/OCR 来源，也不提供新输入修改入口。

## Gate Manifest

| Gate | 通过标准 |
| --- | --- |
| `W2-U1` | 共享状态矩阵同时运行直播、千川 Adapter：合法转换、非法转换、`not_started`、接播、错误码、领域完成必填字段 |
| `W2-U2` | 命令/路由契约：所有人工写入传 `expectedRevision`；插件自动输入使用 token+revision；OCR 补录/修正经两步人工显式提交；截图缺失时人工核算必须带原因并创建候选；无通用 CRUD 调用；千川旧 `structured-import` 写入路由已删除 |
| `W2-U4` | 常规导出与经营汇总只读取 `completed` 的确认版本；`needs_review` 当前版本不混入正式统计 |
| `W2-PG1` | 一次性本机 PostgreSQL：迁移预检/回填、并发确认、迟到插件输入、候选版本、人工 OCR 补录/修正、截图缺失时人工核算候选、接播环路、闭包回滚、日投影幂等 |
| `W2-PG2` | room 改名、排班来源版本变化、实际字段覆盖和跨日接播均保持 identity/所有权正确 |
| `W2-PG4` | 临时 PostgreSQL：迁移可重复、历史指纹一致、无法唯一回填 identity 时零写入并出清单、同提交并发幂等、内容冲突留候选、证据不可读阻断采用、完成下游阻断、整链重开原子回滚、跨域/目标约束，以及旧路由和兼容调用已删除 |
| `W2-P1` | 20 场次日视图查询预算与 p95 基线；普通读取不触发插件采集、OCR、排班投影或历史修复 |
| `W2-B1` | dashboard build；`/live-data`、`/qianchuan-data` desktop 与 390x844 验证插件候选版本、OCR 两步补录/修正与显式采用、截图缺失时带原因的人工核算候选、Schema 不支持的证据与受控兜底、含理由确认的忽略、待归属输入的稳定 ID 人工归属、完成数据单的重开并采用、完成下游冲突的整链重开确认、投影事实冲突的保全确认、revision 冲突后的重新核对、等待前序、实际分段、历史/孤儿筛选与只读证据时间线、版本摘要与按需证据展开、待确认与上次确认对照、缺失值与真实零的区分，以及待处理消息气泡的候选与数据单待确认聚合、稳定原因码、无写按钮、领域深链与“已处理”陈旧跳转状态 |
| `W2-E1` | 三条脱敏真实样本：正常成交、消耗无成交、接播或跨日；输入、计算、状态、页面逐项核验 |

`W2-E1` 目前为 `blocked_external`：尚未获得用户确认的脱敏验收样本。已允许在逐片再次确认后先实施并验证离线切片、临时 PostgreSQL Gate 与前端 fixture；但 Wave 2 不得在 `W2-E1` 未完成时标记完成，所有 Gate 通过前不得部署。

## 不在本轮实施范围

- 本文仅冻结计划和 Gate，不授权任何 Delivery 代码、迁移、部署或生产数据库操作。
- 直播异常监控（含“数据已过期”横幅）不属于 Wave 2 数据单生命周期；当前实现不符合需求，后续独立审查时可整体移除，待用户重新定义需求后再从头设计。
- 不引入消息队列、事件溯源或通用工作流框架。
- 千川素材、评论分析与直播素材数据仍按用户决策延后至模块开发完成后 Review。
