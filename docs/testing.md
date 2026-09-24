# 测试矩阵

## 2026-09-24：主播全生命周期本地交付验证

交付清单含109个源码/测试/工具文件，见[文件指纹](implementation-history/2026-09-24-streamer-delivery-inventory.json)。合并前构建通过，最终串行回归2822通过、0失败、2条件跳过；旧资料隔离PG 8/8、资格/映射39/39、页面/生命周期/工作量组合74/74分别留证。条件跳过不计通过，分层结果不冒充同一轮全部重跑。

收尾全量触发原实时刷新测试的可见性模型矛盾，已通过确定性对照定位并只修测试，未改生产hook或删除断言；失败与重跑日志保留。[交付核对](implementation-history/2026-09-24-streamer-delivery-audit.md)说明证据及仍待执行的正式映射、生产切换和业务验收。

更新日期：2026-09-02

本文档用于选择模块级验证命令。目标是每次改动都跑到足够覆盖，不靠全量测试硬扛，也不漏关键规则。

## 1. 通用规则

- 文档改动：不需要跑测试，但要检查链接和过时内容。
- 数据公式改动：必须跑 domain/service 测试和对应前端契约测试。
- 前端视觉或交互改动：除测试外，还要浏览器验证桌面和移动端。
- API 改动：必须跑 route 测试。
- 数据库结构改动：必须跑 migration/db-shape/repository 测试。
- 部署前：必须跑 `npm test`，部署脚本也会再次运行。

## 2. 模块测试

### 直播数据单

```powershell
node --test test\live-data-sheet-metrics.test.js test\sheet-workflow.test.js test\live-data-sheet-service.test.js test\live-data-sheets-route.test.js
node --test test\live-data-sheets-frontend-model.test.js test\metric-editor-model.test.js test\sheet-detail-model.test.js test\frontend-contract.test.js
```

### 千川数据单

```powershell
node --test test\qianchuan-sheet-metrics.test.js test\sheet-workflow.test.js test\qianchuan-data-sheet-service.test.js test\qianchuan-data-sheets-route.test.js
node --test test\qianchuan-sheet-detail-model.test.js test\frontend-contract.test.js
```

### 直播大屏与千川插件提交

```powershell
node --test test\live-dashboard-submission.test.js test\live-dashboard-plugin-contract.test.js
node --test test\plugin-account-target.test.js test\plugin-account-target-service.test.js
```

覆盖实际数据单签发、续播分段、提交幂等，以及千川子数据单缺少 `scheduleEntryId` 时的手动提交和自动上传。账号目标相关修改还必须覆盖 `business_date` 的字符串值和 PostgreSQL 驱动返回的 JavaScript `Date`：两者都必须命中相同候选，且返回给插件的 `businessDate` 必须为 `YYYY-MM-DD`。发布前还要校验 `manifest.json` 与 `BROWSER_EXTENSION_VERSION` 版本一致。

多会话绑定另须核对：同一账号两个已授权会话均能保存各自 URL；只保存绑定不占通道；活跃租约连同同电脑其他会话都不能抢占；持有者释放后其定时任务不重新抢占，另一个会话可接管，明确恢复后才重新申请；解绑一个会话不影响另一个；旧页面场次、场次证据缺失不得自动写入今日数据单。自动测试、插件产物核对和两位运营在实际会话中的验收分别记录，不能互相替代。

隔离数据库回归：`node scripts/run-postgres-gate.js scripts/verify-multi-session-capture.js`，并重跑 `scripts/verify-browser-session-connection-auth.js`。两者都只允许项目脚本生成的无数据卷本机 PostgreSQL 或显式 `POSTGRES_GATE_URL` gate，不连接生产库。

### 千川素材

```powershell
node --test test\qianchuan-materials.test.js test\qianchuan-material-repository.test.js test\qianchuan-material-window.test.js
node --test test\qianchuan-materials-frontend-contract.test.js
```

### 千川计划

```powershell
node --test test\qianchuan-plans.test.js
```

### 同行采集

```powershell
node --test test\competitor-collection-*.test.js test\collector-runtime.test.js test\collector-runtime-split-contract.test.js test\collector-page-capture-controller.test.js test\competitor-page-message-controller.test.js test\compass-competitor-page-adapter.test.js test\buyin-candidate-page-adapter.test.js test\terminal-session-registry.test.js test\collector-system-info.test.js test\background-module-contract.test.js
npm run build:dashboard
```

涉及 PostgreSQL 领取、投影、SLA 或迁移时，还必须在可丢弃的本地 gate 数据库执行：

```powershell
# 推荐：自动创建无数据卷的本机 PostgreSQL，验证结束后自动删除
npm run verify:competitor-collection:postgres:local

# 已有本地可丢弃数据库时，才使用显式连接串入口
$env:POSTGRES_GATE_URL = "postgresql://<user>:<password>@127.0.0.1:<port>/table_extraction_gate"
npm run verify:competitor-collection:postgres
```

