---
status: APPROVED_FOR_IMPLEMENTATION
date: 2026-07-23
feature: browser-session-profile-bootstrap-fix
supersedes: []
related:
  - docs/plans/2026-07-20-competitor-collection-doudian-session-refactor-design.md
  - docs/browser-session-agent-deployment.md
---

# 独立浏览器会话身份初始化修复

## 问题与目标

独立 Chrome Profile 启动后，扩展的 `chrome.storage.local` 是空的。
`getBrowserSessionContext()` 因而创建 `shared-default-browser`，使“吹风机”等独立抖店会话被错误显示为默认浏览器，且无法安全绑定同行采集会话。

目标：空的独立容器首次打开时，先完成一次本机一次性配对，持久化该容器自己的 `containerId`，随后打开精选联盟达人广场。已有通用罗盘/千川会话不能被改写为抖店会话。

## 已确认决策

| ID | 决策 | 结果 |
| --- | --- | --- |
| D1 | 初始化方式 | 显式 `profile_bootstrap` 配对，不通过空业务字段猜测。 |
| D2 | 发布边界 | 默认插件、内置插件、Agent 包同步升级。 |
| D3 | `buyin` 路由 | 仅作为同行启动/配对站点，不加入通用页面来源。 |
| D4 | 协议识别 | `purpose` 为受限持久化枚举。 |
| D5 | 打开分流 | pending 通用配对 → 已连接页面 → 空容器 bootstrap。 |
| D6 | 自动化测试 | 使用可行为验证的纯模块和 Node 测试。 |
| D7 | 旧意图迁移 | 缺失 `purpose` 一律按 `connection_binding`。 |
| D8 | 多页面连接 | 多连接时由用户选择，不取数组第一项。 |
| D9 | 版本兼容 | 用 capability 协商并返回 `agent_upgrade_required`。 |
| D10 | 重复完成 | `containerId + code` 容器级幂等。 |
| D11 | 真浏览器验收 | Windows 本机真实 Profile 验收进入发布门禁。 |

## 不变量与状态机

```text
独立 Profile 首次打开
  └─ profile_bootstrap (pending + code)
       ├─ valid code + purpose=profile_bootstrap
       │    └─ 写 chrome.storage.local.containerId
       │         └─ 跳转 buyin 达人广场
       ├─ 相同 code 再次完成 ──▶ 返回同一成功结果
       └─ 过期 / 不同 purpose / 不同 code ──▶ 拒绝，不改写上下文

通用连接配对
  └─ connection_binding
       └─ 保持现有 verify → claimConnection → 页面跳转链路
```

`profile_bootstrap` 只初始化本机扩展上下文，不登记页面连接、不读取 Cookie、不改变同行会话服务端状态。抖店访问账号仍由用户在该独立窗口登录后显式绑定。

## 实施步骤

### 1. Native Host：持久化配对用途与能力

修改 `scripts/browser-session-launcher.js` 与其打包副本：

- 定义 `PAIRING_PURPOSES = { profile_bootstrap, connection_binding }`。
- `normalizeBindingIntent()` 保存并校验 `purpose`；缺失值默认 `connection_binding`，保证历史 pending 连接升级后不跳转精选联盟。
- `beginPairing()` 仅接受受限用途；未知值返回明确错误。
- `verifyPairing({ containerId, code, purpose })` 验证 code、purpose、过期状态；同一已验证 code 返回同一容器，不重新创建意图或重新认领。
- `health()` 返回 `capabilities.profileBootstrap: true`；旧 Agent 不具备该能力时由插件显示 `agent_upgrade_required`。

### 2. 插件：将 bootstrap 与通用连接配对拆开

新增轻量纯模块 `extensions/qianchuan-material-capture/browser-session-profile-bootstrap.js`：

- 构造并识别 `profile_bootstrap` intent。
- 完成流程固定为 `verifyPairing → saveBrowserSessionContainerContext → updateTab(targetUrl)`。
- 不调用 `claimLiveDashboardConnection`，不修改通用连接状态。
- 提供纯 `resolveContainerOpenAction()`，便于行为测试打开分流。

