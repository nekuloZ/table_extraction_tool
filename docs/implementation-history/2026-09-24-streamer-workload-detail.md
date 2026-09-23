# 主播 T5：独立人事详情与实际工作量

日期：2026-09-24。状态：本地核心链路与最终回归已通过；未部署。整个生命周期升级尚未完成。

## 边界与交付

- 实施树：`.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，基线 `131d158`；保留已有各批 WIP，未提交或整理掉用户改动。
- 本批直接完成可见闭环：管理页稳定 ID 入口 → 独立详情 → 日期范围 → 完整天数/时长/待核对小计 → 分页原始单据；原经营分析仍独立可访问。不是单独发布后端。
- 合作历程可查看、按已核实阶段日期选范围；编辑/转阶段/归档/恢复沿原管理抽屉。**历史更正 UI 尚未接入**，不能把只读历程展示等同于完整生命周期已完成。
- 不改采集上传、指标公式、薪资、排班统计或迁移 SQL，不执行真实分品清单/旧历史自动导入，不安装或部署。

## 实际代码范围（20 文件）

- `src/domain/streamer-workload.js`：严格范围、实际身份/发生状态、上海开播日、同源去重、跨边界重叠、完整汇总和 token。
- `src/db/repositories/streamer-workload-repository.js`：只读一致快照及必要来源列；`schedule-repository.js` 组合；`schedule-streamer-repository.js` 仅追加原单锚点日期给已有事实证据。
- `src/services/schedule-service.js`、`src/routes/schedules.js`：原模块中的服务/API 编排。
- `frontend/dashboard/src/views/StreamerDetailView.jsx`、`StreamersView.jsx`：独立详情与稳定管理入口。
- `streamers/lib/detail-link.js`、`hooks/useStreamerWorkload.js`、`components/StreamerWorkloadPanel.jsx`、`StreamerLifecyclePanel.jsx`：安全返回上下文、取消/乱序/分页失效、复用日期/表格/汇总控件、历程显示。
- `frontend/dashboard/src/demo/handlers.js`、`demo/fixtures/streamerWorkload.js`：明确的视觉样本，不代表真实业务记录或数据库验收。
- `test/streamer-workload.test.js`、`test/streamer-detail-link.test.js`、`test/streamer-workload-browser.test.js`：规则/真实 HTTP、链接和实际组件回归。
- `scripts/verify-streamer-workload-browser.js`、`verify-streamer-workload-postgres.js`、既有 `verify-streamer-lifecycle-create-postgres.js`：真实页面到真实隔离 PostgreSQL 的串联验收。

路径省略部分均相对实施树，不是在根工作树复制业务实现。

## 关键规则及本次发现

1. 仅实际主播 ID 对应且 `recorded` 或 `waiting AND has_actual_input` 的原单；不从姓名或排班认人/补时间，不要求指标已审核完成。
2. 当前 `business_date + start_minute` 确定实际开播日；同日计一天，跨夜整段归开播日。不同 ID 的重叠整段不计时长小计，天数和事实不删除。范围外冲突只作证据。
3. 缺时间为待核对，不转 0；无法确定开播日期的来源作为档案级问题，不任意归属本月。待核对筛选仅筛明细，汇总不变。
4. 全部相关来源先汇总/查冲突再分页；SHA-256 token 覆盖规则、范围、筛选、排序及来源内容。来源变化 409，读取失败不冒充一致；刷新重读汇总及首页。
5. 人事详情和工作量读取均不申请排班资格锁。工作量查询读取一个主播的全部最小实际记录，避免遗漏范围外相交和无日期证据；不把分页当作数据库已经减少读取量。
6. 发现旧原单页面必须带业务锚点日期：只传跨日冲突单 ID 会落到当天范围。本批追加 `conflictSources` 及实际记录 `businessDate`，浏览器断言范围外来源打开其原业务日期；日期未知时不生成看似可用的今日链接。

## 验证证据

所有日志位于实施树 `.runtime/`：

- 规则与 HTTP 首轮：`node --test test/streamer-workload.test.js` **7/7**。
- 工作量与历程相邻专项：**14/14**；工作量加原页面静态契约 **24/24**。
- 新常规实际组件/链接回归：`t5-browser.log` **2/2**；真实 React、路由、service/domain，来源集合为受控样本，不冒充数据库证明。
- 隔离真实 PG：`node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-create-postgres.js`，最终 `t5-pg.log` **73/73**，退出 0。沿现有本机新库、无持久卷、临时凭据和清理机制；未连接生产。
  - 原生命周期 67 场景仍执行，新增 6 场景含认证 API/真实 SQL、范围外与跨页冲突、来源更新失效、固定查询数、真实并发快照、1 万条来源规模。
  - 同一 gate 内运行真实页面 → 员工 HTTP → service/repository → PG，1440/390/320 宽度。核对页面与数据库的实际数字、旧 token 拒绝、刷新恢复、日期切换迟到响应、真实查询故障后保留旧结果、跨日来源链接及返回筛选。只有外部员工会话提供者及受控故障/响应等待是测试边界。
- 规模记录：10000 条原单、365 日范围，365 天/21900 分钟/50 条首页明细；5 次数据库语句（含 BEGIN/隔离级别/COMMIT），同一次本机测量约 **128.6 ms**，堆内存增量约 **9.82 MB**，响应 **16826 bytes**；真实来源 SQL 的 EXPLAIN ANALYZE 约 **9.81 ms**。这是隔离库样本，不是生产性能承诺；当前执行计划为顺序扫描及排序，未据此新增索引。
- 最终独立构建 `t5-build-final.log` 已通过（保留原 bundle 大小警告）；视觉 `t5-visual.log` **31/31**（含新详情桌面明色/手机暗色，均 100%）。不能把 smoke 说成完整 200% 发布门槛。截图另有 `t5-workload-1440.png`、`t5-workload-390.png`、`t5-workload-320.png`，已人工查看桌面和手机。
- 全量首轮：`t5-full.log` **2817 通过、0 失败、2 条件跳过**。增加两项常规回归后，最终全量 `t5-full-final.log` **2819 通过、0 失败、2 条件 PG 跳过**，退出 0，约 228 秒；跳过项不计为通过，独立 73 场景 PG 也不冒充它们的覆盖。
- 20 个本批源码/测试文件 UTF-8 无 BOM 检查通过；语法与 diff 检查通过。两份迁移 SHA-256 保持 T4c5 指纹不变。退出后用 Docker 只读查询确认 `table-extraction-gate-*` 临时容器均已清理。

验证过程中：首次构建发现 JSX 标签未闭合，修正后构建通过；首次新 PG 浏览器装配缺 CSS 输出路径，已补 esbuild 输出路径并重跑原断言成功，没有改业务约束或删除验收断言。日志中的受控 503/只读 SQL 故障属于明确验证的失败路径，不是遗漏失败。

## 原则与剩余工作

KISS/DRY：复用原 Layout、DateRangeFilter、SummaryTile、DataTable 和管理抽屉，不另造表格/日期/保存框架。SRP：纯规则、SQL、请求状态与展示分层。YAGNI：不加工资引擎、通用缓存、采集准入或新迁移。

下一项是原生命周期区域的历史更正 UI、前后值核对与真实保存/恢复验收；继续复用已实现的 `history-correction` 和 writer，不能只新增另一套表单。完整生命周期回归、发布前全部视觉门槛和生产切换仍未完成，本记录不授权发布。
