# 主播全生命周期：T3b6a 显式 API 与员工留痕

日期：2026-09-23。状态 `T3B6A_API_LOCAL_VERIFIED`。T3 及整体仍 in_progress。未提交、未部署、未开放页面入口；旧入口尚未统一，不可单独发布。

## 范围与核对

实施树 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。保留累计修改；规范文档仅更新根目录 docs。

遵循 executing-plans 分批实施。核对发现旧 create/update/archive/restore 仓储和多组资格/排班验证夹具互相依赖，因此拆为本批显式 API/操作者和下一批 T3b6b 旧入口统一；不是缩减已批准范围。开工范围与 gate 已先写入 TODOS。本批 6 个源码/测试文件；不改登录门禁、采集路径、公式、工作量、数据库迁移或前端。

## 实际变更

1. `src/routes/schedules.js`：追加 `POST /streamers/:id/lifecycle`；输入保持独立命令，不从 stage/isActive 推断动作。仅将中间件设置的 `req.employee` 作为服务上下文传递。正常提交沿现有 `notifyMutation` 通知；已提交请求回执不再发送一条“新变更”事件。
2. `src/services/schedule-service.js`：增加 `transitionStreamerLifecycle`，无合法服务器员工上下文时返回 `401 EMPLOYEE_SESSION_INVALID`；取字符串员工 ID 和最多 200 字姓名，去掉 provider ID、token、租户及有效期。调用原仓储后复用 `serializeStreamer` 和受影响排班序列化，不让 HTTP 响应混用 snake_case 档案字段。
3. `src/db/repositories/schedule-streamer-repository.js`：原创建/阶段/结束/再次合作/更正/撤销命令接受服务端独立 actor 参数，在原操作 INSERT 中同时保存 `{type:"employee",id,name}`；不纳入客户端命令正文。原请求回放保留原操作者，不因后来另一位获准员工核对回执而改写审计。既有无上下文内部测试命令保持空 actor，不能据此宣称所有旧写入口已取得员工身份。
4. `test/streamer-lifecycle-api.test.js`：9 项实际 HTTP 中间件与服务适配测试，仓储在该层使用桩；证明 401/403、伪造头不被采用、序列化、回执不重复通知以及错误透传，不把它当作真实 SQL 证明。
5. `scripts/verify-streamer-lifecycle-api-postgres.js`：7 组实际 App→员工访问中间件→排班路由→服务→仓储→隔离 PostgreSQL 场景；仅 `readSession` 是固定外部会话样本，未用真实飞书服务。实际 SQL 验证五种显式命令、最小 actor 落盘、正文伪造字段/陈旧版本/错误请求/未知目标拒绝、另一员工重放不改留痕、提交后响应失败恢复、末步审计 SQL 失败全回滚。
6. `scripts/verify-streamer-lifecycle-create-postgres.js`：沿现有一次性数据库装配追加新 HTTP gate，41 组增加至 48 组。

新接口的成功响应仍为 `{data:{operation,streamer,cooperationPeriods,stagePeriods,historyIssues,affectedEntries}}`，现有错误 code/status/details 透传。`operation.replayed` 表示原操作回执，不表示响应中的旧版本档案是当前最新；页面接入时仍须按已确认 D12 另读最新档案并保持草稿基准。

### 身份与可靠性边界

