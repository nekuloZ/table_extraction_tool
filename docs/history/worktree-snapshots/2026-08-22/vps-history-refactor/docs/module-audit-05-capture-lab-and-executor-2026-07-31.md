# 模块审查 05：Capture Lab / 执行器

日期：2026-07-31  
状态：审查完成；能力已实现但未形成正式运行面；等待统一任务域

## 1. 唯一职责

Capture Lab 用于一次性、可审计的采集实验与页面结果核验；执行器用于领取标准任务、心跳、上传或失败回传。两者共同是执行能力，不拥有直播、素材、同行或浏览器登录的业务事实。

## 2. 对外契约

| 调用方 | 输入 | 输出 | 契约判断 |
| --- | --- | --- | --- |
| 业务模块 | 已创建的标准任务（target、payload schema、重试策略） | run / task ID、领取状态、进度、完成 / 失败事件 | 当前素材和同行各自有不同领取与回传协议，未形成统一契约。 |
| 本机终端 / 插件 | executor credential、claim、heartbeat、result / failure | 围栏后的 task 与稳定状态 | `/api/capture/*` 已实现；但同行经另一条 terminal 协议，不能统一观察。 |
| Web | 执行器、任务、实验 run 的只读投影；明确重试命令 | 运行面与可操作错误 | 后端 API 有，`CaptureExecutorsView` 没有注册路由或侧栏入口。 |
| 素材域 | 素材任务与结果 | 素材 batch 导入 | 当前有 `/capture` 和素材 token 两条重叠路径。 |

## 3. 依赖方向

```text
业务模块 ──创建标准任务──▶ 执行器 / Capture Lab
执行器 / 插件 ──心跳、领取、结果──▶ 统一任务域
统一任务域 ──事件 / 投影──▶ Web 运行面
```

禁止：执行器直接解释业务指标；业务页面读取时隐式创建任务；插件各自维护无法被运行面读取的任务队列。

## 4. 状态归属

| 状态 | 正确所有者 | 当前问题 |
| --- | --- | --- |
| executor 注册、密钥、心跳 | 统一任务域 | 合理，但应与 Browser Profile 设备身份明确映射而非混用。 |
| task / claim / lease / retry / error | 统一任务域 | Capture、同行、素材 token 三套状态机并存，无法统一恢复、监控或发布。 |
| Lab run、tab summary、字段完整率 | Capture Lab | 合理；只作为实验审计，不应伪装成生产任务。 |
| 本机 active lock、pending report | Terminal | 必须可重放；当前回报失败可导致 active 长时间占用。 |
| 工作台运行面 | Web | 当前不可达，运营看不到执行器和失败任务。 |

## 5. 跨层直连、状态双写与名称混用

### P1

1. Capture Lab / 执行器的 Web 视图和 API 存在，但未注册 router、未进侧栏，正式运营无法观察或处理。
2. 执行器任务、同行 run、素材 token task 是三套近似的领取 / 完成 / 失败模型；模块各自造队列、租约和状态词表，不能像积木复用。
3. 终端成功但回报失败的恢复不可靠，导致“本地已完成、服务端未完成、执行槽被占用”的三方状态分裂。

### P2

- Capture Lab 应继续作为实验能力，不能承担生产调度。实验 run 的 `succeeded/failed` 与生产任务的业务 outcome 不应混用。
- 任务页面不应通过“最近抓取”或页面刷新猜测执行成功，应读服务端事件 / revision 投影。

## 6. 保留、拆分、删除

| 动作 | 内容 |
| --- | --- |
| 保留 | executor credential、heartbeat、lease、Capture Lab tab summary、字段完整率、失败审计。 |
| 拆分 | `TaskKernel`（claim / lease / retry / event / outbox）与业务 Adapter（素材、同行、截图）；Capture Lab 保持独立实验 read/write。 |
| 删除 / 下线 | 业务模块各自重复的队列与隐式创建任务；不可达运行面前对用户展示“检查执行器”的空泛指引。 |

## 7. 本模块通过标准

| 验收维度 | 通过条件 |
| --- | --- |
| 结构独立 | Capture Lab 不承担生产调度；执行器不解释业务数据；所有业务任务复用同一 TaskKernel。 |
| 契约一致 | claim、lease、heartbeat、complete、fail、retry、errorCode 的语义在素材、同行、截图任务中一致。 |
| 真实链路 | 运行面可见 executor 离线、待领、执行、回报失败、重试与最终结果；断网后重连可恢复待重报。 |
| 不破坏其他模块 | 同机多个业务 Adapter 串行 / 隔离符合资源约束，不相互吞任务或污染 Profile。 |

## 结论与交接

执行器不是缺功能，而是缺正式入口和统一任务内核。它是横向基础改造的第二优先级（紧随 Profile / 控制面），不能继续让素材、同行等模块各自实现租约和状态机。

