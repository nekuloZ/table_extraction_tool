# Wave 4 基线证据

采集时间：2026-08-30

## 代码与工作树

- 基线提交：`bd60727 chore(release): bump version to 1.1.231`。
- Wave 4.a 当前入口：`frontend/dashboard/src/views/CompetitorsView.jsx`。
- 工作树存在先前未跟踪文件；本审查未读取、修改或归属它们。
- 本轮开始前唯一跟踪文件改动为路线图中新增的 Wave 4.a 审查切片。

## 已确认的责任边界

| 事实 | 证据 |
| --- | --- |
| 分析与采集管理为同一路由的两个本地 Tab | `CompetitorsView.jsx`：`activeTab` 默认为 `analysis`，`collection` 分支渲染 `CompetitorCollectionManagement` |
| 分析页读取 profiles、sessions、collection targets | `CompetitorsView.jsx`：`GET /api/competitors/profiles`、`GET /api/competitors/sessions`、`GET /api/competitors/collection/targets` |
| 采集管理使用独立 dashboard/read model | `CompetitorCollectionManagement.jsx`：`GET /api/competitors/collection/dashboard`；模块文档将 route、service、presentation、read-model 分层 |
| 分析表已复用唯一父子表组件 | `CompetitorsView.jsx`：`DataTable tableId="competitor-analysis"`；`competitorTableModel.js` 输出父行与 `detailRows` |
| 采集状态机不是分析页事实 | `docs/modules/competitor-collection.md` 与 `docs/data-contract.md` 定义任务、投影与证据保留语义 |

## Discovery 发现

1. `CompetitorsView` 同时承担读取、表格列定义、分析状态、危险删除动作和 Tab 壳，变化边界过大。
2. collection targets 请求失败会被转换为空数组；profiles/sessions 已成功时页面进入 success，无法向用户说明分类信息不完整的 `partial` 状态。
3. 分析视图尾部仍保留 `false && <CompetitorTaskDrawer ...>` 的不可达旧抽屉代码；它不应随新的分析组件继续扩散，是否删除须列入最小 Delivery Slice 并以契约测试保护。
4. 现有模型测试覆盖父子证据、缺字段、未归类、待补详情、筛选与排序；尚未证明刷新失败、部分读取失败和 Tab 往返状态的可恢复语义。

## 已执行验证

```text
node --test test\competitors-frontend-contract.test.js test\competitor-runner-contract.test.js
17 passed, 0 failed
```

该结果只证明当前字符串/模型契约基线，不替代浏览器状态验收或真实终端验收。

## Wave 4 共享能力架构审查

### 已验证的结构

- `src/routes/browser-session-containers.js` 只将 HTTP 请求适配到 service，没有写入连接、租约或终端业务规则。
- `src/domain/browser-session-container.js` 集中限制容器模式、来源类型、业务范围与运行页面白名单；service 负责授权、归属、租约、迁移和提交前校验；repository 保持 SQL 与原子绑定策略。
- `scripts/browser-session-native-host.js` 以长度前缀 JSON 暴露受限动作；`scripts/browser-session-launcher.js` 只在 `127.0.0.1` 提供容器操作并限制可打开地址。
- `desktop/collector/` 已将 bridge、storage、polling、recovery、outbox、terminal session registry 从 runtime 入口拆出。`collector-runtime.js` 仍是装配和生命周期入口，不应在 Wave 4.a 改动。
- 插件、Native Host、终端与服务端均显式维护会话协议版本；同行独立会话禁止认领普通数据连接。

### 已执行验证

```text
node --test test\browser-session-container-domain.test.js test\browser-session-container-service.test.js test\browser-session-container-route.test.js test\browser-session-connection-binding.test.js test\browser-session-connection-reservation.test.js test\browser-session-device-lease.test.js test\browser-session-native-host.test.js test\browser-session-launcher.test.js test\collector-runtime.test.js test\collector-runtime-split-contract.test.js test\browser-sessions-frontend-contract.test.js
94 passed, 0 failed
```

### 审查判断

- 当前代码未出现需要先修复的 Wave 4 共享能力架构阻塞项。
- 真实安装包、扩展、终端和在线设备的版本分布仍为 `unknown`；它是共享能力变更的物理验收门禁，不阻塞 Wave 4.a 的纯前端 Delivery Slice。
- 不建议以“文件很大”为由重写 launcher、runtime 或插件入口。它们已有按职责拆出的协作模块；无行为需求的机械拆分违反 YAGNI，并会扩大协议回归面。
## Wave 4.a Delivery 实施记录

