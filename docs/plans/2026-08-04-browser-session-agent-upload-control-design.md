# 浏览器插件自动上传控制面设计

更新日期：2026-08-04
状态：已实施，待真实登录页面视觉验收
范围：`browser-session-agent` 的直播大屏自动上传控制与全插件状态可见性

## 1. 目标与边界

插件需要让运营无需猜测以下四件事：

1. 当前实际直播段还剩多久会自动上传。
2. 本次会写入哪一张实际直播数据单。
3. 最近一次上传是否成功、何时成功、写入了哪一张数据单。
4. 上传失败时，插件是否仍会重试，以及何时必须人工处理。

本轮只覆盖抖音罗盘和巨量千川大屏的结构化数据上传。素材、同行采集、评论采集、浏览器会话绑定和工作台数据单编辑流程不改变。

## 2. 已确认设计决定

| ID | 决定 |
| --- | --- |
| D2 | 在右侧数据连接抽屉中，`当前排班`之后新增独立的`自动上传`工作区；手动写入移至其后，作为兜底操作。 |
| D3 | 自动上传固定显示两层：`当前自动任务`和`最近一次结果`，不能用一段拼接文本混在一起。 |
| D4 | 延迟按`直播间 + 账号 + 平台`独立保存；默认 1 分钟、范围 0–15 分钟、步进 1 分钟。修改后立即重算当前待传段和之后的段。 |
| D5 | 自动上传采用一个事实型操作面，不采用 KPI 卡片拼贴、趋势图或装饰性图标。 |
| D6 | 右侧抽屉是唯一可编辑入口；浏览器扩展弹窗只显示摘要和`打开上传面板`入口，不能复制一套可编辑设置。 |
| D7 | 窄屏保持完整操作能力：抽屉全屏、自动上传区单列、底部操作固定；颜色之外必须有状态文字。 |
| D8 | 自动上传失败后，在目标时刻起的 5 分钟宽限期内每分钟自动重试；到期后转为`需人工处理`，提供明确重试入口。 |

## 3. 用户、主动作与信息架构

主要用户：直播运营。
主动作：在直播结束前后确认自动上传将按正确的延迟写入正确的实际数据单；异常时快速修正延迟或人工重试。

右侧抽屉的直播大屏工作面固定为：

```text
连接身份与直播会话
├─ 当前排班
│  ├─ 当前 / 下一场排班
│  └─ 主播、直播间、账号
├─ 自动上传                         ← 新的主工作区
│  ├─ 当前自动任务：状态 + 准确时刻 + 倒计时
│  ├─ 目标：实际第 N 段、时段、数据单 #ID
│  ├─ 延迟：[-] 3 分钟 [+]，恢复默认
│  └─ 最近一次结果：成功 / 重试中 / 失败 / 已保护
├─ 手动写入                         ← 兜底，而非主流程
│  ├─ 当前或上一业务日的数据单选择
│  └─ 提交 / 再次覆盖 / 立即重试
└─ 核心指标
```

只有三项抢首屏注意力：`下一次何时上传`、`目标实际数据单`、`最近一次结果`。延迟调整和手动提交均服务这三项事实。

## 4. 自动上传工作区

### 4.1 当前自动任务

工作区标题为`自动上传`。右侧为语义状态标签，不仅依赖颜色：

| 状态 | 主行 | 标签 | 次行与动作 |
| --- | --- | --- | --- |
| 等待结束 | `等待实际直播结束` | 等待中 | 显示目标数据单和计划结束时刻；不伪造倒计时。 |
| 已排队 | `14:06 上传 · 还剩 4 分钟` | 已排队 | 显示目标实际第 N 段和本次延迟。 |
| 即将上传 | `即将上传` | 准备中 | 新延迟的目标时刻已过，下一轮检查会刷新快照并提交。 |
| 刷新快照 | `正在读取最终数据` | 准备快照 | 显示当前尝试次数，不允许改写正在处理的段。 |
| 上传中 | `正在写入数据单` | 上传中 | 显示目标数据单；延迟步进器禁用。 |
| 无待处理段且最近成功 | `本段已自动上传` | 已成功 | `current = null`，主行从 `latestResult` 派生；结果区保留同一条成功记录。 |
| 无待处理段且最近已保护 | `数据单已确认，未覆盖` | 已保护 | `current = null`，明确说明人工复核结果被保留。 |
| 失败重试 | `第 2 次自动重试 · 剩 3 分钟` | 重试中 | 显示失败节点的短说明，不显示内部错误堆栈。 |
| 需人工处理 | `自动重试已结束` | 需处理 | 显示最后错误、目标数据单和`立即重试`。 |
| 无法自动上传 | `缺少排班 / 数据单 / 连接` | 未就绪 | 说明缺什么，并给出`刷新`、`连接当前页`或`选择数据单`。 |

