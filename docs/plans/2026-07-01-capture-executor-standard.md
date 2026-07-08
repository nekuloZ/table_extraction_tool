# 采集执行器统一流程规范

更新时间：2026-07-01

## 目标

把当前三个页面的采集方式统一成一套可测试、可排错、可逐步接入正式系统的规范：

- 千川素材页：抓取表格数据，只读第一页，按整体消耗降序。
- 千川大屏：进入页面内大屏模式后截图。
- 直播大屏：不点击按钮，直接截图。

本阶段只验证本地执行器与上传日志稳定性。正式写入业务数据单、素材数据单、千川单前，需要先通过本文的实验验收。

## 目标架构：一个插件，多 profile，多执行器实例

这套能力的核心不是“给每个页面写一个插件”，而是：

- 一个浏览器插件。
- 多个 `profile`：定义某类页面应该怎么抓。
- 多个 `executor instance`：定义某个已登录网页/tab/账号由哪个本地执行器负责。

用户负责打开目标网页并登录好账号；插件只负责按照配置好的流程执行，不负责登录、不负责切账号、不负责猜测业务归属。

```
Plugin
  │
  ├─ Profile：怎么执行
  │   ├─ qianchuan_material      -> 点击 tab + 抓表格
  │   ├─ qianchuan_dashboard     -> 点页面大屏按钮 + 截图
  │   └─ compass_live_dashboard  -> 直接截图
  │
  └─ Executor instance：在哪里执行
      ├─ 浏览器 A / 用户 1 / tab 12 / 水泵小号 / 千川素材页
      ├─ 浏览器 A / 用户 1 / tab 18 / 水泵大号 / 千川大屏
      ├─ 浏览器 B / 用户 2 / tab 8  / 吹风机小号 / 直播大屏
      └─ Chrome Profile C / tab 5 / 其他账号 / 新 profile
```

### profile 与执行器实例的边界

| 概念 | 负责什么 | 不负责什么 |
|---|---|---|
| `profile` | 页面识别、按钮点击、表格选择、截图策略、字段解析、成功判定 | 账号、直播间、业务数据单、定时状态 |
| `executor instance` | 绑定某个浏览器/tab/账号/直播间，保存定时开关、心跳、最近执行结果 | 页面解析细节 |
| 系统后端 | 保存实验 run、后续把成功结果导入正式数据单 | 直接访问用户浏览器 DOM、保存用户登录态 |

这样后续新增页面时，只需要新增一个 profile，不应该复制一套执行器逻辑。

## Step 0：范围挑战

### What already exists

当前代码已经有这些可复用能力，不需要另起一套执行器：

- `CAPTURE_PAGE_PROFILES`：按 `profileId` 区分三类页面。
- `CAPTURE_LAB_RUN_ONCE` / `CAPTURE_LAB_RUN_SCHEDULED`：手动与定时使用同一条执行入口。
- `/api/capture-lab/runs`：统一记录实验 run，保存 `tabs`、`summary`、`rawPayload`、失败原因。
- `capture_lab_runs`：独立实验表，适合先验证稳定性，不污染业务表。
- 素材正式任务链路 `EXECUTOR_UPLOAD_TASK`：后续稳定后再接入业务导入。

本次多实例升级后，执行器层应满足：

- 定时实验配置从单例升级为 executor instance 列表。
- 同一个浏览器可以绑定多个 tab；不同浏览器 / 不同 Chrome 用户天然隔离。
- run 里同时带 `profileId` 和 `executorInstanceId`，方便排查“哪个浏览器/哪个 tab/哪个账号”上传的。
- 当前 profile 是代码内对象，后续可以继续保留代码定义，但要把新增 profile 的字段契约固定下来。

### 最小改动

先不新增新的后端服务，也不直接把截图/表格写进正式业务表。最小闭环是：

1. 插件本地执行三种页面采集。
2. 每次手动/整点或半点定时都写入 `/api/capture-lab/runs`。
3. 用 run 日志判断稳定性。
4. 稳定后再把成功的 run 映射到正式数据单/素材数据单。

### NOT in scope

- 不做“一个执行器自动批量切号抓取”：多账号通过多个浏览器/Chrome 用户/浏览器 tab 分别绑定多个执行器实例完成。
- 不自动登录千川/罗盘：仍由用户浏览器保持登录态。
- 不下载视频文件：素材页只抓表格第一页。
- 不把实验 run 自动写入正式业务表：避免测试污染真实分析数据。
- 不新增云端浏览器执行器：当前方案基于用户本地浏览器扩展。

