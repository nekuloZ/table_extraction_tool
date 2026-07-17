# 浏览器会话闭环绑定向导工程计划

更新日期：2026-07-17
状态：工程与设计评审完成，待实施
分支：`codex/vps-history-refactor`
Supersedes：`docs/plans/2026-07-14-browser-session-connection-binding.md` 中“新建独立会话”的开放式配对流程

## 目标

把“预留数据连接、新建独立 Chrome Profile、识别插件会话、认领连接、连接实际业务页面”收敛成一个可恢复的闭环向导。

用户最终应明确看到以下结果之一：

- `已绑定会话 · 待连接大屏`：独立会话已经认领数据连接，但尚未保存实际业务页面。
- `已就绪`：独立会话和实际业务页面均已连接，可以执行采集。
- 可操作的失败状态：配对过期、未检测到插件、认领失败或页面尚未连接，并提供唯一下一步。

## What already exists

| 能力 | 现有实现 | 本计划处理方式 |
| --- | --- | --- |
| 本机独立 Chrome Profile | `scripts/browser-session-launcher.js` 的 container/profile 管理 | 复用，不新建第二套 Profile 管理 |
| 一次性配对码 | launcher 的 `beginPairing/verifyPairing` | 增加 10 分钟 TTL、状态和幂等重试 |
| Native Messaging | `browser-session-native-host.js` 与 launcher client | 复用现有通道，只扩展状态数据和动作 |
| 数据连接预留与认领 | `browser-session-container-service.js` | 复用现有 reserve/claim，不新增数据库工作流 |
| 连接业务页面 | 插件当前页连接与 `page_url` 保存 | 保留为配对后的独立步骤 |
| 插件页面识别 | `content-script.js` 在 `document_idle` 读取配对参数 | 改由 background 的 `chrome.tabs.onUpdated` 负责关键配对检测 |
| 浏览器会话抽屉 | `content-script.js` 的数据连接 UI | 收敛为显式状态向导，不依赖中文错误文本推断状态 |

## NOT in scope

- 自动安装或静默加载 Chrome 扩展：独立 Profile 首次仍由用户手动加载扩展，避免引入浏览器策略部署和安装器权限。
- 自动登录罗盘、千川或抖店：登录状态由独立 Profile 本地持有，系统不读取 Cookie、密码或 Token。
- 自动发现并绑定业务大屏：配对成功后仅认领连接，实际业务页面仍由用户登录后点击“连接当前页”。
- 新增数据库状态列或新的后端工作流 API：向导状态由已有事实归一化得出。
- 删除配对失败的 Profile：登录容器属于用户资产，失败和取消都不能隐式删除。
- 重做整个数据连接抽屉：只改新建独立会话的闭环与状态表达。

## 核心架构

本机代理拥有配对生命周期，插件 background 负责尽早捕获配对页面，服务器继续拥有数据连接归属规则。

```text
默认浏览器中的绑定向导
  │
  ├─ 1. reserve(sourceType, roomName, accountName)
  │       └─ 幂等复用同一业务连接
  │
  ├─ 2. create/reuse container + bindingIntent
  │       └─ 幂等键：sourceType + roomName + accountName
  │
  ├─ 3. beginPairing(containerId, 10 min TTL)
  │       └─ 独立 Chrome 打开平台官网 + 一次性参数
  │
  ├─ 4. extension background: chrome.tabs.onUpdated
  │       └─ 发现配对参数 → Native Host verifyPairing
  │
  ├─ 5. auto claim reserved connection
  │       ├─ 成功 → bound_pending_page
  │       └─ 失败 → claim_failed，保留 container + bindingIntent
  │
  └─ 6. 用户登录并打开真实大屏 → 连接当前页
          └─ page_url 保存成功 → ready
```

## 信息架构与导航流

向导遵循“约束崇拜”：任一时刻优先只让用户看见三件事——正在绑定什么、当前进行到哪一步、下一步做什么。