倒计时基于后台返回的 `nextAttemptAt`，前端只做展示。抽屉打开时每 30 秒刷新状态，倒计时在本地每秒绘制，但只在整分钟变化或状态切换时使用 `aria-live="polite"` 通知读屏，避免连续播报。

### 4.2 目标数据单

目标行固定显示真实数据单，而不是只显示原计划排班：

```text
目标数据单  实际第 2 段 · 今天 14:30–15:20 · 龚健浩 · #705
```

目标取当前待上传的实际数据单。一个计划排班被拆成多段续播时，每一段按自己的 `sheetId`、`segmentNo`、实际开始和结束时间独立排队、提交和显示，不能退回到原计划的第 1 段。

### 4.3 延迟控制

延迟控件放在目标行之后：

```text
自动上传延迟     [ − ]   3 分钟   [ + ]     恢复默认（1 分钟）
生效时间         本段将在 14:06 上传
```

- 保存范围：`0–15` 分钟，1 分钟步进，初始值为 1 分钟。
- 保存键：平台、直播间、账号组成的稳定连接范围；不使用短生命周期的 tab ID。
- 修改只影响未开始上传的当前待传段和后续段；`submitting`、`submitted`、`protected` 的段不回滚、不重复写入。
- 当修改后的上传时刻已过去且目标段未处理，主行立刻改为`即将上传`；后台在下一轮检查刷新最终快照并发起一次安全提交。保存响应本身必须返回重算后的同一实际数据单状态。
- 控件有可见 label、减号和加号的 `aria-label`，最小触控面积为 44 x 44px。上传中禁用，并说明`正在上传，暂不能调整本段延迟`。

## 5. 双层结果与重试规则

### 5.1 最近一次结果

当前自动任务不覆盖最近结果。结果区固定保留最近一条：

```text
最近一次
14:01 已成功写入 实际第 1 段 · 13:30–14:20 · #684
```

失败时：

```text
最近一次
14:05 未上传 · 未获得新快照
系统仍会在 14:06、14:07 重试；剩 2 分钟
```

宽限期结束后：

```text
最近一次
自动重试已结束 · 当前直播大屏没有可提交的核心指标
[立即重试] [选择数据单手动提交]
```

`failureNode` 仅映射为用户可理解的错误短语，例如“尚未获得新快照”“页面脚本未就绪”“数据连接失效”“数据单不可写入”。原始节点名保留在本机诊断记录，不直接作为主文案。

### 5.2 重试边界

自动尝试窗口为：`实际数据单结束时间 + 设置的延迟` 至其后 5 分钟。

- 每分钟最多尝试一次。
- 成功、已保护和上传中不会再创建重复自动任务。
- 失败仍在窗口内时，显示尝试次数、下一次时刻和剩余窗口。
- 窗口结束后状态变为`需人工处理`，停止后台重试，保留目标数据单和错误。
- 人工提交继续要求明确选择当前或上一业务日的同直播间、同账号数据单；手动操作不按时间自动猜测目标。
- 浏览器休眠或扩展重载后，启动时必须恢复既有的 1 分钟 finalize alarm 并重新规划；若当前时刻已超过 `windowEndsAt`，不得补传过期快照，直接转为`需人工处理`并保留“立即重试”入口。

## 6. 弹窗与抽屉分工

扩展弹窗的`当前页采集`卡片新增一行摘要，不增加第二套表单：

```text
自动上传   14:06 · 还剩 4 分钟
目标       实际第 2 段 · #705
[打开上传面板]
```

- 正常时显示中性或成功状态；失败 / 需人工处理显示文字和红色注意标记。
- 点击`打开上传面板`向当前直播大屏页发送消息，打开右侧抽屉并聚焦自动上传区。
- 当前页不是受支持大屏、未绑定连接或无目标数据单时，摘要显示原因和可用下一步，不显示无意义的倒计时。
- 延迟、目标选择、重试和结果详情只能在右侧抽屉编辑，防止弹窗和抽屉状态不一致。

