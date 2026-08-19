# 主播管理模块

更新日期：2026-08-19

## 1. 模块职责

主播管理模块负责维护主播字典、录用状态、合作阶段和可排班直播间。它是排班候选和主播详情入口。

只负责：

- 新增、编辑、归档主播。
- 维护录用状态。
- 维护合作阶段：试播、全职、兼职。
- 配置可排班直播间。
- 提供花名册和表格两种视图。
- 提供稳定 `streamerId` 的主播档案深链入口。

不负责：

- 复杂 HR 流程。
- 批量操作，当前已移除。
- 维护合作开始和试播日期，当前不需要。
- 计算主播经营汇总；汇总与比较由分析模块的「主播对比」负责。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 / 管理者 |
| 页面入口 | `/streamers`、`/streamers/:streamerId`（深链到 `/streamer-comparison`） |
| API 前缀 | `/api/schedules/streamers` |
| Primary action | 快速调整主播录用状态、阶段、可排班直播间 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 主播基础信息 | 排班仓库中的主播表 | 名称、备注、阶段、录用状态 |
| 可排班直播间 | 主播配置 | 决定排班候选 |
| 直播间列表 | 排班直播间槽位 | 用于筛选和编辑 |
| 主播档案数据 | 直播/千川数据单 | 由「主播对比」按稳定身份、日期、直播间和可选账号聚合；两来源绝不混用 |

## 4. 核心规则

### 合作阶段

只保留三个阶段：

- 试播。
- 全职。
- 兼职。

“试播后转全职/兼职”“试播后放弃”等不作为独立阶段：

- 转全职/兼职：直接把阶段改为全职/兼职。
- 放弃：录用状态改为归档。

### 录用/归档

- 录用主播可以进入排班候选。
- 归档主播不进入排班候选。
- 不使用“启用/停用”文案，统一用“录用/归档”。
- 已用于排班的主播不能物理删除，优先归档。

### 重名与历史遗留

- 名字后带“（试播）”属于历史遗留，应归一到同一个主播。
- 原始历史记录仍要能追溯。
- 合并重名数据时不要丢直播场次和排班关联。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/StreamersView.jsx` | 页面状态和视图切换 |
| 组件 | `frontend/dashboard/src/streamers/components/*` | 花名册卡片、表格、编辑抽屉 |
| hook | `frontend/dashboard/src/streamers/hooks/useStreamerDraft.js` | 编辑草稿 |
| 前端 model | `frontend/dashboard/src/streamers/lib/roster.js` | 统计、筛选、排序、房间摘要 |
| 共享规则 | `frontend/dashboard/src/lib/streamers.js` | 是否可排班 |
| route | `src/routes/schedules.js` | 主播 API 复用排班前缀 |
| service | `src/services/schedule-service.js` | 主播 CRUD 编排 |
| repository | `src/db/repositories/schedule-repository.js` | 主播 SQL |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/schedules/streamers` | 获取主播列表 |
| POST | `/api/schedules/streamers` | 新增主播 |
| PUT | `/api/schedules/streamers/:id` | 更新主播 |
| DELETE | `/api/schedules/streamers/:id` | 删除主播；已使用时应拒绝 |

## 7. 前端展示

- 指标卡只保留有用指标：录用池、需处理、全职/兼职、归档等。
- 过滤支持管理视角、合作阶段、直播间、搜索。
- 花名册适合快速浏览和单人编辑。
- 表格适合密集查看和排序。
- 批量操作暂时不展示。
- 直播间选择在表格中要压缩展示，避免占据大面积。

## 8. 测试

修改主播管理后优先运行：

```powershell
node --test test\streamer-roster.test.js test\streamers-frontend-contract.test.js test\streamers-lib.test.js
node --test test\schedule-service.test.js test\schedules-route.test.js
```

涉及主播档案/对比深链时加跑：

```powershell
node --test test\streamer-comparison-service.test.js test\streamer-comparison-route.test.js test\comparison-frontend-contract.test.js
```

## 9. 新功能添加指南

新增主播属性：

1. 判断是否会影响排班候选。
2. 如果只影响展示，优先放在 roster model 和编辑抽屉。
3. 如果影响候选，更新 `isSchedulableStreamer`。
4. 更新排班编辑器的候选过滤测试。

新增筛选：

1. 筛选规则进 `roster.js`。
2. UI 只负责控件状态。
3. 花名册和表格必须共用筛选结果。

## 10. 已知风险

- 主播管理和排班共用 API 前缀，改动时要注意排班候选。
- 历史重名合并要避免误合并同名不同人。
- 归档不是删除，历史场次必须保留。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

`StreamersView.jsx` 采用「指标卡 + 筛选区 + 花名册/表格双视图 + 编辑抽屉」结构。指标卡展示录用池、需处理、全职/兼职、归档四个维度。筛选支持管理视角、合作阶段、直播间、搜索。新增主播 inline 展开表单。

### 优点

- 首屏指标卡直接回答「当前主播结构怎么样」。
- 花名册卡片和表格两种视图适应不同场景（快速浏览 vs 密集查看）。
- 筛选区组织清晰：管理视角、合作阶段、直播间分层。
- 空状态有明确引导：「可以清除筛选，或点击右上角新增主播」。
- 编辑使用抽屉而非弹窗，保持列表上下文。
- 删除使用 `window.confirm` 且已使用的主播会被后端拒绝，有安全兜底。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 加载状态 | 首次进入时全局 loading 覆盖内容 | 可用骨架屏或指标卡优先占位 |
| 搜索结果为空 | 只提示「暂无匹配主播」 | 可提示当前筛选条件，方便用户调整 |
| 刷新反馈 | ✅ 点击刷新后显示「已刷新主播列表」成功提示 |
| 移动端表格 | 表格列较多 | 确认移动端横向滚动或卡片视图是否足够 |
| 归档主播可见性 | 默认筛选是「录用池」 | 归档主播需要主动切换才可见，符合预期但需在文档中说明 |
| 新增成功后 | 自动清空表单并关闭 | 体验良好，但可考虑滚动到新主播位置 |

### 结论

`streamers` 前端设计简洁实用，信息层级和双视图设计合理。主要缺口在加载状态和移动端表格体验。
