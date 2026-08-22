# 统一前端设计纠偏：Engineering-Reviewed 实施计划

> 更新日期：2026-07-14  
> 状态：Engineering Review clean，尚未开始实现，尚未部署  
> 分支：`codex/vps-history-refactor`  
> 设计基线：`design.md` 的 V5 工作台方案  
> 设计计划：`docs/plans/2026-07-14-unified-frontend-design-correction-implementation.md`  
> QA 输入：`docs/plans/2026-07-14-unified-frontend-design-correction-test-plan.md`

本文件是工程执行基线。它保留设计计划的全部用户结果，但用更小的文件触达面、可回滚批次和可执行行为测试替代一次性 28 文件改造。

## 1. 工程结论

当前系统不是缺少一套新前端架构，而是三个页面的任务层级偏离 V5，加上 Tremor 默认蓝色没有映射到现有 `ed-*` token。

最小完整方案：

1. 全局修正 Tremor token，不新增 `WorkbenchButton` 或第二套按钮系统。
2. 只重排主播、千川素材、同行对比三个明显偏离页面。
3. 排班、直播数据、千川数据以及三个已对齐页面先由回归合同证明；只有失败才修改具体组件。
4. 同行现有单个父子 DataTable 已经完成，不重建表格模型，只把采集配置移入展示型任务抽屉。
5. 用 demo-only 确定性场景和行为测试覆盖真实状态分支；完整视觉矩阵只在预部署运行。

## 2. 已确认工程决策

| ID | 决策 | 结果 |
|---|---|---|
| `1A` | 完整保留九模块结果，减少无条件触达文件并拆成三个可回滚批次 | Scope reduced |
| `2A` | 同行抽屉只负责展示、响应式和焦点，业务状态留在页面 | 不搬动插件/采集数据流 |
| `3A` | 主播 desktop/mobile 偏好局部隔离 | 仅用户点击写入当前设备偏好 |
| `4A` | 素材请求使用 `AbortController` 加 latest-wins | 旧请求不能覆盖新筛选 |
| `5A` | Tremor token 全局重映射 | 九模块全量 QA，三个详情路由补 Smoke |
| `6A` | `MaterialsLedgerStrip` 加入现有素材 controls 模块 | 不新增单用途文件，不改变 `MetricCell` |
| `7A` | 同行任务抽屉复用 Headless UI `Dialog`/`Transition` | 不手写焦点锁定 |
| `8A` | 静态合同加可执行行为测试 | 覆盖偏好、竞争请求、抽屉和主题传播 |
| `9A` | 增加 demo-only 场景控制器 | 可重复生成 loading/empty/error/stale/partial |
| `10A` | 两级测试 | 日常快速；完整视觉矩阵预部署运行 |

未解决决策：0。Critical gaps：0。TODO 候选：0。

## 3. What Already Exists

以下现有代码直接复用：

- `frontend/dashboard/src/styles.css` 已定义 Light/Dark 的 `ed-*` 语义 token。
- `frontend/dashboard/tailwind.config.js` 已有 Tremor token 区域，只需把默认蓝色映射到现有语义色。
- `@tremor/react` 已有 `primary`/`secondary` 等按钮变体，不再包一层共享 Button。
- `@headlessui/react` 已用于多个 Dialog，同行抽屉沿用同一模式。
- 主播已有 `StreamerRosterCard`、`StreamersTable`、筛选、创建和编辑流程。
- 千川素材已有 `MetricCell`、`AssetTable`、`AssetDetailTable`、图表和数据 hooks。
- 同行已有单个父子 `DataTable`、`competitorTableModel.js`、完整列、展开行和行级操作。
- 设备授权已有 `Promise.allSettled`、sequence guard、陈旧数据保留测试，可作为状态处理参考。
- demo build 已通过 Vite alias 使用 `src/demo/api.js`，comparison fetch 由 `fetch-interceptor.js` 接管。
- 根项目已有 `puppeteer-core`，不增加 Playwright 或第二个浏览器依赖。

分支历史中的两个近期修复需要回归保护：

- `a0c6ace fix(realtime): keep sheet loading state stable`：不无条件重写 Sheet loading。
- `5f342f4 fix(schedule): restore page wheel scrolling over timeline`：不无条件修改 `TimelineGrid.jsx`。

## 4. NOT in Scope