## 7. 状态矩阵

| 工作面 | Loading | Empty / 未就绪 | Error | Success | Partial |
| --- | --- | --- | --- | --- | --- |
| 自动上传区 | 显示`正在读取上传状态`，保留旧结果 | 显示缺失的排班、连接或实际数据单及下一步 | 保留目标和延迟，行内显示可理解错误及重试 | 结果区原位更新为成功和目标数据单 | 有快照但指标不足时显示`数据不完整，尚未写入`，不伪造成功 |
| 延迟控制 | 读取保存值时禁用步进器并显示当前值占位 | 首次使用显示默认 1 分钟 | 保存失败回退到最后确认值并显示`未保存` | 立即显示新的准确上传时刻 | 当前段已上传时保留设置，但说明只影响后续段 |
| 最近结果 | 显示`读取最近一次结果` | `尚无自动上传记录`，保留当前任务 | 显示失败短语、剩余自动重试窗口或人工入口 | 显示时间、段次、时段和数据单 | 在线上传成功但诊断日志失败时显示`数据已写入，诊断记录未同步` |
| 弹窗摘要 | 显示紧凑骨架 | 显示`当前页没有可自动上传的数据连接` | 显示`状态暂不可用`和刷新按钮 | 显示时刻、剩余时间、目标段 | 没有当前任务但有最近失败时显示注意标记与打开面板按钮 |

## 8. 用户旅程

| 步骤 | 用户动作 | 预期感受 | 界面支持 |
| --- | --- | --- | --- |
| 5 秒 | 打开抽屉或插件弹窗 | 立刻知道插件是否已准备 | 状态标签、准确上传时刻、倒计时、目标段。 |
| 1 分钟 | 发现网络慢，需要延迟 | 可控，不担心写错 | 步进器立即重算时刻，显示对当前待传段生效。 |
| 下播后 | 等待最终提交 | 知道插件正在做事 | 准备快照 / 上传中状态和目标数据单持续可见。 |
| 异常 | 自动上传失败 | 不必猜是否放弃 | 重试次数、下次时间、剩余窗口和最终人工入口。 |
| 长期使用 | 多直播间、多账号切换 | 设置不串台 | 延迟按平台、直播间、账号保存；弹窗摘要与抽屉同源。 |

## 9. 响应式与可访问性

- 桌面抽屉中状态和目标保持单列事实区，文本数字使用等宽数字并允许目标标签换行。
- `<768px` 时抽屉全屏，自动上传区单列；延迟步进器和`立即重试`放入底部可触达操作区。
- 关键状态同时使用文字、语义标签和颜色；成功、警告、失败不只靠绿黄红区分。
- 延迟调整、刷新、立即重试、手动提交均可键盘到达；焦点顺序为状态摘要 → 延迟 → 最近结果 → 次操作。
- 更新状态使用 `aria-busy` 与 `aria-live="polite"`；只读段次和数据单信息有明确文本标签。
- 抽屉打开后焦点进入抽屉，关闭后返回触发按钮；Escape 可关闭。

## 10. 实施边界与接口契约

### 10.1 单一实际数据单任务规划器

自动上传的状态查询与定时执行必须复用 `live-dashboard-submission.js` 中同一个纯函数 `planAutoUpload`。输入是：当前执行器、同范围的实际数据单、已保存提交记录、自动尝试记录、当前时间和延迟策略；输出是下方的 `autoUpload` 模型。

```text
实际数据单 + 已提交记录 + 自动尝试记录 + 延迟策略 + now
                              │
                              ▼
                    planAutoUpload（纯函数）
                       │                 │
                       ▼                 ▼
       LIVE_DASHBOARD_SUBMISSION_GET   1 分钟 finalize alarm
          只读状态给抽屉/弹窗             刷新快照并提交同一目标
```

不得再以“最接近的计划排班”推断自动状态。续播段共享 `scheduleEntryId` 时，`sheetId` 才是自动任务、尝试记录和去重的唯一实际目标。自动提交专用 `autoSubmissionKey` 固定由 `executorInstanceId + targetSheetId` 构成，不能掺入会随指标刷新变化的 `contentFingerprint`；手动“再次覆盖”继续使用带时间戳的独立 key。