## 统一执行模型

```
用户打开目标页面
        │
        ▼
浏览器插件创建 executor instance
        │
        ├── executorInstanceId
        ├── profileId
        ├── pageUrl / tabId
        ├── 直播间 / 账号 / 备注
        └── 定时开关 / 心跳 / 最近执行结果
        │
        ├── 手动触发：截图一次 / 实验抓一次
        │
        └── 定时触发：每小时 00 分，或每半小时 00/30 分 alarm 唤醒
        │
        ▼
background 按 executor instance 找目标 tab
        │
        ▼
content-script 执行对应 profile handler
        │
        ├── qianchuan_material        -> 表格抓取
        ├── qianchuan_dashboard       -> 页面内大屏 + 截图
        └── compass_live_dashboard    -> 直接截图
        │
        ▼
上传实验 run 到 /api/capture-lab/runs
        │
        ▼
采集实验台查看成功率、字段完整度、失败原因
```

### 多执行器隔离规则

不同执行器必须互相隔离：

- 不共享登录态：登录态只存在用户自己的浏览器/Chrome 用户/Profile 里。
- 不共享运行状态：每个 executor instance 有独立 `enabled`、`nextRunAt`、`lastRunAt`、`lastError`。
- 不互相抢 tab：执行器只匹配自己绑定的 tab 或 URL。
- 不互相覆盖定时配置：一个 alarm 可以统一唤醒，但唤醒后要逐个扫描 enabled executor instances。
- 不互相污染结果：每条 run 必须带 `executorInstanceId`、`profileId`、`pageUrl`、`pageTitle`。

推荐状态结构：

```json
{
  "captureExecutorInstances": {
    "exec_abc": {
      "id": "exec_abc",
      "name": "水泵小号素材页",
      "profileId": "qianchuan_material",
      "pageUrl": "https://qianchuan.jinritemai.com/uni-prom/detail...",
      "pageTitle": "巨量千川",
      "roomName": "水泵直播间",
      "accountName": "小号",
      "enabled": true,
      "intervalMs": 3600000,
      "scheduleMode": "hourly",
      "scheduleMinute": 0,
      "nextRunAt": "2026-07-01T08:00:00.000Z",
      "lastHeartbeatAt": "2026-07-01T07:58:10.000Z",
      "lastRunAt": "2026-07-01T07:00:01.000Z",
      "lastStatus": "succeeded",
      "lastError": ""
    }
  }
}
```

### 新增 profile 的固定契约

新增页面时，profile 至少要定义：

| 字段 | 作用 |
|---|---|
| `id` | 稳定标识，写入 run 和后续导入映射 |
| `label` | 给用户看的页面类型名称 |
| `urlPatterns` | 允许绑定的 URL 规则 |
| `defaultAction` | `table_capture` / `screenshot` / `button_then_screenshot` |
| `steps` | 点击按钮、切 tab、等待加载、排序、截图等步骤 |
| `outputTabs` | 输出的 `tabType` 列表 |
| `successCriteria` | 成功判定，例如记录数、截图文件、字段完整度 |
| `errorMap` | 常见失败映射到稳定 `errorCode` |

新增 profile 只允许新增页面策略，不应该修改执行器调度、上传 run、定时 alarm 的底层逻辑。

## 三类页面契约

| profileId | 页面 | URL 规则 | 动作 | 输出 tabType | 成功标准 |
|---|---|---|---|---|---|
| `qianchuan_material` | 千川素材页 | `https://qianchuan.jinritemai.com/uni-prom/detail*` | 切到“直播间画面”和“视频”，按“整体消耗(元)”降序，抓第一页 | `live_room`、`video` | 至少一个 tab 抓到记录；完整通过需两个 tab 都成功 |
| `qianchuan_dashboard` | 千川大屏 | `https://qianchuan.jinritemai.com/board-next*` | 点击页面内大屏按钮，再截图 | `dashboard_screenshot` | 本地保存截图，run 中 `recordCount = 1` |
| `compass_live_dashboard` | 直播大屏 | `https://compass.jinritemai.com/screen/live/talent*` | 直接截图 | `live_dashboard_screenshot` | 本地保存截图，run 中 `recordCount = 1` |

## 统一 run 数据结构

每次执行，不管成功失败，都应该尽量写一条 run：