1. 不修改后端 API、数据库、抓取逻辑、业务指标口径或浏览器插件协议。
2. 不重建同行合并表格，不无条件修改 `competitorTableModel.js`。
3. 不重构 `CompetitorsView.jsx` 的插件与采集 controller，不拆 service/hook。
4. 不重构 931 行素材页或 2134 行同行页中的无关格式化、命名和旧技术债。
5. 不新增通用按钮库、全局响应式偏好框架或状态管理框架。
6. 不修改 `TimelineGrid.jsx`、两个 `SheetDetail.jsx` 或已对齐页面，除非新合同先失败。
7. 不做像素级截图 diff；局部列宽与 4-12px 间距差异由人工判定为非阻塞。
8. 不把完整视觉矩阵绑进每次普通 `npm test`。
9. 不在视觉签字前部署。

## 5. 目标架构与数据流

### 5.1 批次依赖

```text
Batch 1: contract + shared theme + deterministic demo
        |
        v
Batch 2: three task-first page corrections
        |
        v
Batch 3: behavior tests + full visual gate + docs + deploy approval
```

每个批次独立 build、test、截图并可回滚。不得把 Batch 2 的页面重排与额外业务重构放在同一提交。

### 5.2 主播视图偏好

```text
viewport changes --------------------+
                                     v
desktop/mobile -> read matching preference -> render table/cards
                                     ^
                                     |
user clicks view toggle -> write current viewport key only
```

约束：

- desktop 默认 `table`，mobile 默认 `gallery/cards`。
- 使用两个独立 storage key；resize 只重新读取，不写入。
- storage 读取/写入必须 `try/catch`，失败时使用默认值且页面仍可切换。
- 不修改侧边栏的 viewport/storage 实现，不建立全局 hook。

### 5.3 素材 latest-wins

```text
request N starts
   |
request N+1 starts -> abort N -> mark N+1 current
   |                              |
   |                              +-> success: replace analysis/options
   |                              +-> failure: keep old data, set inline error
   |                              +-> finally: clear loading only if still current
   +-> AbortError / late result: no state writes
```

实现位置：`useMaterialsAnalysis.js`。在复杂请求块前保留上述简化 ASCII 注释，避免未来删除 sequence guard。

### 5.4 同行任务抽屉

```text
CompetitorsView owns:
profiles/sessions/plugin status/capture progress/schedule/error
                    |
                    v
CompetitorTaskDrawer owns:
open/close presentation + overlay + focus + responsive panel
                    |
                    v
children render existing controls and call existing handlers
```

抽屉关闭不卸载或重置业务状态。使用 Headless UI `Dialog`/`Transition`；不复用移动侧边栏的自定义 resize controller。

### 5.5 Demo 场景管线

```text
URL query or window demo controller
        |
        v
demo scenario state: target + mode + delay
        |
        +-> demo/api.js
        +-> fetch-interceptor.js
        |
        v
success | loading | system-empty | filter-empty |
first-error | stale-refresh-error | partial
```

场景代码只从 demo entry/alias 引用，production build 不得导入。`mockDelay` 接收 `AbortSignal`，取消时抛出标准 `AbortError`。

## 6. 最小文件触达面

### 6.1 无条件修改

- `frontend/dashboard/tailwind.config.js`
- `frontend/dashboard/src/styles.css`
- `frontend/dashboard/src/views/StreamersView.jsx`
- `frontend/dashboard/src/streamers/components/StreamerControls.jsx`
- `frontend/dashboard/src/views/QianchuanMaterialsView.jsx`
- `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsControls.jsx`
- `frontend/dashboard/src/qianchuan-data/hooks/useMaterialsAnalysis.js`
- `frontend/dashboard/src/views/CompetitorsView.jsx`
- `frontend/dashboard/src/competitors/CompetitorTaskDrawer.jsx`（新增）
- `frontend/dashboard/src/demo/scenarioState.js`（新增）
- `frontend/dashboard/src/demo/api.js`
- `frontend/dashboard/src/demo/delay.js`
- `frontend/dashboard/src/demo/fetch-interceptor.js`
- `test/frontend-design-correction-contract.test.js`（新增）
- `test/frontend-design-correction-behavior.test.js`（新增）
- `scripts/verify-frontend-design.js`（新增）
- `package.json`
- `design.md`
- `docs/frontend-component-reuse.md`

### 6.2 仅在失败合同证明必要时修改

- `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`
- `frontend/dashboard/src/views/LiveDataView.jsx`
- `frontend/dashboard/src/views/QianchuanDataView.jsx`
- `frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`
- 其他已对齐页面或详情组件。