当同一连接有多条 `attention` 或待上传实际段时，规划器固定排序：`attention` 优先，随后按 `nextAttemptAt` 升序，最后以 `targetSheetId` 作为稳定并列规则。`current` 和 `LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW` 只处理排序后的第一条；完成或失败后重新规划，前端显示下一条，而不是由客户端指定 `sheetId`。

定时 alarm 和 `LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW` 都只能进入同一执行器队列。任务真正开始前必须重新读取 V2 record、重新运行规划器；仅当该 `targetSheetId` 仍为可执行目标时，原子写入 `phase: "submitting"` 的短租约后再抓取快照并提交。第二个同时到达的任务看见 `submitting` 便返回 no-op；若目标已终态或排序已变化，同样只返回刷新后的状态，不重复上传。

### 10.2 后台状态模型

`LIVE_DASHBOARD_SUBMISSION_GET` 扩展为结构化、版本化的 `autoUpload` 模型，而不是把诊断信息拼成显示文案：

```js
{
  schemaVersion: 1,
  autoUpload: {
    policy: {
      delayMinutes: 3,
      source: "saved" // saved | default
    },
    readiness: {
      status: "ready", // ready | unready
      reasonCode: null // unbound | no_data_sheet | page_unavailable | snapshot_unavailable
    },
    current: {
      phase: "scheduled", // waiting_end | scheduled | due_now | preparing_snapshot | submitting | retrying | attention
      nextAttemptAt: "2026-08-04T07:23:00.000Z",
      windowEndsAt: "2026-08-04T07:28:00.000Z",
      retryAttempt: 1,
      target: {
        sheetId: 705,
        segmentNo: 2,
        businessDate: "2026-08-04",
        startAt: "2026-08-04T06:30:00.000Z",
        endAt: "2026-08-04T07:20:00.000Z",
        hostName: "龚健浩"
      }
    },
    queue: { pendingCount: 1, attentionCount: 0 },
    latestResult: {
      phase: "submitted", // none | submitted | protected | failed
      completedAt: "2026-08-04T06:01:10.000Z",
      target: { sheetId: 684, segmentNo: 1 },
      error: null
    }
  }
}
```

`current` 只表示仍待处理的实际段，不能出现 `submitted` 或 `protected` 终态；没有待处理段时为 `null`。界面仍可用 `latestResult` 展示“本段已自动上传”，但不得把历史结果伪装为下一个任务。自动尝试记录新增 `sheetId`、`segmentNo` 与实际时段，避免续播段因共享 `scheduleEntryId` 串结果。`target.endAt` 必须不早于 `target.startAt`。

状态转移如下，所有终态都进入 `latestResult`：

```text
unready ──连接/数据单恢复──► waiting_end ──结束+延迟──► due_now
                                                     │
scheduled ◄──还未到时───────────────────────────────┤
                                                     ▼
                                            preparing_snapshot
                                                     │
                                  ┌──────────────────┴──────────────────┐
                                  ▼                                     ▼
                             submitting                           retrying
                                  │                            │       │
                    ┌─────────────┴─────────────┐              │       └──窗口结束──► attention
                    ▼                           ▼              │                         │
       latestResult=submitted      latestResult=protected       └──下一分钟──────────────┘
```

### 10.3 Chrome storage 策略

新增独立 key：`LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY = "liveDashboardAutoUploadPoliciesV1"`。其值固定为：

```js
{
  schemaVersion: 1,
  policies: {
    '["compass_live_dashboard","水泵直播间","小小号"]': {
      delayMinutes: 3,
      updatedAt: "2026-08-04T07:00:00.000Z"
    }
  }
}
```

- scope key 由后台按 `JSON.stringify([profileId, normalizedRoomName, normalizedAccountName])` 生成，前端不能提交直播间、账号或 scope key。
- 首次读取、旧版本没有该 key、或值损坏时，返回默认 1 分钟和 `source: "default"`，但不在读取时写回。只有显式保存才写入规范化的 V1 值。
- 保存端只接受整数 `0–15`；无效值返回稳定错误码 `auto_upload_invalid_delay`，保留最后一次已确认的策略。
- 策略与 `liveDashboardSubmissions`、`liveDashboardSubmissionAttempts` 分 key 保存，不改变排班、实际数据单、飞书或其他电脑的设置。

### 10.3.1 自动提交记录 V2 与旧记录过渡

