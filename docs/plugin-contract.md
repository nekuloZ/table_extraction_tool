---
title: 页面采集插件契约
date: 2026-09-02
tags:
  - table-extraction-tool
  - plugin
  - capture
aliases:
  - 插件契约
  - 浏览器采集插件文档
---

# 页面采集插件契约

更新日期：2026-09-02
当前插件源码：`extensions/qianchuan-material-capture/manifest.json` `0.2.53`

> [!warning] 稳定入口
> 新增或修改浏览器采集能力时，以本文和 [截图、OCR 与采集执行器](modules/capture-and-snapshots.md) 为准。`docs/plans/` 下的采集方案是历史记录，不是当前实现契约。

## 1. 产品定位

插件是“用户本机已登录浏览器的页面执行器”，不是云端爬虫，也不是登录代理。

- 用户在自己的 Chrome/Edge 中完成千川、罗盘或 buyin 登录。
- 插件后台 service worker 负责调度、找页面、CDP 控制和上传结果。
- `content-script.js` 负责读取当前页面 DOM 和页面可见数据。
- 工作台后端负责校验、归属、幂等入库和正式业务数据转换。
- 系统不保存或上传 Cookie、账号密码，也不在 VPS 直接访问用户浏览器 DOM。
- 罗盘和千川的数据连接、账号会话归属与本场提交在业务页面右侧侧栏完成；抖店独立会话由采集终端创建、登录和删除，插件只执行页面采集与登录结论回传。

“后台采集”的准确含义是：插件在本机后台执行，不要求用户一直打开插件弹窗；不是服务器脱离浏览器独立采集。浏览器、目标页面和登录态仍必须在本机保持可用。

## 2. 责任边界

```text
插件弹窗 popup
  └─ 配置、注册、启停、手动触发、状态展示

插件后台 background service worker
  ├─ chrome.alarms 定时调度
  ├─ executor instance 生命周期
  ├─ 找到/创建目标 tab
  ├─ CDP 导航、截图、重试、串行队列
  └─ 调用工作台 API

页面 content-script
  ├─ 页面识别和登录状态判断
  ├─ 读取 DOM、表格、分页和字段
  └─ 生成结构化 payload

工作台后端
  ├─ payload 校验和版本兼容
  ├─ 直播间/账号/数据单归属
  ├─ profile、场次、素材幂等入库
  └─ 正式数据口径和前端展示
```

| 部分 | 负责 | 不负责 |
| --- | --- | --- |
| `popup.html/js` | 配置工作台地址、页面类型、直播间/账号、定时和手动操作 | 解析页面 DOM、写数据库、保存 Cookie |
| `background.js` | 调度、队列、CDP、tab 生命周期、上传和错误状态 | 依赖固定 CSS 选择器解析业务表格 |
| `content-script.js` | 页面识别、点击页面控件、提取表格和分页数据 | 决定最终业务指标、决定归属、直接写数据库 |
| 工作台 API | 校验 payload、归属、去重、保存和查询 | 直接操作用户浏览器 |
| 页面前端 | 任务配置与结果展示 | 自己重新计算插件或后端已经确定的业务口径 |

### 2.1 后台模块加载与消息分派

`background.js` 是 MV3 service worker 的装载、生命周期和分派入口。经典脚本的顺序由开头的 `importScripts(...)` 明确固定；每个新模块使用 IIFE，只通过命名的 `globalThis` API 暴露 factory，不能自行注册第二个 `chrome.runtime.onMessage` listener。

- `BackgroundDispatcher` 是唯一消息监听入口。新业务以消息类型显式注册；尚未迁出的路由保留在兼容 fallback，迁移时不得新增隐式 listener。
- 直播大屏、执行器/采集、图片维护、浏览器会话和已迁移同行消息均由 dispatcher 显式注册；兼容 fallback 只返回未知消息错误，不再承载业务路由。
- `CollectorTaskRunner` 只负责同行任务的来源登记、会话 bootstrap、领取、轮询和回报；Buyin/Compass 的页面 DOM/CDP 采集通过显式执行器依赖调用。
- `CollectorPageCaptureController` 只负责 Buyin/Compass 页面的脚本注入、抖音号搜索结果确认、详情页跳转和最小证据快照；任务领取、重试和服务端回报不在此模块。
- `BrowserCaptureController` 只负责 CDP debugger 生命周期、截图与窗口聚焦重试；不读取业务页面、不决定采集范围，也不调用工作台接口。
- `CaptureTabLocator` 只负责依据 URL、页面语义和连接范围定位唯一采集 tab，并明确返回歧义或脚本未就绪；不持久化执行器、不刷新页面，也不上传采集结果。
- `CaptureImageMaintenanceController` 只负责截图下载登记、按采集范围保留最新文件、过期清理和每日 alarm 恢复；不决定截图时机，也不处理业务上传。
- `CaptureExecutionQueueController` 只负责串行队列、活跃采集步骤和截图任务范围；不读页面、不上传，也不持久化排程配置。
- `CaptureExecutorController` 只负责本机执行器凭据、登记、心跳、任务领取以及成功/失败回报；不处理正式业务上传字段或图片。
- `CaptureUploadController` 只负责上传范围校验、扩展元数据、截图 multipart 编码及正式/实验采集入口选择；请求发送、浏览器会话上传日志与页面采集仍由调用方显式注入。
- `BrowserSessionController` 只负责本机容器、配对、设备登记与心跳；直播大屏连接的领取、迁移和提交通过显式依赖调用，仍保留在上层连接域。
- `LiveDashboardConnectionController` 只负责连接的预留、认领、解绑、迁移、运行 URL 同步与租约；不读取直播指标快照，也不提交数据单。
- `LiveDashboardBridgeController` 只负责大屏快照的页面匹配、运行目标同步、变化上传与本机状态裁剪；未匹配连接的页面不得保存或上传字段。
- `LiveDashboardAutoSubmissionController` 只负责编排自动提交策略、数据单定位、最终快照、尝试留痕、手动重试与告警恢复；页面刷新、脚本注入和消息发送均由上层显式注入。
- `CapturePageController` 只负责页面截图、刷新、脚本注入、连通性检测和单次采集执行；排程、账号范围和上传策略由创建方显式注入。
- `CaptureLabSchedulerController` 只负责执行器规范化、去重、持久化、启停和 MV3 闹钟调度；页面实际采集、页面定位和状态读取均由创建方显式注入。
- `CompetitorCollectionController` 只负责 Buyin 页面采集、同行数据导入和每日回填计划；CDP、页面脚本、工作台请求与队列状态均由创建方显式注入。
- `CaptureJobQueue` 只管理串行执行、活跃任务和截图范围，不读取页面或调用工作台 API。
- `LiveCommentController` 只协调评论 store、`storage.local` 和下载器，三者由创建方显式注入。
- `ContentPageState` 只根据 URL、标题与可见文本识别页面类型、登录状态和连接范围；DOM 采集、抽屉 UI 与消息分派继续保留在 `content-script.js`。
- `CompassCompetitorPageAdapter` 只负责罗盘达人榜单的 DOM 搜索、抖音号/账号名精确匹配与“查看详情”入口；页面任务分派、登录判断和 Buyin 采集仍由 `content-script.js` 协调。
- `BuyinSearchPageAdapter` 只负责达人广场搜索区就绪、关键词输入、结果稳定和首轮候选读取；达人档案/场景表读取及任务结果归并仍由 `content-script.js` 协调。
- `BuyinProfilePageAdapter` 只负责达人详情页的公开概览、直播场景筛选、指标选择和分页表格读取；身份候选解析、搜索结果归并及页面任务分派仍由 `content-script.js` 协调。
- `BuyinCandidatePageAdapter` 只负责 Buyin 列表行、React 公开字段和头像中的候选身份解析；候选唯一性判断及任务错误语义仍由 `content-script.js` 协调。
- `BuyinCaptureCoordinator` 只负责根据当前页面状态组织 Buyin 搜索、唯一候选判断和达人名辅助确认；不直接监听扩展消息。
- `CompetitorCategoryPageAdapter` 只负责读取 Buyin 完整类目目录和罗盘当前店铺叶子类目；不判断消息类型。
- `CompetitorPageMessageController` 只分派同行任务、类目证据、身份查询和达人详情相关的页面消息，并回传统一响应；不读取 DOM、不持有任务状态，也不处理千川或大屏消息。
- `CaptureLabPageAdapter` 只负责千川素材表格解析、分页与模块级全屏操作；不持有采集运行状态，也不发送扩展消息。
- `LiveDashboardPageAdapter` 只负责直播大屏快照读取、稳定性判定和同步；抽屉 UI 与扩展消息监听仍由入口协调。