```json
{
  "pageUrl": "当前页面 URL",
  "pageTitle": "当前页面标题",
  "triggerType": "manual | scheduled",
  "intervalMs": 3600000,
  "scheduleMode": "hourly | half_hourly",
  "status": "succeeded | failed",
  "startedAt": "ISO 时间",
  "finishedAt": "ISO 时间",
  "durationMs": 1234,
  "tabs": [
    {
      "tabType": "live_room | video | dashboard_screenshot | live_dashboard_screenshot",
      "status": "succeeded | failed",
      "recordCount": 10,
      "fieldCompleteness": 0.95,
      "records": [],
      "meta": {},
      "errorMessage": ""
    }
  ],
  "summary": {
    "tabCount": 2,
    "succeededTabs": 2,
    "failedTabs": 0,
    "totalRecords": 20,
    "averageFieldCompleteness": 0.95
  },
  "errorCode": "",
  "errorMessage": "",
  "rawPayload": {
    "uploadedBy": "qianchuan-material-capture-extension",
    "mode": "capture_lab",
    "profileId": "qianchuan_material"
  }
}
```

### 成功/失败口径

- 表格页：
  - `succeeded`：至少抓到 1 条素材记录。
  - `partial`：一个 tab 成功、一个 tab 失败，run 可记为 `succeeded`，但 `errorCode = tab_capture_partial`。
  - `failed`：两个 tab 都没有记录。
- 截图页：
  - `succeeded`：浏览器下载截图成功，并上传实验 run。
  - `failed`：未找到页面、截图接口失败、上传 run 失败。

## 手动与定时规则

### 手动

手动按钮只验证当前页面：

```
当前 tab
  -> 注入/复检 content-script
  -> 执行当前 profile
  -> 本地截图或表格抓取
  -> 上传实验 run
```

适合用于：

- 新页面首次验证。
- 修改 selector 后回归测试。
- 定时失败后的快速复现。

### 定时

定时实验按小时内固定分钟触发，不是从点击“开始”后倒计时。当前支持两种：

- 每小时：只在整点 00 分触发，例如 17:00。
- 每半小时：在 00 分和 30 分都触发，例如 17:00、17:30。

```
开始定时实验
  -> 保存 profileId + pageUrl + scheduleMode
  -> 创建 Chrome alarm
  -> 下一个 00 分或 30 分自然刻度触发
  -> 找到绑定 tab
  -> 自动补注入 content-script
  -> 执行采集
  -> 上传实验 run
```

插件弹窗必须显示：

- 定时状态：已开启 / 未开启
- 页面类型：千川素材页 / 千川大屏 / 直播大屏
- 实验页面：脚本在线 / 页面未打开 / 注入失败
- 触发规则：每小时整点 00 分 / 每半小时 00 分和 30 分
- 下次抓取：真实 alarm 的下一次触发时间
- 最近心跳：页面脚本是否在线

## 本地稳定性测试矩阵

### 单次手动测试

| 用例 | 操作 | 预期 |
|---|---|---|
| 素材页手动抓取 | 打开千川推广详情页，选择“千川素材页”，点“实验抓一次” | run 成功；`live_room`、`video` 至少各有第一页记录，按整体消耗降序 |
| 千川大屏手动截图 | 打开千川大屏，选择“千川大屏”，点“截图一次” | 页面进入大屏模式；本地下载截图；run 成功 |
| 直播大屏手动截图 | 打开直播大屏，选择“直播大屏”，点“截图一次” | 本地下载截图；run 成功 |

### 整点/半点定时测试

| 用例 | 操作 | 预期 |
|---|---|---|
| 素材页每小时 | 选择“每小时”，启动定时，保持素材页 tab 打开 | 每小时 00 分出现 `scheduled` run |
| 素材页每半小时 | 选择“每半小时”，启动定时，保持素材页 tab 打开 | 每小时 00 分和 30 分都出现 `scheduled` run |
| 千川大屏定时 | 选择“每小时”或“每半小时”，启动定时，保持千川大屏 tab 打开 | 对应刻度保存截图并上传 run |
| 直播大屏定时 | 选择“每小时”或“每半小时”，启动定时，保持直播大屏 tab 打开 | 对应刻度保存截图并上传 run |
| 切换其他 tab | 启动定时后切到别的 tab，但目标 tab 不关闭 | 仍应成功，因为 background 按绑定 URL 找 tab |
| 关闭目标 tab | 定时前关闭绑定页面 | run 记录失败，`errorCode = capture_lab_no_tab` |