新增独立的 `LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY`。只有启用本能力之后写入的自动记录参与自动去重、`current`、`latestResult` 与重试判断；旧的 `liveDashboardSubmissions`、`liveDashboardSubmissionAttempts` 只作为只读历史展示，绝不阻止新的实际续播段。

每条 V2 记录至少包含：`executorInstanceId`、`profileId`、规范化的 `roomName` / `accountName`、`targetSheetId`、`segmentNo`、`autoSubmissionKey`、`phase`、`attemptedAt`、`submittedAt`、`errorCode`。其中 `autoSubmissionKey = executorInstanceId + targetSheetId`；同一计划排班的第 1、2 段是两个不同 key，指标刷新不会改变 key。

- 读取旧记录时仅标记为 `legacy: true`；不做隐式迁移、不清空、不改写，避免旧 `scheduleEntryId + liveStartTime` key 的碰撞影响新数据。
- 新自动记录按独立 V2 store 紧凑保留，淘汰只作用于本 V2 store；手动覆盖提交仍留在既有的带时间戳记录路径。
- `latestResult`、`current` 与重试仅查询当前执行器派生的稳定范围（`profileId + normalizedRoomName + normalizedAccountName`）；现有全局 `LIVE_DASHBOARD_FINALIZE_LAST_RUN_KEY` 仅保留为后台诊断，不得回传到任何连接的自动上传 UI。
- 测试必须覆盖“旧记录存在 + 新续播数据单”的场景：旧历史可显示，但新 `targetSheetId` 仍可自动进入队列并提交。
- 测试必须覆盖两个不同直播间或账号并行执行：连接 A 的成功/失败结果不得出现在连接 B 的 `latestResult`、`current` 或队列计数中。

### 10.4 消息契约

所有后台响应保持 `{ ok, data }` 信封；`data.schemaVersion = 1` 是自动上传结构升级边界。

| 消息 | 调用方 → 接收方 | 请求 | 成功响应 / 约束 |
| --- | --- | --- | --- |
| `LIVE_DASHBOARD_SUBMISSION_GET` | 抽屉 / content script → background | `{ executorInstanceId }` | 返回 10.2 的完整状态。抽屉必须传 `selectedExecutor.id`，不能混用当前页执行器。 |
| `LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE` | 抽屉 → background | `{ executorInstanceId, delayMinutes }` | 后台反查执行器和稳定范围，保存后立即重算并返回完整状态；`submitting` 段不可改。 |
| `LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW` | 抽屉 → background | `{ executorInstanceId }` | 后台由规划器选择当前 `attention` 实际段，进入现有执行队列；客户端不得指定 `sheetId`，不走手动覆盖语义。 |
| `LIVE_DASHBOARD_DRAWER_OPEN` | 弹窗 → 当前标签 content script | `{ focus: "auto-upload" }` | 直接经 `chrome.tabs.sendMessage` 打开抽屉并聚焦自动上传区；不是 background runtime 消息。 |
| `LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET` | 弹窗 → 当前标签 content script | `{}` | content script 只能按当前页已绑定连接解析执行器，再调用 `LIVE_DASHBOARD_SUBMISSION_GET`；弹窗不传也不缓存 `executorInstanceId`。 |

可预期错误码为：`auto_upload_unbound`、`auto_upload_invalid_delay`、`auto_upload_target_unavailable`、`auto_upload_busy`、`auto_upload_retry_window_expired`。前端将其映射为用户可行动文案，不显示内部异常堆栈。

## 11. 复用与文件范围

### What already exists

- `extensions/qianchuan-material-capture/content-script.js` 已有右侧抽屉、手动数据单选择和状态刷新入口。
- `extensions/qianchuan-material-capture/background.js` 已记录自动尝试、目标数据单、成功 / 失败、失败节点及每分钟 alarm。
- `extensions/qianchuan-material-capture/live-dashboard-submission.js` 已按实际数据单而不是原计划排班判断到期段。
- `extensions/qianchuan-material-capture/popup.html` 与 `popup.js` 已承载当前页摘要，可增加只读状态行和打开抽屉动作。
- `DESIGN.md` 已定义暖白运营账本、状态语义、窄屏抽屉和可访问性规则。

### 预计触及文件

- `extensions/qianchuan-material-capture/live-dashboard-submission.js`
- `extensions/qianchuan-material-capture/background.js`
- `extensions/qianchuan-material-capture/content-script.js`
- `extensions/qianchuan-material-capture/popup.html`
- `extensions/qianchuan-material-capture/popup.js`
- `test/live-dashboard-submission.test.js`
- `test/live-dashboard-plugin-contract.test.js`
- `test/live-dashboard-connection-drawer-contract.test.js`
- `test/plugin-popup-navigation-contract.test.js`