模块修改必须同步维护：dispatcher 注册合同测试、`importScripts` 装载顺序测试，以及 service worker 本机启动 smoke。这样可防止 MV3 worker 因加载顺序或全局符号缺失而在浏览器中静默失效。

## 3. 当前能力矩阵

| `profileId` | 页面 | 当前动作 | 输出 | 正式入口 |
| --- | --- | --- | --- | --- |
| `qianchuan_material` | 千川推广详情页 | 读取直播间画面、视频、AIGC tab 的累计表格 | 素材 rows、tab summary、分页元数据 | `POST /api/qianchuan-materials/import` |
| `qianchuan_dashboard` | 千川业务全屏 | DOM 结构化桥接，读取完整 36 字段 | 当前实际数据单的完整千川快照、趋势与动作证据 | `GET /api/qianchuan-data-sheets/input-submission-targets` → `POST /api/qianchuan-data-sheets/input-submissions` |
| `compass_live_dashboard` | 直播大屏 | DOM 结构化桥接 | 当前实际数据单最新结构化快照 | `GET /api/live-data-sheets/input-submission-targets` → `POST /api/live-data-sheets/input-submissions` |
| `buyin competitor` | buyin 达人广场/达人主页 | 抖音号搜索、达人主页、场景分析表格 | profile、场次、详情页 URL、分页信息 | `POST /api/competitors/import` |

新增页面时，只新增 profile 和对应页面 adapter；不要复制一套定时器、上传器或执行器状态。

## 4. 普通采集执行器

### 4.1 执行器实例

一个执行器实例绑定一个页面目标和一个业务范围：

```json
{
  "id": "exec_...",
  "profileId": "qianchuan_material",
  "pageUrl": "https://qianchuan.jinritemai.com/uni-prom/detail?...",
  "pageTitle": "千川推广详情",
  "roomName": "水泵直播间",
  "accountName": "小号",
  "enabled": true,
  "scheduleMode": "half_hourly",
  "scheduleMinute": 30,
  "nextRunAt": "2026-07-10T12:30:00.000Z",
  "lastStatus": "succeeded",
  "lastError": ""
}
```

素材页按同一 profile + 目标 URL 去重；千川大屏和直播大屏按 profile + 全局账号去重，页面 URL 只作为当前运行页。较新的启用实例优先保留。全局账号是数据连接归属必填项，直播间仅由排班和目标数据单确定，不能用时间猜归属。

### 4.2 定时和手动

- 千川素材默认每 30 分钟采集，可切换为每 1 小时；`half_hourly` 对齐每小时 `00/30` 分，`hourly` 对齐每小时 `00` 分。
- 普通“采集一次”和定时采集走同一个执行队列和页面 adapter；同一时刻多个执行器串行执行，避免抢占 tab、debugger 或页面资源。
- 截图采集只用于素材页，使用 CDP `Page.captureScreenshot` 并按固定延迟重试。
- 罗盘和千川业务全屏不参与普通截图调度：插件每分钟核对一次当前及上一业务日、同直播间同账号的实际数据单。自动提交以服务端签发的实际 `sheetId` 为唯一目标，按该连接独立保存的 0–15 分钟延迟触发；目标时刻后 5 分钟内每分钟重试，并且只使用最近 5 分钟内同步的结构化快照。窗口外不补传，转为“需要人工处理”；已标记“未开播”或已完成的数据单不会自动提交。
- 临时下播仍可由抽屉的“提交本场数据”手动触发。罗盘读到 `live_base_info.live_end_time` 时，或千川页面明确出现“主播暂不在播”时，插件可按该实际数据单的起止时间以 `live_ended` 提前提交一次；不得要求千川子数据单存在排班，也不使用页面开播时间推断目标数据单。

当前定时只依赖浏览器 `chrome.alarms`。浏览器完全退出时不会执行；错过实际数据段结束后 1–6 分钟窗口时不自动追补，需在数据单中手动提交，避免把续播或下一场累计数据写入上一段。

### 4.3 大屏自动跟随

