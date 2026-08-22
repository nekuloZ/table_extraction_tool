# Wave 1 Code Quality Review

更新日期：2026-08-12<br>
状态：`reviewing`（W1.a）

## 审查原则

- 只记录会直接影响可靠性、可维护性或后续开发速度的问题。
- 文件长度只是信号；拆分必须对应明确职责、事务 owner 与可独立测试边界。
- 保持现有 route/service contract，使用渐进 facade 迁移，避免大爆炸式重写。

## W1.a 已确认问题

### CQ-W1-001：schedule service 与 repository 超过单一职责边界

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-010）
- 量化证据：
  - `src/services/schedule-service.js`：1226 行、约 60 个函数。
  - `src/db/repositories/schedule-repository.js`：896 行、35 个 repository 方法、同时包含 pool 查询和多个事务写路径。
- 职责证据：两者混合 room/streamer catalog、schedule query、command transaction、projection sync，以及属于 W1.b 的 control/share/export。
- 开发失败场景：实现范围锁、统一 revision 和 outbox 时，多项改动集中在相同构造器和大对象中，容易形成循环依赖、事务 owner 不清及高冲突修改。
- 决策：保留 facade，渐进拆出 catalog、query、command/transaction、projection-outbox；W1.b 再迁出 control/share/export。
- 完成标准：拆分后每个模块有单一职责和直接测试；共享事务只使用 `withTransaction`；现有 API contract 持续通过。

### CQ-W1-002：错误契约缺少稳定 machine-readable code

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-011）
- 代码证据：
  - `src/services/schedule-core.js:1-6`：`scheduleError()` 只写入 status 和 expose。
  - `src/services/schedule-service.js`：多个 409 分别表达 revision 缺失、已开播锁定等不同恢复动作。
  - `src/routes/schedules.js:81-137`：route 内还重复手工创建 503 Error。
- 开发失败场景：前端看到 409 后无法区分应刷新、改时间还是人工确认，只能依赖中文 message；文案调整会破坏控制流。
- 决策：统一 `scheduleError(message, status, code, details)`、小型错误目录和数据库错误边界映射；前端只按 code 分支。
- 完成标准：route contract 固定 status/code/details，所有恢复交互不匹配中文文案，数据库错误不泄漏到 API。

### CQ-W1-003：capability probing 会静默关闭关键业务校验

- 级别：P1
- confidence：10/10
- 状态：`decision_confirmed`（D-W1-012）
- 代码证据：
  - `src/services/schedule-service.js:497-510`：repository 缺少 `listEntries` 时直接跳过导入/复制锁定检查。
  - `src/services/schedule-service.js:587-589`：缺少 `listRooms` 时跳过主播房间引用校验。
  - `src/services/schedule-service.js:683-685`：缺少 `updateRoom` 时自动降级为只能改名的旧路径。
  - `src/services/schedule-service.js:1158-1161`：缺少 `getEntry` 时删除路径无法执行已开播锁定检查。
- 开发失败场景：测试或生产装配漏注入一个方法，服务仍成功启动并接受请求，但相应保护规则没有运行。
- 决策：拆分后的 service 构造时校验必需 port；测试使用完整 fake builder；只有显式配置的外部能力可选。
- 完成标准：生产业务路径不存在跳过安全校验的 capability probing；缺失依赖在启动或创建 service 时明确失败。