修改 `background.js`：

- 保留 `BROWSER_SESSION_START_URLS` 仅含 `compass`、`qianchuan`。
- 新增同行专用 `COMPETITOR_COLLECTION_START_URL = https://buyin.jinritemai.com/dashboard/servicehall/daren-square` 和独立的允许配对站点集合。
- 创建 popup 中的空独立会话、或打开没有 pending 通用配对且没有页面连接的独立会话时，发起 `profile_bootstrap`，先到受信工作台 `/browser-session-pair?site=buyin`。
- `completeBrowserSessionPairing()` 按 `purpose` 分流：`profile_bootstrap` 走新模块，`connection_binding` 保留现有编排器。
- 完成去重 key 改为 `containerId + code`；重复完成必须返回同一结果。
- `BROWSER_SESSION_CONTAINER_OPEN` 的分流规则：
  1. pending `connection_binding`：恢复原配对页；
  2. 一个通用连接：打开该连接页；
  3. 多个通用连接：返回待选择项，不启动浏览器；
  4. 无通用连接：启动 `profile_bootstrap`。

修改 `content-script.js`：

- 本地工作台配对页接受 `site=buyin`，但不得把它渲染回通用连接来源选择器。

修改 `popup.js` / `popup.html`：

- 在 Agent capability 缺失时显示明确升级步骤，并禁用同行会话创建/打开动作。
- 当打开结果要求选择多条通用连接时，展示平台、直播间、账号的紧凑选择器；用户选择后携带 `sourceId` 重试打开。
- Bootstrap 成功文案明确说明“已初始化【会话名】，正在打开精选联盟”；禁止继续显示“默认浏览器”。

### 3. 发布包与文档

- 提升 `manifest.json`、`BROWSER_SESSION_AGENT_PACKAGE_VERSION` 和 Native Host protocol/capability 版本。
- 运行 `npm run package:browser-session-agent`，确保 `dist/browser-session-agent/extension/` 含新插件。
- 更新 `docs/browser-session-agent-deployment.md` 与包内 `README.txt`：默认 Chrome 重新加载新 `extension/` 目录，随后重新运行 `install-browser-session-agent.cmd`；两者都不覆盖 Profile、Cookie 或电脑身份。

## 测试计划

```text
Native Host
  ├─ profile_bootstrap purpose 被保存并可读取
  ├─ 历史无 purpose intent → connection_binding
  ├─ 相同 code + purpose 重试 → 同一容器
  ├─ code 过期 / purpose 不同 / purpose 未知 → 拒绝
  └─ health.capabilities.profileBootstrap

插件纯行为
  ├─ bootstrap：verify → save context → buyin 跳转
  ├─ bootstrap 绝不 claimConnection
  ├─ 通用 connection_binding 保持 claimConnection
  ├─ pending 通用配对优先恢复
  ├─ 单连接直接打开 / 多连接要求选择
  └─ 空容器只走 bootstrap

真实 Profile（Windows 发布门禁）
  ├─ 临时 isolated Profile 加载内置扩展
  ├─ 完成 workbench pairing code
  ├─ 重启浏览器与扩展 Service Worker
  └─ 断言 chrome.storage.local.containerId 仍为目标容器
```

新增 `npm run verify:browser-session-profile-bootstrap`：仅 Windows 发布机执行。它使用临时 Profile 和内置扩展，不需要抖店真实登录；Node 单测继续承担 CI 覆盖。

## 失败模式与处理

| 失败模式 | 防护 | 用户可见结果 |
| --- | --- | --- |
| 旧 Agent 不认识 capability | capability 检查 | “请更新浏览器会话代理”，不再伪装默认浏览器。 |
| 旧 pending 通用连接 | purpose 缺失默认通用连接 | 恢复原配对页。 |
| code 过期或被篡改 | Native Host 校验与 TTL | 配对页显示重试，不跳业务页。 |
| 多 Tab 重复完成 | 容器级幂等 key | 两页都得到同一成功结果，不二次认领。 |
| 多通用连接 | 显式选择 `sourceId` | 不随机打开页面。 |
| 本机组件混装 | 插件、内置扩展、Agent 包同步版本门禁 | 提示重新加载/安装，而非进入错误分支。 |