```text
数据连接抽屉
├─ 连接列表（桌面左栏；窄屏折叠为顶部选择器）
└─ 当前连接
   ├─ 开始前：平台 + 直播间 + 账号 + 会话方式
   └─ 开始后
      ├─ 只读摘要：直播间 · 账号 · 平台
      ├─ 固定三步：预留连接 → 绑定独立会话 → 连接实际页面
      ├─ 当前状态、失败原因和下一步
      └─ 一个主操作 + 必要的次级文字操作

原系统窗口 ──打开独立会话──▶ 独立 Chrome Profile
     ▲                              │
     └──── 同一事实状态自动同步 ────┘
```

流程启动后不继续展示可编辑身份字段；需要修改时先取消本次设置，再以新业务键开始。
### 职责边界

| 组件 | 单一职责 |
| --- | --- |
| Native launcher | 保存 container、pairing、bindingIntent；执行 TTL、幂等和本机 Profile 生命周期 |
| Extension background | 监听标签 URL、完成本机配对、触发服务端认领，并把结果写回 Native Host 共享状态 |
| Extension content script | 渲染向导、发起用户动作、在向导可见期间有限轮询 Native Host；不解析配对 URL |
| Server | 校验业务连接唯一性、授权和归属冲突；保存 `container_id` 与实际 `page_url` |
| Pure state normalizer | 根据事实生成唯一向导状态和允许动作 |

## 本机状态模型

继续使用 `%LOCALAPPDATA%\BrowserSessionAgent\browser-session-containers.json`，增加显式但最小的数据：

```json
{
  "pairings": {
    "container-id": {
      "code": "one-time-secret",
      "createdAt": "2026-07-17T05:00:00.000Z",
      "expiresAt": "2026-07-17T05:10:00.000Z"
    }
  },
  "bindingIntents": {
    "compass|水泵直播间|小号": {
      "containerId": "container-id",
      "sourceType": "compass",
      "roomName": "水泵直播间",
      "accountName": "小号",
      "status": "pairing_pending",
      "lastErrorCode": "",
      "createdAt": "2026-07-17T05:00:00.000Z",
      "updatedAt": "2026-07-17T05:00:00.000Z"
    }
  }
}
```

规则：

- `pairings` 只保存一次性短期凭据，10 分钟后不可验证。
- `bindingIntents` 保存可恢复业务意图，不保存 Cookie、密码、Profile 路径或服务端凭据。
- 同一业务键重复点击只复用原 container 和 intent，并刷新配对码。
- 只有服务端确认认领成功后，intent 才从进行中状态清除或归档。
- 显式取消只终止当前 intent；新建其他 container 必须由用户再次明确发起。

## 向导状态机

向导状态不是数据库字段，而是由本机配对事实、服务端连接归属和 `page_url` 统一计算。

```text
reserved
   │ 创建/复用本机会话
   ▼
pairing_pending ── 10 分钟 ──▶ pairing_expired
   │ 配对成功
   ▼
claiming ── 认领失败 ──▶ claim_failed ── 重试 ──┐
   │                                            │
   └────────────── 认领成功 ◀───────────────────┘
                     │
                     ▼
             bound_pending_page
                     │ 连接实际大屏
                     ▼
                   ready
```

| 状态 | 用户看到 | 主操作 | 终止条件 |
| --- | --- | --- | --- |
| `reserved` | 连接已预留，尚未创建独立会话 | 创建独立会话 | container 与 intent 创建成功 |
| `pairing_pending` | 前 30 秒显示正常等待；超过 30 秒仍未检测到扩展时，显示持久帮助状态和加载步骤 | 打开独立会话 | 配对成功、10 分钟过期或取消 |
| `pairing_expired` | 配对码已过期，Profile 保留 | 重新配对 | 新码生成 |
| `claiming` | 正在把连接认领到独立会话 | 无重复提交按钮 | 成功或失败 |
| `claim_failed` | 已识别会话，但服务端认领失败 | 重试认领 | 服务端确认成功 |
| `bound_pending_page` | 已绑定会话，尚未连接大屏 | 打开会话 | 实际 `page_url` 保存成功 |
| `ready` | 会话和业务页面均已就绪 | 打开会话 | 解除绑定或页面失效 |

