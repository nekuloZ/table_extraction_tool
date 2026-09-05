# 排班模块

更新日期：2026-08-17

## 1. 模块职责

排班模块负责维护直播间在某天或某周的时间块、主播和账号。它是直播数据单和千川数据单的场次来源，并基于当天全部排班边界展示中控早晚班。

只负责：

- 创建、编辑、删除排班时间块。
- 支持复制、粘贴、拖拽、resize、顺延冲突。
- 支持 Excel/CSV/文本导入和预览。
- 支持按直播间发送当天排班飞书卡片，并附带当天中控值班。
- 维护直播间名称、品、全局账号与直播间可用账号关联。
- 维护可关联多个直播间的发送配置；本阶段不改变既有飞书 record/delivery 投递流程。
- 按当天所有直播间的最早开始、最晚结束，自动计算中控早班、晚班和交接点，并允许按日期人工覆盖。
- 导出同一工作簿内的排班总览、实际总览、排班明细、计划实际对照和中控日班。

不负责：

- 计算经营指标。
- 上传数据截图。
- 管理主播录用状态之外的复杂人事流程。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 |
| 页面入口 | `/schedule` |
| API 前缀 | `/api/schedules` |
| Primary action | 快速创建和调整时间块，发送当天排班 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 直播间 | 固定槽位，可改名 | 当前五个直播间槽位，附带可选“品” |
| 直播账号 | 全局身份 + 直播间关联 | 旧账号按房间迁为候选，不因同名自动合并；历史排班和数据单保留原身份快照 |
| 主播 | 主播管理模块 | 只显示录用且可排班主播 |
| 中控日班 | 人工日期覆盖 + 中控快照 + 当天全部直播间排班 | 默认早/晚班人员和中点；人工覆盖优先，交接点可调整 |
| 数据单投影 | 单条排班 + 对应基础数据单 | 排班只创建或更新第 1 段计划快照；已有直播或千川实际事实时保留该对数据单，不影响同日其他排班 |
| 排班导入 | 文本、CSV、XLSX | 导入前预览 |
| 发送配置 | 一个群可关联多个直播间 | 读取仅显示脱敏 chat_id；当前仅维护配置，既有发送记录和投递流程不变 |

## 4. 核心规则

### 时间块

- 最小单位 30 分钟。
- 支持跨日，例如 `21:30-次日00:00`。
- 一条排班只能有一位主播；账号可暂不指定，但外发前必须补齐。
- 同直播间时间块不能重叠。
- 拉长时间块碰到后续时间块时，后续块保持总时长顺延。
- 粘贴到已有同直播间时间块位置时禁止复制。
- 多选复制粘贴时，从鼠标位置开始按相对时间顺延。

### 数据单投影

- 排班保存后异步创建或更新该排班对应的第 1 段直播数据单及其千川数据单。
- 实际时间、指标、截图、版本和人工调整属于数据单；一旦任一数据单已有这些事实，排班投影不再修改或解绑这一对数据单。
- 某条排班被冻结不会阻断同一天其他直播间或其他场次的数据单投影。
- 旧版本遗留的 `SHEET_PROJECTION_FACTUAL_CONFLICT` 可用当前任务 `generation` 安全重新入队；版本变化时必须刷新后重试。

### 直播间、账号与发送配置

- 直播间是稳定槽位，允许改名，并可维护一个“品”和多个可用账号；标签展示顺序由独立 `displayOrder` 保存，拖拽排序不改变稳定槽位 ID、排班或历史数据单关联。
- 全局账号分为 `candidate` 与 `confirmed`；同名旧账号必须人工确认或合并，系统不会自动推断同一个账号。账号改名只更新稳定账号的展示名称和后续可选项，不改写历史排班或数据单。
- 合并账号只迁移直播间可用账号关联，不改写已有排班、直播数据单或千川数据单。
- 发送配置独立于直播间，包含名称、飞书群 `chat_id`、启用状态和多个直播间关联；列表只显示脱敏 chat ID。
- 本阶段不把多直播间发送配置接入既有发送、重试和撤回执行链路。

### 交互

- 长按或拖拽时间块移动。
- 上下边缘拉伸调整时长。
- 双击空白时间轴会以点击时点预填开始时间，并默认创建 2 小时草稿；仍可在表单中手动调整开始和结束时间。
- 框选可多选时间块。
- 多选后可一起拖动。
- 复制粘贴尽量少依赖按钮，优先使用键盘和鼠标位置。

