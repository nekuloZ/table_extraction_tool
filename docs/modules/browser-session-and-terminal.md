# 浏览器会话与采集终端

更新日期：2026-08-11

## 1. 模块职责

本模块把本机浏览器登录环境与工作台的“数据来源 + 直播间 + 账号”归属分开管理，并为采集终端提供受控桥接。

只负责：

- 登记 `shared` / `isolated` 浏览器容器和插件安装实例。
- 管理电脑授权、数据来源连接、连接预留、租约、迁移和解绑。
- 校验 `compass`、`qianchuan`、`shop`、`buyin` 的来源范围与运行页面 URL。
- 通过 Native Messaging 调用本机浏览器会话代理；采集终端通过本机桥接领取和回传任务。

不负责：

- 保存 Cookie、密码、原始电脑凭据或浏览器 profile 路径。
- 计算数据单指标、决定接播口径或替代排班。
- 由 Web 页面直接操控本机终端、Chrome 或独立 Profile。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营、浏览器插件、受控采集终端 |
| 页面入口 | `/browser-sessions` |
| 工作台 API | `/api/browser-sessions` |
| 本机边界 | Native Host `com.jarvis.browser_session_agent`；采集终端桥接 `127.0.0.1:17892` |
| Primary action | 将已授权电脑中的浏览器容器安全绑定到一个业务数据来源 |

## 3. 核心规则

- 容器模式只能是 `shared` 或 `isolated`；来源类型只能是 `compass`、`qianchuan`、`shop`、`buyin`。
- 规范连接唯一表示“来源 + 已确认全局账号”；罗盘/千川的每个会话绑定单独保存运行 URL，且必须是对应来源的 HTTPS 合法地址。旧直播间与账号名仅作兼容快照。
- 新电脑先处于待授权状态；同一连接的有效采集租约不能被另一台设备或同设备的另一个会话静默覆盖。
- 浏览器插件保留本机 `deviceCredential`，服务端仅以授权和哈希关系做校验；凭据不回显到运营页面或普通 API 响应。
- 同行采集的独立容器由采集终端负责退役和本机 Profile 删除。Native Host 不维护第二份退役队列，避免断网恢复时双写。
- 结构化导入在写入数据单前校验连接归属；连接身份与数据单直播间、账号不匹配时必须拒绝。
- 账号目标自动上传由调度器确定数据单后携带 `sheetId + revision + scheduleEntryId`；服务端复验账号、版本和排班条目，结束后延迟采集不得按时间窗口改投到下一场。

详细的插件消息、配对向导和 N/N-1 兼容约束见[页面采集插件契约](../plugin-contract.md)。

## 4. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 前端页面 | `frontend/dashboard/src/views/BrowserSessionsView.jsx` | 电脑、容器与连接的运营侧状态编排 |
| 前端域模块 | `frontend/dashboard/src/browser-sessions/*` | 浏览器会话页面的请求和视图状态 |
| route | `src/routes/browser-session-containers.js` | HTTP 参数与响应适配 |
| service | `src/services/browser-session-container-service.js` | 授权、归属、预留、租约和导入前校验 |
| domain | `src/domain/browser-session-container.js` | 容器、连接范围和运行 URL 纯校验 |
| repository | `src/db/repositories/browser-session-container-repository.js` | 容器、设备、连接和租约 SQL |
| 本机代理 | `scripts/browser-session-native-host.js`、`scripts/browser-session-launcher.js` | Native Messaging、Profile 与受控 Chrome 启动 |
| 采集终端 | `desktop/collector/*` | Electron 终端、任务运行时、终端会话和回传 outbox |

## 5. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/browser-sessions/register` | 登记插件安装实例和容器信息 |
| POST | `/api/browser-sessions/heartbeat` | 上报安装实例心跳 |
| GET | `/api/browser-sessions/devices` | 运营侧读取电脑与安装实例状态 |
| POST | `/api/browser-sessions/devices/:deviceId/authorize` | 授权电脑 |
| POST | `/api/browser-sessions/devices/:deviceId/revoke` | 撤销电脑授权 |
| GET / POST / DELETE | `/api/browser-sessions/connections` | 查看、认领或删除数据来源连接 |
| POST | `/api/browser-sessions/connections/reserve` | 创建一次性连接预留 |
| POST | `/api/browser-sessions/connections/lease` | 申请或续租连接 |
| POST | `/api/browser-sessions/connections/lease/release` | 持有者手动释放通道，保留会话绑定 |
| POST | `/api/browser-sessions/connections/page` | 由当前归属容器更新运行页面 |
| POST | `/api/browser-sessions/connection-identity-migrations/preview` | 只读预览旧连接迁移到全局账号的候选和阻塞项 |
| POST | `/api/browser-sessions/connection-identity-migrations/apply` | 按用户确认的账号 ID 收口旧连接，等待目标电脑重新绑定 |
| POST | `/api/browser-sessions/connections/:connectionId/rebind` | 由目标电脑的插件确认账号并绑定当前页，不移动浏览器容器 |
| POST | `/api/browser-sessions/terminal-containers/project` | 仅采集终端投影本机容器，不登记插件安装或数据连接 |

完整接口参数和安全边界见[API 契约](../api-contract.md#42-浏览器会话代理电脑授权与采集租约)。

## 6. 测试

修改连接归属、授权、租约或本机代理后，至少运行：

```powershell
node --test test\browser-session-container-domain.test.js test\browser-session-container-service.test.js test\browser-session-container-route.test.js
node --test test\browser-session-connection-binding.test.js test\browser-session-connection-reservation.test.js test\browser-session-device-lease.test.js
node --test test\browser-session-native-host.test.js test\browser-session-launcher.test.js test\collector-runtime.test.js
node --test test\browser-sessions-frontend-contract.test.js
```

## 7. 新功能添加指南

1. 新来源先在 domain 中补齐来源类型、运行 URL 规则和连接范围校验。
2. 再确定它是否可复用已有数据来源连接；不能为同一业务归属另建平行连接表。
3. 本机动作先经 Native Host/终端桥接定义，再接插件消息；网页不得直连本机端口。
4. 同步更新 API、插件契约、前端契约测试和本模块文档。

## 8. 已知风险

- 浏览器会话代理与采集终端的真实安装、在线状态和生产版本分布：`unknown`，本轮未连接真实电脑或生产环境验证。
- 连接归属错误会造成结构化导入写到错误数据单；修改归属规则时必须覆盖拒绝路径和租约竞争。