### 纯状态归一化

新增一个纯函数，例如 `normalizeBindingWizardState(facts)`。输入只包含：

- reserved connection 是否存在；
- container 是否存在；
- pairing 是否有效/过期；
- bindingIntent 当前状态与错误码；
- server connection 的 `containerId` 与 `pageUrl`。

输出固定为：

```js
{
  state: "pairing_pending",
  primaryAction: "open_session",
  secondaryActions: ["retry_pairing", "cancel"],
  errorCode: "",
  canPoll: true
}
```

UI 不再通过按钮文案、中文错误字符串或多个布尔值组合猜测状态。

## 配对检测与状态同步

### 配对检测

- 在 extension background 注册 `chrome.tabs.onUpdated`。
- 只处理白名单平台域名且同时存在 `__jarvis_container_id`、`__jarvis_pairing_code`、`__jarvis_platform` 的 URL。
- 使用内存中的 tab/code 去重锁防止同一导航事件重复 verify。
- 验证完成后立即移除地址中的一次性参数，降低误复制和历史记录暴露风险。
- `content-script.js` 原有关键配对解析退役，避免 background/content 双写和竞态。

### 状态同步

独立 Profile 和默认浏览器是两个隔离的扩展运行环境，不能依靠 extension runtime message 跨 Profile 推送。Native Host 是唯一共享的本机状态源。

- 独立 Profile 的 background 完成配对或认领后，把结果写入 Native Host 的 bindingIntent。
- 默认浏览器仅当向导可见且状态为 `pairing_pending`、`claiming`、`claim_failed` 或 `bound_pending_page` 时，每 2 秒查询 Native Host；`bound_pending_page` 检测到实际 `page_url` 后自动进入 `ready`。
- 进入 `ready`、向导隐藏、页面进入后台或达到 10 分钟上限时停止轮询；界面保留“检查连接状态”作为手动兜底。
- 成功、过期、取消、面板关闭、页面隐藏或满 10 分钟时立即停止轮询。
- 禁止增加页面级永久 `setInterval`。

## 认领、重试与幂等

1. 本机配对成功后，background 使用 intent 中的业务键调用现有 claim。
2. 网络或授权失败时，本机配对结果和 intent 均保留，写入稳定 `lastErrorCode`。
3. 网络恢复后自动重试一次；仍失败时只允许用户手动重试，不无限循环。
4. 服务端返回“已由同一 container 认领”视为成功。
5. 服务端返回其他 container 冲突时进入 `claim_failed/connection_conflict`，不得覆盖现有归属。
6. 用户双击或重复进入向导不得创建第二个 Profile、第二条连接或并行 claim。

## 错误契约

内部使用稳定错误码，中文只在 UI 映射层出现：

| Error code | 含义 | 用户动作 |
| --- | --- | --- |
| `pairing_expired` | 一次性配对码超过 10 分钟 | 重新配对 |
| `extension_not_detected` | 独立会话未安装或未启用扩展 | 按说明加载扩展后重试 |
| `device_not_authorized` | 当前电脑未授权 | 前往授权页 |
| `connection_conflict` | 数据连接已属于其他 container | 打开所属会话或解除冲突 |
| `claim_network_failed` | 服务端认领请求失败 | 网络恢复后重试 |
| `page_not_connected` | 已认领但没有实际业务 URL | 登录后连接当前页 |
| `native_agent_unavailable` | Native Host 未安装、未运行或协议过旧 | 安装/更新本机代理 |

原始异常和响应保留在诊断日志中，但业务分支只判断 error code。

## 前端交互约束