- `qianchuan_dashboard` 和 `compass_live_dashboard` 默认使用 `followMode = auto`。
- 执行前扫描同 profile 的已打开标签页，通过 content script 返回的直播间/账号语义判断当前页面。
- 找到唯一语义匹配时更新 `runtimeTarget`，不改业务绑定。只有一个同类标签页时允许 `single-tab-fallback`。
- 多个页面都可能匹配、或没有匹配时停止本次采集并显示原因，不能随机抓错页面。
- `qianchuan_material` 继续使用严格页面目标匹配，避免不同推广任务串数据。
- 直播大屏右侧抽屉以“连接”而非固定来源 tab 组织：一个连接唯一对应 `sourceType + accountId`，例如“罗盘 · 大号”和“罗盘 · 小号”。同一账号被多个直播间共用时仍只有一条连接。
- 添加或编辑连接时只选择全局账号；直播间由该账号的排班和采集时间在服务端自动判定。为兼容旧 API，插件会随请求携带一个由账号关联关系推导的 `roomName` 快照，但它不再决定连接身份。
- 全局账号选项读取 `/api/schedules/accounts`，可用直播间只读展示；账号没有关联直播间时仍可创建连接，并提示自动上传会在后续排班生成后按账号和实际时间判定目标数据单。插件不得内置“大号/小号”等固定选项。
- 已有连接使用稳定 `accountId`；旧连接缺少当前可见账号时仅作为历史事实展示，不能靠同名账号自动合并或重写。
- 页面可见账号仅作辅助提示：页面未读到账号时仍可按手动选择保存或更新 URL，不能据此自动改写连接归属。当前 MVP 的提交硬校验仅包括页面类型、浏览器容器归属、连接范围和目标数据单范围。
- 工作台完成账号迁移后，插件若仍持有被收口的旧 `connectionId`，必须清空选择并显示“需要重新绑定”；用户重新选择平台和全局账号后，才可在当前页明确确认重新绑定。插件不按同平台或列表第一项兜底，也不移动、退出或删除浏览器会话。
- 抖音罗盘抽屉会只读工作台当天及前一天排班，并按已绑定的全局账号显示当前场次；多个直播间共用账号时，当前和下一场卡片必须显示各自直播间。没有当前场时明确显示“当前无排班”，下一场仅以小字提示。排班仍只在工作台维护，插件不保存第二份排班。

### 4.4 罗盘与千川大屏结构化桥接

- `live-dashboard-network-bridge.js` 在页面主世界 `document_start` 监听页面自己的 `live_base_info` 响应，只转存 `live_start_time`、`live_end_time`、`live_status` 和直播间 ID；不读取或上传 Cookie、页面 token、完整接口响应。罗盘会在启动后覆盖 `fetch` / `XMLHttpRequest`，插件以可配置的 getter/setter 持续包裹后续赋值，避免结束时间钩子失效。页面已在插件更新前打开时，刷新页面以触发新的原生请求。
- `live-dashboard-bridge.js` 读取页面 DOM 和上述最小状态；首次打开页面立即读取，状态变化时防抖读取，每 30 秒发送一次心跳。
- 状态按 `live_room_id + live_start_time + pageUrl` 保存，避免新一轮直播覆盖旧场次。
- 只有快照发生变化且距离上次上传至少 30 秒时，才写入 `/api/capture-lab/runs`；重复心跳只更新本机状态，不重复制造系统记录。
- 结构化记录保留直播间、账号、开播时间、结束时间、核心指标和商品表格；账号继承当前直播大屏执行器绑定值。
- `平均在线人数` 是大屏的过程指标，不等同于直播数据单里的“下播/接播前在线人数”；两者不能互相替代。
- 数值解析仅在真实缩写形式（如 `2.98万`）换算单位；带千分位的完整金额旁出现的视觉单位提示（如 `¥13,632` 与独立 `万`）不参与换算。
- 实际数据段结束、手动提交或提前下播时，插件先按已绑定的全局账号筛选，再以服务端签发的具体实际数据单 `sheetId` 定位目标段及其直播间。罗盘和千川均使用“签发目标 → `input-submissions`”的版本化提交协议；同一计划排班出现续播时，每一段拥有独立提交键，不会写回第 1 段。千川只提交页面全屏读取完整的 36 个原始字段；接播扣减、派生计算和人工确认继续由工作台既有流程负责。
- 所有新千川单的 `scheduleEntryId` 均为空。插件不得因此拒绝手动提交、跳过自动上传或把数据回写主场；也不得把排班 ID 作为辅助定位键。自动上传截止时间直接取签发目标的业务日期与实际起止时间；提交后仍使用同一个 `sheetId`。
- 罗盘以“实际数据单 + liveRoomId + 开播时间”、千川以“实际数据单 + 当前页面会话”生成稳定提交键。服务端原子认领后同一实际数据段只允许成功写入一次。确认后的数据单直接保护，自动上传不会覆盖人工修正；最近快照超过 5 分钟不会提交，避免把过期页面数据写入数据单。
- 抽屉在 `preparing_snapshot` 或 `submitting` 状态下每 5 秒刷新签发目标与提交状态，其他状态每 30 秒刷新；每次读取带本地请求序号，旧请求的迟到响应不得覆盖较新的目标或错误状态。
- 直播大屏不再提供截图/OCR 兜底。`live_end_time` 是实际结束时间来源，当前仅随插件提交状态保存；“实际结束时间提醒中控调整排班”仍属于后续工作台能力。
- 超过 90 秒没有新状态时，直播大屏右侧抽屉显示“数据过期”；同步失败会保留在本机状态中并显示原因。

### 4.5.0 统一关系模型

```text
浏览器会话
  默认浏览器 / 独立账号会话
  └─ 只保存这个 Chrome Profile 的登录态

数据连接
  平台 + 全局账号
  └─ 保存账号级业务归属；罗盘/千川可有多个会话绑定，每个会话保存自己的页面 URL

页面
  罗盘 / 千川 / 抖店当前 URL
  └─ 只能由所属浏览器会话中的当前页连接或更新
```

