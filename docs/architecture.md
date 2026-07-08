# 项目架构

更新日期：2026-07-07

本文档说明“直播运营工作台”的长期模块边界。目标是让后续新增功能或新增模块时，先知道数据从哪里来、规则放在哪里、页面该依赖什么。

## 1. 产品边界

系统服务于直播运营、管理者和主播复盘，不做账号体系，不做复杂权限系统。当前核心链路是：

```text
排班
  ↓ 生成当天场次
直播数据单 / 千川数据单
  ↓ 上传截图、OCR、人工修正、确认
接播扣减 + 指标计算
  ↓
数据对比 / 主播详情 / 单场详情
  ↓
经营判断与异常核对
```

千川素材数据是千川数据单的补充模块，用来分析直播间画面和视频素材的消耗、成交、点击、转化等表现。

## 2. 分层职责

```text
frontend/dashboard/src
  ├─ views/                  页面编排：加载数据、持有状态、组织组件
  ├─ */components/           展示组件：表格、卡片、弹窗、工具条
  ├─ */hooks/                页面副作用：请求、刷新、保存、上传
  └─ */lib|comparison/*.js   前端 model：筛选、排序、视图行、状态文案

src/routes
  └─ HTTP 边界：参数读取、状态码、错误透传，不写业务规则

src/services
  ├─ 业务编排：调用 repository、domain、外部服务
  ├─ 跨模块生命周期：数据单识别、确认、重置、接播刷新
  └─ 外部集成：OCR、R2、飞书、插件采集

src/domain
  └─ 纯业务规则：指标计算、接播扣减、字段归一、排班解析

src/db/repositories
  └─ SQL 与事务：读写数据库，不做 UI 或业务口径解释
```

分层规则：

- 页面不直接实现关键指标公式。
- route 不做业务分支，只做 HTTP 适配。
- service 只编排流程，不把公式、状态文案、SQL 混在一起。
- domain/lib/model 优先做纯函数，关键规则必须可单测。
- repository 只负责数据库形状、事务和查询性能。

## 3. 模块关系

```text
                        ┌──────────────────────┐
                        │        排班模块        │
                        │ schedules / streamers │
                        └──────────┬───────────┘
                                   │
                 ┌─────────────────┴─────────────────┐
                 │                                   │
        ┌────────▼────────┐                 ┌────────▼────────┐
        │   直播数据单     │                 │   千川数据单     │
        │ live-data-sheets │                 │ qianchuan-data  │
        └────────┬────────┘                 └────────┬────────┘
                 │                                   │
                 │                    ┌──────────────▼──────────────┐
                 │                    │        千川素材数据          │
                 │                    │ qianchuan-materials          │
                 │                    └──────────────┬──────────────┘
                 │                                   │
                 └─────────────────┬─────────────────┘
                                   │
                        ┌──────────▼──────────┐
                        │ 数据对比 / 主播详情  │
                        │ live-comparison     │
                        └─────────────────────┘

截图 / OCR / R2 / 自动上传 / 插件采集是底层输入能力，不能反向依赖业务页面。
```

## 4. 数据流

### 4.1 直播数据单

```text
排班场次
  ↓ ensure day sheets
直播数据单 pending
  ↓ 上传截图 / 自动上传 / 手工导入
OCR 原始字段 rawMetrics
  ↓ 归一化
normalizedMetrics
  ↓ 接播扣减 + 派生公式
calculatedMetrics
  ↓ 人工修正基础字段
finalMetrics
  ↓ 确认完成
confirmed
```

### 4.2 千川数据单

```text
排班场次
  ↓ 生成对应千川数据单
千川截图 / OCR / 手工导入
  ↓
千川累计基础字段
  ↓ 接播扣减
扣减后的单场字段
  ↓ 派生公式重算
finalMetrics
```

### 4.3 千川素材

```text
千川数据单
  ↓ 配置直播间 + 账号链接
执行器在页面定时采集
  ↓ 上传直播间画面 / 视频 tab
原始累计批次 batch + items
  ↓ 按 30 分钟 / 60 分钟 / 每日扣减
父行累计 + 子行区间增量
  ↓ 表格、趋势图、详情页
```

## 5. 模块扩展规则

新增字段：

1. 先判断是基础字段还是派生字段。
2. 基础字段进入对应 metric definitions。
3. 派生字段进入 domain 公式。
4. API、前端表格、测试、文档同步更新。

新增页面：

1. 页面只负责状态编排和 layout。
2. 筛选、排序、表格行、状态文案进入前端 model/lib。
3. 关键指标不要在 JSX 里临时计算。
4. loading / empty / error / partial / success 状态必须明确。
5. 表格、日期筛选、指标卡、详情入口先查 [前端组件复用清单](frontend-component-reuse.md)。
6. 复杂数据表默认复用 `DataTable`；页面只配置 `rows`、`detailRows` 和 `columns`。

新增模块：

1. 新建 `docs/modules/<module>.md`，按 [模块文档模板](module-template.md) 写清边界。
2. 新建 route/service/domain/repository 时，先确认是否能复用现有数据单生命周期、事务 helper 或表格组件。
3. 新模块必须有至少一个 service/domain 测试和一个前端契约测试，除非是纯后端或纯文档模块。

## 6. 失败隔离

- 单张截图 OCR 失败不能污染已确认数据单。
- 单个素材 tab 上传失败不能影响另一个 tab 的已完成批次。
- 千川数据缺失不能回填或覆盖直播数据对比的直播口径。
- 飞书发送失败不能影响排班保存。
- 部署失败不能破坏数据库、共享 `.env`、历史截图和旧 release。

## 7. 目录落点速查

| 需求 | 优先落点 |
| --- | --- |
| 指标公式 | `src/domain/*metrics.js` |
| 接播扣减 | `src/domain/continuation-metrics.js` |
| 数据单生命周期 | `src/services/sheet-workflow.js` |
| 直播数据单编排 | `src/services/live-data-sheet-service.js` |
| 千川数据单编排 | `src/services/qianchuan-data-sheet-service.js` |
| 素材分析口径 | `src/services/qianchuan-material-analytics.js` |
| 排班规则 | `src/services/schedule-core.js` / `src/domain/schedule-parser.js` |
| 前端页面状态 | `frontend/dashboard/src/views/*` |
| 前端视图模型 | `frontend/dashboard/src/*/lib/*.js` |
| 前端共享组件 | `frontend/dashboard/src/comparison/components/*` / `docs/frontend-component-reuse.md` |
| API 边界 | `src/routes/*.js` |
| 数据库事务 | `src/db/repositories/transaction.js` |