- 向导保持在现有数据连接抽屉内，不增加独立设置页面。
- 开始绑定前只展示完成任务所需的连接信息：平台、直播间、账号和会话方式。
- 开始绑定后收起可编辑表单，改为一行只读摘要（`直播间 · 账号 · 平台`）和紧凑进度区；绑定过程中不允许直接修改连接身份，需先取消本次流程再重新设置。
- 进度结构固定为三步，不随错误或等待状态改名：`1. 预留数据连接 → 2. 绑定独立会话 → 3. 连接实际页面`。等待插件、正在认领、认领失败和认领完成均为第 2 步的子状态。
- 每个状态只突出一个主操作；状态、当前会话、下一步和失败原因在同一区域内可扫描。
- `pairing_pending` 明确说明：“独立窗口已打开。首次使用请在该窗口加载扩展；完成后本页会自动继续。”
- `pairing_pending` 前 30 秒不报错；超过 30 秒仍无扩展心跳时显示“尚未检测到扩展”及加载步骤，但不提前进入失败状态。“重新配对”只在 `pairing_expired` 或明确检测失败后出现。
- `bound_pending_page` 的“打开会话”打开对应平台官网，不伪装成已经保存了大屏 URL。
- 原系统窗口与独立 Chrome Profile 中的插件侧边栏读取 Native Host/后端的同一事实状态，不通过窗口名称或本地文案推断绑定成功。
- 独立窗口持续显示紧凑交接状态：目标 `直播间 · 账号 · 平台`、独立会话识别结果、连接认领结果和下一步；等待、成功和失败均不得只用 Toast 表达。
- 独立窗口每个状态仅保留一个主操作，例如“加载扩展”“前往设备授权”“打开目标大屏并连接当前页”。
- 状态色按语义统一映射：配置中使用蓝灰、等待操作使用信息蓝、需处理使用橙色、失败使用红色、已就绪使用绿色。状态文字是主要事实，颜色只作辅助，不得用固定绿色圆点表示所有活跃连接。
- 视口小于 `768px` 时抽屉使用 `100vw`；左侧连接列表折叠为顶部连接选择器，内容区独立滚动，底部主操作区 sticky。桌面端继续复用现有双栏抽屉。
- 三步进度使用语义化 `<ol>` 和 `aria-current="step"`；动态状态区使用 `role="status" aria-live="polite"`；`claiming` 使用 `aria-busy="true"`。
- 抽屉打开后焦点进入标题，关闭后返回触发按钮；轮询更新不强制抢焦点。交互控件在窄屏下最小高度为 `44px`，正文颜色对比度不低于 `4.5:1`。
- 禁止用 Toast 作为唯一反馈；向导状态必须持久显示。
- 页面关闭重开后由事实重建状态，不依赖 React/DOM 内存。

## 可见交互状态

| 功能 | Loading / 等待 | Empty / 初始 | Error | Success | Partial / 中间态 |
| --- | --- | --- | --- | --- | --- |
| 连接身份设置 | 提交后禁用输入并显示处理中 | 展示平台、直播间、账号和会话方式 | 行内说明缺失或冲突字段，焦点移到首个错误 | 收起表单，展示只读摘要 | 已预留但尚未创建会话时显示“创建独立会话” |
| 扩展检测 | 前 30 秒显示正常等待，`aria-live` 只播报关键变化 | 未启动时不显示检测状态 | 超过 30 秒显示“尚未检测到扩展”和加载步骤 | 显示“已识别独立会话” | 10 分钟到期显示“配对已过期”，唯一主操作为“重新配对” |
| 数据连接认领 | `claiming` 禁用重复提交并设置 `aria-busy` | 无预留连接时回到身份设置 | 按稳定错误码显示中文原因和对应唯一动作 | 显示“已认领数据连接” | 网络失败保留会话、登录状态和 binding intent |
| 实际页面连接 | `bound_pending_page` 可见时有限轮询 | 尚未保存 URL 时说明“当前不会采集” | 页面失效时显示重新连接动作 | 检测到 `page_url` 自动进入 `ready` | 独立窗口已绑定但未连接大屏 |
| 状态恢复 | 打开抽屉时读取 Native Host/后端事实 | 没有 intent 时展示温和初始说明和“添加连接” | 本机代理不可用时提供安装/更新动作 | 恢复到真实终态 | 页面隐藏或超时后停止自动轮询，保留手动检查 |

