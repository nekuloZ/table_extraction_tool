# 项目架构

更新日期：2026-08-01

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
  ↓ `derived_sync` outbox（命令侧入队、按业务日期去重）
后台 worker
  ↓ `ensureDay()` 派生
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

罗盘结构化导入在写入上述链路前增加来源校验：

```text
Chrome Profile 中的插件安装
  ↓ installationId + shared containerId
浏览器容器登记
  ↓ sourceType + 直播间 + 账号认领
罗盘结构化 captureContext
  ↓ 与直播数据单范围一起校验
rawMetrics
```

容器归属只阻止错误浏览器环境写入错误数据单，不参与接播扣减或派生指标计算。手工导入没有 `captureContext` 时保持原有流程。

### 4.2 千川数据单

```text
排班场次
  ↓ `derived_sync` outbox → 后台 worker 生成对应千川数据单
千川截图 / OCR / 手工导入
  ↓
千川累计基础字段
  ↓ 接播扣减
扣减后的单场字段
  ↓ 派生公式重算
finalMetrics
```

数据单列表是纯读：`GET /api/live-data-sheets` 与 `GET /api/qianchuan-data-sheets` 不创建、更新或迁移数据。排班变更和服务启动预生成通过 outbox 触发派生；outbox 使用租约、幂等 `operationId`、有限重试与 dead-letter，避免页面刷新成为隐式写入入口。排班业务变更、命令 receipt 与 outbox 入队在同一 PostgreSQL 事务内完成；工作台写请求的 `Idempotency-Key` 认证重试或网络重放直接复用首次排班结果，不会重复生成同一业务日期的数据单。

worker 完成后仅发布 `live-data/qianchuan-data` refresh hint；页面重新查询数据单和 OperationsProjection，事件本身不携带、更不写入业务状态。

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

## 浏览器会话代理与容器（P1/P2）

`BrowserSessionContainer` 是本机浏览器登录状态边界，`DataSourceConnection` 是“来源 + 直播间 + 账号”的业务归属。正式产品名称为“浏览器会话代理”；P1 的本机启动器是它的开发原型，只在本机 `127.0.0.1:17891` 接收受控容器操作：创建隔离 Profile、启动 Chrome、发起一次性插件配对。代理私有保存 `user-data-dir`，工作台只保存容器 ID、安装实例和业务连接归属。

这使罗盘大号/小号可并行登录，同时不改变直播数据单、排班或指标归属。默认共享浏览器继续可用于不存在冲突的来源。详见 [页面采集插件契约](plugin-contract.md)。

P2 将连接的运行 URL 与容器归属统一到工作台：插件只能由原容器更新 URL 或显式迁移连接；弹窗通过本机启动器按 shared 或 isolated Chrome。工作台不保存任何本机路径或凭据。

P2.1 将原型封装为可分发的 Windows 浏览器会话代理包：包内含运行时和双击安装入口，安装后在当前用户登录时自动启动。P2.2 增加设备凭据哈希、运营授权状态和两分钟连接租约：插件本机保留凭据，工作台只保存哈希；同一连接的有效租约不能被另一台设备静默覆盖。它仍只负责本机 Chrome 容器；工作台 404、代理离线、设备待授权和账号未登录是独立状态。

Wave A 起，工作台控制面（授权、撤销、删除设备或连接）与设备数据面分离：前者必须使用 `WORKBENCH_OPERATOR_TOKEN`，并且 Web 仅在当前浏览器的 `sessionStorage` 暂存；后者必须携带当前电脑的 `deviceCredential`。任务领取以 `claimToken + claimEpoch` 围栏，完成、失败和进度回传都必须匹配两者；run 创建时冻结 `pageRoute`、`targetSnapshot` 与 `sourceSnapshot`，终端只打开服务端指定路由，插件只在该路由执行，不能以延迟回传或错误页面覆盖新代次结果。

同行定时采集复用电脑授权与连接租约，但不复用实时直播数据容器。每个抖店访问账号绑定独立的同行查询来源；服务端在上海时间 12:00 创建按目标幂等的任务，采集终端原子领取。同一访问账号、设备与容器串行执行，其他来源可并行。详见[同行定时采集模块](modules/competitor-collection.md)。