gate 只接受 `localhost` / `127.0.0.1` 的 `table_extraction_gate*` 数据库，严禁指向生产库。

### 直播对比和主播对比

```powershell
node --test test\comparison-frontend-contract.test.js test\live-comparison-chains-service.test.js test\live-comparison-route.test.js
node --test test\streamer-comparison-service.test.js test\streamer-comparison-route.test.js test\wave-3-historical-golden-samples.test.js
```

### 排班

```powershell
node --test test\schedule-service.test.js test\schedule-repository.test.js test\schedules-route.test.js
node --test test\control-shift-service.test.js
node --test test\schedule-parser.test.js test\schedule-export.test.js
node --test test\schedule-frontend-contract.test.js test\schedule-keyboard.test.js
node --test test\schedule-timeline.test.js test\schedule-timeline-interactions.test.js test\schedule-timeline-rendering.test.js test\schedule-pointer-session.test.js
```

### 主播管理

```powershell
node --test test\streamer-roster.test.js test\streamers-frontend-contract.test.js test\streamers-lib.test.js
node --test test\schedule-service.test.js test\schedules-route.test.js
```

### 截图、OCR、R2、采集执行器与直播监控

```powershell
node --test test\snapshot-service.test.js test\snapshots-route.test.js test\r2.test.js
node --test test\extract-snapshot.test.js test\ocr-normalization.test.js
node --test test\capture-service.test.js test\capture-lab.test.js test\capture-repository.test.js test\live-monitoring.test.js
node --test test\frontend-contract.test.js
```

### 评论分析、快捷回复与协作事件

```powershell
node --test test\live-comment-capture-contract.test.js test\quick-replies-route.test.js
node --test test\collaboration-realtime.test.js
```

### 数据库和迁移

```powershell
node --test test\db-shape.test.js test\migration-groups.test.js test\migrate.test.js
```

### 通用 PostgreSQL migration replay gate

```powershell
# 自动创建无数据卷的本机 PostgreSQL，验证结束后自动删除
npm run verify:postgres:local
```

该命令只接受本机 `table_extraction_gate*` 数据库，使用随机容器名和 Docker 自动端口；Wave 0 fixture 从最小历史 `snapshots` schema 升级后重放完整 migration 两次。它证明 harness 与 replay 机制可用，但不替代业务 Wave 对其实际修改 migration 提供的 N/N-1 fixture。

### 静态资源和部署契约

```powershell
node --test test\app-static.test.js test\deployment-contract.test.js test\config.test.js
```

## 3. 前端构建

仪表盘改动：

```powershell
npm run build:dashboard
```

全量验证：

```powershell
npm test
```

## 4. 双主题视觉与状态回归

统一设计改动必须在 Demo 环境验证，不以静态契约代替浏览器检查：

```powershell
npm --prefix frontend/dashboard run demo:dev -- --host 127.0.0.1 --port 27920
```

成功态至少覆盖当前 14 个仪表盘路由：

- `/schedule`
- `/streamers`
- `/live-data`
- `/qianchuan-data`
- `/qianchuan-plans`
- `/qianchuan-materials`
- `/qianchuan-materials/live-room`
- `/qianchuan-materials/material`
- `/live-comparison`
- `/streamer-comparison`
- `/competitors`
- `/browser-sessions`
- `/comment-analysis`
- `/streamers/:streamerId`

每个路由检查 `1440 x 1000`、`900 x 1000`、`390 x 844` 三档视口，以及 Light / Dark 两套主题，共 84 个组合。检查首屏业务面、文字和控件重叠、表格固定列与横向滚动、弹窗边界、主操作可达性和 Dark tooltip 对比度。

状态抽查至少覆盖：首次 loading、empty、保留旧数据的 refresh error、partial 缺证据、授权失败、OCR 失败后草稿保留。键盘抽查覆盖 skip link、筛选、排序、展开、列设置、抽屉与弹窗关闭后的焦点返回，并核对 `aria-sort`、`aria-expanded`、`aria-busy` 和 live region。

截图只输出到临时目录，不提交 `dist`、截图或浏览器缓存。
## 5. 真实数据抽样

涉及数据口径时，上线前至少抽样核对：

- 一条有成交的正常场次或素材。
- 一条有消耗但无成交的记录。
- 一条接播或跨日记录。

核对项：

- 客单价是否等于成交金额 / 订单或人数。
- ROI 是否等于成交金额 / 消耗。
- 退款率是否等于退款金额 / 成交金额。
- 累计值是否正确扣减为区间值。
- 大号/小号、直播间、主播是否没有互相污染。

## 6. 测试补充原则

新增规则时至少补一个失败过或容易错的用例：

- 来源字段错误但基础字段正确。
- 分母为 0。
- 跨日。
- 接播。
- 重复上传或重复确认。
- 数据源隔离，例如直播数据存在但千川数据缺失。