### NOT in scope

- 不修改排班计划层、实际数据单的时间字段或自动拆分续播规则。
- 不改变数据单导出、飞书发送、中控交接和主播排班逻辑。
- 不新增服务端长期的延迟偏好表，也不把插件本机设置同步给其他电脑。
- 不新增按每段创建 Chrome alarm 的调度系统，继续复用已有的 1 分钟 finalize alarm。
- 不重做素材、同行、评论采集的工作流；只在弹窗提供统一的状态摘要入口。
- 不改变手动提交的安全限制：必须显式选择当前或上一业务日、同直播间同账号的数据单。

## 12. 验证与验收

### 自动化验证与测试拆分

| 测试文件 | 层级 | 重点断言 |
| --- | --- | --- |
| `test/live-dashboard-submission.test.js` | 纯领域单测 | `planAutoUpload` 在默认、损坏、0、1、15 分钟下的时刻；跨日 `endMinute`；续播按 `sheetId`/`segmentNo`；5 分钟窗口的每分钟重试；`submitted`/`protected` 不再排队；保存新延迟后变为 `due_now`；同一 `sheetId` 的不同 fingerprint 幂等、不同 `sheetId` 分别提交；多条 `attention` 按 `nextAttemptAt` / `sheetId` 稳定排序；旧记录不阻止新段；窗口外不补传。 |
| `test/live-dashboard-plugin-contract.test.js` | background 契约 | V1 storage key、后台 scope 派生、V2 `sheetId` 尝试记录和连接隔离、三个 background 消息、自动重试进入现有队列且不调用手动覆盖；alarm 与“立即重试”并发时同一 `targetSheetId` 只进入一次上传；扩展重载后恢复 alarm。 |
| `test/live-dashboard-connection-drawer-contract.test.js` | 抽屉 DOM 契约 | 状态查询使用 `selectedExecutor`；状态标签、目标段、延迟控件、`aria-*`、上传中禁用和人工重试入口。 |
| `test/plugin-popup-navigation-contract.test.js` | 弹窗契约 | 只读摘要；没有可编辑延迟控件；`chrome.tabs.sendMessage` 向当前页请求 `LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET` 并发送 `LIVE_DASHBOARD_DRAWER_OPEN`；非受支持页显示可执行提示。 |

```text
CODE PATHS                                               USER FLOWS
[+] live-dashboard-submission.js                         [+] 自动上传状态
  ├── [★★★] 规范化延迟 / storage 默认与损坏值              ├── [→E2E] 打开抽屉，看到准确目标与倒计时
  ├── [★★★] 续播、跨日、0–15 分钟计算                    ├── [→E2E] 调整延迟，状态即时换算
  ├── [★★★] 5 分钟重试 / 成功保护终止                    ├── [→E2E] 两段续播分别自动上传
  └── [★★★] current 与 latestResult 分层                 └── [→E2E] 失败后人工重试
[+] background.js                                        [+] 弹窗摘要
  ├── [★★★] executor → stable scope                       ├── [★★★] 打开自动上传区
  ├── [★★★] 保存策略后重算                                └── [★★★] 当前页不支持时显示原因
  └── [★★★] 自动重试只取规划器目标
[+] content-script.js / popup.js
  ├── [★★★] selectedExecutor 一致性
  └── [★★★] 可访问性、禁用与 tab message

COVERAGE TARGET: 纯规则与消息/DOM契约 100%；4 条关键用户流浏览器验收。
```

**CRITICAL 回归测试：** 续播的两个实际段共享 `scheduleEntryId` 时，状态和提交必须各自指向其 `sheetId`。同一个 `sheetId` 即使最终快照的 `contentFingerprint` 改变，也只能自动上传一次。这直接防止已出现的“数据单已更新，仍无法新增续播”类错段与重复写入回归。

### 失败模式矩阵

