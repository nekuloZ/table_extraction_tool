# 主播全生命周期：实施契约定稿

日期：2026-09-22。状态：`PLAN_READY_NOT_IMPLEMENTED`。

2026-09-24 状态索引：上行及本文“尚未实现”是定稿时的计划基线，业务契约保持不变。当前本地实现/验证与未完成的正式交付门槛见 [交付核对](../implementation-history/2026-09-24-streamer-delivery-audit.md) 和根 `docs/TODOS.md`；不将计划定稿或本地测试等同于已部署。
主设计：`streamer-lifecycle-and-workload.md`；决策：D1–D23。
只读证据基线：`131d1585da3e1971104e302efdd72f7a41bd4e8f`。

这是实施输入，不是已上线 API 或已执行 SQL。本文把已确认规则落到字段、约束和入口，不新增工资、时间审核或采集准入规则。实施前重新核对实际发布基线；本轮未授权生产迁移、安装或部署。

## 1. 接口与命令

所有路径沿用 `/api/schedules`，保留现有认证和 `data` / `error` 响应封装。数字 ID 必须为正安全整数；日期严格为有效的 `YYYY-MM-DD`，按上海日期解释；不能让无效日期自动进位。所有写请求由服务端重新校验，不相信前端候选或预览。

| 路径 | 请求与返回约定 |
| --- | --- |
| `GET /streamers` | 原列表追加 `productIds`、品名称和当前合作段 ID；不附全量工作量，不按姓名识别人 |
| `POST /streamers` | `name, stage, startDate, productIds, notes, requestId`；阶段明确选择，不默认全职；至少一个有效品；首段、档案和操作留痕原子创建 |
| `PUT /streamers/:id` | `name, notes, productIds, expectedRevision`；仅基本资料。同值旧阶段字段可兼容，实际改变生命周期则拒绝；旧 `roomIds` 不参与资格保存 |
| 既有房间修改入口 | 增加 `productId`，沿用 `expectedRevision`；显式 `null` 表示未配品。品名称由同一字典解析，旧文本字段只兼容展示，不作为另一份可独立修改的资格依据 |
| `GET /streamers/:id` | `{streamer, cooperationPeriods, stagePeriods, historyIssues, lifecycleOperations}`；操作历史只返回本模块必要审计信息，不携带凭据；历史缺失/日期冲突明确展示 |
| `POST /streamers/:id/lifecycle` | 公共字段 `action, expectedRevision, requestId, reason`，各动作必填字段见下表；返回 `{operation, streamer, affectedEntries}` |
| `GET /streamers/:id/archive-preview` | 接受拟结束的 `cooperationId, endDate`；返回未来排班、可见实际记录冲突及资料不足提示；纯只读，不授权后续免检保存 |
| `POST /streamers/:id/archive` | 旧入口适配 `end_cooperation`，缺必要日期/请求标识等提示刷新，不只改 `is_active` |
| `POST /streamers/:id/restore` | 必须明确 `resume_cooperation` 或 `undo_archive` 及其必需字段；映射到同一命令实现，不猜动作 |
| `GET /streamers/:id/workload` | 完整范围汇总与明细分页，见第 3 节 |

动作枚举是 API 名称，不扩展已经确认的业务操作：

| action | 特有输入 | 保存范围 |
| --- | --- | --- |
| `change_stage` | `cooperationId, stage, effectiveDate` | 新阶段从当日生效，上段截至前一日；同日录错走更正，不造重叠段 |
| `end_cooperation` | `cooperationId, endDate, endType` | `endType` 表达试播不录用或结束合作；原子结束本段、结束末阶段并归档；D6 检查实际记录；未来排班保留 |
| `resume_cooperation` | `stage, startDate, productIds` | 同一主播新合作段；保留以前期间，不能伪装成撤销归档 |
| `correct_history` | 明确目标 `cooperationId` / `stagePeriodId` 及拟更正字段 | 校验完整受影响期间，留前后值；不得把未修改的旧快照整份覆盖回来，不按名称寻找目标 |
| `undo_archive` | `targetOperationId` | 按 D23 仅撤销最近一次结束、且之后无生命周期动作；恢复同段，不覆盖后来的基本资料 |