## What already exists

- `beginPairing`、`verifyPairing`、`saveBrowserSessionContainerContext` 已提供一次性配对与本机上下文写入能力，本次复用它们。
- `BrowserSessionBindingOrchestrator.completePairing` 已正确处理通用页面连接认领，本次不重写该链路。
- `preferredBrowserSessionUrl`、Native Host 容器清单和服务端连接事实可用于打开分流。
- Agent 打包脚本已复制内置扩展并保留 Profile；本次只加入版本与能力校验。

## NOT in scope

- 不新增服务端数据库表、同行采集 run/session 状态或 Cookie 上传逻辑。
- 不为多页面连接增加自动“最后使用”排序；本期由用户显式选择。
- 不实现本机组件静默自动更新；当前部署模型仍要求重新加载插件与重新运行安装包。
- 不改变同行任务的 `buyin/compass` 执行路由与 12:00–12:15 调度窗口。

## 并行化

| Step | 模块 | 依赖 |
| --- | --- | --- |
| A | `scripts/` Native Host 与打包 | — |
| B | `extensions/` bootstrap、背景、popup | A 的 capability/purpose schema |
| C | `test/` Node 行为与打包测试 | A、B |
| D | Windows 真实 Profile 验收与发布文档 | A、B、C |

执行顺序：先完成 A；随后 B；C 可在 B 接口定稿后并行准备；最后执行 D。没有适合独立合并的并行代码工作流，核心修改共享同一配对协议。

## Implementation Tasks

- [x] **T1 (P1, human: ~2h / CC: ~15min)** — Native Host — 持久化 `purpose`、历史默认值、capability 与容器级幂等验证。
  - Surfaced by: Architecture D1/D4/D7/D9/D10。
  - Files: `scripts/browser-session-launcher.js`, `scripts/browser-session-native-host.js`, `scripts/package-browser-session-agent.js`。
  - Verify: `npm test` 中的 launcher/native-host 测试。
- [x] **T2 (P1, human: ~2h / CC: ~20min)** — 插件配对 — 实现 `profile_bootstrap` 完成分支、buyin 专用路由和打开分流。
  - Surfaced by: Code Quality D3/D5。
  - Files: `extensions/qianchuan-material-capture/background.js`, `content-script.js`, 新 bootstrap 模块。
  - Verify: bootstrap 行为测试与通用连接回归测试。
- [x] **T3 (P1, human: ~1h / CC: ~10min)** — Popup — 增加升级阻断、初始化反馈和多通用连接选择。
  - Surfaced by: Architecture D2/D8/D9。
  - Files: `popup.js`, `popup.html`。
  - Verify: popup 合同测试和手工交互检查。
- [x] **T4 (P1, human: ~2h / CC: ~20min)** — 验收门禁 — 覆盖 purpose、错误、幂等、真实 Profile 重启与打包升级。
  - Surfaced by: Test Review D6/D11。
  - Files: `test/browser-session-*.test.js`, `scripts/verify-browser-session-profile-bootstrap.js`, `package.json`。
  - Verify: `npm test`、Windows `npm run verify:browser-session-profile-bootstrap`、`npm run package:browser-session-agent`。
- [x] **T5 (P2, human: ~20min / CC: ~5min)** — 运维文档 — 更新本机升级与恢复说明。
  - Surfaced by: Release D2。
  - Files: `docs/browser-session-agent-deployment.md`。
  - Verify: 新包 `README.txt` 与部署文档一致。

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Codex Review | Outside voice | Independent 2nd opinion | 1 | CLEAR | 5 risks, all incorporated as D7–D11 |
| Eng Review | `/plan-eng-review` | Architecture & tests | 1 | CLEAR | 11 decisions, 0 unresolved critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | Popup scope limited to a connection picker and recovery feedback |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

**VERDICT:** ENG CLEARED — ready to implement after the planned Windows Profile release gate is available.

NO UNRESOLVED DECISIONS
