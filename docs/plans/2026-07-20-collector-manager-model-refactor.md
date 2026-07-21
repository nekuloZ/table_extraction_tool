---
title: 采集终端「本机管理器」模型重构设计
date: 2026-07-20
status: draft
scope: competitor-collection-v2
---

# 采集终端「本机管理器」模型重构设计

## 一、背景：为什么重构

2026-07-20 灰度同行采集会话 v2 时，同一链路在半天内出现三种互不相关的静默失败：

1. 浏览器会话代理版本过旧 → 插件无法打开会话（版本无管理）。
2. 采集终端为旧进程 → 插件调用 v2 桥接 404「本机采集桥接接口不存在」（终端无版本自检）。
3. 容器窗口被关闭 → 任务已领取但无人执行，终端干等 12 分钟记 `RUNTIME_UNAVAILABLE`，Web 只显示「等待首次任务」（执行环境无存活管理）。

共同根因不是某个 bug，而是**管理关系倒挂**：

- 终端向服务端领取任务后，不掌握执行是否发生，只能被动等待；
- 插件靠 tab 加载完成事件「碰巧」触发领取，无人确认它是否在场、版本是否匹配；
- 任何一环断掉，其余环节无感知，任务挂到超时。

## 二、目标模型

```
服务端（业务大脑）      配置、排程、run 状态机、补账/missed、证据、审计
      │  ① 领取任务（唯一领取方）
终端（本机管理器）
  ├─ 资源管理：窗口/插件/代理的存活与版本；死了重开；版本不符报 needs_upgrade
  ├─ 任务管理：领取 → 分派给执行器 → 跟踪进度 → 失败兜底重试
  ├─ 状态汇报：每一阶段回写服务端，Web 可见任务卡在哪一环
  └─ 不做：页面 DOM 抓取
      │  ② 分派（终端主导，执行器被确认在场）
插件（页面执行器）
  ├─ 只做：在指定页面按适配器抓数据，返回结构化结果 + 最小证据
  ├─ 被动：被分派才动；领取时上报自身版本/协议
  └─ 保留：绑定向导、v1 数据连接
Native Host（设备桥）   只做：进程启停、native 消息通道、工作站身份
```

执行器可替换：终端面向「执行器接口」分派，插件是第一执行器；未来可加 CDP 执行器（见「不在范围」）。

## 三、流程对比

### 现状（倒挂）

```
终端: claim run ── openContainer ──► [窗口]   …然后干等 12 分钟
插件: tab complete(碰巧) ──► takeNextCollectionTask ──► 抓取 ──► 回报
     ↑ 插件不来，终端不知道；窗口死了，无人重开
```

### 目标（终端主导）

```
终端: claim run
      → openContainer（环境就绪）
      → 等待执行器确认（T=90s）
          ├─ 插件来领取（上报版本/协议）→ dispatched → capturing → reported
          ├─ 超时 → openContainer 重开一次 → 再等 90s
          └─ 仍超时 → fail=executor_unavailable + 会话置需处理（立即，不等 12 分钟）
插件: 被分派才执行；版本不符 → fail=needs_upgrade + 会话 needs_upgrade
```

## 四、核心设计决策

### D1 分派通道：确认-恢复制（推荐），暂不做真 push

保持现有通道：插件 → native messaging → Native Host → 终端桥接（17892）。

- 插件侧：保留 tab complete 触发，另加绑定容器内的定时轮询（chrome.alarms，30s 下限可接受，07:00 批处理与手动补抓均不受影响）。触发即向桥接请求任务——领取动作改为「响应分派」语义，并携带 `pluginVersion + protocolVersion`。
- 终端侧：claim 后启动**分派确认倒计时 90s**。插件在窗口打开后正常会在数秒内来领；90s 未到即视为执行环境异常，进入 D2 恢复。

不做真 push（native host 经 connectNative 长连接下推 / 桥接长轮询）的理由：MV3 service worker 随时可被回收，长连接保活成本高、收益小；确认-恢复制已覆盖今天的全部失败模式。列为后续可选优化。

### D2 执行环境恢复：重开一次，然后快速失败

分派超时 → 终端 `openContainer` 重开窗口一次 → 再等 90s → 仍无执行器 → 立即 `fail=executor_unavailable`（可重试语义），并在会话上标记需处理。替代现在的 12 分钟干等。12 分钟总任务超时仅保留给真正的抓取阶段。

### D3 执行器版本与协议管理

插件领取任务时携带 `pluginVersion + protocolVersion`。终端校验：

- 协议主版本不符 → `fail=needs_upgrade`，同时会话状态置 `needs_upgrade`（服务端已有该状态与健康桶）；
- 版本过旧但协议兼容 → 允许执行，结果中记录版本（观测用）。

### D4 状态汇报：run 增加 progress 阶段

