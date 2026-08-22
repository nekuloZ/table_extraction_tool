---
title: 浏览器会话代理分发与升级指南
date: 2026-07-11
status: accepted
scope: browser-session-agent
---

# 浏览器会话代理分发与升级指南

> 适用场景：内网使用，同时在线不超过 5 人，暂不强制 HTTPS。

## 打包

在开发/发布机器上执行：

```powershell
npm run package:browser-session-agent
```

输出目录为 `dist/browser-session-agent/`，包含：

- `node.exe`：内置 Node.js 运行时
- `browser-session-agent.js`：代理主程序
- `browser-session-launcher.js`：容器启动逻辑
- `browser-session-native-host.js`：Chrome/Edge Native Messaging Host
- `browser-session-workstation.js`：本机工作站配置
- `collector-runtime-client.js`：采集终端运行时桥接
- `install-browser-session-agent.cmd`：安装脚本
- `repair-browser-session-config.cmd`：本机容器配置诊断与修复
- `uninstall-browser-session-agent.cmd`：取消注册脚本
- `extension/`：与本包一起发布的页面采集扩展

`VERSION.txt` 是 Agent 版本；`extension/manifest.json` 与扩展内容脚本中的
`BROWSER_EXTENSION_VERSION` 必须相同。不要把已发布包的版本号复用于不同字节的
Agent 或终端安装包。

## 完整本机交付物

一次发布包含三个独立但版本关联的文件：

1. 页面采集扩展：`extension/`，由 `manifest.json` 标识版本。
2. 浏览器会话代理：`dist/browser-session-agent/` 及其压缩包，`VERSION.txt` 标识版本。
3. 采集终端：执行 `npm run package:collector` 生成
   `dist/collector/直播工作台采集终端 Setup <terminal-version>.exe`。

终端与 Agent 都必须从同一工作树构建，并各自内嵌同一份 `extensions/qianchuan-material-capture`。
`dist/` 是发布产物目录，不提交到 Git；发布记录应保存三个版本和 SHA-256。

## 分发给同事

1. 将 `dist/browser-session-agent/` 整个目录压缩为 zip，文件名同时写明 Agent 与扩展版本。
2. 发送给同事并解压到任意目录（例如桌面）。
3. 同事双击 `install-browser-session-agent.cmd`。

安装脚本会：

- 复制代理文件到 `%LOCALAPPDATA%\BrowserSessionAgent`
- 为 Chrome 注册当前用户的 Native Messaging Host
- 代理由 Chrome 在插件请求账号会话时按需启动，不创建常驻服务或登录启动任务

代理通过 Chrome Native Messaging 工作，不监听 `127.0.0.1` 端口。

## 验证安装

同事打开插件弹窗的「浏览器会话」区域，应看到：

- 状态显示「已连接」
- 当前会话显示当前 Profile 的真实名称与模式
- 可新建“独立账号会话”；首次打开会先进入抖店同行采集初始化并写入独立 Profile 身份

若显示「未启动」，请检查：

1. Chrome 地址栏打开 `chrome://extensions`，确认页面采集插件已重新加载。
2. 重新运行 `install-browser-session-agent.cmd`，确认当前 Windows 用户可写入注册表。
3. 是否被杀毒软件误拦截；可重新运行安装脚本观察错误。

独立账号会话删除时若提示正在使用，请先关闭该会话对应的 Chrome 窗口；默认共享浏览器固定保留，不能删除。

## 抖店同行采集发布验收

本链路的职责边界是：采集终端管理本机抖店 Profile 和登录态；工作台管理同行目标、品类、补抓任务和结果；插件只在终端指定容器内读取页面证据并执行页面操作。

每次发布浏览器会话代理、终端或插件后，按以下顺序验收：

1. 在发布机执行 `npm run package:browser-session-agent`，确认 `dist/browser-session-agent/extension/manifest.json` 的插件版本与源码一致。
2. 在采集电脑重新运行 `install-browser-session-agent.cmd`，并在 `chrome://extensions` 或 `edge://extensions` 重新加载该安装包内的 `extension/`。
3. 打开最新 Electron 采集终端，创建一个抖店会话并点击“登录”。它应只打开该独立 Profile 的 `buyin.jinritemai.com` 精选联盟入口。
4. 在该窗口完成抖店登录，停留在精选联盟、商家罗盘或抖店首页均可；终端应把会话显示为“已登录 / 可用”。未知页面、访问受限或插件暂时不可用不能被显示为“需重新登录”。
5. 回到 Web 的“同行目标”，刷新可用会话。刚确认的会话应可被选择；Web 不应出现创建 Profile、绑定插件或确认登录态的操作。
6. 新建或编辑同行目标，选择类目能力已确认的会话及其可用平台类目，点击“发布补抓”。在“运行记录”中确认排队、领取、成功或可行动失败原因；刷新后状态仍一致。

