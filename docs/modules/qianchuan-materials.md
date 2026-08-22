# 千川素材数据模块

更新日期：2026-08-11

## 1. 模块职责

千川素材模块负责保存和分析千川后台中“直播间画面”和“视频素材”的分时表现。它解决的是素材和直播间画面投放效果，不是直播场次总账。

只负责：

- 按千川数据单绑定直播间、账号和采集上下文。
- 保存手工导入、短期 token 上传或注册执行器上传的素材批次和明细。
- 处理直播间画面、视频素材、AIGC 标签。
- 按 30 分钟、60 分钟、每日粒度展示累计和增量。
- 计算素材派生指标和占比。
- 提供素材详情页和直播间详情页的数据基础。

不负责：

- 生成排班。
- 替代千川数据单。
- 替代直播数据单。
- 管理浏览器插件 UI 之外的账号登录状态。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 |
| 页面入口 | `/qianchuan-materials` |
| API 前缀 | `/api/qianchuan-materials` |
| Primary action | 查看直播间画面和视频素材在不同时间粒度下的消耗、成交和转化 |

## 3. 数据来源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 千川数据单 | `/api/qianchuan-data-sheets` | 提供场次上下文 |
| 推广详情链接 | 用户配置 | 直播间 + 账号维度 |
| 素材批次 | 手工导入、短期 token 或注册执行器上传 | 每次采集一个或多个 tab |
| 素材明细 | 千川页面表格 | 直播间画面、视频素材 |
| 原始 payload | 插件上传 | 用于审计和防重 |

## 4. 核心规则