run 增加 `progress` 字段：`claimed → environment_ready → dispatched → capturing → reported`（失败时附带 `failedAt` 阶段）。终端在每次迁移时随已有 claim/complete/fail 载荷回写服务端，不新增端点。Web「计划与下一步」列展示当前阶段文案（如「插件执行中」「等待插件接入」）。

### D5 执行器接口

终端内部定义执行器接口：`accept(task) → outcome`。插件执行器走现有桥接；接口为将来 CDP 执行器留位，本次不实现。

## 五、改动清单（按组件）

| 文件 | 改动 |
|------|------|
| `desktop/collector/collector-runtime.js` | 分派确认倒计时 + 超时重开 + 快速失败；执行器版本校验；progress 回写；执行器接口抽象 |
| `extensions/qianchuan-material-capture/background.js` | 领取触发改为 tab 事件 + 定时轮询；领取携带版本/协议；清理诊断标记 `_sourceTypeFilledBy` |
| `extensions/qianchuan-material-capture/browser-session-launcher-client.js` | takeNextCollectionTask 载荷加版本字段（透传） |
| `scripts/browser-session-native-host.js` | 透传新字段（转发层，无业务逻辑） |
| `src/services/competitor-collection-service.js` | 接收并持久化 progress / 执行器版本；needs_upgrade 映射；executor_unavailable 语义 |
| `src/db/repositories/competitor-collection-repository.js`（+`src/db/migrations.js`） | run 表加 `progress`、`executor_info` 列（兼容字段，旧数据可读） |
| `src/routes/competitor-collection.js` | 领取/完成/失败载荷透传新字段 |
| `frontend/dashboard/src/competitors/collection/CompetitorCollectionManagement.jsx` + `collectionModel.js` | 「计划与下一步」展示 progress 阶段；会话行展示执行器版本异常 |
| `test/collector-runtime.test.js`、`test/competitor-collection-*.test.js` | 新增分派超时/重开/快速失败/版本校验/进度回写用例 |

共 9 个源文件，触及复杂度上限。说明：改动全部沿既有层边界展开，不引入新服务/新类；前端与状态汇报是本重构的核心收益（可观测性），不裁。

## 六、失败模式对照表

| 失败模式 | 现状表现 | 重构后 |
|----------|---------|--------|
| 容器窗口被关/未开 | 干等 12 分钟超时 | 90s 未分派 → 重开 → 再 90s → 立即失败并标记会话 |
| 插件未加载/SW 死 | 同上 | 同上（恢复路径一致） |
| 插件版本过旧 | unsupported_source 或静默 | 领取即 fail=needs_upgrade，会话可见 |
| Native Host 未安装/过旧 | 打开会话失败（已有提示） | 不变（绑定路径已有显式错误） |
| 登录失效 | login_required，暂停会话（已有） | 不变 |
| 07:15 边界 | 可重试错误只在窗口内重试（已有） | 不变；快速失败释放的重试额度更早可用 |
| 会话属另一台电脑 | 409（已有） | 不变 |

## 七、测试计划

单元/集成（node --test）：

- 终端：分派确认超时 → 触发重开 → 二次超时 → executor_unavailable；插件按时领取 → 正常流转；版本不符 → needs_upgrade；progress 每次迁移回写。
- 服务端：progress/executor_info 兼容读写（旧记录无字段可读）；needs_upgrade 映射到健康桶。
- 插件：领取载荷含版本/协议；静态契约断言（沿用现有源码断言风格）。

端到端（本机灰度）：

1. 正常路径：手动补抓 → 窗口自动打开 → 插件领取 → Buyin 搜索/详情 → 结果入库，各 progress 阶段可见。
2. 关窗路径：领取后立刻关窗 → 90s 内重开 → 执行完成；再关 → 快速失败 executor_unavailable。
3. 版本路径：旧插件领取 → needs_upgrade + 会话标记。

## 八、兼容与灰度

- 数据库：新列可空，旧记录兼容读取；迁移只加列。
- 协议：不升主版本（字段为增量）；旧插件领取不带版本字段时按「未知版本」记录并允许执行（灰度期宽容），正式后收紧。
- 顺序：服务端（progress 兼容）→ 终端 → 插件。每一步独立可回滚。
- 现场清理：本次重构落地前，先清掉 background.js / content-script.js 里的临时诊断标记。

## 九、不在范围

- CDP 执行器实现（终端直驱浏览器）：作为执行器接口的第二实现预留，单独立项评估。
- 真 push 分派通道（connectNative 长连接 / 长轮询）。
- 多会话并行采集（维持会话级串行）。
- 罗盘榜单 DOM 适配器验证（已有 `dom_adapter_unverified` 显式失败态，需在真实页面采样后单独完成）。

## 十、工作量估计

- 终端改动：M（1 天内）。
- 服务端 + 迁移：S。
- 插件 + Native Host：S。
- 前端：S。
- 测试：S–M。
