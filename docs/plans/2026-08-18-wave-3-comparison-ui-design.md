# Wave 3 直播对比 UI 实施方案

> **更正状态（2026-08-20）：** 本文保留已发布页面的设计历史；其中所有由排班关系驱动的“连续链”表达、手动前序关系与身份提示，均由 [实际数据单与直播链更正规格](2026-08-20-wave-3-actual-data-sheet-correction-design.md) 取代。数据单页面只展示实际事实；直播/主播对比只读取已确认的实际数据单。

更新日期：2026-08-18
状态：已实施；待授权部署
范围：`/live-comparison`（展示名“直播对比”）连续直播链对比工作台。主播对比、其导航与主播详情跳转待直播对比交付后另立设计计划。

## 1. 目标与边界

本轮把 Wave 3 已完成的“来源独立、连续直播链、稳定主播身份、按需审计”后端能力，呈现成可高频核对的深色数据账本。目标不是给旧对比页加兼容层，也不是重做数据单的输入流程。

页面服务运营与管理者。当前唯一主动作是在 `/live-comparison` 手动比较当前范围内的连续直播链，并按需追到来源数据单和审计链。

```text
直播 / 千川来源 + 日期范围 + 直播间
  -> 账号分组
    -> 日期
      -> 一条连续直播链（下播后重开即另一条）
        -> 主播时段
          -> 来源数据单
            -> OCR 修正或接播扣减审计
```

### 已确认决定

| ID | 决定 |
| --- | --- |
| D1 | 主页面先完成，主播详情暂时只复用同一账本与稳定 `streamerId` 入口。 |
| 1A | 不增加客户端整体经营汇总；筛选条之后直接进入账号与连续直播账本。 |
| 2A | `pending`、`missing_source`、`needs_review`、`identity_unresolved` 贴在对应链行，不用无修改的黄底或全局大提示带。 |
| 3A | 来源数据单先原位展开审计；“查看完整数据单”是明确的次级入口，携带返回上下文。 |
| 4A | Dark 主题以已确认的数据单参考为视觉验收基线：一个紧凑账本面、细分隔、大数字、少量语义色。 |
| 5A | `src/styles.css` 是全站唯一 token / 主题来源；比较页不再保留第二套全局 token。 |
| 6A | 移动端保留横向可滚动账本与固定识别列，展开内容留在当前行下方，不降级为字段缺失的卡片。 |
| 7A（修订） | 主账本不再把来源指标截断为 6 列：固定身份列之后展示该来源的完整可比指标矩阵。字段按经营结果、流量转化、效率成本、时效分组；仅低频互动/补贴字段可收起，但不丢失，也不在浏览器计算或跨来源补值。 |
| D8（再次修订） | 独立的“主播对比”页面、导航和主播详情跳转仍不在当前范围；但单选一条连续直播链时，必须允许比较该链 `hostSessions` 中各主播时段的当前来源指标。 |
| D9（修订） | 分析导航中的“数据对比”替换为“直播对比”。“主播对比”不在本轮导航或路由中出现，避免冻结未经设计的第二个工作面。 |
| D10 | 连续直播链由共享的实际续播拓扑决定：直播数据单的 `scheduleEntryId + predecessorSheetId` 为权威；时间只决定地图位置。时间相接但无前序关系必须拆链，有空档但确认续播必须同链并显示续播连接。千川只挂自身指标和状态，不复用直播指标。 |
| D11 | 比较矩阵只接收 2–4 条 `topology confirmed` 且当前来源每个主播段均 `included` 的记录；身份未确认不丢经营数据，但禁用主播归因入口。范围相同恢复各来源上次有效选择，范围变化后重新选择。 |
| D12（修订） | 当前范围不超过 12 条链时，日期、账号与真实时段直接绘制为可选择的连续直播链图，运营可跨账号手动挑选；仅超过该阈值时使用默认显示全部账号的紧凑选择列表，并允许按账号缩窄。账号不是必经选择步骤。链图保留同链内主播交接分段，不以时间连续创建或合并链。 |
| D13 | 单选一条链也必须先显示该链的完整指标矩阵；只有该链含两段及以上主播时段时，才在单链指标之后追加链内主播时段对比。审计与数据单入口始终保留为证据层，不替代指标展示。 |

## 2. 信息架构

### 2.1 桌面布局

