# 直播运营工作台可维护性体检与重构路线

更新日期：2026-06-29

## 目标

项目已经从 OCR 历史工具演进成直播运营工作台，当前重点不再是“继续堆功能”，而是控制复杂度：

- 可维护、可扩展、低耦合、高内聚
- 尽量符合 SOLID，尤其是 SRP、OCP、DIP
- 消除高风险重复逻辑，符合 DRY
- 更容易测试，尤其是业务规则和状态流转
- 增强健壮性、可靠性和防御性编程
- 识别明确的性能优化点

本轮只做体检和路线规划，不直接大规模重构业务代码。

## 当前优点

1. **已有基础分层**
   - `src/domain/` 承载指标计算、排班解析、OCR 结构整理等纯逻辑。
   - `src/services/` 承载业务流程。
   - `src/routes/` 负责 HTTP 边界。
   - `src/db/` 封装 PostgreSQL 访问。

2. **测试基础比较扎实**
   - 当前 `npm test` 已覆盖 168 个测试。
   - 排班、数据单、接播扣减、R2 加密、OCR 归一化、前端契约都有测试。

3. **部署可靠性已经有雏形**
   - 部署前全量测试。
   - 上线前数据库备份。
   - release 目录 + current 软链。
   - 健康检查。

4. **业务规则已有领域沉淀**
   - 单主播排班、跨日场次、接播扣减、人工修正、上游变更复核等规则已经落在服务和测试里。

## 主要风险地图

| 优先级 | 问题 | 位置 | 影响 |
|---|---|---|---|
| P0 | 数据单双轨逻辑重复 | `live-data-sheet-service.js` / `qianchuan-data-sheet-service.js` | 修一个漏一个，接播/状态流转容易分叉 |
| P0 | 远程调用缺少统一超时/重试/熔断策略 | OCR、R2、飞书、Puppeteer | 外部服务慢或失败时容易拖住请求 |
| P0 | 直播/千川上传路由重复 | `routes/live-data-sheets.js` / `routes/qianchuan-data-sheets.js` | 上传限制、错误处理、rate limit 容易不一致 |
| P1 | DB 仓储过大 | `src/db/index.js` 约 1470 行 | SRP 弱，新增表/事务风险上升 |
| P1 | 数据对比解释服务过大 | `live-comparison-interpret-service.js` 约 1110 行 | 聚合、过滤、异常、模板、输出混在一起 |
| P1 | 前端数据单组件重复 | live-data / qianchuan-data 多个组件 | UI 修复重复、交互不一致 |
| P1 | API client 不统一 | `frontend/dashboard/src/api.js` 与 `comparison/api.js` | 错误处理、baseUrl、返回结构不一致 |
| P2 | 首屏资源偏重 | router 静态 import 页面 + Recharts/Tremor | 页面越多首屏越慢 |
| P2 | 数据分析过滤主要在 Node 层 | interpret 服务取日期范围后再过滤聚合 | 数据量上来后响应时间会变长 |

## 具体发现

### 1. 数据单服务重复，DRY 风险最高

`src/services/live-data-sheet-service.js` 和 `src/services/qianchuan-data-sheet-service.js` 有大量相似结构：

- `sheetError`
- 日期校验
- `scheduleSnapshot`
- `scheduleContextChanged`
- `absoluteMinute`
- `findAutomaticPredecessor`
- `serializeSheet`
- `recalculateDependents`
- `ensureDay`
- `upload / import / confirm / updateContext / setContinuation`

建议抽出一个轻量的 `sheet-workflow` 内核，而不是抽象成庞大基类。

推荐方向：

```text
src/services/sheet-workflow/
  errors.js
  row-normalizers.js
  continuation.js
  recalculation.js
  create-sheet-service.js
```

直播数据单和千川数据单只传入差异配置：

```js
{
  sheetType: "live" | "qianchuan",
  normalizeMetrics,
  calculateMetrics,
  buildFinalMetrics,
  cumulativeMetricSource,
  repository,
  snapshotForeignKey,
}
```

收益：

- DRY：接播前序、等待上游、依赖重算只维护一份。
- SRP：指标差异留在 domain，流程骨架留在 workflow。
- OCP：未来新增“商品数据单”时，不需要复制 500 行服务。

### 2. `src/db/index.js` 承担过多职责

当前 `src/db/index.js` 同时包含：

- Pool 创建
- 迁移执行
- snapshot repository
- live data sheet repository
- qianchuan data sheet repository
- schedule repository
- 事务逻辑

建议拆为：