内部错误码不直接作为主文案；仅在折叠的“技术详情”或诊断日志中展示。

## 用户旅程与情绪目标

| 步骤 | 用户动作 | 期望感受 | 界面支持 |
| --- | --- | --- | --- |
| 1 | 选择平台、直播间、账号和独立会话 | 清楚、可控 | 仅展示必要字段，提交前可修改 |
| 2 | 创建并进入独立 Chrome Profile | 知道已离开原窗口但流程未断 | 两个窗口展示同一目标摘要和固定三步 |
| 3 | 首次加载扩展或等待插件识别 | 被指导，而不是被报错 | 30 秒正常等待，之后出现持久加载说明 |
| 4 | 插件自动认领数据连接 | 放心，不需要重复保存 | 行内展示 `claiming`，成功后自动推进 |
| 5 | 登录平台并连接目标大屏 | 明确只差最后一步 | 独立窗口提供唯一主操作，原窗口继续同步 |
| 6 | 返回原窗口 | 确信已完成 | 自动进入 `ready`，显示当前会话、页面和打开入口 |
| 7 | 失败、刷新或稍后继续 | 不担心丢失登录环境 | 从事实恢复，取消与失败均不删除 Profile |

时间尺度：5 秒内看懂目标和当前状态；5 分钟内可以完成首次绑定或得到明确恢复动作；长期使用时稳定复用同一业务键和独立会话。

## 视觉与设计系统约束

- 复用现有数据连接抽屉、连接列表、表单、按钮、状态文本和错误行内反馈，不创建第二套组件体系。
- 延续 `design.md` 的暖白工作台、低装饰边框、8px 圆角、4/8/12/16/24 间距和单一强调色；不得引入渐变、装饰图标墙或通用 SaaS 卡片阵列。
- 三步进度只有一个职责：表达跨窗口闭环；错误是当前步骤的子状态，不改变步骤名称。
- 状态区允许一个有边界的功能面板，因为它本身就是交互；其余内容用布局和分隔线组织，不层层套卡片。
- 文案只表达方向、状态和动作；删除重复出现的直播间/账号字段以及内部错误码。

## 已确认交互语义

- “取消本次设置”只终止本次配对和认领，不删除独立浏览器会话，也不清除登录状态。
- “解除绑定”只停止该数据连接的采集；独立浏览器会话继续保留。
- 删除独立浏览器会话属于单独、明确的危险操作，不在本向导中隐式触发。
- 确认提示必须直接说明上述影响范围，不使用含糊的“全部清除”文案。
## Approved Mockups

| Screen/Section | Mockup Path | Direction | Notes |
| --- | --- | --- | --- |
| 数据连接闭环绑定向导 | `docs/designs/browser-session-binding-wizard-reviewed.html` | 现有双栏抽屉内的渐进式三步向导 | 已覆盖七种状态、双窗口交接、语义色、窄屏单栏和无障碍属性；生产环境不显示顶部状态预览按钮 |
## 公共接口与兼容性

优先复用现有 Native Messaging action 和后端 connection API。仅在现有响应不足时扩展：

- `beginPairing`：返回 `containerId / pairingUrl / createdAt / expiresAt / intentKey`。
- `listContainers` 或单独的只读状态 action：返回 container 的 pairing 和 bindingIntent 摘要，不暴露配对码。
- `verifyPairing`：保持一次性消费；过期返回 `pairing_expired`。
- 插件内部新增 background 消息：开始/重试向导、查询状态、取消 intent。

不新增服务器数据库迁移。旧版配置加载时：

- 没有 `bindingIntents` 时按空对象处理。
- 旧 pairing 没有 `expiresAt` 时，以 `createdAt + 10 分钟` 计算；无有效时间则标记过期。
- 已绑定连接和现有独立 Profile 不受影响。

## 测试覆盖图