### 6.3 默认不修改

- `TimelineGrid.jsx`
- 两个 `SheetDetail.jsx`
- `QianchuanMaterialsChart.jsx`
- `QianchuanMaterialsTables.jsx`
- `StreamerRosterList.jsx`
- `StreamerStatusBadges.jsx`
- `competitorTableModel.js`
- 数据对比、单场详情和设备授权的页面结构。

## 7. 三批次实施

### Batch 1：失败合同、全局主题与可控 demo

1. 新增静态合同，先验证当前默认蓝色、三个首屏层级和禁止 KPI 行会失败。
2. 将 Tremor brand/focus/selected/disabled 映射到 `ed-primary`、`ed-focus`、`ed-surface` 和对应 Dark token。
3. 不新增 `WorkbenchButton`；现有 Tremor variant 和 custom `ed-*` class 继续使用。
4. 新增 demo scenario state，支持 URL 初始化和 `window` 运行时切换。
5. 让 demo API 与 fetch interceptor 共享场景规则，让 delay 支持取消。
6. 确认 production build 不包含 demo controller 全局入口。

**Gate**

```powershell
node --test test/frontend-theme-contract.test.js test/frontend-design-correction-contract.test.js
npm run build:dashboard
npm --prefix frontend/dashboard run demo:build
```

### Batch 2：三个任务优先页面

#### 主播

- 删除 SummaryTile/KPI 行，把计数移入筛选标签。
- 桌面默认表格，移动默认卡片；实现两个局部偏好 key。
- 复用已有 card/table/create/edit，不删字段与操作。
- storage 不可用、resize、reload、创建后视图和焦点恢复均有明确分支。

#### 千川素材

- 在 `QianchuanMaterialsControls.jsx` 新增 `MaterialsLedgerStrip`。
- 主页面七指标改用 ledger strip，`MetricCell` 原样保留给详情页。
- 顺序改为筛选 -> ledger -> AssetTable -> chart/判断。
- hook 加 AbortController + request sequence；失败保留旧数据。

#### 同行

- 保留现有单个父子 DataTable 与 model。
- 新增纯展示 `CompetitorTaskDrawer`，通过 `children` 承载原操作区。
- 采集配置从表格前移入抽屉；表格进入首屏。
- 桌面右侧 panel、移动全宽；关闭后焦点恢复，任务状态不重置。

**Gate**

```powershell
node --test test/streamers-frontend-contract.test.js test/streamers-lib.test.js
node --test test/qianchuan-materials-frontend-contract.test.js test/qianchuan-materials.test.js
node --test test/competitors-frontend-contract.test.js test/competitor-runner-contract.test.js
node --test test/frontend-design-correction-behavior.test.js
npm run build:dashboard
```

### Batch 3：回归、完整视觉门槛与发布

1. 快速 Smoke 覆盖九模块、主题传播和三个详情路由。
2. 运行六个纠偏模块的 deterministic 状态场景。
3. 运行 72 张九模块成功态矩阵，并补三个详情路由的 Light/Dark、desktop/mobile Smoke。
4. 检查 `y <= 360px`、页面溢出、computed style、200% zoom、长文本、键盘和 console errors。
5. 生成 V5 与实现 contact sheet；局部表格差异非阻塞，整体层级/主题/任务面差异阻塞。
6. 更新设计合同和组件复用文档。
7. 用户签字后才能运行 `scripts/deploy.sh`；部署后执行 health 和十二路由 Smoke。

**日常快速 Gate**

```powershell
npm run verify:frontend-design:smoke
npm test
```

**预部署完整 Gate**

```powershell
npm run verify:frontend-design
```

建议新增 root scripts：

```json
{
  "verify:frontend-design:smoke": "node scripts/verify-frontend-design.js --smoke",
  "verify:frontend-design": "node scripts/verify-frontend-design.js --full"
}
```

视觉 runner 必须一次 build、一个 preview server、一个 browser；每个 case 重置 demo scenario、localStorage 和主题，退出时无论成功失败都清理子进程。

## 8. 测试覆盖映射