```text
src/db/
  pool.js
  migrate.js
  transaction.js
  repositories/
    snapshot-repository.js
    live-data-sheet-repository.js
    qianchuan-data-sheet-repository.js
    schedule-repository.js
  index.js
```

收益：

- SRP：每个 repository 只维护一个聚合根。
- 易测试：可以单测 repository SQL，不需要读 1400 行文件。
- 降低冲突：多人改不同模块时减少同文件冲突。

### 3. 数据对比解释服务需要拆成 pipeline

`live-comparison-interpret-service.js` 现在混合了：

- template 配置
- 参数校验
- 数据读取
- 直播 + 千川 join
- active metrics 选择
- group key 生成
- 聚合
- 排序
- 异常检测
- 问题生成
- rawSheets 输出
- console 日志

建议拆成 pipeline：

```text
src/services/comparison/
  template-registry.js
  fetch-comparison-sheets.js
  sheet-metric-reader.js
  group-sheets.js
  aggregate-group.js
  anomaly-detector.js
  question-generator.js
  build-interpret-response.js
```

保持外部接口不变：

```js
interpretService.interpret({ template, params, audience, options })
```

收益：

- OCP：新增模板只扩展 registry + group/aggregate 策略。
- 易测试：可以单测“聚合”“异常检测”“问题生成”，不用构造完整 HTTP 场景。
- 可维护：以后数据对比继续变复杂时，不会变成一个 2000 行文件。

### 4. 前端需要抽出“数据单通用组件”

目前 live-data 与 qianchuan-data 的组件很像，例如：

- `MetricEditor`
- `SheetDetail`
- `SheetList`
- `ContextDialog`
- 上传/确认/人工修正流程

建议抽出通用壳，差异通过配置传入：

```text
frontend/dashboard/src/sheets/
  components/
    GenericSheetDetail.jsx
    GenericMetricEditor.jsx
    GenericSheetList.jsx
  lib/
    metric-audit.js
    sheet-status.js
```

直播与千川保留薄封装：

```js
<GenericMetricEditor
  sheet={sheet}
  metricEntries={metricEntries}
  cumulativeKeys={LIVE_CUMULATIVE_METRIC_KEYS}
  valueSources={["normalizedMetrics", "calculatedMetrics", "finalMetrics"]}
/>
```

收益：

- DRY：修一次编辑体验，两边生效。
- 高内聚：数据单相关交互集中在 `sheets/`。
- 防御性：统一处理空指标、非法数字、接播审计链展示。

### 5. HTTP 边界需要统一 validation 和错误模型

目前服务内有多个 `xxxError()` 工厂，route 层也有一些手写校验。建议收敛为：

```text
src/http/
  http-error.js
  validate.js
  async-route.js
  upload-middleware.js
```

建议先不引入大型 validation 框架，保持 KISS。用小函数即可：

```js
requireDate(value, "date")
requirePositiveInteger(value, "id")
requireEnum(value, allowed, "status")
requireObject(value, "params")
```

收益：

- API 错误风格一致。
- 输入防御前移，service 少做 HTTP 细节。
- 测试更简单。

### 6. 外部调用需要统一超时、重试和日志

涉及外部服务：

- Tencent OCR
- Cloudflare R2 / S3
- 飞书 OpenAPI
- Puppeteer 截图

建议增加：

```text
src/infra/
  retry.js
  timeout.js
  logger.js
  lark-client.js
```

优先级：

1. `fetch` 加 `AbortController` 超时。
2. 飞书 token 缓存，避免每次发送都取 token。
3. OCR/R2 失败保留可读错误，但不要吞掉原始 cause。
4. 所有外部调用带 request id / duration 日志。

### 7. 状态流转建议显式化

数据单状态现在散落在 service 中：

```text
pending → processing → needs_review → completed
pending → not_started
needs_review → waiting_predecessor
completed → upstream_changed
```

建议新增状态机模块：

```text
src/domain/sheet-status-machine.js
```

提供：

```js
canTransition(from, to, context)
assertTransition(from, to, context)
```

收益：

- 防御性更强，避免非法状态静默写入。
- 接播、未开播、人工修正、上游变更规则更清晰。
- 测试状态矩阵比测 service 分支更稳定。

## 性能优化建议

### P0/P1：低风险性能优化

1. **数据对比接口前推过滤**
   - 新增 repository 方法：`listCompletedByDateRange({ startDate, endDate, roomName, accountName, hostName })`
   - SQL 加 `status = 'completed'`
   - interpret 服务不要先取全部再过滤。

2. **增加 partial index**