```text
[Pure unit]
  状态归一化 7 状态 + 允许动作 + 错误码
  TTL 边界：09:59 有效 / 10:00 过期
  scope key 与幂等复用
        │
        ▼
[Launcher integration]
  create/reuse container → begin → verify → expire → retry
  intent 持久化 → agent 重启 → 状态恢复
        │
        ▼
[Extension integration harness]
  fake tabs.onUpdated + fake Native Host + fake backend
  reserve → pair → claim → bound_pending_page → connect → ready
  claim failure → preserve intent → retry success
        │
        ▼
[Manual QA]
  全新独立 Profile 首次加载扩展
  真正登录平台并连接业务大屏
  关闭/重开抽屉和浏览器后的状态恢复
```

静态正则 contract 测试继续保留，但只用于防止消息名或关键入口意外删除，不能替代行为测试。

## Failure modes

| 生产故障 | 自动化测试 | 错误处理 | 用户可见性 |
| --- | --- | --- | --- |
| 插件在 `document_idle` 前错过配对参数 | background `tabs.onUpdated` 集成测试 | background 提前捕获并去重 | 超时显示 `extension_not_detected` |
| 配对码过期后仍被接受 | fake clock TTL 边界测试 | verify 返回 `pairing_expired` | 显示“重新配对” |
| 双击创建两个 Profile | 并发/重复调用幂等测试 | scope key 复用 container | 只显示一个会话 |
| 本机配对成功但服务端认领失败 | 失败后重试集成测试 | 保存 intent，自动一次+手动重试 | 显示稳定错误码对应文案 |
| background 重复处理同一 tab 导航 | 重复 onUpdated 事件测试 | tab/code 去重锁 | 无重复提示或连接 |
| 面板关闭后轮询不停止 | fake timer 生命周期测试 | visibility/close/terminal 清理 | 无静默资源泄漏 |
| 已绑定但没有业务页面 URL | 状态归一化测试 | `bound_pending_page` 明确分支 | 显示“待连接大屏” |
| 其他会话已占用连接 | conflict 集成测试 | 服务端拒绝覆盖 | 提示打开所属会话或解除冲突 |

无“无测试 + 无错误处理 + 静默失败”的关键路径。

## 实施顺序

Sequential implementation, no parallelization opportunity。launcher 状态、background 编排和 content UI 共享同一生命周期契约，并行修改容易产生协议漂移。

### T1：先建立纯状态契约和行为测试

优先级：P1
预计：human ~4h / CC ~25min

涉及：

- 新增纯 `binding-wizard-state` 模块或等价小模块。
- 为七种状态、错误码、允许动作和事实优先级写 table-driven tests。
- 明确旧配置兼容规则。

验证：

```powershell
node --test test/browser-session-binding-wizard-state.test.js
```

### T2：强化 Native launcher 的配对生命周期

优先级：P1
预计：human ~1d / CC ~45min

涉及：

- 修改 `scripts/browser-session-launcher.js`。
- 必要时修改 `scripts/browser-session-native-host.js` 和 launcher client。
- 增加 pairing TTL、bindingIntent、幂等 begin/retry/cancel、状态查询和启动清理。
- 不删除已有 Profile。

验证：

```powershell
node --test test/browser-session-launcher.test.js test/browser-session-native-host.test.js
```

### T3：把配对检测和认领编排收进 background

优先级：P1
预计：human ~1d / CC ~50min

涉及：

- 修改 `extensions/qianchuan-material-capture/background.js`。
- 使用 `chrome.tabs.onUpdated` 检测配对 URL。
- 增加事件去重、verify 后清理 URL、自动 claim 和失败恢复。
- content script 不再承担关键配对解析。

验证：

```powershell
node --test test/browser-session-binding-flow.test.js test/browser-session-connection-plugin-contract.test.js
```

### T4：将数据连接抽屉改成显式闭环向导

优先级：P1
预计：human ~1d / CC ~45min

涉及：

