# Wave D：稳定身份迁移清单

状态：进行中（Validate）  
日期：2026-08-01

## 迁移原则

稳定身份只标识所属领域对象，显示名称继续作为历史快照和兼容查询条件；不能把 `connectionId`、`roomId`、`accountId` 或平台账号 ID 相互替代。

| 域 | 当前来源键 | Expand 目标 | 当前处理 | Validate / Contract 条件 |
| --- | --- | --- | --- | --- |
| 浏览器连接 | `(sourceType, roomName, accountName)` | `browser_session_connections.connection_id` | 新列回填、唯一约束、API 只读返回 `connectionId`；旧写接口仍按自然键 | 所有连接均有唯一 ID，客户端读取并回传 ID 的比例稳定后，写接口改为 ID 优先 |
| 房间 / 账号目录 | `schedule_rooms.name + account_names[]` | 未创建，需独立 `room/account` catalogue | 不在本次连接迁移中猜测映射 | 先定义重名冲突处置与全量对账，再让排班/数据单/连接引用目录 ID |
| 千川素材与计划 | `roomName + accountName` | 依赖房间/账号目录 ID | 暂不双写，避免空 ID 伪装稳定关联 | 目录完成后按批次回填；无法唯一匹配的数据显式进入冲突队列 |

## Validate 对账

`GET /api/browser-sessions/connections/identity-audit` 只返回 `total`、`assigned`、`uniqueIds`、`missing`、`duplicates` 和 `isReady`。部署后须在真实库确认 `isReady: true`，才允许进入浏览器连接的 Contract；该接口不返回连接、账号、URL 或登录态。

## 删除条件

名称自然键不会在 Expand 阶段删除。只有当连接的全部命令入口都能以 `connectionId` 定位、旧客户端使用率为零且历史连接对账无差异后，才在后续 Contract wave 收缩名称写入路径。