- **浏览器会话不是数据连接**：默认浏览器是当前 Chrome；独立账号会话是单独的 Chrome `user-data-dir`。它们只解决登录态和打开窗口，不保存直播间业务归属。
- **数据连接是账号级对象**：每项固定为“平台 + 全局账号”，例如“抖音罗盘 · 小号”。罗盘/千川可由多个已授权账号会话绑定，但同一时刻只有一个“设备 + 会话”持有账号级采集通道；绑定不等于占用通道。它仍可被多个直播间的排班引用。
- **平台约束按浏览器会话校验**：一个会话最多一个罗盘连接，可有多个千川连接；抖店与罗盘、千川互斥。
- **更新页面不是重新绑定**：同一账号重新开播时，在当前已绑定会话中点“连接当前页”或“更新网址”，只改该会话的 URL，绝不改“平台 + 全局账号”。旧链接打开成功不等于可写入今日数据单；自动上传前必须核对页面实际场次与目标时段。
- **解绑只解除关系**：解绑会清掉当前会话的绑定、URL 和其持有的租约，不影响其他运营会话，也不删除业务连接或 Chrome Profile。持有者也可单独手动释放通道；插件同时持久暂停本会话的后续自动采集，直到操作员点击“恢复自动采集”，绑定仍保留。释放不撤销已经开始的上传。
- **编辑已绑定连接时只显示一个事实**：配置页必须只读展示“当前所属会话”，隐藏默认/已有/新建会话选择及会话命名；只有解绑后才显示选择控件，禁止同时出现旧会话、默认浏览器与新建名称。
### 4.5 浏览器会话容器与连接归属

- 每个 Chrome Profile 的插件在 `chrome.storage.local` 创建稳定的 `installationId` 与默认 `shared` `containerId`。安装实例只用于浏览器诊断，不再单独授权。
- 浏览器会话代理在 `%LOCALAPPDATA%\BrowserSessionAgent\workstation-identity.json` 保存整台电脑共用的 `workstationId` 与凭据；安装更新不得覆盖该文件。
- 插件登记时同时提交安装实例与电脑身份。服务端授权对象是电脑，同一电脑后续新增浏览器/Profile 自动继承授权。
- 保存“罗盘/千川 + 全局账号”连接前，插件会先登记安装实例，再由当前已授权电脑认领连接。连接记录 `owner_device_id`，其语义为电脑 ID。
- 插件侧栏通过电脑范围接口读取该电脑的会话绑定，只返回当前已授权电脑拥有的记录；占用状态区分“本会话采集中 / 其他会话占用 / 可申请”。运营管理页可继续使用全局列表，不得把全局列表直接下发给插件。
- 旧版本地连接首次读取时会补上当前 `sessionContainerId`；首次保存或罗盘提交时才认领服务端归属，避免升级时批量写入。
- 罗盘提交携带 `installationId`、`containerId`、`sourceType`、`accountId` 和 `accountName`；兼容旧端时保留推导的 `roomName` 快照。工作台按稳定账号与目标直播数据单校验；冲突时插件提示“请打开已分配浏览器”，不写入数据单。
- 手工导入没有 `captureContext` 时继续兼容既有流程。系统不保存 Cookie、token、密码、浏览器 profile 路径或 `user-data-dir`。
- 连接可解除当前会话绑定：保留“数据来源 + 全局账号”业务连接和其他会话绑定；当前会话再次使用时须重新绑定。没有其他会话时连接回到未绑定状态。

### 4.5.1 本机账号会话（当前）

> 抖店同行采集会话以第 5.1 节为准：终端是本机会话 owner，插件不再创建、命名、删除或绑定这类会话。这里关于默认浏览器、罗盘和千川数据连接的兼容约束仍然有效。

浏览器会话代理的首要目标是管理本机 Chrome 登录态，而不是建立远程登录或设备权限系统。

插件账号会话 -> Chrome Native Messaging -> 浏览器会话代理 -> 独立 Chrome user-data-dir -> 罗盘、千川、buyin 登录态。

- Windows 安装包运行后只在当前用户下注册 Chrome Native Host com.jarvis.browser_session_agent；插件按需调用，不创建开机自启任务，也不监听 127.0.0.1 HTTP 端口。
- Native Host 只允许稳定的页面采集插件 ID 调用，并在 health 响应中返回协议版本和支持动作；插件收到“不支持的浏览器会话代理动作”时必须提示升级本机代理，不能把它误报为会话不存在。
- Native Host 协议 v3 暴露 `getWorkstationIdentity`；插件优先使用电脑身份登记，旧代理不可用时只为兼容保留浏览器实例凭据回退。
- 每个账号会话是本机容器：shared 使用当前 Chrome，isolated 使用受控 user-data-dir。容器名称只作人工识别，例如“水泵大号”。
- 插件账号会话列表固定分为“默认浏览器”和“独立账号会话”：默认浏览器就是当前 Chrome Profile，固定保留且不可删除；独立账号会话使用受控 `user-data-dir`，只能通过打开对应窗口使用。
- 插件可以新建会话、打开已有会话，以及在该会话中打开罗盘、千川或抖店；不能在当前 Chrome 窗口切换到另一个会话。账号会话不自动改写数据连接归属。
- 独立账号会话可从插件删除；删除会先移除本机配置，再清理该会话的本机登录 Profile。当前正在使用的会话不可删除；若 Chrome 仍占用该独立 Profile，先关闭对应窗口再删除。
- 独立账号会话可在关闭窗口后清理可再生缓存。Native Host 必须同时确认没有匹配的浏览器进程和 `SingletonLock`，任一检查无法确认时拒绝操作，绝不为清缓存强制关闭浏览器。只允许删除标准 HTTP/Code/GPU/Service Worker 缓存、shader 缓存和 `component_crx_cache`；Cookie、`Login Data`、Local Storage、扩展、Profile 配置及 `ProvenanceData` 必须保留。
- 新建独立会话后，代理会直接打开所选平台官网。首次使用时在新 Chrome Profile 中加载页面采集插件一次并刷新页面，插件会确认该物理 Profile；登录正确账号后，在侧栏选择预留连接并点击“连接当前页”。
- 预留连接返回一次性 `reservationToken`，它只在插件、Native Host 与工作台之间传递，并随本机绑定向导状态持久化以支持失败恢复。认领与取消都必须原子匹配该 token；取消会保留不可认领围栏，重新预留生成新 token，因而取消、重新预留或删除容器后，已经打开的旧配对页不能重新创建绑定，也不能取消后一次预留。
- `beginPairing` 在启动窗口前已持久化本机 intent。启动窗口失败时，侧栏仍须保存并展示同一 Profile 的向导，重试只能复用该 `containerId`，不能新建第二个 Profile。
- 配对工作台页只支持生产 `http://159.75.92.235:27890`、本机 `http://127.0.0.1:27890` / `http://localhost:27890`，以及预览 SSH 隧道 `http://127.0.0.1:27910`；插件更新不得覆盖用户已保存的受信地址。
- Cookie、密码、token、浏览器 Profile 路径不会传给插件 UI、工作台或其他同事电脑。
- 本机会话隔离不能绕过平台的同账号多设备登录限制；遇到平台侧顶号，必须使用平台允许的账号权限或重新登录。