新阶段只接受 `trialing/full_time/part_time`。旧的 `trial_converted_* / trial_abandoned` 保留为旧资料及兼容投影来源，不被当作有明确日期的多段历史。新转正由阶段变化表达，试播不录用由结束类型和原因表达；旧消费者需要的显示值通过统一序列化映射，不各处猜测。

`correct_history` 必须逐个核对目标属于该主播及对应合作段；允许补已核实的缺失日期，不默认从首场直播/今天推断。修改历史段不改变无关后续段和当前基本资料。日期缺失的旧摘要不冒充完整期间，已知期间仍须不重叠。所有日期操作沿用 D5 的按日规则，本版不新增定时生效/自动归档任务；页面须清楚说明当前档案操作的即时影响。

### 错误与重试

| HTTP / code | 含义与前端处理 |
| --- | --- |
| 400 `STREAMER_INPUT_INVALID` | ID、日期、动作、阶段或必填字段无效；保留输入并定位字段 |
| 400 `STREAMER_LIFECYCLE_ACTION_REQUIRED` | 旧普通保存试图修改阶段/日期/归档；引导明确操作或刷新 |
| 404 `STREAMER_NOT_FOUND` | 档案不存在；不转为同名档案 |
| 409 `REVISION_CONFLICT` | 复用当前逐字段冲突核对；草稿与基准版本成对维护 |
| 409 `STREAMER_NAME_CONFLICT` | 沿用现有姓名/别名约束；查重失败不得当作未重名 |
| 409 `STREAMER_PERIOD_CONFLICT` | 期间交叉、阶段越出合作段或归属不正确；返回目标和冲突期间 |
| 409 `STREAMER_HISTORY_INCOMPLETE` | 本动作缺少必要历史依据；指出缺项，原工作量读取不受阻 |
| 409 `STREAMER_END_DATE_CONFLICT` | D6 可见实际开播记录晚于本合作结束日；返回数据单来源 |
| 409 `STREAMER_UNDO_ARCHIVE_NOT_ALLOWED` | 不满足 D23 最近一次撤销条件；提供历史更正入口 |
| 409 `STREAMER_REQUEST_CONFLICT` | 同请求 ID 不同规范化内容/目标；不能换号自动重试掩盖错误 |
| 409 `SCHEDULE_PRODUCT_CONFLICT` | D3 改品新增未来排班冲突，或保存排班时资格已不符合；提供实际冲突对象 |
| 409 `STREAMER_WORKLOAD_CHANGED` | D18 来源变化；保留筛选、统一重载汇总和首页，不拼接 |
| 503 `SCHEDULE_ELIGIBILITY_BUSY` | D22 等待超时；回滚、保留草稿、提示重试，不绕过锁 |

401/403 及其余内部错误沿用现有统一处理；不把存储故障伪装成业务冲突、无数据或保存成功。对新 code 的选择与相关契约样本同步实施。

`requestId` 使用客户端为一次逻辑操作生成的 UUID。相同已提交请求与规范化内容先回放原回执，不再次写入；内容摘要包括动作、目标、字段、日期、原因和基准版本。命令写入失败可用原 ID 重试，提交结果未知也使用原 ID 核对。回执明确 `operationId, resultRevision, replayed`；旧回执不当作当前档案，页面另读最新档案并遵守 D12。并发首次创建依靠请求唯一约束和事务回滚，不能产生两个档案后只保留一张回执。

## 2. 物理结构与不变量