### 中控日班

- 中控日班不属于任何单条直播排班，也不随主播、账号或直播间筛选变化。
- 当天存在排班时，范围取全部直播间的最早 `startMinute` 与最晚 `endMinute`；两者的中点是当天交接点。
- 早班、晚班人员由集中配置确定；在周视图日期表头点击中控摘要，可按该日期修改早班人、晚班人、开始、交接和结束时间。
- 人工调整优先于已锁定排班留下的中控快照，快照再优先于自动计算；“恢复自动”会移除人工调整并回到快照或自动结果。
- 调整弹窗中的“同步最新排班”会忽略快照和人工调整，按当前全部直播间排班重算开始、交接、结束时间；早晚班人员保持当前填写值，用户确认保存后才写入人工调整。
- 这是覆盖时段，不是工时统计：并行直播不会累加时长，实际直播数据单也不会改变该班次。
- 当天无排班时不安排中控日班。

### Excel 导出

- 一个工作簿保留原有的“排班总览”和“排班明细”。
- “实际总览”与“排班总览”保持相同的主播、账号、直播间与日期工时矩阵；已调整实际分段优先使用数据单的实际主播、账号、直播间和时段，未调整时按计划时段统计，显式“未开播”不计入。
- “计划实际对照”按排班场次列出计划时段、实际直播分段、实际合计和时长差异；未调整实际时间时，默认按计划时段作为实际时段。显式标记“未开播”时不计入实际时长。
- “中控日班”按日期列出早/晚班中控、各自时段、交接时间和计划时长；中控范围按全部直播间计算，人工调整优先。
- 超过当天 24:00 的时间统一显示为“次日 HH:mm”，不额外添加跨日标签。

### 飞书