#### 会话与连接约束

- 一个业务连接唯一由 `sourceType + accountId` 标识；罗盘和千川可绑定多个已授权浏览器会话，但每个账号同时只有一条采集租约。`roomName` 仅是旧 API 和历史审计的兼容快照。
- 一个浏览器会话最多绑定一个抖音罗盘连接；一个会话可以绑定多个巨量千川连接。
- 抖店会话与罗盘、千川互斥；罗盘或千川已绑定的会话不可再绑定抖店，反之亦然。
- 抽屉“添加”先定义业务连接，再选择默认浏览器、已有独立会话或新建独立会话。独立会话通过一次配对确认物理 Chrome Profile；登录后只需在该窗口点击“连接当前页”完成绑定。
- 对已绑定连接，“打开所属会话”必须用当前选中绑定的独立 Profile 打开该会话保存的 URL；重新开播时仅更新本会话 URL，不重新选择直播间或账号。

### 4.5.2 数据提交归属（当前 MVP）

- 创建、打开、选择本机账号会话不依赖工作台；读取或保存工作台数据连接需要电脑已经登记并获得授权。
- 保存“数据来源 + 全局账号”连接与提交结构化数据时，插件携带安装实例和电脑凭据，工作台校验当前电脑与容器拥有该连接。
- 提交还必须匹配目标数据单的稳定账号和时间范围；直播间由目标数据单上下文判定，不允许因为账号被多个直播间共用而串数据。
- 新电脑默认待授权；授权后所有安装实例都通过 `installationId + deviceCredential` 读取该电脑拥有的连接。原始电脑凭据只保存在代理目录，服务端仅保存哈希。
- 旧版已授权浏览器实例在升级后首次登记时并入电脑：授权状态、连接、租约和其他安装实例同步迁移。
- 无法确定电脑归属的旧连接仅在管理端可见，必须由正确电脑重新认领，不能自动共享给其他同事。

#### 直播数据单目标日期边界

- `live_data_sheets.business_date` 是 PostgreSQL `DATE`。Repository/driver 返回值既可能是 `YYYY-MM-DD` 字符串，也可能是 JavaScript `Date`；账号目标筛选和返回插件的候选序列化都必须先归一化为 `YYYY-MM-DD`。
- 统一通过 `businessDateValue` 这一类边界函数处理；禁止使用 `String(value).slice(0, 10)`。后者会把 `Date` 变成 `Tue Sep 02 ...`，使原本属于当前账号的候选数据单被错误过滤，自动上传、立即重试和手动兜底会同时失效。
- 修改账号目标、候选数据单或插件提交接口时，必须用真实字符串日期和 PostgreSQL 风格的 `Date` 各覆盖一次。两种输入应得到相同的 `businessDate`、时间窗口和候选数据单；这是服务端兼容边界，插件 payload 无需为此改变。

#### 千川数据单目标（已确认架构）

- 千川自动上传、手动上传与“立即重试”必须先请求 `GET /api/qianchuan-data-sheets/input-submission-targets`，并只使用响应中的 `sheetId + token + revision + submissionKey` 调用 `POST /api/qianchuan-data-sheets/input-submissions`。
- 千川目标是其父直播数据单的一对一子单。插件不得按 `scheduleEntryId`、主播姓名、直播间名称、相邻时段或页面显示顺序重新查找目标；这些信息只能用于展示和诊断。
- 自动窗口完全使用签发目标的 `businessDate`、`startMinute`、`endMinute`。服务端没有签发目标时，插件必须展示原因并停止，不得制造队列任务、猜测目标或伪报已上传。
- 排班删除后，父直播单和其千川子单转为 `not_started`；签发接口不得返回它们，插件必须停止自动任务并隐藏手动提交/重试入口。以后新建排班产生的是新的目标，旧目标不能恢复或复用。

### 4.5.3 连接调度（P2）

- 连接定义、归属容器和最后一次确认的运行 URL 统一由工作台保存。
- 新一轮直播在原连接上点“连接当前页”时，只允许原归属容器更新页面 URL；全局账号不会自动重绑，直播间始终由排班与签发目标决定。
- 直播大屏抽屉用于连接选择、当前排班和结构化提交；插件弹窗的“账号会话”只管理本机登录环境，不混入系统连接。
- 旧浏览器容器迁移入口已移除。换电脑时先在工作台确认账号迁移，再在目标电脑的直播大屏插件中选择平台和全局账号、确认重新绑定当前页；整个过程不移动或退出原浏览器。
- shared 和 isolated 会话都受 URL 白名单限制；页面类型、连接在线和登录失效必须以真实 DOM/心跳核查，不能猜测。页面可见账号只作辅助提示，不能覆盖手动选择的连接归属。

### 4.6 真实 DOM 核查门槛

修改或新增直播大屏、千川大屏、罗盘或 buyin 采集能力前，必须先使用 Kimi WebBridge 在真实登录页面完成一次 DOM 核查，再确定解析逻辑。

固定流程：

1. 使用 WebBridge 打开或复用真实页面，确认页面登录态、当前业务场景和目标 tab。
2. 使用 WebBridge 的 `snapshot` 获取可读结构，使用 `evaluate` 检查目标标签、数值节点、父子/兄弟关系、分页器和加载状态。
3. 记录真实 DOM 中的稳定关系和文本形态，特别关注金额拆分、换行、重复标签、隐藏占位节点和动态更新节点。
4. 优先按语义或 DOM 结构关系读取；不得仅凭截图、整页文本顺序或猜测的 CSS hash 编写解析器。
5. 用真实 DOM 形态补一条最小 fixture 和回归测试，覆盖至少一个空值、重复标签或文本分段场景。
6. WebBridge 不可用时只能做探索性代码，不能把未经真实 DOM 核查的采集修改标记为完成或部署。

核查结果不得保存 Cookie、账号密码、token 或完整敏感页面内容；只保留实现所需的标签关系、字段名和最小脱敏样例。

### 4.7 本机截图保留与清理

- 截图下载登记在插件本地 storage，清理只处理插件登记过的文件。
- 默认每天 `03:30` 执行一次，默认保留最近 7 天；可选 3 天、7 天、30 天。
- 每个执行器和页面范围至少保留最近一张；清理失败的文件保留到下一轮重试。
- popup 提供“立即清理过期截图”，并显示登记数量、上次清理时间和删除数量。
- 只清理 `Downloads/qianchuan-captures` 产生的插件截图，不扫描或删除用户其他下载。服务器原图/R2 不由插件清理。