采用项目现有关系表、事务及 PostgreSQL 区间约束方式。复用依据：`migrations.js:5199–5240` 已有 `operating_products`、`account_product_periods` 的日期排斥约束及 `account_product_period_changes` 的请求/前后值留痕。下列均为拟新增/扩展，当前数据库尚不存在本功能结构。

| 表 / 列 | 最小字段与约束 |
| --- | --- |
| `schedule_streamer_products` | `streamer_id BIGINT`、`product_id BIGINT`；复合主键，两侧外键 `ON DELETE RESTRICT`，避免重复关系与误级联删除历史 |
| `schedule_rooms.product_id` | 可空 BIGINT 外键至现有品字典；房间身份沿用 `slot_index`，不另造房间 ID；保留旧文本列作为兼容资料，不双写两套独立分类 |
| `schedule_streamer_cooperation_periods` | `id BIGSERIAL`、`streamer_id`、`start_date/end_date DATE`、`state(open/closed)`、`legacy_unverified BOOLEAN`、`end_type`、时间戳；`UNIQUE(id, streamer_id)` 用于阶段归属外键；同主播最多一个 open 段 |
| `schedule_streamer_stage_periods` | `id BIGSERIAL`、`cooperation_id`、`streamer_id`、`stage`、`start_date/end_date DATE`、`state(open/closed)`、`legacy_unverified BOOLEAN`、时间戳；组合外键对应合作段及主播，同合作段最多一个 open 阶段 |
| `schedule_streamer_lifecycle_operations` | `operation_id UUID PRIMARY KEY`（即 requestId）、`streamer_id` 外键、`action`、规范化 `request_payload`、`before_revision/after_revision`、`before_state/after_state JSONB`、`result JSONB`、`reason`、服务端取得的现有操作者信息、`created_at`；`UNIQUE(streamer_id, after_revision)`；不接收客户端伪造操作者 |
| `schedule_streamer_product_mapping_runs` | `operation_id UUID PRIMARY KEY`、`manifest_hash`、`source_snapshot JSONB`、`result JSONB`、`applied_at`；只记录本模块一次映射结果，不扩为通用迁移平台 |

期间约束与遗留数据表达：

- 对新建或已核实期间，`start_date` 必填；closed 段的 `end_date` 必填，open 段结束为空；已知日期必须先后有效。仅遗留未核实摘要允许缺失边界，`NULL` 表示未知，不能解释为从无限过去开始或实际工时为零。
- 已知完整区间及起点已知的 open 区间使用现有 `daterange(..., '[]')` 模式禁止同主播合作段重叠；阶段在同一合作段内禁止重叠。未核实且缺边界的摘要不构造无限区间参与排斥约束，读取时明确“历史待补”，不声称历史已完整无冲突。
- 跨表的阶段包含关系、当前 open 段/阶段一致性由 D8 同一档案行锁内的领域校验处理；组合外键保证阶段不会挂到其他主播。更新受影响区间时按稳定 ID 排序；若需暂时拆分区间，使用同事务的正确更新顺序/可延迟约束，不在事务外放松数据库约束。
- 旧档案首次升级最多生成一份明确标注未核实的当前状态摘要，不推断过去有几段合作；原 `cooperation_status/started_on/trial_started_on/is_active` 完整保存在 `legacy_import` 操作快照，未知期间日期不凭字段名自动填入。已明确核实后的动作才形成完整期间。旧档案初始 revision、姓名/别名和归档状态不改；重复启动不能重建摘要或重写后来确认的历史。`legacy_import` 每主播唯一，版本保持不变；普通命令 `after_revision = before_revision + 1`，迁移初始留痕是明确例外。
- 旧已归档且结束日未知的摘要保持 closed/待补，不自动打开。再次合作可新增有明确日期的段，旧未知历史继续提示，不据此宣称全部历史期间已完成归属。D6 / D21 不按当前标签猜历史单据归属，实际工作量不依赖补齐人事历史。
- 当前 `schedule_streamers` 的阶段/日期/归档字段是兼容投影，所有生命周期动作统一更新，不暴露额外自由写入口。基本资料保存不修改期间。旧删除入口不得级联删除新期间或操作留痕；沿用关联资料存在时拒绝删除的保护，不扩展物理删除功能。

