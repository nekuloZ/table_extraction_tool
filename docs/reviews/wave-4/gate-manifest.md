# Wave 4 门禁清单

状态：`deployed_1.1.253_visual_remediation_pending`（`1.1.253` 已部署；本轮视觉补修尚未获得新的发布验收）

## Discovery 退出门禁

- [x] 共享浏览器会话、插件和采集终端的事实源、读写边界与回退边界形成代码级可审计结论；真实安装/版本分布保留给共享能力变更时的物理 gate。
- [x] Wave 4.a 确认一个分析读取模型；未以采集管理 dashboard 替换或复制分析语义。
- [x] Wave 4.a 的六态矩阵（`loading / initial error / empty / partial / success / stale`）与恢复操作明确。
- [x] 刷新、筛选、排序、展开、Tab 往返的状态保留规则明确。
- [x] 已冻结最小 Delivery Slice、文件清单、回退方法和测试清单。

## Wave 4.a Delivery 最小门禁

| 类别 | 要求 |
| --- | --- |
| 4.a 架构 | 路由壳只编排 Tab 与已确认的读取/刷新入口；分析组件不写入采集事实，Tab 往返不卸载采集管理工作面 |
| 4.a 复用 | 继续使用 `DataTable` 的排序、列状态、展开和无障碍能力；不得重写同类表格机制 |
| 4.a 数据 | 仅投影 API 返回的可信事实；实际品类仅按稳定 `douyinAccountId` 关联；缺字段、名称待修、待补详情不可被 0 或汇总掩盖 |
| 4.a 状态 | targets 分类读取失败必须以可恢复 `partial` 呈现；后台刷新失败保留旧数据并显示最近成功时间；名称/抖音号检索与实际品类取交集 |
| 4.b 最小持久化 | 仅允许 `competitor_profiles.account_note`、既有 repository/service/route 的 `PATCH /api/competitors/profiles/:uid/note` 与分析页备注弹窗；不得扩展采集事实或品类判断 |
| 隔离 | 采集管理的业务规则、目标/会话/运行记录、终端与插件不改；仅保持其组件挂载以保存既有状态 |
| 回退 | 4.a 前端工作面可独立回退；4.b 的新增列为向后兼容 schema，回退 API 前须保留已写入备注可读性与 migration 验证记录 |

## 验证门禁

1. 前端模型与页面契约：覆盖六态、稳定 `douyinAccountId` 关联、实际品类与名称/抖音号交集筛选、单展开、完整 attention 原因与 Tab 保活。
2. 浏览器：`1440x1000`、`900x1000`、`390x844`、`320x844`；验证 Light/Dark 成功态、六态抽样、`ArrowLeft/Right`、`Home/End`、备注取消/失败重试/竞态与采集管理状态往返。
3. 4.b 隔离 PostgreSQL：migration replay 覆盖 `account_note` 的列、`NOT NULL`、默认空字符串及 repository 写入、读取、清空；HTTP 层覆盖备注的 `200/400/404`。
4. 构建：`git diff --check`、定向/全量测试与 `npm run build:dashboard`。
5. 发布前性能门槛：用真实 11 位达人、582 场快照记录 API 字节数、加载/解析/渲染耗时，并对隔离数据库查询执行 `EXPLAIN (ANALYZE, BUFFERS)`；未达标前不得新增 projection、索引或缓存。

## 禁止作为关闭证据

- 只通过源码字符串断言。
- 只查看空页面或 mock 数据。
- 以生产健康检查、部署成功或终端在线代替页面交互验收。
- 把采集管理页面通过或终端任务成功当成同行分析界面重构通过。

## 2026-09-02 运营账本视觉补修门禁（当前优先）

1. **共享边界：** 父表通过 `DataTable` 的显式 `operating-ledger` profile 接入；未传 profile 的通用 `DataTable` 不得改变默认 class 路径或视觉行为。
2. **父子统一：** 父表与保留 `rowSpan` 的日级子证据表共享容器、表头、单元格、行分隔、数值字体与 hover token；两者均须有清晰外框和内网格。
3. **排序：** 每个可排序父列表头只能有一个 `TableSortIcon` SVG；不得依赖 `::before` / `::after` 生成第二组箭头。三态为降序、升序、无排序，任一时刻最多一列 `aria-sort` 为 `ascending` 或 `descending`。
4. **滚动：** 页面拥有纵向滚动；父表与展开子表只在横向溢出时滚动。移动端展开后必须证明父、子表可横向访问，且不存在可用的嵌套纵向滚动区。
5. **关闭证据：** 固定 Demo fixture 的 Light / Dark、桌面 / 移动截图与几何断言均通过后，必须由用户人工确认截图，才可进入部署；`npm test`、构建、manifest、健康检查与线上交互验证仍是独立发布条件。

## 当前交付状态

- Wave 4.a 的分析工作面、稳定实际品类关联、名称/抖音号检索、Tab 保活和真实浏览器回归已进入实现后的验证阶段。
- Wave 4.b 已明确为 `account_note` 的最小持久化切片；迁移、repository/service/route、接口错误响应和数据库回放验收均在范围内。
- 同行采集管理的业务规则、平台类目、采集状态机、终端、插件和生产部署仍不在本次改动范围。

## 已实施并完成验证