### 4.8 旧任务接口

`EXECUTOR_CLAIM_TASK`、`EXECUTOR_UPLOAD_TASK`、`EXECUTOR_FAIL_TASK` 以及旧的 capture task API 仅为历史兼容保留。新功能不得继续依赖旧任务系统；新页面应使用 executor instance、`CAPTURE_LAB_*` 和正式上传入口。

## 5. 同行对比采集流程

当前同行采集固定为：

```text
设置抖音号
  ↓
后台打开 buyin 达人广场
  ↓
搜索并只取第一个达人
  ↓
读取 uid、昵称、粉丝数、头像、达人主页 URL
  ↓
CDP 打开达人主页
  ↓
打开「场景分析」tab
  ↓
切换「直播」场景
  ↓
选择 5 个指标
  ↓
读取场景分析表格全部分页
  ↓
按 uid / 场次幂等导入工作台
```

同行采集不是关键词采集：输入框字段名是“抖音号”，抓取数量不参与业务逻辑，固定只抓第一个搜索结果。

### 5.1 登录态

- 同行采集仅使用插件所在采集电脑的独立浏览器容器；在该容器中登录一次抖店账号，登录态由本机 Chrome Profile 保存。
- 采集终端是唯一会话 owner：创建默认命名的独立 Profile、打开固定精选联盟登录页、确认本机登录态、删除本地 Profile，并在后台向服务端投影 raw state。Web 只读取可用投影，配置目标、品类和任务；不管理本机 Profile。
- 终端首次打开抖店 isolated Profile 时，以仅本机、白名单受限的启动标记初始化该 Profile 内插件的容器上下文；插件必须再通过 Native Host 校验容器存在且为 `isolated`。抖店登录成功后平台跳转到 Buyin `dashboard` 属于正常行为，不能据此丢失容器身份或判为未登录。
- 插件不保存会话绑定、不登记访问账号，也不持有服务端会话 ID。终端下发的确认任务带 `attemptId + revision`；插件只对该批次回传页面证据：`ready_page`、`login_page` 或 `unknown`。过期/缺失批次结果不能改变任何会话状态。
- 只有精选联盟真实登录页白名单证据可以把 raw state 写为 `needs_login`。`access_restricted`、DOM 不可识别、插件断连和网络异常一律是本机 `unconfirmed`，保留原登录结论，不能向服务端投影登录失效。
- 显式登录或重新检测的确认窗口是 120 秒；用户首次看到登录页后，终端保持同一批次等待登录完成后的 `ready_page` 回传。登录确认成功后由用户在终端点击“确认可采集类目”：服务端已有精选联盟全局目录时只打开罗盘读取当前店铺叶子类目；全局目录缺失时才先初始化一次精选联盟目录，再继续罗盘读取。终端轮询不得因为类目确认自动打开页面。
- 删除始终本机优先：Profile 成功清理后，终端立即从列表隐藏会话并异步写退役 outbox；本机删除失败则保留该会话供用户重试。
- 终端按运行任务的内部 `pageRoute` 在固定容器中打开 Buyin 或罗盘。用户和 Web 页面都不选择页面来源。
- Cookie、密码、token、profile 路径、`deviceCredential`、`claimToken` 不能写进扩展 storage、popup DOM 或工作台 API。
- 插件不读取、不复制、不上传 Cookie。
- 收到 `login_required` 时停止当前批次，先登录再重试；不能把登录页当成成功结果入库。

### 5.2 场景分析字段

当前固定选择 5 个核心指标：

| 内部值 | 业务名称 |
| --- | --- |
| `viewer` | 观看人数 |
| `viewer_peak` | 峰值人数 |
| `exposed_num` | 曝光人数 |
| `average_online_number` | 平均在线人数 |
| `transaction_num` | 成交人数 |

`transaction_num` 是成交人数，不是成交金额。产品字段、商品数等非当前核心指标不作为同行场次主表字段。

## 6. 分页、增量和去重

### 6.1 场景分析分页

content script 会：

1. 识别场景分析区域中行数最多的 `table`。
2. 尝试回到第 1 页，避免从上次停留页开始漏数据。
3. 读取当前页表头和 `tbody tr`。
4. 找到与该表位置最接近的分页器，点击“下一页”。
5. 等待表格行签名变化后继续。
6. 记录 `pageCount` 和每页的 `rowCount/newRowCount`。

当前单次最多读取 `20` 页。没有下一页、按钮禁用、表格签名不变化或超过上限都会停止。超过 20 页必须在结果里视为“可能不完整”，不能静默显示为完整数据。

### 6.2 profile 去重

达人唯一身份优先级：

1. `uid`
2. 详情页 URL 中的 `uid`
3. 完整 `profileUrl`
4. 只有在缺少身份字段时，才使用“昵称 + 粉丝数”作为兼容兜底

不同关键词搜到同一个达人，必须合并到同一个 profile，并合并来源关键词和手工标签。昵称不是唯一键。

### 6.3 场次去重和更新

- 主键优先使用 `profile_uid + live_key`。
- 同一达人、同一开播时间、同一时长的自然重复记录会合并。
- 已存在场次执行 upsert，更新最新字段，不新增重复行。
- 定时同行采集默认只处理缺失或疑似不完整的 profile：`sessionCount = 0` 或 `sessionCount = 20`。
- `sessionCount = 20` 是分页上限命中信号，意味着应优先补采，不代表真实只有 20 场。
- 立即批量采集必须显式传 `collectMode`；为了符合“只补最新缺失”的运营规则，页面应传 `missing`，不能依赖后台默认值。

## 7. 字段归属和 payload

### 7.1 搜索列表 payload

```json
{
  "keyword": "抖音号",
  "search": { "searched": true, "changed": true },
  "count": 1,
  "items": [
    {
      "uid": "v2_...",
      "name": "达人昵称",
      "followerCount": "2.67万",
      "summary": "2.67万",
      "avatar": "https://...",
      "profileUrl": "https://buyin.jinritemai.com/...uid=..."
    }
  ]
}
```

`followerCount` 才是粉丝数；`summary` 仅作兼容字段，前端不得把它标成“摘要”。

### 7.2 达人详情 payload

