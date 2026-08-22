# 统一前端设计纠偏：Pass 5 设计系统一致性审查

本文件是统一前端设计纠偏计划的第五个审查增量；七个 Pass 完成后合并回最终计划。

## 已确认：SLOP-CORR-01A

- 素材七项摘要使用一个平面账本摘要带，以文字、等宽数字和分隔线组织。
- 摘要内部无图标、无独立圆角单元、无阴影。
- 主播计数进入管理视角筛选标签，不另设摘要卡或摘要带。
- 三个卡片墙页面的默认首屏独立统计卡数量为 0。

AI 模板化风险评分：**10/10**。

## 设计系统一致性评分

初始评分：**6/10**。工作台已有完整 `ed-*` 语义 token，但 Tailwind 中 `tremor.brand` 仍是硬编码蓝色，多个页面直接使用依赖库默认 Button；日期范围弹层和主播状态也残留 `blue-*` 类。

补全控件合同后评分：**8/10**；待 `SYSTEM-CORR-01` 确认后可达到 10/10。

## 设计系统基线

所有视觉决策继续以 `design.md` 和 `design-preview-v5.html` 为准：

- 画布：`ed-background`。
- 内容面：`ed-surface`；弱分区：`ed-surface-soft`。
- 账本摘要内部：`ed-metric-surface`。
- 主文字：`ed-ink`；正文：`ed-ink-soft`；辅助：`ed-muted`。
- 主操作和当前选中：`ed-primary`。
- 少量范围、排序和时间导线：`ed-accent`。
- 成功、警告、危险、信息：`ed-success`、`ed-warning`、`ed-danger`、`ed-info` 及对应 soft token。
- 焦点：`ed-focus`；不得用浏览器或依赖库默认蓝色代替。

Light 与 Dark 使用同一语义名称；组件禁止根据主题分别写两套业务颜色。

## 控件视觉合同

### Button

| Variant | 默认 | Hover / Active | Disabled | 使用场景 |
| --- | --- | --- | --- | --- |
| Primary | `bg-ed-primary text-ed-surface`，1px primary border，无阴影 | 透明度或语义深浅变化，不改成蓝色 | 保持形状，文字和背景降对比，禁止 loading 时位移 | 页面唯一主操作、确认、保存 |
| Secondary | `bg-ed-surface text-ed-ink`，`border-ed-border` | `bg-ed-surface-soft` | 保持边框，文字变 muted | 刷新、导出、查看、取消 |
| Danger | `bg-ed-danger-soft text-ed-danger`，危险边框 | 提高 danger 对比 | 仍显示危险语义但不可点击 | 删除、撤销授权、清空 |
| Ghost | 透明背景、ink-soft 文字 | surface-soft 背景 | muted | 低频工具与菜单命令 |
| Icon | 36-40px 稳定正方形，lucide 图标 | 与对应 variant 相同 | 保持尺寸 | 上一周、下一周、刷新、折叠 |

- 所有按钮使用 6-8px 圆角，不使用命令型胶囊。
- 图标按钮必须有 `aria-label` 和 tooltip；图标加文字按钮不重复显示 tooltip。
- loading 图标替换原图标但不改变按钮宽度；禁止整行跳动。
- focus-visible 使用 2px `ed-focus` ring 和清晰 offset。
- 触屏环境可点击高度至少 44px；桌面紧凑工具栏视觉高度可为 36-40px，但点击区域不能低于 40px。

### Segmented control 与筛选

- 当前项使用 `ed-primary` 实底与 `ed-surface` 文字。
- 非当前项使用 surface、ink-soft 和 border；hover 使用 surface-soft。
- 数量作为短标签附在文字后，不形成独立统计卡。
- 选择状态同时依赖实底、边框和文字权重，不只靠颜色。
- `DateRangeFilter` 的更多范围菜单删除 `bg-blue-50 text-blue-700`，改用语义选中态。

### Field