```sql
CREATE INDEX IF NOT EXISTS live_data_sheets_completed_range_idx
ON live_data_sheets (business_date, room_name, account_name, host_name, start_minute, id)
WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS qianchuan_data_sheets_completed_range_idx
ON qianchuan_data_sheets (business_date, room_name, account_name, host_name, start_minute, id)
WHERE status = 'completed';
```

3. **前端路由 lazy loading**
   - `ScheduleView`
   - `LiveDataView`
   - `QianchuanDataView`
   - `ComparisonView`

4. **大表虚拟滚动**
   - 数据对比表如果超过 300 行，再引入虚拟列表。
   - 不要现在就过度实现，先加阈值和性能监控。

### P2：中期性能优化

1. **对比数据缓存**
   - 可以按 `template + params + updated_at watermark` 做短缓存。
   - 先做内存 LRU，不急着引入 Redis。

2. **汇总表 / 物化视图**
   - 当数据量明显上来后，再考虑每日主播/账号汇总表。
   - 现在不建议过早上，避免 YAGNI。

3. **截图服务复用浏览器实例**
   - 当前每次 share 都 launch browser。
   - 如果分享频率增加，可以维护 browser pool 或单例 browser。

## 建议执行路线

### Phase 0：安全护栏，1 天

- 新增 `src/http/http-error.js`
- 新增 `src/http/upload-middleware.js`
- 合并 live/qianchuan 上传 route 的重复 multer/rate-limit 逻辑
- 前端统一使用 `frontend/dashboard/src/api.js`，废弃 comparison 内部 API client
- 给飞书 fetch 增加超时

验收：

- `npm test` 通过。
- 路由契约测试通过。
- 上传错误文案不变。

### Phase 1：抽数据单 workflow，2-4 天

- 抽 `sheet-workflow` 共用工具：
  - 日期/时间/行字段读取
  - schedule snapshot
  - 自动接播判断
  - 依赖重算
  - 序列化
- live / qianchuan 服务改为配置式调用。

验收：

- 接播相关测试全部通过。
- live/qianchuan service 行数明显下降。
- 新增一个 workflow 单元测试文件。

### Phase 2：拆 DB repository，1-2 天

- 拆 `src/db/index.js`。
- 保持 `createDatabase()` 对外 API 不变，避免大面积调用点变动。
- 新增 `transaction.js` 统一事务模板。

验收：

- 现有测试无需大改。
- repository 文件按聚合拆分。
- `src/db/index.js` 变成组装入口。

### Phase 3：拆 comparison interpret pipeline，3-5 天

- 先提取纯函数：
  - metrics reader
  - grouping
  - aggregation
  - anomaly detector
- 再提取 template registry。
- 最后改 repository 查询，让过滤前推到 SQL。

验收：

- 数据对比契约测试通过。
- template 新增/删除不需要改主 service 大段逻辑。

### Phase 4：前端通用数据单组件，2-4 天

- 抽 `GenericMetricEditor`
- 抽 `GenericSheetDetail`
- 抽 `GenericSheetList`
- live/qianchuan 只保留配置差异。

验收：

- live-data 与 qianchuan-data 视觉/交互一致。
- 组件测试或契约测试覆盖“人工修正、接播审计链、空状态”。

### Phase 5：性能专项，按数据量触发

- 路由 lazy loading。
- completed partial index。
- 对比接口 DB-side filtering。
- 大表虚拟滚动。
- share 截图浏览器复用。

## 原则对应

- **KISS**：先抽重复骨架，不引入重型框架，不做全量架构翻新。
- **YAGNI**：汇总表、Redis、browser pool 暂缓，等真实数据量/调用量上来再做。
- **DRY**：优先消除 live/qianchuan 服务、上传 route、MetricEditor、飞书调用的重复。
- **SRP**：DB、comparison interpret、sheet workflow 分职责拆分。
- **OCP**：数据单类型、对比模板、新指标通过配置/策略扩展。
- **DIP**：服务依赖 repository/client 接口，外部服务通过注入实现，测试用 fake。
- **易测试**：把状态流转、聚合、接播判断从大 service 中提成纯函数。

## 建议先做的三个任务

1. **P0：统一 HTTP 上传与错误处理**
   - 风险低，收益稳定。

2. **P0：抽 `sheet-workflow` 的共享接播/依赖重算逻辑**
   - 这是当前最大 DRY 风险。

3. **P1：拆 `live-comparison-interpret-service` 的聚合 pipeline**
   - 这是数据分析继续扩展的主瓶颈。