```json
{
  "keyword": "抖音号",
  "opened": {
    "uid": "v2_...",
    "profileUrl": "https://buyin.jinritemai.com/...uid=...",
    "name": "达人昵称",
    "followerCount": "2.67万",
    "avatar": "https://..."
  },
  "overview": {},
  "sceneTable": {
    "headers": ["达人", "开播时间", "时长", "曝光人数", "观看人数", "成交人数"],
    "rows": [],
    "rowCount": 0,
    "pageCount": 1,
    "pages": [
      { "pageIndex": 1, "rowCount": 0, "newRowCount": 0 }
    ]
  }
}
```

插件只负责把页面原始表格和页面元数据交给后端。后端负责把表头、行数据归一化为 profile/session；前端负责按同行表格组件展示，不在 JSX 中临时猜字段。

### 7.3 正式素材上传 payload

正式素材入口为 `POST /api/qianchuan-materials/import`，至少必须带：

- `profileId = qianchuan_material`
- `roomName`
- `accountName`
- `uploadedAt/capturedAt`
- `tabs[]`，每个 tab 带 `tabType`、`items`、`summary`、`rawPayload`
- `rawPayload.pageCount/rowCount/pages/stopReason` 等采集元数据

素材页的累计值由后端按批次、账号和时间窗口处理；插件不负责把累计值改成增量，也不负责计算最终 ROI。

## 8. 工作台接口和消息协议

### 插件到工作台

| 场景 | 方法和路径 |
| --- | --- |
| 素材正式入库 | `POST /api/qianchuan-materials/import` |
| 直播截图正式上传（历史/手工流程） | OCR 预览 → OCR candidate；不作为大屏结构化提交入口 |
| 直播大屏结构化提交 | 账号目标灰度开启时先 `POST /api/live-data-sheets/plugin-targets/resolve`（自动任务附带计划数据单、版本和排班条目）→ `POST /api/live-data-sheets/input-submissions`；手工兜底先显式选择同账号当前或上一业务日数据单 |
| 千川大屏结构化提交 | `GET /api/qianchuan-data-sheets/input-submission-targets` → `POST /api/qianchuan-data-sheets/input-submissions` |
| 采集实验日志 | `POST /api/capture-lab/runs` |
| 同行搜索/详情入库 | `POST /api/competitors/import` |
| 同行待补采 profile | `GET /api/competitors/profiles` |

### popup/background 消息

| 消息 | 作用 |
| --- | --- |
| `CAPTURE_LAB_REGISTER` | 注册或更新普通执行器 |
| `CAPTURE_LAB_TOGGLE` | 启停普通执行器定时 |
| `CAPTURE_LAB_RUN_EXECUTOR_ONCE` | 立即采集一个执行器 |
| `CAPTURE_LAB_STOP` | 移除执行器注册 |
| `CAPTURE_LAB_REIDENTIFY` | 重新识别大屏当前运行页，不修改业务绑定 |
| `OPEN_BUSINESS_PAGE` | 打开或聚焦千川、抖音罗盘网页 |
| BROWSER_SESSION_CONTAINER_CREATE | 本机新建独立账号会话；可由后续配对流程打开窗口 |
| BROWSER_SESSION_CONTAINER_USE | 旧兼容消息：拒绝在当前 Chrome 窗口假切换会话 |
| BROWSER_SESSION_CONTAINER_OPEN | 用指定账号会话打开罗盘、千川或抖店 |
| BROWSER_SESSION_CONTAINER_CLEAR_CACHE | 仅在独立会话窗口已关闭时清理可再生 Profile 缓存，保留登录态和配置 |
| BROWSER_SESSION_CONTAINER_BEGIN_PAIRING | 打开独立会话的配对页，确认实际 Chrome Profile |
| BROWSER_SESSION_BINDING_STATUS | 合并 Native Host 配对意图与服务端连接事实，返回七态向导视图 |
| BROWSER_SESSION_BINDING_RETRY | 在同一个独立 Profile 中恢复过期配对或失败认领，不新建会话 |
| BROWSER_SESSION_BINDING_OPEN | 打开当前配对页、待连接平台页或已连接实际页面 |
| BROWSER_SESSION_BINDING_CANCEL | 终止当前本机绑定意图，不删除 Profile 或清除登录态 |
| BROWSER_SESSION_PAIRING_PAGE_DETECTED | 配对页确认后记录该 Profile 的会话标识并跳转平台 |
| BROWSER_SESSION_CONNECTION_OPEN | 在已绑定连接所属会话中打开已保存的平台 URL |
| BROWSER_SESSION_CONNECTION_UNBIND | 解除当前连接与浏览器会话的绑定，保留业务连接供后续重新绑定 |
| `COMPETITOR_COLLECTION_SESSION_BIND` | 验证当前独立容器的抖店登录态，登记“独立容器 → 同行采集会话” |
| `COMPETITOR_COLLECTION_SESSION_STATUS` | 读取当前容器的同行会话绑定和终端状态，不返回敏感凭据 |
| LIVE_DASHBOARD_SOURCE_RESERVE | 预留未绑定的“来源 + 全局账号”连接，供新建独立会话后完成绑定；兼容字段 `roomName` 只作账号关联快照 |
| `CAPTURE_IMAGE_CLEANUP_STATUS` | 查询本机截图清理状态 |
| `CAPTURE_IMAGE_CLEANUP_SAVE` | 保存截图保留天数 |
| `CAPTURE_IMAGE_CLEANUP_RUN` | 立即执行本机过期截图清理 |
| `FORMAL_CAPTURE_UPLOAD` | 上传正式截图或素材结果 |
| `LIVE_DASHBOARD_STATE_SYNC` | 接收直播大屏结构化快照并按变化节流同步 |
| `LIVE_DASHBOARD_SCHEDULES_GET` | 读取工作台当日及前一日排班，供罗盘抽屉展示当前和下一场 |
| `LIVE_DASHBOARD_STATE_GET` | 查询当前标签页对应的直播大屏最新状态 |
| `LIVE_DASHBOARD_SUBMISSION_GET` | 查询所选数据连接的自动上传状态、当前实际数据单与最近结果 |
| `LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE` | 保存所选数据连接的自动上传延迟（0–15 分钟） |
| `LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW` | 对当前“需要人工处理”的实际数据单发起一次自动上传重试 |
| `LIVE_DASHBOARD_SUBMIT_NOW` | 手动把当前新鲜 DOM 快照提交到对应直播数据单 |
| `COMPETITOR_*`（历史命令） | P0-C 起一律返回 `competitor_collection_migrated`，不再开启本地排程、批量补采或直接导入。 |

### 8.1 同行采集终端桥接（v2）