| 新路径/分支 | JS 自动测试 | 浏览器验证 |
|---|---|---|
| Tremor token 无默认蓝色 | theme + correction contract | 12 路由 computed style |
| 每个任务区最多一个 primary | correction contract | 九模块 Smoke |
| 主播 desktop 默认 table | behavior test | desktop reload |
| 主播 mobile 默认 cards | behavior test | mobile reload |
| 两个偏好互不覆盖 | behavior test | resize + reload |
| storage throw | behavior test | browser injected failure |
| 素材旧请求取消 | behavior test | rapid filter scenario |
| 旧请求晚返回被忽略 | behavior test | delayed N/N+1 scenario |
| AbortError 不显示错误 | behavior test | rapid filter scenario |
| 首次错误 | correction contract | first-error screenshot |
| 陈旧刷新错误保留数据 | behavior test | stale-error screenshot |
| partial success | behavior/contract | partial screenshot |
| 同行抽屉 Escape/overlay/close | correction contract | keyboard test |
| 抽屉焦点恢复 | correction contract | focus assertion |
| 抽屉关闭时任务继续 | behavior test | close/reopen progress |
| 同行仍只有一个父子表 | existing competitor contract | route Smoke |
| 已对齐页面无回归 | existing contracts | Light/Dark route Smoke |

## 9. Failure Modes

| 生产失败模式 | 防护/错误处理 | 测试 | 用户结果 |
|---|---|---|---|
| 全局 token 影响详情页 | 三详情路由加入 Smoke | computed style + screenshots | 发现后阻止部署 |
| storage 被禁用或 quota error | try/catch + defaults | behavior + browser injection | 页面仍可切换，不静默崩溃 |
| resize 覆盖另一端偏好 | 只有点击写当前 key | resize/reload test | 两端偏好保持独立 |
| 素材旧请求晚返回 | abort + sequence guard | deferred request test | 只显示最新筛选 |
| AbortError 被当失败 | 专门忽略 intentional abort | unit + browser | 不出现错误闪烁 |
| 素材首次请求失败 | inline error + retry | first-error scenario | 明确错误，不伪装空数据 |
| 素材刷新失败 | 保留 analysis/options | stale scenario | 旧数据可用并标记过期 |
| 同行抽屉关闭时采集未结束 | 状态由父页面持有 | close/reopen test | 进度不丢、不重复启动 |
| 插件缺失/登出/超时 | 现有 plugin error mapping 留在 drawer | error scenarios | 表格仍可用，错误可操作 |
| demo 场景进入生产 bundle | 仅 demo alias/entry 引用 | production build contract | 生产无测试控制入口 |
| preview server 未启动或挂死 | port probe、超时、finally cleanup | runner self-test | 命令明确失败，不留下进程 |
| 视觉矩阵过慢 | smoke/full 两级；单 build/server/browser | runner timing report | 日常反馈快，发布仍完整 |

Critical gaps：0。不存在“无测试、无错误处理且对用户静默”的新路径。

## 10. 性能与运行约束

- 不新增后端请求类型、数据库访问、缓存或 N+1 查询。
- 素材取消旧请求会减少无效网络和状态更新。
- 主播 storage 只在初始化、断点类别变化和用户点击时访问。
- 同行 DataTable rows/model 不重算新结构；抽屉关闭不复制数据。
- 视觉 runner 串行或最多两个 page worker，避免 Windows Chrome 内存峰值。
- 完整视觉矩阵不进入普通 `npm test`，但始终是预部署硬门槛。

## 11. 完成定义

- 三个偏离页面的任务层级与 V5 一致，现有表格、字段和操作全部保留。
- 全局 Tremor token 在九模块和三个详情路由无默认亮蓝泄漏。
- 主播双偏好、素材 latest-wins、同行抽屉生命周期均有可执行行为测试。
- 六类状态通过 deterministic demo 场景验证。
- 所有原有 frontend contract、dashboard build 和完整 `npm test` 通过。
- 完整视觉矩阵、详情 Smoke、contact sheet 和人工签字完成。
- 未经签字不部署；部署后 health 和十二路由 Smoke 通过。

## 12. Engineering Review 完成摘要

- Step 0: Scope Challenge - scope reduced per recommendation (`1A`)
- Architecture Review: 4 issues found，全部 resolved
- Code Quality Review: 2 issues found，全部 resolved
- Test Review: diagram produced，2 gaps identified and resolved
- Performance Review: 1 issue found，resolved
- NOT in scope: written（9 项）
- What already exists: written
- TODOS.md updates: 0 items proposed；仓库无 `TODOS.md`
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0
- Lake Score: 10/10 recommendations chose complete option
- Mode: `SCOPE_REDUCED`

Engineering Review status: `clean`.