| 代码路径 | 生产失败方式 | 自动化覆盖 | 用户可见恢复 |
| --- | --- | --- | --- |
| 策略读取 | storage 缺失、旧值或损坏 | 领域单测 | 默认 1 分钟，不静默写回。 |
| 时段规划与幂等 | 跨日或续播选错原排班；快照变更导致重复写入 | 领域单测 | 显示实际 `sheetId` 与段次；同段只上传一次。 |
| 状态查询 | 当前页连接与所选连接不同 | 抽屉契约测试 | 显示所选连接的状态，未连接时提示。 |
| 自动上传 | 快照未刷新、网络失败 | 领域窗口测试与浏览器验收 | 明示下次重试、剩余时间或人工入口。 |
| 重载 / 休眠 | alarm 延后到 5 分钟窗口外 | 领域单测与 background 契约测试 | 恢复 alarm 并标为需人工处理，不自动补传过期数据。 |
| 并发执行 | alarm 与人工重试同时命中同一段 | background 契约测试 | `submitting` 租约使后一个任务 no-op，状态刷新而不重复写入。 |
| 延迟保存 | 非法值或上传中的段被修改 | 契约测试 | 保留旧值，说明不能保存的原因。 |
| 弹窗摘要 / 打开抽屉 | 内容脚本不存在、当前页不支持或页面未绑定连接 | 弹窗契约与浏览器验收 | 显示可执行的刷新/打开大屏提示，不回退到其他标签页或缓存连接。 |

以上失败均有测试、错误处理和用户可见恢复，本计划没有静默失败的 critical gap。

### 浏览器验收

- 桌面：查看等待、倒计时、成功、失败重试和需人工处理状态，目标均指向正确实际数据单。
- 窄屏：抽屉全屏，延迟控件和重试按钮均可触达，长主播名和跨日时段不重叠。
- 键盘 / 读屏：Tab 顺序正确，步进器有名称，状态变化不重复播报倒计时。
- 真实续播：一个计划排班拆为至少两段，插件分别显示并上传每一段实际数据单。
- 连接切换：抽屉切换直播间或账号后，自动上传状态、延迟和目标数据单全部属于所选连接。
- 重新加载扩展：已保存的延迟仍在；损坏的策略数据安全显示默认值，直到用户再次保存；窗口外的旧任务不补传，转为需人工处理。

## 13. Implementation Tasks

- [x] **T1 (P1, human: ~1.5h / CC: ~15min)** — 自动上传领域规划器 — 在 `live-dashboard-submission.js` 实现纯 `planAutoUpload`、canonical scope key、延迟校验、以 `sheetId` 为准的续播状态和自动提交幂等 key。
  - Surfaced by: Eng D1、D2、D5。
  - Files: `live-dashboard-submission.js`, `test/live-dashboard-submission.test.js`。
  - Verify: 跨日、续播、0–15 分钟、5 分钟重试、终态去重以及同段不同 fingerprint 幂等领域单测。
- [x] **T2 (P1, human: ~2h / CC: ~20min)** — 后台策略、V2 自动记录与消息实现 — 保存 V1 本机策略，复用规划器完成状态、延迟保存和自动重试；V2 自动记录按执行器 + 实际数据单去重，所有范围由执行器后台派生。
  - Surfaced by: Eng D2、D3、D7、D8、D9、D10。
  - Files: `background.js`, `test/live-dashboard-plugin-contract.test.js`。
  - Verify: 消息响应带 `schemaVersion`，无效延迟不写入，重试不走手动覆盖；旧记录不参与新段去重，跨连接结果不串台，并发请求同段仅提交一次。
- [x] **T3 (P1, human: ~2h / CC: ~20min)** — 右侧抽屉自动上传工作区 — 在当前排班后实现倒计时、目标段、延迟步进器、双层结果和自动重试。
  - Surfaced by: Pass 1 / D2、Pass 4 / D5。
  - Files: `content-script.js`, `test/live-dashboard-connection-drawer-contract.test.js`。
  - Verify: 抽屉使用 `selectedExecutor`，并通过键盘、窄屏与重试状态验收。
- [x] **T4 (P2, human: ~1h / CC: ~10min)** — 弹窗上传摘要 — 增加只读状态摘要与直达自动上传区的 tab message，不复制可编辑设置。
  - Surfaced by: Pass 5 / D6、Eng D11。
  - Files: `popup.html`, `popup.js`, `content-script.js`, `test/plugin-popup-navigation-contract.test.js`。
  - Verify: 弹窗不出现延迟编辑，能打开当前标签页的自动上传区。
