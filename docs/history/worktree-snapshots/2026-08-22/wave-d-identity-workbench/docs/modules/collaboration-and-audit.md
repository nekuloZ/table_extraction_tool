# 协作事件与审计

更新日期：2026-08-11

## 1. 模块职责

本模块在已接入的业务写操作后发布轻量协作事件，并持久化最小审计记录，帮助前端刷新相关页面而不复制业务状态。

只负责：

- 通过 `/api/events` 为客户端建立 Server-Sent Events（SSE）连接。
- 广播去重后的 `topics`、资源类型、资源 ID、操作和发生时间。
- 记录资源、变更字段、IP 掩码和 HMAC 指纹组成的最小审计条目。
- 清理超过保留期的审计记录。

不负责：

- 承担业务状态机、事件溯源或可靠消息队列职责。
- 为客户端提供审计历史查询 API。
- 保存原始 IP、Cookie、密码、Token 或完整请求 payload。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 仪表盘前端和已接入写操作的后端模块 |
| 订阅入口 | `GET /api/events` |
| 前端辅助 | `frontend/dashboard/src/api.js` 的 `eventStreamUrl()` 与 `src/hooks/useRealtimeRefresh.js` |
| Primary action | 在发生相关数据变更后刷新当前页面，而不是维护另一份数据投影 |

连接成功先发送 `ready`；之后发送 `changed`。心跳为 SSE 注释帧，默认间隔 25 秒。

## 3. 核心规则

- `changed` payload 包含去重的 `topics`、`occurredAt`、`resourceType`、`resourceId`、`operation`；没有有效 topic 不广播。
- route 通过 `notifyMutation` 统一提取资源 ID 和 request 中的审计上下文，再调用 notifier。
- notifier 先尝试写审计，再广播事件；审计写入失败只记录服务端错误，**不会**阻断事件广播或原业务响应。
- IP 审计字段只保留 IPv4 `/24` 或 IPv6 前三段掩码，以及使用 `collaborationAuditSecret` 生成的 HMAC-SHA256 指纹；缺少输入时掩码为 `unknown`。
- 审计 repository 默认清理 90 天前的记录。审计表由后端维护，当前没有对外列表 API。

这意味着 SSE 是刷新提示而不是强一致同步协议：客户端收到 `changed` 后仍应重新读取对应业务 API。

## 4. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| app wiring | `server.js`、`src/app.js` | 创建 event hub/notifier，挂载 `/api/events`，在启动和定时任务中清理审计 |
| SSE route | `src/routes/collaboration-events.js` | 把 HTTP 连接交给 event hub |
| event hub | `src/realtime/collaboration-events.js` | 连接集合、ready/changed、心跳和关闭 |
| mutation adapter | `src/collaboration/route-mutation.js` | 从 route 写操作归一资源和审计上下文 |
| notifier | `src/collaboration/notifier.js` | 尽力审计后广播 topic |
| audit context | `src/collaboration/audit-context.js` | IP 掩码和 HMAC 指纹 |
| repository | `src/db/repositories/collaboration-audit-repository.js` | `collaboration_audit` 写入、资源最近记录与过期清理 |
| 前端刷新 | `frontend/dashboard/src/hooks/useRealtimeRefresh.js` | 按 topic 订阅后的页面刷新编排 |

## 5. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/events` | 建立 SSE；先收到 `ready`，再按业务变更收到 `changed` |

此接口没有历史 replay、断线游标或审计查询语义。业务读写 API 仍以[API 契约](../api-contract.md)为准。

## 6. 测试

```powershell
node --test test\collaboration-realtime.test.js
```

修改已接入写操作的通知时，还要运行所属模块的 route/service 测试，验证资源 ID、topic 和错误路径。

## 7. 新功能添加指南

1. 先判断写操作是否需要刷新其他页面；不需要时不要为了“统一”而加 topic。
2. 需要时由 route 调用 `notifyMutation`，声明稳定的 `resourceType`、`operation`、`topics`、`changedFields`。
3. 前端按 topic 刷新权威业务 API，不能把事件 payload 当作完整实体。
4. 需要可靠投递、回放或权限模型时，应独立设计持久事件/outbox 与认证边界，不能把当前 SSE hub 扩充成消息总线。

## 8. 已知风险

- 当前 app 内没有独立的 SSE 用户认证或审计查询接口；部署层网络暴露和访问控制是否足够：`unknown`，不能把事件连接视为已完成的权限系统。
- 审计失败不阻断广播，因此事件可达不等于审计完整；需要合规级保证时必须新增可验证的持久化投递方案。