### 上传稳定性测试

连续至少观察 3 个触发刻度：

```
成功率 = scheduled succeeded runs / scheduled total runs
字段完整度 = averageFieldCompleteness
上传延迟 = createdAt - finishedAt
失败可解释率 = failed runs 中 errorCode/errorMessage 非空比例
```

建议验收线：

- 截图类：连续 3 次定时成功。
- 素材表格类：连续 3 次定时成功，且每次 `totalRecords > 0`。
- 失败记录：必须有明确 `errorCode` 和 `errorMessage`，不能静默失败。

## 排错决策树

```
定时刻度没有数据？
  ├─ /api/capture-lab/runs 没有 scheduled run
  │   ├─ 弹窗显示未开启？ -> 重新开始定时实验
  │   ├─ 下次抓取不是所选 00/30 分？ -> 检查 alarm 自愈逻辑
  │   └─ 页面未打开？ -> 保持绑定页面 tab 打开
  │
  └─ 有 scheduled run 但 failed
      ├─ capture_lab_no_tab -> 找不到绑定 tab
      ├─ capture_lab_tab_unreachable -> content-script 未响应或注入失败
      ├─ tab_capture_failed -> 页面结构变化，表格/按钮 selector 失效
      └─ screenshot failed -> 浏览器截图或下载权限异常
```

## 从实验接入正式系统的门槛

只有满足以下条件，才建议把实验 run 接入正式业务数据：

1. 三类页面各自连续 3 次定时成功。
2. 失败场景能在 run 中看到明确原因。
3. 素材页字段完整度稳定，新增字段不再缺失。
4. 截图文件可追溯到对应 `profileId`、`pageUrl`、`startedAt`。
5. 实验数据和正式业务数据有清晰隔离，避免测试污染。

## 后续正式接入建议

正式接入时保持同一套执行器，只新增“落库适配层”：

```
capture_lab_runs
      │
      ├── qianchuan_material  -> qianchuan_material_batches/items
      ├── qianchuan_dashboard -> qianchuan_data_sheet screenshots
      └── compass_live_dashboard -> live_data_sheet screenshots
```

这样满足 KISS：执行器只负责采集；业务系统只负责解释数据。

也满足 DRY：手动、定时、截图、表格都复用同一个 run 契约和状态展示。

## Failure modes

| 失败模式 | 是否已有处理 | 用户是否可见 | 测试重点 |
|---|---|---|---|
| Chrome alarm 丢失 | 已有自愈逻辑 | 弹窗下次抓取可见 | 重新加载扩展后打开弹窗，确认 alarm 恢复 |
| 页面 tab 被关闭 | 已记录失败 run | 是 | `capture_lab_no_tab` |
| content-script 未响应 | 自动补注入 | 是 | 弹窗状态应变成脚本在线或注入失败 |
| 千川表格结构变化 | tab 失败并记录 errorMessage | 是 | 素材页字段完整度和 `tab_capture_failed` |
| 截图下载失败 | 当前应进入 failed run | 是 | 检查浏览器下载权限 |
| 上传接口失败 | 页面 toast 可见，但可能没有 run | 部分可见 | 需要用网络断开/错误 baseUrl 测试 |

## Test diagram

```
Profile selected
  ├─ qianchuan_material
  │   ├─ live_room table -> records -> CAPTURE_LAB_UPLOAD
  │   └─ video table     -> records -> CAPTURE_LAB_UPLOAD
  │
  ├─ qianchuan_dashboard
  │   └─ page fullscreen -> screenshot download -> CAPTURE_LAB_UPLOAD
  │
  └─ compass_live_dashboard
      └─ direct screenshot -> screenshot download -> CAPTURE_LAB_UPLOAD

Trigger
  ├─ manual    -> current active tab
  └─ scheduled -> stored pageUrl matching tab

Outcome
  ├─ succeeded -> run.summary.succeededTabs > 0
  └─ failed    -> run.errorCode + run.errorMessage
```

## 本次工程原则

- KISS：不新建第二套执行器；沿用 `profileId + run`。
- YAGNI：暂不做自动登录、批量采集、正式业务写入。
- DRY：统一手动/定时、表格/截图的 run 契约。
- SOLID：采集、状态检测、上传记录、业务导入保持职责分离。