- [ ] **T5 (P1, human: ~1h / CC: ~10min)** — 无障碍、回归与移动细节 — 落实单列布局、44px 控件、焦点管理、克制的 live region 和四条关键浏览器回归流。
  - Surfaced by: Pass 6 / D7。
  - Files: `content-script.js`, `popup.html` 与四个指定测试文件。
  - Verify: 键盘走查、320px 截图、两段续播、切换账号与扩展重载验收。

## 14. 设计评审完成摘要

| 项目 | 结果 |
| --- | --- |
| 系统审计 | `DESIGN.md` 存在；已有抽屉、弹窗、自动尝试记录与实际数据单模型可复用。 |
| 初始设计完整度 | 5/10 |
| Pass 1 信息架构 | 6/10 → 10/10 |
| Pass 2 状态覆盖 | 4/10 → 10/10 |
| Pass 3 用户旅程 | 5/10 → 10/10 |
| Pass 4 视觉意图 | 6/10 → 10/10 |
| Pass 5 设计系统 | 7/10 → 10/10 |
| Pass 6 响应式与无障碍 | 5/10 → 10/10 |
| Pass 7 待决规则 | 1 项，已确认 |
| 已确认决策 | 7 项（D2–D8） |
| 未解决决策 | 0 |
| 视觉样张 | 当前环境未提供 gstack designer，未生成；以 `DESIGN.md` 与本计划的 ASCII 结构为实施依据。 |

计划已具备设计实施条件。代码完成后应执行视觉验收，而不是只验证状态文本。

## 15. 工程评审完成摘要

| 项目 | 结论 |
| --- | --- |
| Scope Challenge | 接受原范围。复用现有 alarm、`chrome.storage.local`、实际数据单和抽屉；不新增服务端、权限或每段 alarm。 |
| Architecture | `planAutoUpload` 是状态查询与定时执行的唯一决策源；按实际 `sheetId` 而非计划 `scheduleEntryId` 建模，自动幂等键为 `executorInstanceId + targetSheetId`。 |
| Chrome storage | 独立 V1 本机策略表与 V2 自动提交记录；后台派生 scope，读损坏值默认回退，写入严格校验；旧记录只读保留。 |
| 消息契约 | 查询升级为 versioned model；新增策略保存和自动重试命令；弹窗仅经当前页 content script 请求摘要并打开抽屉。 |
| Code Quality | 抽屉状态查询必须从 `currentExecutor` 改为 `selectedExecutor`，消除切换连接时状态和数据单不一致。 |
| Concurrency | alarm 与人工重试进同一队列，二次规划并以每 `targetSheetId` 的 `submitting` 租约防止重复写入。 |
| Resilience | 扩展重载恢复 1 分钟 alarm；窗口外不自动补传，显式转人工处理。 |
| Tests | 四层拆分已写入 12 节；续播 `sheetId` 错段、旧记录过渡、连接隔离、并发和过期 alarm 都是 CRITICAL 回归用例。 |
| Performance | 无新增高频调度或逐段 alarm；抽屉 30 秒刷新仅消费既有 1 分钟任务的状态。 |
| TODO | 根目录不存在 `TODOS.md`；没有需要脱离本轮的待办。 |

### 并行化策略

| Step | 模块 | 依赖 |
| --- | --- | --- |
| T1 领域规划器 | `live-dashboard-submission.js`、领域测试 | — |
| T2 后台策略与消息 | `background.js`、后台契约测试 | T1 |
| T3 抽屉工作区 | `content-script.js`、抽屉契约测试 | T2 的状态模型 |
| T4 弹窗摘要 | `popup.*`、`content-script.js`、弹窗契约测试 | T2 的消息契约，和 T3 共享 content script |
| T5 无障碍与回归 | 四个测试文件与浏览器验收 | T1–T4 |

`Lane A: T1 → T2 → T3 → T4 → T5`。T3 与 T4 都会改动 `content-script.js`，为避免同文件冲突，本轮应顺序实施，没有安全的并行工作树拆分。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Codex Review | `/codex review` | Independent 2nd opinion | 1 | CLEAR (Claude fallback) | Codex CLI 未返回有效评审；独立挑战提出 7 项，均经用户确认后折入。 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR (PLAN) | 12 项工程问题已折入；0 unresolved / 0 critical gap。 |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR (FULL) | score: 5/10 → 10/10，7 decisions。 |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

**VERDICT:** DESIGN + ENG CLEARED — ready to implement.
NO UNRESOLVED DECISIONS
