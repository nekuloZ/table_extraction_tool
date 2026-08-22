# 模块审查 01：浏览器会话 / 采集终端 / 插件

日期：2026-07-31  
状态：审查完成；禁止发布；等待横向基础改造

## 模块范围

- `src/services/browser-session-container-service.js` 与 `/api/browser-sessions/*`
- `scripts/browser-session-launcher.js`、`scripts/browser-session-native-host.js`
- `desktop/collector/collector-runtime.js`
- `extensions/qianchuan-material-capture/` 的 background、绑定向导、Native client 和 content adapter

## 1. 唯一职责

该模块是所有浏览器自动化能力的本机边缘层。它只应完成：

1. 创建、打开、删除本机 Chrome Profile，且不泄露 Cookie、密码或 profile 路径。
2. 将服务端已授权的业务连接或同行会话路由到正确的本机 Profile。
3. 按服务端给定的 run / `pageRoute` 串行执行页面 Adapter，并可靠回传事实。

它不负责排班、指标计算、素材业务规则，也不应由当前浏览器 tab 决定任务类别。

## 2. 对外契约

| 边界 | 当前契约 | 应收敛为 |
| --- | --- | --- |
| Web → 服务端 | `/api/browser-sessions/*`，含设备、连接、容器操作 | Web 仅提交已授权的运营命令并读取投影；设备控制命令需要独立 operator guard。 |
| 服务端 → Terminal | 领取 / 进度 / 完成 / 失败的 HTTP 任务协议 | `claim`、`progress`、`complete`、`fail`，都以 run ID、claim token、device/installation 为围栏。 |
| Terminal → Profile Agent | 当前通过 Native Host action 间接调用 | `create/open/deleteProfile`、`consumePairing`、`reportProfileRetired`。 |
| Terminal → 插件 | 当前通过同一 Native Host / background 交织 | `validate(profileScope,pageRoute)`、`execute(runId,pageRoute,target)`；输出标准 `PageResult`。 |
| 插件 → 服务端 | 当前可间接领取、验证、完成任务 | 只能经 Terminal 上报页面事实和 Adapter 结果；插件不得自行领取或决定 run route。 |

## 3. 依赖方向

应为：

```text
Web → 服务端任务 / 查询
服务端任务域 → Terminal
Terminal → Profile Agent
Terminal → 插件 Adapter
插件 → 外部平台
Terminal → 服务端结果事件
```

当前不符合：

- `browser-session-native-host.js` 同时暴露 Profile、配对、连接、终端领取、同行验证、完成/失败等约 25 个 action。
- `collector-runtime.js` 直接引入 launcher，终端与 Profile 生命周期耦合。
- 插件 `background.js` 既运行绑定向导，也处理同行领取、直播数据、素材、评论和全局消息分派。
- 旧 HTTP launcher/client 与 Native Messaging 并存；生产包不应再保留可跨域调用的容器控制面。

## 4. 状态归属

| 状态 | 正确所有者 | 当前问题 |
| --- | --- | --- |
| 本机 Profile 路径、Chrome 进程 | Profile Agent | 合理；仅保留本机。 |
| pairing code / 临时意图 | Profile Agent | 旧 intent 缺 `purpose` 时会与新 bootstrap 语义混淆；必须迁移为 `connection_binding`。 |
| 已提交的业务连接 | 服务端 | launcher binding intent、插件 current context、服务端 connection 三处被混用。只有服务端连接可代表“已绑定”。 |
| 终端当前任务、待重报结果 | Terminal | 当前远端回报失败会使 active task 停留，恢复不够可靠。 |
| 同行会话、run、租约、页面能力 | 服务端任务域 | 只有服务端可判定 `ready`、`needs_login`、run 完成；插件仅上报页面能力。 |
| 当前 tab / DOM 执行上下文 | 插件 | 合理，但不得用它补写或覆盖 run 的 `pageRoute`。 |
| Web 抽屉、筛选、刷新状态 | Web | 合理；不得替代后端恢复判断。 |

## 5. 名称与身份检查

### 已确认目标模型

- 巨量 Profile：容纳巨量百应与巨量千川账号连接。
- 抖店 Profile：容纳一个抖店登录态，并提供精选联盟和电商罗盘页面能力。
- `selected_alliance` 与 `ecommerce_compass` 是同行 run 的页面路由；不是第三类 Profile，也不是账号连接。

### 当前问题

- `compass` 仍在旧代码、旧契约和部分常量中同时指巨量百应直播数据与电商罗盘同行页面。
- 旧 `buyin/compass` 数据需要一次性迁移，并只保留薄兼容读取；新建 run 不得再写旧值。
- container 的“当前 Profile”与 connection 的“已提交归属”在插件 UI 中未完全区分。

## 6. 保留、拆分、删除

| 动作 | 内容 | 原因 |
| --- | --- | --- |
| 保留 | 本机 Profile 隔离、设备凭据、一次性配对、pending retire outbox、终端 pending report | 都是本机安全或可靠回传的必要能力。 |
| 拆分 | `SessionProfileAgent` 与 `CollectionTerminal` 两个 facade；插件的 session / live / materials / comments / competitor controller | 分别对应本机容器、任务执行和页面业务，符合单一职责。 |
| 删除 / 下线 | 生产 HTTP launcher、插件直接任务领取 / 完成、未完成企业同行入口、`compass` 的歧义新写入 | 消除重复控制面、错误 route 和伪可用功能。 |

## 7. 本模块通过标准

| 验收维度 | 通过条件 |
| --- | --- |
| 结构独立 | Profile Agent 不暴露任务 action；Terminal 不直接管理 profile 文件；插件 background 仅路由 controller。 |
| 契约一致 | 服务端、Terminal、插件共享版本/能力协商；所有错误返回 `errorCode`；run route 只能由服务端确定。 |
| 真实链路 | 新建巨量 / 抖店 Profile 后重启浏览器与插件仍正确识别；抖店精选联盟和电商罗盘分别按 run route 执行。 |
| 不破坏其他模块 | 巨量百应、巨量千川、素材、评论与同行任务在同一机器上互不污染登录态、连接归属和任务队列。 |

## 结论与交接

该模块不是可发布状态。它是横向基础改造的第一优先级：先封住 operator/device 授权、收敛 Profile 与任务 facade、强制 route 围栏和可靠回报，再进入任何依赖浏览器自动化的业务模块验收。