- `CompetitorsView` 已收敛为 Tab/工作面装配壳；分析面板在切换至采集管理时以 `hidden` 保持挂载，筛选、排序、展开和最近一次成功数据不会因 Tab 往返丢失。
- 新增 `competitors/analysis/`：数据 hook 用 `Promise.allSettled` 区分核心读取失败、targets 分类读取失败和后台刷新失败；表格列与展示 cell 保持为分析专属组件。
- 分析区移除 profile 删除、全量清空和不可达旧采集抽屉；采集管理仍保留原有删除同行目标入口。
- 更新三个相关前端契约测试的断言边界；未修改采集管理、API、终端、插件、数据模型或指标口径。

## Wave 4.a 浏览器验收

- 本地演示页：`http://127.0.0.1:27920/#/competitors`；未连接真实后端，未触发采集、写入或部署。
- 成功路径：在 `1440x1000` Light、`1440x1000` Dark、`900x1000` Dark 和 `390x844` Dark 取得截图。窄屏保留横向滚动提示与固定比较对象；Light/Dark 未见布局或对比度问题。
- 交互路径：真实点击验证“只看待处理”、折叠全部、字段排序、刷新、进入采集管理再返回；筛选、排序、折叠和已有证据均被保留。采集管理 Demo 的不支持 dashboard 提示为既有 out-of-scope 行为，本切片未改动。
- 六态：`loading`、`initial_error`、`empty`、`success`、`partial` 和 `stale` 均由 Demo scenario/内存态驱动并在浏览器呈现。`partial` 仅拒绝 targets 分类读取，资料/场次仍显示；`stale` 仅在已有成功数据后拒绝刷新，列表保持可用并显示重试提示。
- 控制台：0 errors；唯一 warning 是第三方 `React Router` v7 future flag 提示，非本切片新增错误。
- 截图证据：`output/playwright/wave4analysis-desktop-light-success.png`、`wave4analysis-mobile-dark-pending-sorted.png`、`wave4analysis-loading.png`、`wave4analysis-desktop-initial-error.png`、`wave4analysis-empty.png`、`wave4analysis-partial.png`、`wave4analysis-stale.png`。

## 2026-08-31 日级运营账本当前证据

- 当前 HEAD 为 `793f325 chore(release): bump version to 1.1.236`；日级运营账本改动仍未提交。受影响的跟踪文件为 `CompetitorAnalysisWorkspace.jsx`、`competitorAnalysisTable.jsx`、`competitorTableModel.js` 与 `test/competitors-frontend-contract.test.js`。
- 本机只读预览连接返回：11 位达人、592 场直播、11 个采集目标且均有已确认实际品类；最新开播为 `2026-08-30 20:30:20`（Asia/Shanghai）。
- 以该日期锚定：近 7 天为 `2026-08-24` 至 `2026-08-30`、10 位达人/73 场/7 个自然日；近 30 天为 `2026-08-01` 至 `2026-08-30`、11 位达人/345 场/30 个自然日。

## 2026-09-02 发布历史校正与当前视觉基线

本节补充历史证据，不回写或伪造 2026-08-30 的发现与计数。

- 已部署基线：`1.1.253` / `ae57383`。此前已完成父表时段单场均值、顶部按时间与实际品类联动、日级环比和三态排序的功能发布。
- 该发布**不等于视觉验收通过**：上线后的截图显示共享 `DataTable` 与手写日级证据表未形成统一的运营账本视觉契约，表头、边框和排序图标存在回退风险。
- 当前候选只补修前端展示：`DataTable` 的 opt-in `operating-ledger` profile 及同行子表共享 token；不修改 API、数据模型、指标公式、采集管理或数据库。
- 新发布只能以本轮生成的固定 Demo 截图、用户确认、发布 manifest、`VERSION.deploy`、健康检查及线上交互截图作为证据；在此之前不得把 `1.1.253` 的功能发布记录延伸为本轮视觉补修已上线。
- `resolveCompetitorAnalysisTimeRange` 与 `analysisDayKey` 定义上海自然日；`buildCompetitorDailyComparisonGroups` 同日聚合并比较前一日；`buildCompetitorLatestDayRows` 令父行展示最近开播日；`buildCompetitorDailyTrendRows` 计算连续双升。
- 上述数量是动态设计样本，不是 fixture；本轮没有提交、部署、迁移、API 写入或采集操作。

## 2026-08-31 本轮验证结果

- `node --test test/competitors-frontend-contract.test.js`：22 passed，0 failed。
- `npm run build:dashboard`：通过；仅有既有 bundle size 提示。
- `git diff --check`：通过；无空白错误。
- 未提交、未部署；浏览器真实数据预览的既有证据文件仍保留在工作树，未在本轮改动或删除。
