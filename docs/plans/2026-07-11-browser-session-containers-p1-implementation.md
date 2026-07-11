---
title: 浏览器会话容器 P1 实施记录
date: 2026-07-11
status: complete
tags:
  - table-extraction-tool
  - plugin
  - browser-session
---

# 浏览器会话容器 P1 实施记录

## 目标

为会相互顶号的站点建立独立 `user-data-dir` 浏览器窗口；新 Profile 中的插件通过一次性本机配对页认领正确容器。默认共享浏览器保持原行为。

## 已完成

- [x] 用纯规则限定容器 ID、`user-data-dir` 派生方式和可打开 URL 白名单。
- [x] 提供只监听 `127.0.0.1` 的 `scripts/browser-session-launcher.js`，本机保存容器配置并启动独立 Chrome。
- [x] 提供一次性配对页与插件上下文切换，保留每个 Profile 自己的 `installationId`。
- [x] 插件弹窗增加浏览器会话状态、容器列表和“新建窗口”入口。
- [x] 文档明确本机路径与凭据不进入工作台、插件 UI 或上传 payload。

## 操作路径

```text
启动本机启动器
  -> 插件填写容器名称并新建窗口
  -> 新 Chrome Profile 打开本机配对页
  -> 用户加载插件并刷新配对页
  -> 插件登记安装实例和容器
  -> 用户在该窗口完成网站登录
```

## 不在本期

- 删除、迁移或复制浏览器 Profile。
- 同步 Cookie、密码、token 或扩展数据库。
- 连接级一键调度到指定容器（P2）。
- 未经 WebBridge 真实 DOM 核查的页面账号身份自动识别。

## 验证

- `node --test test/browser-session-launcher.test.js test/browser-session-context.test.js test/browser-session-launcher-client.test.js`
- `node --test test/live-dashboard-plugin-contract.test.js test/plugin-contract.test.js`
- `npm test`