素材口径见 [数据口径契约](../data-contract.md#6-千川素材口径)。

关键规则：

- 页面采集到的是累计值。
- 父行展示当前范围内最新累计。
- 子行展示当前粒度的区间增量。
- 粒度支持 30 分钟、60 分钟、每日。
- 表格列名使用业务字段名，不写“半小时消耗”“增量成交”。
- 直播间画面和视频素材要区分展示。
- 占比分母来自同一筛选范围的完整资产池，不受当前 tab 筛选缩小。

### 幂等

- 同一个 token 任务或执行器任务的同一个 tab 重复上传，复用已完成 batch。
- 同一采集时间、业务上下文、tab 和 payload 的重复上传，复用既有 batch。
- 不同采集时间的数据保留为新的时间点。

### 两套作业入口

| 入口 | 已确认职责 | 边界 |
| --- | --- | --- |
| `POST /api/qianchuan-materials/tasks` | 为单个千川数据单创建随机短期 token（默认 120 分钟，最小 10 分钟），返回上传路径。 | token 只用于 `/api/qianchuan-materials/tasks/:token/upload`；过期后返回失败，不能作为执行器凭据。 |
| `/api/capture` | 注册 `qianchuan_material` 执行器、心跳、领取作业、上传与失败回报。 | 是共享采集调度面；上传时可把 `executorCaptureTaskId` 传给素材服务，但 API 归属仍在截图与采集执行器模块。 |
| `POST /api/qianchuan-materials/import` | 在已给出业务上下文时导入可识别的 tab。 | 不能绕过素材字段、窗口和幂等校验。 |

`GET /api/qianchuan-materials/tasks` 会先请求共享采集服务为日期补齐可分派作业，再返回素材任务视图；两个任务表和两套状态的长期收敛方式为 `unknown`，由 W5 冷读确认。

### 时间窗口

素材上传要匹配账号开播窗口。跨日窗口、连续账号窗口、采集时间超出窗口都由 `qianchuan-material-window` 规则处理。

## 5. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/QianchuanMaterialsView.jsx` | 页面编排、筛选、图表和表格组合 |
| 前端 model | `frontend/dashboard/src/qianchuan-data/lib/materials.js` | 前端聚合、选项、趋势和格式化 |
| 表格组件 | `frontend/dashboard/src/qianchuan-data/components/QianchuanMaterialsTables.jsx` | 父子行表格和详情表 |
| route | `src/routes/qianchuan-materials.js` | 素材 API 边界 |
| service | `src/services/qianchuan-material-service.js` | 素材主流程编排 |
| analytics | `src/services/qianchuan-material-analytics.js` | 累计转增量、趋势、占比、汇总 |
| import | `src/services/qianchuan-material-import.js` | payload 清洗、tab 解析、旧插件拒绝 |
| query | `src/services/qianchuan-material-query.js` | 资产查询、序列化、分层响应 |
| tasks | `src/services/qianchuan-material-tasks.js` | token、链接、TTL、上传状态 |
| 共享执行器 | `src/routes/capture.js`、`src/services/capture-service.js` | 注册执行器的分派、领取与回报；可将素材任务送回本模块入库 |
| window | `src/services/qianchuan-material-window.js` | 采集时间与开播窗口匹配 |
| idempotency | `src/services/qianchuan-material-idempotency.js` | 导入指纹和重复上传防重 |
| repository | `src/db/repositories/qianchuan-material-repository.js` | 批次、明细、链接、任务 SQL |

## 6. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-materials/assets` | 按 date、room、account、tab 等查询资产分析 |
| GET | `/api/qianchuan-materials?qianchuanDataSheetId=ID` | 查询某个千川数据单的批次和明细 |
| GET | `/api/qianchuan-materials/tasks?date=YYYY-MM-DD` | 列出当天素材采集任务 |
| PUT | `/api/qianchuan-materials/links` | 保存直播间 + 账号的千川链接 |
| POST | `/api/qianchuan-materials/tasks` | 创建一次短期采集 token |
| POST | `/api/qianchuan-materials/import` | 手工导入素材 JSON/CSV |
| POST | `/api/qianchuan-materials/tasks/:token/upload` | 执行器上传采集结果 |

## 7. 前端展示

- 筛选区必须区分日期、直播间、账号、素材类型、趋势指标和粒度。
- 直播间和账号不使用“全部”作为默认空泛选项；如果需要合计，要明确写“整体”。
- 趋势图支持总消耗、直播间消耗、视频消耗等可切换视图。
- 表格复用数据对比的表格风格：固定关键列、父子行、列设置、横向滚动稳定。
- 父行是累计，子行是当前粒度增量。

## 8. 测试

修改本模块后优先运行：

```powershell
node --test test\qianchuan-materials.test.js test\qianchuan-material-repository.test.js test\qianchuan-material-window.test.js
node --test test\qianchuan-materials-frontend-contract.test.js
```

涉及数据库形状时还要运行：

```powershell
node --test test\db-shape.test.js test\migration-groups.test.js test\migrate.test.js
```

涉及注册执行器分派时还要运行：

```powershell
node --test test\capture-service.test.js test\capture-repository.test.js
```

## 9. 新功能添加指南

新增素材字段：

1. 判断是基础字段还是派生字段。
2. 基础字段进入 `src/domain/qianchuan-materials.js` 的字段 alias。
3. 派生字段进入 `qianchuan-material-analytics.js`。
4. 父行、子行、图表、详情页必须使用同一套字段来源。
5. 增加“来源字段错误但基础字段正确”的回归测试。

新增采集 tab：

1. 先更新 payload import 规则。
2. 再更新 query 分层响应。
3. 最后更新前端筛选和表格。

## 10. 已知风险

- 千川页面是累计值，忘记扣减会造成半小时数据虚高。
- 占比分母如果只用当前 tab，会让直播间画面天然接近 100%，没有分析价值。
- 插件 payload 版本变化必须先在 import 模块识别，不能让旧格式静默入库。
- 短期 token 与注册执行器协议并存；不能把某一方的“已领取 / 已完成”直接解释成另一方的状态已同步。
- 真实页面采集、插件版本升级后的兼容性和生产任务调度选择尚未复验，均为 `unknown`。

## 11. 设计评审纪要（2026-07-08）

### 当前前端实现

页面由四部分组成：
1. 顶部 7 个指标卡（总消耗、总成交、ROI、资产总数、有效/空耗资产、最近抓取）。
2. 分层总览表（直播间画面 / 视频素材 / AIGC 三层）。
3. 区间趋势图 + 右侧「当前判断」面板。
4. 素材资产表（视频 / AIGC 明细，可展开区间变化）。

详情页 `QianchuanMaterialDetailView` 展示单个资产的趋势和区间变化表。

### 优点

- 信息架构符合「总览 → 分层 → 趋势 → 明细」的决策路径。
- 空状态文案解释清楚：「直播间画面不进入素材明细」直接说明原因。
- 趋势图明确标注「横坐标为抓取时间；展示区间新增表现，不展示原始累计值」，避免用户误读。
- 有效 / 空耗 / 观察三种资产状态帮助运营快速定位问题素材。
- 详情页保留返回入口和日期范围，上下文不丢失。

### 待补齐的设计缺口

| 缺口 | 当前表现 | 建议 |
| --- | --- | --- |
| 首屏密度 | 7 个指标卡 + 分层表 + 趋势图 + 分析面板同时出现 | 考虑默认折叠「当前判断」面板或把部分指标下放到分层表 |
| 错误恢复 | 全局 `error` 用 `StatusBanner` 展示 | 增加「重试」按钮，只刷新素材数据 |
| 移动端复杂网格 | `grid-cols-7`、`xl:grid-cols-[1.45fr_0.75fr]` 等 | 验证小屏下是否溢出，关键操作是否可触达 |
| 分层表复用 | `LayerSummaryTable` 手写 HTML table | 当前只有 3 行固定数据，无需 DataTable；若后续增加排序/展开，应迁移到 `DataTable` |
| 数据时效 | 只有「最近抓取」一个字段 | 增加全局「数据更新时间」提示 |

### 结论

`qianchuan-materials` 前端设计比较成熟，主要缺口在首屏密度收敛和移动端验证，不属于结构性问题。