同行任务由服务器创建、`collector-runtime` 领取，扩展只在真实已登录页面执行 DOM 操作。扩展不得自行创建同行定时任务、保留第二套队列或控制 Chrome Profile。

| Native Host 动作 | 扩展传入 | 约束 |
| --- | --- | --- |
| `registerCollectionSession` | `containerId + verifiedAt + protocolVersion` | 仅当前独立、无页面连接且已登录的抖店容器可登记；不读取页面店铺身份作为前置条件。 |
| `takeNextCollectionTask` | `collectionSessionId + protocolVersion` | 仅领取该同行采集会话的一个任务；返回仅本机可用的 `claimToken`。 |
| `completeCollectionTask` | `runId + claimToken + resultSnapshot + evidenceSnapshot + capturedAt` | 只上传已验证的结构化结果和最多 `256 KiB` 的最小页面证据。 |
| `failCollectionTask` | `runId + claimToken + status + errorCode + errorMessage + evidenceSnapshot?` | 可重试错误只在 12:15 前按服务器策略重试；失败证据最多 `256 KiB` 且只保留 90 天；`login_required` 只暂停当前会话。 |

每次插件启动都会清除遗留 `competitorSchedule` 和 `COMPETITOR_ALARM_NAME`：旧 `COMPETITOR_*` 命令一律拒绝，以保证服务器是唯一正式排程入口。扩展只登记当前容器的抖店同行采集会话；只有 runtime 已领取并按内部路由打开页面的任务才会被读取。

Buyin 已复用既有真实页面流程：必须依次等待搜索区就绪、输入值稳定、搜索结果稳定，再按抖音号精确确认达人并打开详情页，最后保存场景分析中的可见直播历史表及页面证据。搜索后短暂出现“暂无数据”只表示中间渲染态，必须继续等待；整个等待期仍为空时，定时任务以 `SEARCH_RESULT_EMPTY_UNCONFIRMED` 留下脱敏搜索诊断并退避，不能误报 `TARGET_IDENTITY_UNCONFIRMED`。存在实际候选却无法以抖音号或唯一完全同名确认时，才返回 `TARGET_IDENTITY_UNCONFIRMED`，不能按同名店铺兜底。企业号在罗盘按店铺名搜索不到精确结果时返回 `CATEGORY_SCOPE_MISMATCH`，表示当前抖店会话的一级、二级类目范围不一致；这些错误都不改变登录态。罗盘只识别到“市场-达人榜单”页面和登录失效；未取得目标容器真实 DOM 样本前固定回传 `dom_adapter_unverified`，不能凭猜测选择器或伪造结果完成任务。登录失效则回传 `login_required`，仅暂停同一精确来源。

## 9. 失败状态和排障

| 状态/错误 | 含义 | 处理 |
| --- | --- | --- |
| 未检测到插件 | popup 与 content script 未建立连接 | 重新加载插件，刷新目标页面 |
| `login_required` | buyin 登录态失效 | 点击“打开 buyin”并完成登录，再重试 |
| `capture_lab_no_tab` | 绑定页面没有打开 | 打开对应页面，确认 URL 和 profile 一致 |
| `capture_lab_tab_failed` | 页面脚本执行失败 | 刷新页面，检查页面是否仍停在目标 tab |
| `capture_lab_tab_unreachable` | 后台无法向页面发送消息 | 重新加载扩展和页面，避免多个 debugger 同时占用 |
| 场景分析 tab 未找到 | 页面结构未加载或 DOM 变更 | 保留 page URL、title、tabs 和 body 预览，更新 adapter |
| 表格分页不完整 | 超过 20 页、下一页未识别或签名不变 | 查看 `pageCount/pages/stopReason`，不要标记为完整 |
| 入库数量为 0 | payload 没有有效 rows 或 profile/session 被去重 | 检查 `uid`、`profileUrl`、`sceneTable.rows` 和后端导入响应 |
| 上传失败 | 工作台不可达、请求超时或 payload 不合法 | 先检查 `/health`，再看插件最近错误，不自动伪报成功 |

排查顺序固定为：插件连接 → buyin 登录 → 页面 URL/profile → 页面 DOM/分页 → payload → API 响应 → 数据库去重结果。

## 10. 安装、开发和发布

### 本地安装

1. 打开 `chrome://extensions` 或 `edge://extensions`。
2. 开启开发者模式。
3. 选择“加载已解压的扩展程序”。
4. 选择 `extensions/qianchuan-material-capture`。
5. 打开目标页面并登录，再在插件弹窗注册执行器。
6. 先手动采集一次，确认工作台有结果后再开启定时。

### 修改顺序

1. 修改页面 profile 或 adapter。
2. 更新 payload/字段契约和 `rawPayload` 调试元数据。
3. 更新后端归一化、去重或导入测试。
4. 更新插件 README 和本文。
5. 重新加载扩展，手动执行一次，再验证定时执行。

### 发布边界

- 普通工作台部署不会自动更新浏览器插件。
- 修改 `extensions/` 后必须单独打包或把目录发给使用者，并在浏览器扩展页重新加载。
- `manifest.json` 的版本和 content script 中展示、上报的 `BROWSER_EXTENSION_VERSION` 必须同步；发布记录要写明对应工作台版本和兼容的 payload 版本。
- 插件发布前至少验证：素材一页、素材多页、buyin 搜索、buyin 详情多页、登录失败、API 不可达、重复采集，以及“千川子数据单没有 `scheduleEntryId` 时的手动提交和自动上传”。

## 11. 新增页面/字段验收清单

- [ ] 明确 `profileId`、URL 规则和页面 adapter 责任。
- [ ] 明确登录态、权限和是否需要 CDP。
- [ ] 明确手动、定时、失败重试和浏览器重启行为。
- [ ] 明确数据归属字段，不能靠时间或页面标题猜测。
- [ ] 明确分页、累计/增量和停止条件。
- [ ] 明确 profile/session/item 的幂等键和重复导入结果。
- [ ] 明确原始 payload、版本和排障字段。
- [ ] 后端关键规则有单测，插件至少有契约测试或可重复的手动验收记录。
- [ ] 更新 `docs/README.md`、模块文档、插件 README 和发布清单。

## 12. 相关文档

- [文档入口](README.md)
- [项目架构](architecture.md)
- [API 契约](api-contract.md)
- [截图、OCR 与采集执行器](modules/capture-and-snapshots.md)
- [千川素材数据](modules/qianchuan-materials.md)
- [部署与回滚](deployment.md)
- [插件快速安装说明](../extensions/qianchuan-material-capture/README.md)