- [x] 分类读取降级区分首次不可用与最近成功快照；首次不可用时禁用分类筛选。
- [x] 顶层 Tab 支持 `ArrowLeft/Right`、`Home/End` 并保持稳定 panel 关联；两个工作面同时挂载。
- [x] 父行并列展示所有适用 attention 原因，名称使用单一 `displayName` 事实源。
- [x] 仅按稳定 `douyinAccountId` 关联实际品类；删除分析模型中的平台类目与商品标签遗留字段。
- [x] 名称/抖音号检索与实际品类筛选取交集；分类不可读时检索仍可用。
- [x] 账号备注的 HTTP `400/404` 错误响应加入接口回归。
- [x] 定向测试、全量 `npm test`（1189/1189）、`npm run build:dashboard` 与隔离 PostgreSQL migration/备注 gate 已通过；同行分析的浏览器完整交互已通过。全局 smoke 另有 2 个既存的 `streamer-comparison` 数据单选择器失败，见下方风险记录。
- [x] 真实 11/582 快照性能基线与隔离 PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` 已记录；未因性能新增 projection、索引或缓存。

## 本轮验证证据与未关闭项

- 真实只读 API 快照（`/profiles`、`/sessions`、`/collection/targets`）：11 位达人、582 场直播、11 个目标；所有 11 个 profile 均有稳定 `douyinAccountId`。
- 直接 API 采样：profiles `11,460 B / 27.33 ms`，sessions `934,723 B / 217.15 ms`，targets `8,102 B / 29.86 ms`。
- 候选包以本地静态托管、仅代理这三条只读 API 到受管服务进行浏览器采样（未部署）：三条资源在浏览器内完成于 `243 / 283 / 689 ms`，最后 API 完成到 11 行表格可交互为 `23 ms`，导航到表格可交互为 `712 ms`；单达人证据可展开。该记录是发布前真实数据基线，不代表生产前端已发布本候选包。
- 已获授权将生产 API 返回的 11/582 快照仅复放到自动清理的本地 PostgreSQL 16 容器：复放计数一致。`listProfiles` 等价读取 SQL 的 `EXPLAIN (ANALYZE, BUFFERS)` 为 `Limit / 11 rows / 0.478 ms / 74 shared hit / 0 shared read`；`listSessions` 等价读取 SQL 为 `Sort / 582 rows / 0.822 ms / 74 shared hit / 0 shared read`。容器已停止并由 `--rm` 删除。
- `npm run verify:frontend-design:smoke` 的同行分析两种视口和全部新增交互均通过；全局 31 例中另有 2 例 `streamer-comparison` 失败，均为其既有“数据单选择器未出现 `[role="dialog"]`”断言，未触及 Wave 4 同行分析代码路径，作为独立回归风险保留。
上述验证与性能证据保留为工程评审前基线；2026-08-31 工程评审项已完成后续复验，但本次仍不执行提交或生产部署。全局 smoke 的两个非 Wave 4 失败仍作为独立回归风险保留。

## 2026-08-31 日级运营账本追加门禁（当前优先）

1. **数据口径：** 近 7/30 天以最新开播日锚定上海自然日；顶部是范围级综合数据，父行只显示最近开播日；同日多场先聚合，再与前一自然日聚合比较。
2. **增长判断：** 连续 3 个可比日的成交人数与成交/小时双升才是“持续变强”。无昨日基线、缺指标、频次驱动、回落和分化均需显示准确文字状态。
3. **交互与可访问性：** 达人名旁展开；移动端保留完整父子宽表的横向访问和至少 `44x44px` 主控件；趋势不可只靠颜色表达。
4. **验证：** 本轮必须重新执行 `git diff --check`、`node --test test/competitors-frontend-contract.test.js`、`npm run build:dashboard`，并以真实数据预览核验近 7/30 天、持续变强筛选与展开证据。
5. **延后：** 折线图不是本门禁的交付项，见 [TODOS.md](TODOS.md)。

## 2026-08-31 工程评审实施与复验（当前优先）

下列工程评审项已经实施；既有基线记录仍保留，当前复验证据补充在本节：

- [x] 对比源只读取所选期间与首日前一上海自然日，排除更早历史；不得在每次筛选或刷新时重建全量历史。
- [x] 日环比对比源与 `sceneSort` 解耦，排序只影响父表显示。
- [x] 删除未调用的周期环比导出，避免“每日环比”与“前一周期环比”两套口径并存。
- [x] 新增首日基线/更早历史排除的纯模型回归测试。
- [x] 重新执行 `git diff --check`、`node --test test/competitors-frontend-contract.test.js`、`npm run build:dashboard`，并以真实数据验证近 7/30 天、持续变强筛选和展开证据。

当前复验：定向测试 22/22 通过，完整 `npm test` 1199/1199 通过，构建通过（仅保留既有 chunk 大小提示），`git diff --check` 无空白错误；真实 API 11 位达人/592 场中，近 7 天显示 73 场、环比源 81 场，近 30 天显示 345 场、环比源 359 场。本地 Vite HMR 已提供本 worktree 的范围收敛与排序解耦源码。
## 2026-08-31 日级运营账本基线验证（工程评审前）

- `node --test test/competitors-frontend-contract.test.js`：22 passed，0 failed；覆盖范围边界、上海自然日、同日多场、前一自然日、无基线、频次驱动、连续双升与父子同指标。
- `npm run build:dashboard`：通过（Vite 构建成功）。保留既有的 `index` chunk 大于 700 kB 提示；它不是本轮新增构建错误。
- `git diff --check`：通过；仅有 Git 的 LF→CRLF 工作区提示，无空白错误。
- 当前工作树仍未提交、未部署；折线图待办不在本轮验证范围。
