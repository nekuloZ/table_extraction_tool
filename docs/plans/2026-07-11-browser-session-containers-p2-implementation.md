---
title: 浏览器会话容器 P2 实施记录
date: 2026-07-11
status: complete
tags:
  - table-extraction-tool
  - plugin
  - browser-session
---

# 浏览器会话容器 P2 实施记录

## 目标

让“数据来源 + 直播间 + 账号”连接在所有 Chrome Profile 中有唯一、可追溯的归属。用户可更新新一轮直播的页面地址、一键打开对应浏览器环境，并只从原容器显式迁移连接。

## 已完成

- [x] 工作台连接记录增加 page_url、page_updated_at，并以服务端列表作为唯一来源。
- [x] 运行 URL 按 compass / qianchuan 来源校验域名和路径，拒绝任意外部地址。
- [x] 只有当前归属容器的插件安装实例可更新 URL 或发起迁移。
- [x] 本机启动器支持安全登记 shared 容器；其打开默认 Chrome，不持有或返回 Profile 路径。
- [x] 插件弹窗显示系统连接，可按归属容器打开；原容器可选择目标容器并迁移。
- [x] 直播大屏抽屉改从系统读取连接，更新“连接当前页”时同步服务端 URL，不再维护 Profile 私有来源副本。

## 操作路径

~~~text
在目标大屏选择已有连接并更新当前页
  -> 工作台保存该连接的 pageUrl
  -> 插件弹窗选择“打开”
  -> 本机启动器按 shared / isolated 容器打开白名单页面

需要换容器时：
  -> 在原归属 Chrome Profile 打开插件弹窗
  -> 为该连接选择目标容器并点“迁移”
  -> 工作台原子更新 containerId
~~~

## 不在本期

- 自动根据页面账号、标题或时间猜测归属。
- 容器在线、登录失效或页面账号不匹配的工作台状态面板。
- Cookie、密码、token、Profile 或扩展数据库的复制、导出或同步。
- 自动迁移或自动新建容器。

## 验证

- node --test test/browser-session-container-domain.test.js test/browser-session-container-repository.test.js test/browser-session-container-service.test.js test/browser-session-container-route.test.js
- node --test test/browser-session-launcher.test.js test/browser-session-launcher-client.test.js test/live-dashboard-plugin-contract.test.js
- npm test
