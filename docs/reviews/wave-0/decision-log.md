# Wave 0 决策记录

更新日期：2026-08-11

## D-W0-001：路线图遗漏的已注册模块

状态：`approved`<br>
级别：P0<br>
decision owner：用户

### 已确认发现

当前 `server.js` 已注册、且具有 route/service/domain/repository/view 或测试证据的以下模块未出现在已批准路线图的任一业务 Wave：

1. 千川计划：`qianchuan-plans` route、service、domain、repository、`QianchuanPlansView.jsx`、`qianchuan-plans.test.js`。
2. 协作事件与审计：`collaboration-events` route、realtime event hub、notifier、audit repository、`collaboration-realtime.test.js`。
3. 次级遗漏：`control-shift-service`、`live-monitor-service`、Capture Executor 页面未被对应 Wave 显式列出。

### 影响

若不分配，这些模块无法满足路线图“同行采集之外所有模块达到 complete”的成功标准；若静默加入，则违反 Scope Manifest 的范围冻结规则。

### 已批准方案

- 千川计划并入 Wave 5（与千川素材同属运营投放输入，但保持独立 Delivery Slice）。
- 协作事件与审计并入 Wave 8（横切契约收敛，独立 Delivery Slice）。
- `control-shift-service` 明确并入 Wave 1；`live-monitor-service` 和 Capture Executor 页面明确并入 Wave 4。

用户已于 2026-08-11 确认上述归属。Wave 0.b 负责补齐对应稳定文档；后续 Wave 仍须在 Delivery 前冻结实际文件与 gate。

## D-W0-002：开发未完成模块延期 Review

状态：`approved`<br>
级别：P0<br>
decision owner：用户

### 已确认决定

以下模块尚未开发完成，不进入当前架构级 Review：

1. 千川素材（包含素材数据、素材采集及其分析链路）。
2. 评论分析与快捷回复。

### 影响与执行

- 路线图将千川素材、评论分析与快捷回复改为 `deferred_pending_development`；此前 Wave 0.b 文档仅保留为源码快照，不能表述为业务 Review 已完成。
- 直播评论采集、截图 / OCR、千川计划及其他模块不因本决定自动延期。
- 两项均须在开发完成后重新建立独立 Delivery Slice，重新确认范围、状态机、测试与真实验收 gate，才可启动 Review。

用户已于 2026-08-11 确认上述延期。
