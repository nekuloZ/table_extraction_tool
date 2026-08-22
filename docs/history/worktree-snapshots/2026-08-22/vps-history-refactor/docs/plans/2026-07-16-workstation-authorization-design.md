---
title: 电脑级浏览器授权模型
date: 2026-07-16
status: implemented
tags:
  - browser-session
  - authorization
  - architecture
---

# 电脑级浏览器授权模型

## 目标

同一台物理电脑只授权一次。该电脑上的 Chrome、不同 Profile 和多次插件安装只作为浏览器实例，不再分别授权。

```mermaid
flowchart LR
    A["浏览器会话代理"] --> B["稳定电脑身份"]
    B --> C["电脑授权"]
    A --> D["浏览器实例 A"]
    A --> E["浏览器实例 B"]
    D --> F["数据连接与租约"]
    E --> F
    C --> F
```

## 职责边界

| 对象 | 唯一标识 | 职责 |
| --- | --- | --- |
| 电脑 | `workstationId` | 授权、撤销、连接归属和采集租约 |
| 浏览器实例 | `installationId` | 插件版本、Profile/容器和最近活跃诊断 |
| 浏览器会话 | `containerId` | 管理 shared/isolated 登录环境 |
| 数据连接 | `sourceType + roomName + accountName` | 绑定业务账号、运行 URL 和归属容器 |

内部数据库继续复用 `browser_session_devices` 表保存电脑，避免为语义改名引入高风险迁移；API 的 `deviceId` 也暂时作为兼容字段保留。

## 本机身份

浏览器会话代理协议 v3 提供 `getWorkstationIdentity`。

身份文件位于：

```text
%LOCALAPPDATA%\BrowserSessionAgent\workstation-identity.json
```

文件包含：

- `id`：`workstation-<uuid>`
- `label`：首次生成时的电脑名
- `credential`：本机随机凭据
- `createdAt`：首次创建时间

安装更新只覆盖程序文件，不覆盖身份文件或已有 Profile。身份文件损坏时必须明确报错，不得静默生成新身份。

## 插件握手

1. 插件读取本 Profile 的 `installationId/containerId`。
2. 插件通过 Native Messaging 请求电脑身份。
3. 插件向工作台登记“浏览器实例 + 电脑”。
4. 工作台以电脑状态决定该实例能否读取连接、申请租约和提交数据。
5. Native Host 未安装或版本过旧时暂时保留旧实例凭据回退，便于滚动升级；安装 v3 后自动切回电脑身份。

## 旧授权迁移

迁移在插件重新登记时触发，满足以下条件才执行：

- 该 `installationId` 之前绑定的 `device_id` 等于安装实例自身 ID。
- 新登记的电脑 ID 与旧 ID 不同。
- 新电脑记录已成功登记。

迁移事务一次完成：

1. 将旧授权状态提升到电脑。
2. 转移数据连接的 `owner_device_id`。
3. 转移采集租约的 `device_id`。
4. 转移旧浏览器安装实例的 `device_id`。
5. 删除旧实例级设备记录。

重复登记保持幂等；无法确认来源的旧设备不自动合并，避免串电脑。

## 授权页面

页面固定为两张表：

1. **电脑列表**：父行负责授权、撤销和删除。
2. **数据连接**：独立展示业务连接、会话容器、页面 URL 和租约。

电脑父行展开后只显示诊断信息：

- 浏览器实例/会话容器
- shared/isolated 模式
- 插件版本
- 在线状态
- 最近活跃时间

浏览器实例没有授权按钮。撤销电脑会立即影响该电脑的全部实例。

## 验收

- 同一电脑两个 Profile 登记后只出现一个待授权电脑。
- 授权电脑后，第二个 Profile 无需再次授权。
- 旧版已授权实例升级后，授权、连接和租约保留。
- 新电脑仍需单独授权。
- 身份文件损坏不会创建第二个电脑。
- 授权页能展开查看浏览器实例，但不能逐实例授权。