- 修改 `extensions/qianchuan-material-capture/content-script.js`。
- 复用纯状态契约或等价共享状态映射。
- 实现事件推送 + 面板可见时 2 秒有限轮询，并覆盖 `bound_pending_page → ready`；进入终态、隐藏、后台或超时后停止。
- 实现开始前可编辑、开始后只读摘要的渐进式结构，以及固定三步进度。
- 原窗口和独立窗口共享事实状态；独立窗口插件侧边栏提供持久交接状态和唯一下一步。
- 为所有失败状态提供唯一下一步，不依赖 Toast、内部错误码或中文字符串分支。
- 落实语义状态色、`<768px` 单栏抽屉、sticky 主操作区、焦点管理和 ARIA 合同。

验证：

```powershell
node --test test/browser-session-binding-flow.test.js test/live-dashboard-connection-drawer-contract.test.js
```

### T5：完成闭环集成测试与文档

优先级：P1
预计：human ~1d / CC ~45min

涉及：

- 使用 fake Native Host、fake backend 和 fake tabs 建立确定性集成 harness。
- 覆盖 happy path、30 秒扩展帮助状态、配对过期、claim 失败恢复、冲突、重复点击、`bound_pending_page → ready`、轮询停止、窄屏布局和键盘/ARIA 合同。
- 更新 `docs/plugin-contract.md` 与 `docs/browser-session-agent-deployment.md`。
- 如果 Native 协议响应结构变化，提升 protocol/package 版本并更新分发包。

验证：

```powershell
node --test test/browser-session-binding-wizard-state.test.js test/browser-session-launcher.test.js test/browser-session-native-host.test.js test/browser-session-binding-flow.test.js test/browser-session-connection-plugin-contract.test.js test/live-dashboard-connection-drawer-contract.test.js
npm test
```

## 发布与回滚

1. 先发布兼容旧插件的后端，不需要数据库迁移。
2. 发布 Native Agent 更新包；安装更新不得覆盖 workstation identity、container 配置或 Profile 目录。
3. 发布并重新加载插件，版本号和 Native protocol 要写入诊断信息。
4. 先在一台运营电脑验证一条罗盘连接、一条千川连接，再扩大测试。
5. 回滚插件时，新增 `bindingIntents` 和 `expiresAt` 对旧版均为可忽略字段；已有 Profile 和连接继续存在。

## 验收标准

- 新建独立会话后，原窗口不再一直显示“默认浏览器”。
- 独立窗口首次没有扩展时，10 分钟内显示明确指导；加载扩展并重试后复用同一个 Profile。
- 配对成功后自动认领预留连接，状态进入“已绑定会话 · 待连接大屏”。
- 登录并连接真实大屏后进入“已就绪”，打开会话直接进入保存页面。
- 任意一步关闭抽屉、刷新页面或重启本机代理后，状态可以从事实恢复。
- 网络失败不丢失配对结果，重试不创建重复连接或 Profile。
- 原窗口和独立窗口显示同一目标与事实状态，任一窗口的成功、等待或错误不会只通过 Toast 表达。
- 开始绑定后身份表单收起为只读摘要；固定三步名称不随子状态变化。
- 窄屏抽屉主操作始终可见，键盘焦点、动态状态播报和 44px 触控目标符合本计划合同。
- “取消本次设置”和“解除绑定”均不删除 Profile 或清除登录状态。
- 所有行为测试和完整 `npm test` 通过。

## Implementation Tasks

Synthesized from engineering and design review findings. Each task derives from a specific finding above. Run with Claude Code or Codex; checkbox as you ship.

- [ ] **T1 (P1, human: ~4h / CC: ~25min)** — State contract — 建立七状态纯归一化器、稳定错误映射与表驱动测试。
  - Surfaced by: Code Quality + Interaction State Review — 分散布尔值、中文错误和缺失中间态无法可靠恢复。
  - Files: extension shared state module, binding wizard unit tests.
  - Verify: `node --test test/browser-session-binding-wizard-state.test.js`
- [ ] **T2 (P1, human: ~1d / CC: ~45min)** — Native lifecycle — 增加 TTL、bindingIntent、共享事实状态和幂等重试。
  - Surfaced by: Architecture Review — 配对、认领和跨 Profile 状态之间没有持久闭环。
  - Files: launcher, native host/client, launcher tests.
  - Verify: `node --test test/browser-session-launcher.test.js test/browser-session-native-host.test.js`