```text
页面标题：分析模块 · 直播对比                         [刷新]
[直播数据 | 千川数据]  [日期范围]  [直播间]  [最近更新]

账号与连续直播账本
┌ 账号 │ 日期 │ 连续直播 │ 主播时段 │ 经营 │ 流量 │ 效率 │ 时效 │ 状态 ┐
│ 大号 │ 08/15│ 08:00-16:00 │ 3 段主播 │ ...  │ ...  │ ...  │ ...  │ 已确认 │
│      │      └ 展开：主播时段（同一表格层级，不做卡片）           │
│      │          └ 展开：来源数据单、完整指标、审计链            │
│ 小号 │ 08/15│ 16:00-20:00 │ 1 段主播 │ ... │ 待补录 2        │
└─────────────────────────────────────────────────────────────────┘
```

- 账号是第一扫描单位；多日时同一账号下按日期和链行稳定排序。
- 每条连续直播链是可比较记录。接播由实际前序关系决定；下播重开即使时间相接也必须是另一条链。
- 场次选择地图按真实 `startMinute` / `endMinute` 绘制，跨午夜向右延伸到次日实际结束时间；同链且有空档的续播段使用连接标记，不能画成一整块连续时段。
- 不显示全范围总金额，避免前端聚合或额外后端 contract；链行的来源指标是第一层经营信息。
- 审计不是首屏区块。只有展开某个来源数据单时，才按需加载并显示其版本、OCR 修正或接播扣减关系。

### 2.2 字段策略

链行必须足以完成横向比较，不能只作为“来源是否存在”的摘要。固定身份列之后按来源显示完整的可比字段矩阵；表头以分组表达口径，指标列本身不做前端汇总或重算。

| 字段组 | 直播来源默认可比字段 | 千川来源默认可比字段 |
| --- | --- | --- |
| 经营结果 | 直播间成交金额、净成交金额、成交件数、成交人数、退款金额 | 整体成交金额、净成交金额、整体消耗、整体成交订单数、净成交订单数、1 小时内退款金额、直播间退款金额 |
| 流量与转化 | 累计观看人数、曝光次数、下播/接播前在线人数、观看成交率、曝光进入率 | 观看人数、曝光次数、商品曝光、商品点击、新增粉丝、曝光观看率、观看成交转化率、商品点击率、粉丝转化率 |
| 效率与成本 | 千次观看成交金额、GMV 客单价、净成交客单价、退款率 | 整体支付 ROI、净成交 ROI、千次观看成交金额、千次曝光成本、整体成交客单价、净成交客单价、1 小时内退款率、直播间退款率 |
| 时效 | 每小时曝光、每小时观看、每小时订单、每小时订单人数、每小时 GMV、每小时净成交 | 无服务端时效指标时不伪造对应列；仅展示该来源已返回字段。 |

- 直播来源绝不显示千川消耗、ROI 或每小时消耗；它们属于千川来源。
- 不把尚无权威来源或未定义口径的“观看-互动率（人数）”“商品点击-成交率（人数）”混入默认对比列。
- 千川的评论、分享、打赏、券补贴、平台补贴、预售预估等低频运营字段保留在“扩展字段”列组，可由列设置展开；它们不应挤占第一屏的经营比较空间。
- 宽表默认保留所有上述可比列，身份列固定在左侧；列设置只用于收起低频组、调整顺序或固定高频字段，不能把数据藏到来源数据单展开区。
- `-` / 待补录 / 不可计算由服务端语义决定，不伪造 `0`。审计仍在来源数据单展开区：OCR 原值 → 修正值 → 前序值 → 系统计算值；接播必须可见“本场累计值 → 前序值 → 系统计算值”。

## 3. 视觉与文案

- 页面类型是高密度 App UI，不使用 hero、卡片墙、装饰图标、渐变或模板化说明。
- Dark 主题采用全局 `--ed-*` token，优先使用 `background`、`surface`、`metric-surface` 与 `border` 形成平面账本层级；不新增第二套 token。
- Light / Dark 都必须可用；Dark 是本页视觉验收主样。
- 主数字用当前等宽数字字体，并比说明文字至少高一个层级；说明仅保留来源、时间、状态和下一步。
- 成功、待补录、缺来源、身份待确认均使用文字 + 图标或形状 + 语义色。未发生修改时禁止使用黄色整行或整块背景。
- “连续开播链”“按日期展开”等教学式文案从首屏移除，用表头、缩进和展开控件表达结构。

## 4. 交互与状态

| 工作面 | Loading | Empty | Error | Success | Partial |
| --- | --- | --- | --- | --- | --- |
| 首次读取 | 保留来源、日期、直播间与账本表头骨架 | — | 范围下方显示可重试错误行 | 原位显示账本 | — |
| 后台刷新 | 保留旧行，仅刷新按钮和更新时间变化 | — | 旧数据继续可读，显示最近成功时间与重试 | 同批结果一次更新 | — |
| 连续直播链 | 行骨架，不伪造金额 `0` | “当前范围没有可比较场次”，保留筛选器 | 仅该范围报错 | 状态简短显示在链行 | 在链行显示“待补录 N”等事实标签 |
| 来源数据单审计 | 展开区显示“正在读取审计链” | “无修正或接播扣减审计项” | 仅展开区显示错误与重试 | 原位显示版本与审计步骤 | 只显示实际存在的审计步骤 |