- HTTP 身份取自现有 `createEmployeeAccess`，原 Cookie/Origin/CSRF 与成员状态校验不变；正文 actor/employee 为未知字段，由原命令规范化拒绝。路径不加入采集器例外，插件上传也不接人事身份规则。
- 仓储 actor 参数是受信任的服务端上下文，不是另一个客户端输入接口。无中间件装配的新增 HTTP 路径也会在服务层拒绝；本轮没有新增角色权限。
- 五种命令均真实通过 HTTP；创建测试用于装配数据和验证内部 actor。旧 `POST /streamers` 尚未切换到原子创建，也没有宣称新建 HTTP 已完成。
- 提交后响应失败通过“SQL 已提交、随后通知依赖抛错”的受控场景验证；不是实际网络拔线测试。原 UUID 重试只回放回执，不重复写数据库或发送新变更。未新增可靠事件队列，不承诺失败的那条通知已送达。
- 首次测试夹具有一个结束括号笔误，修正后发现真实登录路由还要求 startAuthorization/finishAuthorization/logout 接口。补齐为明确抛错的未使用外部边界后，9 项通过；没有修改登录校验或业务断言来掩盖失败。
- 注入审计 SQL 故障的服务端日志含 `gate lifecycle audit failure` 属预期失败样本，HTTP 返回 500 且数据库完整回滚；不把所有 error 字样一概当作 gate 失败。

## 验证结果

路径相对实施树，专项与全量不重复相加。

- API/服务新增 **9/9**；联合原生命周期、排班服务/路由/身份专项 **233/233**，日志 `.runtime/t3b6a-focused.log`。
- 命令＋显式 HTTP PostgreSQL **48/48**，退出码 0，日志 `.runtime/t3b6a-api-postgres.log`；报告 `.runtime/streamer-lifecycle-create-cf971f7c-4d65-4c90-9bfb-e887d513334a.json`。
- 既有映射/资格/期间 PostgreSQL **39/39**，退出码 0，日志 `.runtime/t3b6a-existing-postgres.log`；报告 `.runtime/streamer-product-mapping-fea97b35-0f7d-4cc5-b5b6-79bb9ee39b29.json`。
- 全量 Chrome 串行回归退出码 0：**2726 通过、0 失败、2 条件跳过**，共 2728 项，耗时 195.62 秒；日志 `.runtime/t3b6a-full-serial.log`。跳过的独立库 `isolated PostgreSQL: real route/service/repository/domain gate` 和 `screenshot backup: actual routes/services/repositories, encryption and PostgreSQL boundaries` 未计通过；另跑 48/39 组主播专项不替代它们。
- 6 文件 Node 语法、严格 UTF-8 无 BOM 通过；3 个已跟踪源码 `git diff --check` 通过。本批没有 UI 改动，不把全量旧浏览器测试当新生命周期页面验收。

| 文件 | SHA-256 |
| --- | --- |
| src/routes/schedules.js | `f9938952acc6c8550c678deab3ec10da89e0fc57c360b0f054633e692e9fcb0c` |
| src/services/schedule-service.js | `3dc9a5528e5be4fba11371a4cebec153f9c087dd710780a3577f5b152eb7c01d` |
| src/db/repositories/schedule-streamer-repository.js | `109cf2992cf6a4a86f10b97015de000c92fd656172a144e87cef91df849dcf0b` |
| test/streamer-lifecycle-api.test.js | `c47f80a4f2ca8c3fd5bb3abc704f9a1247faa0b67d6b9c4f662702c29464999f` |
| scripts/verify-streamer-lifecycle-api-postgres.js | `1ff8adf562118bf8f57dcafe047c11948ea3bb04c9368a4973afe4c78e733a6a` |
| scripts/verify-streamer-lifecycle-create-postgres.js | `082c35455b119cfc11d593480045552bf5cec61f786548e4e0e26560cc544cc2` |

## 未完成与下一步

T3b6b 统一旧创建、基本资料、归档、恢复及其全部生产调用与回归；关闭只写 is_active 或阶段投影的旁路，普通资料保存不得修改期间。归档预览查询参数、详情读取和页面草稿也仍需后续接入。完成切换与回归前，不能将本工作树用于部署。

旧档案自动 legacy_import 仍暂停，未再次尝试；未连接生产、执行映射或改动 migration。两份迁移指纹仍为 `migrations.js: d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6` 和 `streamer-lifecycle-migrations.js: afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。保留用户累计工作树，不声明干净。KISS/YAGNI：不另造登录或事件恢复平台；DRY：复用原登录中间件、命令、序列化和通知；SRP：路由传上下文，service 适配身份与响应，仓储原子保存留痕。