- [ ] **T3 (P1, human: ~1d / CC: ~50min)** — Background orchestration — 通过 tabs event 完成配对检测、认领、失败恢复和页面状态同步。
  - Surfaced by: Architecture + Journey Review — `document_idle` 检测存在时序漏洞，独立窗口缺少可共享的交接事实。
  - Files: extension background, integration harness.
  - Verify: `node --test test/browser-session-binding-flow.test.js test/browser-session-connection-plugin-contract.test.js`
- [ ] **T4 (P1, human: ~1d / CC: ~55min)** — Dual-window wizard UX — 实现渐进式固定三步向导、双窗口状态、有限轮询与恢复动作。
  - Surfaced by: Information Architecture、State、Journey、Design System Review — 开始后表单重复、`bound_pending_page` 不会自动闭环、跨窗口没有持久反馈。
  - Files: `extensions/qianchuan-material-capture/content-script.js`, drawer contract tests.
  - Verify: `node --test test/browser-session-binding-flow.test.js test/live-dashboard-connection-drawer-contract.test.js`
- [ ] **T5 (P1, human: ~1d / CC: ~50min)** — Full-flow and accessibility verification — 覆盖错误恢复、窄屏、键盘/ARIA、取消语义、文档与分发兼容。
  - Surfaced by: Responsive & Accessibility Review — 固定 440px 抽屉、焦点恢复和状态播报尚无实现合同。
  - Files: integration tests, plugin/native deployment docs, package metadata if required.
  - Verify: focused suite, accessibility contract checks and `npm test`.

## 评审完成摘要

| 项目 | 结果 |
| --- | --- |
| System Audit | 已读取 `design.md`；范围限定为现有数据连接抽屉与插件侧边栏 |
| Step 0 | 初始 7/10；重点为信息层级、状态恢复、跨窗口闭环和无障碍 |
| Pass 1 · Information Architecture | 6/10 → 10/10 |
| Pass 2 · Interaction States | 6/10 → 10/10 |
| Pass 3 · User Journey | 5/10 → 10/10 |
| Pass 4 · AI Slop Risk | 9/10 → 9/10；无阻塞问题 |
| Pass 5 · Design System | 7/10 → 10/10 |
| Pass 6 · Responsive & Accessibility | 6/10 → 10/10 |
| Pass 7 · Decisions | 1 项操作语义已解决，0 项延后 |
| NOT in scope | 已写明 6 项 |
| What already exists | 已写明并明确复用现有组件 |
| TODOS.md updates | 0 项；没有遗留设计债需要脱离本计划另建 TODO |
| Approved Mockups | 1 个已审查 HTML 交互线框 |
| Decisions made | 7 项已写入计划 |
| Decisions deferred | 0 |
| Overall design score | 7/10 → 10/10 |

独立设计审查初评为 6.4/10，指出 `bound_pending_page` 无法自动进入 `ready` 和独立窗口缺少交接反馈两项 P0；两项均已在计划中关闭。Codex CLI 的外部审查仍因本机认证不可用，不将主审查冒充为 Codex 意见。

本计划已达到 design-complete。实现后运行 `/design-review` 做视觉和真实交互 QA。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | NOT RUN | 本轮范围沿用已确认的工程计划 |
| Codex Review | `/codex review` | Independent 2nd opinion | 0 | UNAVAILABLE | Codex CLI 认证失败，未取得可采纳输出 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 3 | CLEARED | 最新记录 clean；12 项架构、质量、测试和性能决策已闭合 |
| Design Review | `/plan-design-review` | UI/UX gaps | 2 | CLEARED | 最新评分 7/10 → 10/10；7 项设计决策已写入计划；独立子审查的 2 项 P0 已关闭 |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | NOT RUN | 当前计划没有独立 DX 阻塞项 |

**VERDICT:** ENG + DESIGN CLEARED — ready to implement.

NO UNRESOLVED DECISIONS