- input、select、date、time 使用 surface、border、ink；placeholder 使用 muted。
- focus 使用 `ed-focus`，error 使用 danger border + 文字说明；不能只变红框。
- disabled 与 readonly 明确区分：disabled 不可操作，readonly 仍可复制和聚焦。
- 输入前缀、单位和图标不改变字段高度。

### Status

- 所有状态优先复用 `StatusPill` 和语义 tone。
- `full_time` 等业务分类不再用硬编码 `blue-*`；没有成功/警告/危险含义时使用 info 或中性标签。
- 状态同时含文字；在线、授权、缺字段、待复核不得只用色点。

### Table、Timeline 与图表

- DataTable 继续使用 surface、surface-soft、border、ink 和 mono 数字；排序只少量使用 accent。
- TimelineGrid 当前时间导线使用 accent；班次默认用 ink / surface 层级，冲突和状态使用语义色。
- 图表系列优先使用 ink、accent、success、info；danger/warning 只表达异常，不做装饰。
- tooltip、轴线、legend、空值和 hover 在 Light / Dark 分别验证，不引用硬编码 slate/blue。

## 依赖库隔离合同

依赖库提供行为和基础结构，不拥有产品品牌视觉。

- `tailwind.config.js` 中 Tremor brand、background、border、ring、content 全部映射到 CSS 语义变量，不再保留 `#3b82f6` 等固定蓝色。
- 新增一个薄层工作台控件适配入口，至少覆盖 Button / IconButton 的 variant、尺寸、focus 和 loading；其内部可以继续复用 Tremor，但页面不直接依赖 Tremor 默认主题。
- 六个整改模块迁移到工作台适配控件；不在页面里重复长串覆盖 class。
- Tremor Card 不作为普通 section 的默认容器；保留时必须显式移除默认阴影并遵守 8px 圆角。
- DateRangeFilter、Streamer status 和旧 comparison 样式中的硬编码 blue/indigo 一并迁移到语义 token。

## 计划文件边界

实施任务预计涉及：

- `frontend/dashboard/tailwind.config.js`
- `frontend/dashboard/src/styles.css`
- `frontend/dashboard/src/components/WorkbenchButton.jsx`（名称可按现有目录约定调整）
- `frontend/dashboard/src/components/controlStyles.js`（仅在真实消除重复时创建）
- `frontend/dashboard/src/schedule/components/ScheduleToolbar.jsx`
- 两类数据单的 `SheetDetail`、截图与底部操作组件
- `frontend/dashboard/src/views/QianchuanMaterialsView.jsx`
- `frontend/dashboard/src/comparison/components/DateRangeFilter.jsx`
- `frontend/dashboard/src/lib/streamer-status.js`
- 对应 frontend contract tests

不修改 Tremor 包源码，不 fork 依赖，不建立与当前需求无关的大型 Design System 包。

## 自动化设计系统合同

- 扫描生产前端源码，禁止新增 `blue-*`、`indigo-*`、固定 `#3b82f6` 和未登记的品牌色。
- 允许列表只包含第三方包内部文件和无法控制的原始截图，不包含工作台 JSX/CSS。
- 六个整改模块不再直接 import 未适配的 Tremor Button。
- 为 primary、secondary、danger、ghost、icon、disabled、loading 建立组件合同测试。
- 在 Light / Dark 截图中读取关键按钮 computed style，断言背景、边框、文字和 focus 来自对应语义 token。
- 键盘 Tab 验证所有首屏命令都有可见 focus，且 focus 颜色不回退到蓝色。

## 待确认：SYSTEM-CORR-01

如何隔离 Tremor 默认视觉：

- A：语义适配层 + 全局 Tremor token 重映射。页面迁移到薄层工作台 Button / IconButton，Tailwind 中的 Tremor 色同步映射到 `ed-*`，再用合同测试禁止默认蓝色回归。
- B：只做全局 Tremor token 重映射。改动较少，但按钮层级、尺寸、loading 和 focus 仍由各页面自行控制。
- C：保留 Tremor 默认配置，在每个页面追加 class 覆盖。