## 3. 工作量响应与一致性

请求：`startDate,endDate,page=1,pageSize=50,pendingOnly=false,resultToken`。`pageSize` 限 1–100，仅限制返回明细，不截断服务端统计；`page > 1` 必须带首次返回的 token，切换待核对筛选时回首页。排序为开播时间及 `liveSheetId`，缺失时间记录明确排在末尾并保持稳定。

响应 `data`：

```text
streamerId, range {startDate,endDate,timeZone:"Asia/Shanghai"}
summary {broadcastDays, verifiedDurationMinutes, actualSheetCount,
         pendingSheetCount, partial}
page, pageSize, filteredTotal, resultToken, calculatedAt
items[] {liveSheetId, startAt, endAt, durationMinutes,
         actualAccountId, actualAccountName, actualRoomId, actualRoomName,
         reviewStatus, issues[], conflictSheetIds[]}
```

`broadcastDays` 按可确定实际开播日的来源去重，重叠时长待核对不删除已发生的日期。`verifiedDurationMinutes` 是排除无效/重叠后的可核对小计，不是工资或完整时长承诺；异常单 `durationMinutes` 不伪造 0。`pendingOnly` 只影响 items/filteredTotal，summary 始终为全部所选范围。身份无法明确对应此主播的记录不猜人、不计入此人的数量；日期完全缺失不能假装归属某月，作为档案级来源质量问题另行提示其无法按日期归属，不伪造范围内数值。

沿主设计 D20：仅 `recorded` 或 `waiting AND has_actual_input` 的实际数据单，按 `actual_streamer_id` 和当前起止时间；不加指标 completed 条件，不 JOIN 排班补时长。同数据单 ID 去重，接播段不同 ID 保留。范围外相交时段作为冲突证据，不增加范围内天数或工时；只要某目标记录处于冲突组，其时长不进入小计。

每个 HTTP 请求用一个短 `REPEATABLE READ READ ONLY` 事务取必要记录和批量来源名称；纯规则从同一规范化集合汇总、排序、分页。token 使用 Node 内置 SHA-256 对确定顺序的规则版本、身份、范围、筛选/排序和全部相关来源内容求摘要，覆盖影响汇总、明细或冲突依据的增删改；不包括每次变化的 calculatedAt。不保留跨请求事务、缓存或统计快照；后续页重新读取并比较摘要，变化返回 409，失败不视为一致。完整集合扫描和排序成本在隔离 gate 实测，不用分页假装数据库已经加速。

## 4. 迁移入口与统一切换

文件落点定为：

- `src/db/streamer-lifecycle-migrations.js`：仅本模块结构、约束及一次遗留状态留痕 SQL；由现有 `src/db/migrations.js` 追加组，放在依赖的品字典和主播结构之后。沿用原 migration runner，不重构全项目迁移系统。
- `scripts/apply-streamer-product-mapping.js`：离线部署步骤，默认只读 dry-run；显式 apply 才申请写事务。输入经确认的完整 manifest、源 snapshot/revision、operationId，不从姓名或旧 room_ids 推断最终值。
- manifest 的唯一人工依据为 `streamer-product-mapping-checklist-20260922.md`。执行时转成 UTF-8 JSON，带结构版本、42 位主播/5 个房间/品字典的确切 ID 与基准、目标值及内容摘要；先在隔离 gate 核对生成结果，不能手工省略归档对象。此文件不是启动时自动读取的配置。