出现异常时先保留终端窗口和运行记录的时间点，再检查插件版本、终端包版本和对应会话的容器 ID；不要通过 Web 手工改写会话状态。

## 数据连接闭环绑定流程

“连接”保存的是业务归属（数据来源、直播间、账号）与本机浏览器会话的关系，不保存 Cookie、密码或 Profile 路径。

### 默认浏览器

已在当前 Chrome 登录正确账号时，在页面右侧抽屉选择“添加”，确认平台、直播间和账号后点击“连接当前页”。

### 独立会话三步向导

1. **预留数据连接**：选择平台、直播间、账号，以及“已有独立会话”或“新建独立会话”。
2. **绑定独立会话**：系统打开受控 Chrome Profile；该窗口中的扩展自动识别一次性链接并认领预留连接，不需要复制配对码。
3. **连接实际页面**：在独立会话中登录正确平台账号并打开目标页面，扩展保存实际页面 URL 后向导进入“已完成”。

向导只在原抽屉可见且页面处于前台时每 2 秒检查一次，进入完成态、抽屉关闭、页面转入后台或超过 10 分钟后停止。等待扩展超过 30 秒会显示安装/重载帮助；配对过期或认领失败可在同一个 Profile 内重试，不会新建第二个会话。

关闭抽屉、刷新工作台或重启本机会话代理后，再次编辑同一条未完成连接会从 Native Host 与服务端事实恢复状态。“取消本次设置”只终止当前绑定意图；“解除绑定”只解除业务连接归属；两者都不会删除 Profile 或清除登录态。

约束：一个会话最多绑定一个抖音罗盘连接、可绑定多个巨量千川连接；抖店不能与罗盘或千川共用会话。
## 运营授权流程

1. 同事安装插件和浏览器会话代理后，代理会在 `%LOCALAPPDATA%\BrowserSessionAgent\workstation-identity.json` 创建稳定电脑身份。
2. 该电脑任意浏览器/Profile 首次登记后，运营在工作台侧边栏进入「电脑授权」页面。
3. 找到对应电脑，点击「授权」。授权操作针对整台电脑，不针对单个浏览器。
4. 同一台电脑后续安装插件或新增 Profile 时自动继承授权，无需重复处理。
5. 电脑父行可展开查看浏览器实例、会话容器、插件版本和最近活跃时间。

需要下线某台电脑时，运营点击「撤销」。该电脑上的全部浏览器实例都会停止续租和结构化提交。

## 升级

当前版本没有自动更新机制。升级时：

1. 重新执行 `npm run package:browser-session-agent`。
2. 将新的安装包发给同事。
3. 同事先在默认浏览器的 `chrome://extensions` / `edge://extensions` 重新加载页面采集插件，再运行 `install-browser-session-agent.cmd`。安装脚本更新程序文件，但不会覆盖电脑身份文件和已有 Profile。
4. 旧版按浏览器实例授权的数据会在该实例首次重新登记时并入电脑授权，连接归属和租约一并迁移。

## 安全说明

- 代理不读取、不复制、不上传 Cookie、密码、token 或浏览器 Profile 路径。
- 工作台只保存非敏感容器信息、电脑凭据哈希和浏览器实例诊断信息。
- 由于当前场景为内网且使用人数少，暂不强制 HTTPS；电脑凭据仅用于服务端连接归属和并发校验，不构成网络级身份认证。
- 每个「数据来源 + 直播间 + 账号」连接同一时间只能由一台已授权电脑提交；其他电脑只能等待租约释放或由原归属容器显式迁移。

## 故障排查

| 现象 | 可能原因 | 处理 |
|------|---------|------|
| 插件显示「浏览器会话代理未启动」 | 代理未安装或未运行 | 重新运行 `install-browser-session-agent.cmd` |
| 插件显示「工作台尚未部署浏览器会话代理接口」 | 后端未启动或网络不通 | 检查工作台 `/health` 和同事能否访问工作台 |
| 保存连接提示「当前页面未检测到账号」 | 页面未登录或登录账号与连接不一致 | 确认已登录正确的罗盘/千川账号 |
| 提交提示「没有有效采集租约」 | 电脑未授权或租约过期 | 到工作台「电脑授权」页面授权或稍等心跳续租 |
| 提交提示「正由另一台已授权电脑采集」 | 连接已被其他电脑占用 | 在原归属浏览器中迁移连接，或等对方释放 |