- 打开或关闭链、主播时段、审计时不改变范围、排序、滚动位置或已展开的其他记录。
- “查看完整数据单”携带当前 `source`、日期、`roomId`、展开链和滚动位置的返回上下文；返回后恢复到原位置。
- 对比页始终只读，不能承载 OCR 上传、人工字段修正、候选采用或“整链重开”；这些操作继续在各自数据单模块完成。

## 5. 响应式与可访问性

| 视口 | 账本策略 |
| --- | --- |
| `>= 1440px` | 账号、日期、连续直播固定在左；完整默认 6 列与状态列可见。 |
| `768-1439px` | 保留关键识别列，指标区横向滚动；按既有规则收窄侧边栏。 |
| `< 768px` | 来源与范围控件分两行；账本横向滚动，账号 / 日期 / 场次固定；展开详情保留在该行下。 |

- 使用语义 `<table>`、`<tbody>` 和明确的展开按钮，不以整行点击代替可访问控件。
- 展开按钮有 `aria-expanded` / `aria-controls`；来源数据单入口、重试、刷新、范围控件均可键盘访问。
- 触控目标最小 `44×44px`；正文满足 WCAG AA，不以颜色作为唯一状态表达。
- 账本横向滚动容器可获取键盘焦点并带有可访问名称；长字段截断时保留完整 `title` 或同等描述。

## 6. 组件处理边界

| 资产 | 决定 | 原因 |
| --- | --- | --- |
| `ComparisonApp` | 替换页面编排 | 保留 API 请求、URL 范围和刷新；移除冗长标题说明与卡片式分区。 |
| `LiveChainTreeTable` | 重做为专用 `LiveChainLedger` | 连续直播链是多层账本，不适用旧 `DataTable` 的两层父子模型；但复用其固定身份列、横向滚动、排序、列设置和展开状态恢复的交互原则。 |
| `chainsApi.js`、`chainsModel.js` | 复用 | 只负责来源独立的请求与无计算归一化。 |
| `sheetReviewApi.js` | 复用 | 审计始终从所属直播或千川数据单按需读取。 |
| `DateRangeFilter` | 复用行为，新增紧凑 visual variant | 保留 URL 与日期范围语义，不影响素材页现有样式。 |
| `DataTable` | 保留，不用于 Wave 3 链账本 | 素材、同行、设备与评论分析仍依赖它；不能因本页重做而删除。 |
| `src/styles.css` 与主题 hook | 复用为唯一 token 来源 | 维护 Light / Dark 主题、焦点和全局字体的一致性。 |
| `comparison/index.css`、`comparison/main.jsx` | 删除候选 | 当前仪表盘入口未加载；删除前需确认没有独立 build 或外部入口依赖。 |
| `StreamerDetailView` | 不在本轮改动 | 主播详情与主播对比的关系待后续独立设计，不把未确认交互塞入直播对比。 |

## 7. 实施范围

### 改动文件

- `frontend/dashboard/src/comparison/App.jsx`
- `frontend/dashboard/src/comparison/components/LiveChainTreeTable.jsx`，可替换为更贴切的 `LiveChainLedger.jsx`
- `frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`
- `frontend/dashboard/src/comparison/chainsModel.js`
- `frontend/dashboard/src/styles.css`，仅在现有语义 token 下补必要的账本局部样式
- `frontend/dashboard/src/comparison/main.jsx`、`frontend/dashboard/src/comparison/index.css`，仅在引用检查通过后移除
- `design.md`、`docs/frontend-component-reuse.md`、`test/comparison-frontend-contract.test.js`

### 不在范围内

- 不为 UI 在浏览器创建链，也不以时间连续推断链；UI 只消费后端返回的 `topologyStatus`、真实时段段列表和 `hostSession`。
- 不新增数据库 schema；后端 `chains` contract 的拓扑修正由同日的后端实施方案完成后，前端才接入。
- 不设计或实现主播对比页面、其导航、主播详情跳转与主播时段选择；待直播对比交付后另立计划。
- 不新增总体汇总 API，不在浏览器计算任何直播或千川指标。
- 不恢复旧 `/interpret`、`/share`、按 `hostName` 路由、评分、均值、阈值、异常解释或建议。
- 不改变数据单的插件上传、OCR 补录、人工字段修正、候选采用、历史恢复和“整链重开”流程。
- 不重做主播档案、排班、素材、同行或设备页面；主播档案不增加比较矩阵；共享 `DataTable` 不在本轮重构。
- 不部署生产。