- 发送当天排班使用飞书卡片。
- 卡片的当天中控值班优先读取人工日期调整，其次已生效中控快照，最后按当天全部直播间排班自动计算；只影响当次发送，不回写历史消息。
- 每次发送先固化为独立记录；发送记录按创建时间保留近 30 天，未来排班的发送也会立即显示。刷新页面后仍可查看逐群状态、重试失败目标或按记录撤回已发送消息。
- 只展示有直播排班的直播间。
- 吹风机和水泵等不同直播间可配置不同群 ID。
- 手动发送时优先使用当前直播间群配置。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/ScheduleView.jsx` | 页面状态、周视图与月视图编排 |
| 时间轴组件 | `frontend/dashboard/src/schedule/components/*` | 时间块、预览、弹窗、工具栏 |
| 前端交互 | `frontend/dashboard/src/schedule/lib/*.js` | 拖拽、resize、复制粘贴、快捷键纯规则 |
| 前端 hooks | `frontend/dashboard/src/schedule/hooks/*.js` | 请求、副作用、导出、分享 |
| route | `src/routes/schedules.js` | 排班 API |
| service | `src/services/schedule-service.js` | 排班主流程 |
| core | `src/services/schedule-core.js` | 排班校验和基础规则 |
| parser | `src/domain/schedule-parser.js` | 文本、CSV、XLSX 解析 |
| share | `src/services/schedule-share.js` | 飞书卡片和分组 |
| export | `src/services/schedule-export.js` | Excel 导出 |
| repository | `src/db/repositories/schedule-repository.js` | SQL 和事务 |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/schedules?date=YYYY-MM-DD` | 获取当天排班 |
| GET | `/api/schedules/week?start=YYYY-MM-DD&room=直播间` | 获取周排班 |
| GET | `/api/schedules/range?start=YYYY-MM-DD&end=YYYY-MM-DD&room=直播间` | 获取月视图范围内排班，最长 42 天 |
| GET | `/api/schedules/control-shifts?start=YYYY-MM-DD&end=YYYY-MM-DD` | 获取中控早晚班和交接点；人工覆盖优先于快照和自动计算 |
| GET | `/api/schedules/control-shifts/:date/latest` | 预览指定日期当前排班重新计算的中控时段；不写入覆盖或快照 |
| PUT | `/api/schedules/control-shifts/:date` | 保存当天中控人工调整，字段为早/晚班人员、开始、交接、结束分钟 |
| DELETE | `/api/schedules/control-shifts/:date` | 移除当天中控人工调整，恢复快照或自动计算 |
| GET | `/api/schedules/rooms` | 获取直播间槽位、品和可用账号 |
| PUT | `/api/schedules/rooms/order` | 提交完整 `slotIndexes` 保存直播间标签展示顺序；不改变稳定槽位 ID |
| GET | `/api/schedules/projections?date=YYYY-MM-DD` | 获取当天数据单投影状态 |
| POST | `/api/schedules/projections/:date/data_sheets/retry` | 重试失败投影；历史事实阻断时须提交当前 `generation`，只重新入队，不修改事实数据单 |
| PUT | `/api/schedules/rooms/:slot` | 更新直播间名称、品和可用账号稳定 ID |
| GET / POST | `/api/schedules/accounts` | 读取或创建全局直播账号 |
| PATCH | `/api/schedules/accounts/:id` | 修改未合并账号的展示名称；稳定账号 ID、房间关联及历史排班/数据单不变 |
| POST | `/api/schedules/accounts/:id/confirm` | 确认候选账号 |
| POST | `/api/schedules/accounts/:id/merge` | 人工合并候选账号到已确认账号，不改写历史数据 |
| GET / POST | `/api/schedules/send-configs` | 读取或新建可关联多直播间的发送配置 |
| PUT | `/api/schedules/send-configs/:id` | 更新发送配置 |
| GET | `/api/schedules/streamers` | 获取主播候选 |
| POST | `/api/schedules/streamers` | 新增主播 |
| PUT | `/api/schedules/streamers/:id` | 更新主播 |
| DELETE | `/api/schedules/streamers/:id` | 删除主播 |
| GET | `/api/schedules/export` | 导出含排班总览、实际总览、排班明细、计划实际对照和中控日班的 Excel 工作簿 |
| POST | `/api/schedules/preview-text` | 预览文本排班 |
| POST | `/api/schedules/preview-file` | 预览文件排班 |
| POST | `/api/schedules/import` | 导入排班 |
| POST | `/api/schedules/copy-day` | 复制一天 |
| POST | `/api/schedules/copy-week` | 复制上一周 |
| POST | `/api/schedule-shares` | 创建当前直播间指定日期的飞书发送记录 |
| GET | `/api/schedule-shares?roomId&from&to&cursor` | 按发送记录创建时间读取当前直播间近 30 天发送记录 |
| GET | `/api/schedule-shares/:recordId` | 读取排班快照与逐目标发送/撤回状态 |
| POST | `/api/schedule-shares/:recordId/retry` | 重试该记录失败目标 |
| POST | `/api/schedule-shares/:recordId/revoke` | 撤回该记录已发送目标 |
| POST | `/api/schedules` | 新增排班 |
| PUT | `/api/schedules/:id` | 更新排班 |
| POST | `/api/schedules/:id/cancel` | 仅已开播且无实际直播事实时取消本场（请假）；保留审计并将关联数据单改为未开播历史记录 |
| PATCH | `/api/schedules/:id/correction` | 带原因修正已锁定排班，写修订审计，不同步实际数据单 |
| GET | `/api/schedules/:id/corrections` | 查看单场锁定排班的修订历史 |
| DELETE | `/api/schedules/:id` | 删除排班 |

## 7. 前端展示

- 以单个直播间为当前工作视角。
- 周视图横向展示日期，纵向展示 24 小时。
- 月视图按当前直播间显示六周日历格，用于扫描整月排班密度；点击任意日期回到对应周时间轴继续编辑。
- 周视图每天表头展示可点击的早/晚班摘要，时间范围明确为“早班 人员 · 开始–交接”和“晚班 人员 · 交接–结束”；结束超过当天显示“次日 HH:mm”，不另加跨日标签。点击摘要可编辑该日期的中控班；人工调整会明确标识。时间轴在交接时间展示中控交接线；月视图展示紧凑的早晚班与交接时间。
- 中控摘要始终按全部直播间排班计算，即使当前只查看一个直播间也不改变结果。
- 时间块文字要醒目、可读，不能被卡片挤压。
- 工具栏保留高频操作，避免过多按钮。
- 冲突和不可粘贴位置要即时提示。
- 飞书发送确认弹窗以“发送配置”为范围：选择一个配置后汇总其关联直播间的当天排班并发送到配置的飞书群；记录、重试和撤回以冻结快照为准。直播间设置维护名称、品和可用账号，账号管理和发送配置使用独立右侧抽屉。
- 已开播卡片保持不可拖拽、不可普通编辑，但双击或右键可进入“修正原排班”。修正必须填写原因，只更正计划并保留审计；实际时间仍到直播数据单 Sheet 修改。
- 主播整场请假时，右键“取消本场（请假）”会软取消排班，从正常排班、中控计算、飞书后续发送和插件目标中排除；关联直播/千川数据单保留为只读历史，并标记“未开播（请假取消）”。只要任一关联数据单已有实际直播事实，取消会被拒绝，必须改实际数据单。
- 已开播不会阻止补录一条此前漏排的班次：新增仍检查直播间时段重叠并同步当天数据单；补录完成后该条历史班次立即按锁定规则处理。导入、复制和任何会覆盖既有已开播排班的操作仍会拒绝。

## 8. 测试

修改排班模块后优先运行：

```powershell
node --test test\schedule-service.test.js test\schedule-repository.test.js test\schedules-route.test.js
node --test test\control-shift-service.test.js test\schedule-live-workflow-frontend-contract.test.js
node --test test\schedule-parser.test.js test\schedule-export.test.js
node --test test\schedule-frontend-contract.test.js test\schedule-keyboard.test.js
node --test test\schedule-timeline.test.js test\schedule-timeline-interactions.test.js test\schedule-timeline-rendering.test.js test\schedule-pointer-session.test.js
```

涉及主播候选时加跑：

```powershell
node --test test\streamers-lib.test.js test\streamer-roster.test.js
```

## 9. 新功能添加指南

新增时间块交互：

1. 纯计算先放到 `frontend/dashboard/src/schedule/lib`。
2. UI 组件只消费计算结果。
3. 补交互纯函数测试，再补前端契约测试。

新增排班字段：

1. 更新 schedule repository 和 service。
2. 更新导入解析、Excel 导出、飞书卡片。
3. 更新数据单生成逻辑是否需要读取该字段。

## 10. 已知风险

- 排班是数据单源头，时间、账号、主播错误会污染后续数据。
- 复制、粘贴、顺延容易产生边界问题，必须用测试覆盖冲突链。
- 飞书发送失败不能影响排班保存。
- 同一稳定直播账号可关联多个直播间，但同一绝对时段只能属于一个排班或已确认实际分段；跨日以业务日期加分钟数计算。确认实际时段后，该场计划时段退出自动账号冲突匹配，实际事实成为唯一有效时段；历史仅名称记录保持未解析，不能被自动认领。
- 浏览器插件连接是账号级身份：确认 `accountId` 后，同一账号在多个直播间复用同一个 `connectionId`。直播间名称仅用于旧连接兼容和页面展示，不能作为自动上传归属依据。
- 新版插件以 `accountId + capturedAt` 只在实际直播数据单中解析目标；唯一候选自动写入，零个或多个候选必须人工选择。灰度开启前须由两台授权电脑分别完成 capability 上报、账号重绑和成功上传验证。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

`ScheduleView.jsx` 采用单直播间周视图：横向周一到周日，纵向 24 小时时间轴。顶部有工具栏（周切换、导入、导出、分享、帮助、飞书设置），直播间标签可双击改名。时间块支持拖拽移动、边缘拉伸、右键菜单（编辑/复制/删除）、框选多选、复制粘贴。

### 优点

- 信息密度高但结构清晰，符合排班高频操作场景。
- 操作反馈到位：复制时间块后底部有悬浮提示，操作成功/失败有 toast。
- 右键菜单和双击改名符合桌面端效率工具预期。
- 直播间标签显示当前选中，避免迷失。
- 导入、导出、飞书分享都有独立弹窗，不堆在主界面。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 移动端交互 | ✅ 时间轴容器改为 `min-h-[420px] overflow-x-auto lg:min-h-[1080px]`，小屏可横向滚动；拖拽/resize 仍主要面向桌面端 |
| 空状态 | 当前周无排班时时间轴空白 | 增加「本周暂无排班」引导 + 复制上周入口 |
| 冲突提示 | 冲突依赖时间轴即时反馈 | 确认是否有明确的文字/弹窗冲突说明 |
| 撤销能力 | 复制粘贴/拖拽后没有撤销入口 | 考虑增加撤销或重置本周操作 |
| 直播间改名错误 | 改名失败使用 `alert(err.message)` | 替换为应用内错误提示 |
| 键盘快捷键发现性 | 帮助入口在工具栏，但不明显 | 可考虑首次使用时展示快捷键提示 |

### 结论

`schedule` 前端设计成熟，交互复杂但符合专业工具预期。主要缺口在移动端体验和错误提示的优雅程度。