apply 顺序：先识别已提交的同 operationId/同 manifest 回执，重放只返回原结果、不再次覆盖当前资料；同 ID 不同内容拒绝。首次 apply 在短事务内取得资格独占锁，阻止范围内源配置的并发增删改，重新核对完整对象集合、源字段/revision、品字典与目标约束；必要的表/行锁只在这次统一切换的短事务内使用，所有来源读取走同一连接。任何变化整体停止并列出差异，不部分提交。写全部映射和 revision、映射回执后一次提交；后续以新 operationId 重复初始化也必须因源/目标已非初始状态拒绝，不能当作任意覆盖接口。

`dry-run` 成功不能作为免检 apply 凭据，终端打印成功也不能代替提交后读回。网络调用、人工确认和文件读取都在写事务外完成。记录提交结果未知时按原 operationId 查回执，并另读当前值，不生成新 ID 盲目重跑。

统一发布使用原部署流程的维护窗口：停止旧 Web 写入流量/后台写任务，执行兼容结构升级与授权映射，读回通过后再开放新 Web。不能让旧实例在新规则启用后继续写旧字段。任何步骤失败不更新发布标记、不开放半套功能；旧产物回退前先核对其与新结构/映射的兼容性，必要时使用兼容回滚产物。保留新增期间/留痕，不 DROP 表或回滚真实业务事实。具体生产命令按届时 `docs/deployment.md` 和实际产物审批，本计划不执行发布。

## 5. 文件分工及验收

主设计 T1–T7 顺序不变。补充明确文件：T1 使用上节两个迁移文件；T2 在 `schedule-mutation-repository.js` 接 D22 资格锁，其他仓储沿同序复用；T3 期间 SQL 留在 `schedule-streamer-repository.js`，纯校验在 `src/domain/streamer-lifecycle.js`；T5 查询与纯计算分开，不复制经营分析服务。

前端详情细分固定在本模块：`streamers/lib/detail-link.js`（ID 链接与允许的返回参数）、`streamers/hooks/useStreamerWorkload.js`（请求取消/分页/失效刷新）、`streamers/components/StreamerLifecyclePanel.jsx`（历程及既有动作复用）、`StreamerWorkloadPanel.jsx`（日期/汇总/明细）。主页面负责组合，旧创建/编辑表单继续复用，姓名入口只统一 helper。不另建表单、认证或通用全局状态框架。

测试文件沿 `streamer-lifecycle-workload-test-plan.md`，新增结构/映射测试纳入 `scripts/verify-streamer-lifecycle-postgres.js`；补 `test/streamer-product-mapping.test.js` 验证 manifest 解析与 dry-run/apply 防误用。所有 gate 仍未实现或执行。

| gate | 必须证明 |
| --- | --- |
| 数据库 | 初次升级、重复升级、不完整旧日期、区间约束、阶段归属、命令请求去重、真实回滚、D22 双/三连接和 D23 撤销、旧删除无级联 |
| 映射 | 全范围一致应用；新/少对象、源变更、目标错误及并发变化拒绝；重跑旧回执不覆盖后改资料；中途失败无半成功；初始化不能重放 |
| API/组件 | 命令字段与 code 一致；同 ID 草稿、401/403、请求乱序、分页失效、旧姓名链接、旧写入口拒绝；真实数字读回 |
| 工作量 | D7/D17/D18/D20/D21 全范围和跨边界夹具，空/未知/异常区别；数据量、SQL 次数、执行计划、内存和时间实测 |
| 原功能保护 | 排班各入口/readiness、实际历史主播回显、经营分析、实时刷新、OCR 旧表单、采集上传不被新资格规则拦截 |
| 交付 | 每批具体文件与提交，单测/隔离库/桌面移动浏览器/构建分别留证；三批通过后统一发布，真实验收和生产授权另行执行 |

本契约不把“计划有测试”写成“测试通过”。KISS/YAGNI：不增加工资或通用历史回放平台；DRY：复用区间、请求留痕、表单和保存链路；SRP：规则、事务、查询与页面分别负责本层。