## 8. 验收标准

1. 单日同账号连续接播合为一条链；同日下播后重开显示为两条可比较链。
2. 切换直播 / 千川只显示该来源的完整可比指标矩阵和该来源数据单，缺少千川不读取直播值填补。
3. 首屏没有 KPI 卡片墙、没有默认展开的嵌套卡片、没有无修改黄底。
4. 每条链的状态在行内可扫描；展开审计时能查看 OCR 修正或接播扣减步骤。
5. “查看完整数据单”返回后恢复来源、日期、直播间、展开项和滚动位置。
6. 宽桌面、1024px、768px 与 375px 下不重叠、不缩小字号换列，移动端可横向浏览完整字段。
7. Light / Dark 下正文、状态、焦点、表头和横向滚动均可读；Dark 与已确认数据单参考保持同一密度和色彩逻辑。
8. `npm run verify:frontend-design:smoke`、`node --test test/comparison-frontend-contract.test.js`、`npm test` 通过；浏览器用接近真实的连续接播、同日重开、缺千川样本完成视觉验证。
10. 时间相接但没有 `predecessorSheetId` 的两个链在地图上显示为两条相邻但分离的可选记录；有空档而存在有效前序关系的两个真实时段显示为同一链的续播连接。

## Implementation Tasks

Synthesized from this review's findings. Each task derives from a confirmed design decision.

- [ ] **T1 (P1, human: ~3h / CC: ~25min)** — `LiveChainLedger` — 将嵌套卡片树替换为账号优先的连续直播语义账本。
  - Surfaced by: Pass 1 / 4 — 当前默认展开的多层卡片不支持高频横向核对。
  - Files: `frontend/dashboard/src/comparison/App.jsx`, `frontend/dashboard/src/comparison/components/LiveChainTreeTable.jsx`, `frontend/dashboard/src/comparison/chainsModel.js`
  - Verify: 三条 Wave 3 历史样本加“相接重开/间隔续播”反例、桌面与窄屏浏览器验收。
- [ ] **T2 (P1, human: ~2h / CC: ~20min)** — 来源指标矩阵 — 让链行直接显示来源专属的完整可比字段，按经营/流量/效率/时效分组；低频扩展字段可收起，但不得把核心计算字段藏到详情里。
  - Surfaced by: Pass 7 修订 — 当前硬编码 6 列不足以支持横向经营比较。
  - Files: `frontend/dashboard/src/comparison/components/LiveChainTreeTable.jsx`, `frontend/dashboard/src/comparison/chainsModel.js`, `test/comparison-frontend-contract.test.js`
  - Verify: 直播、千川、缺来源三种 payload 的字段和缺失语义契约测试。
- [ ] **T3 (P1, human: ~2h / CC: ~15min)** — 原位审计与返回上下文 — 审计链在来源数据单行内懒加载，完整数据单入口恢复原范围和展开位置。
  - Surfaced by: Pass 2 / 3 — 运营不能因查看一条证据而失去连续直播比较上下文。
  - Files: `frontend/dashboard/src/comparison/components/LiveChainTreeTable.jsx`, `frontend/dashboard/src/comparison/sheetReviewApi.js`
  - Verify: 接播审计、OCR 修正审计、审计失败重试与返回恢复的交互测试。
- [ ] **T4 (P2, human: ~1.5h / CC: ~15min)** — 深色账本视觉与共享 token 收敛 — 使用全局 token 重做筛选条、状态与账本密度，并清理未挂载的 comparison 入口样式。
  - Surfaced by: Pass 4 / 5 — 现有嵌套容器和第二套 CSS token 会造成视觉与主题漂移。
  - Files: `frontend/dashboard/src/styles.css`, `frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`, `frontend/dashboard/src/comparison/index.css`, `frontend/dashboard/src/comparison/main.jsx`, `design.md`, `docs/frontend-component-reuse.md`
  - Verify: 引用检查、Light / Dark 视觉 smoke、素材页日期筛选回归。
- [ ] **T5 (P2, human: ~2h / CC: ~20min)** — 响应式与可访问性 — 为表格展开、横向滚动、移动固定识别列、键盘焦点和 44px 触控目标补实现与测试。
  - Surfaced by: Pass 6 — 不能把宽字段比较降级为移动端卡片。
  - Files: `frontend/dashboard/src/comparison/components/LiveChainTreeTable.jsx`, `frontend/dashboard/src/comparison/App.jsx`, `test/comparison-frontend-contract.test.js`
  - Verify: `npm run verify:frontend-design:smoke` 与 375px / 768px / 1440px 浏览器验收。
