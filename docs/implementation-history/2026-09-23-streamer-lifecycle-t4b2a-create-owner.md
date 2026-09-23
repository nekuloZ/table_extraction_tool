# T4b2a：未知创建结果与原员工核对

日期：2026-09-23。状态：LOCAL_VERIFIED_PARTIAL。实施树 `.runtime/streamer-lifecycle-20260922`，基线 `131d158`。本批使用 executing-plans，限定两个客户端模块和两个测试文件；没有提交或部署。

## 问题与改动

T4b1 已支持页面实例内使用原 UUID 重试，但原实现会在之后遇到确定性 4xx 时清空请求。第一次响应丢失、第二次登录失效不能证明第一次未提交；直接允许换内容/换号可能造成重复创建。这是本地回归复现，不声称已发生线上事故。

- `streamers/lib/create-streamer.js` 区分首次明确拒绝与此前已经结果未知。首次明确拒绝仍允许修改；此前已未知、畸形成功回执或请求内容冲突的请求继续保留，后来的 4xx 不能清除原编号。不自动重试，也不将旧回执当当前档案。
- 创建客户端可选择固定 `expectedEmployeeId`，只通过 Web 请求选项传递，不放入业务 JSON，也不作为服务端操作者身份。
- `auth/employeeFetch.js` 复用业务写入原有的 `/api/auth/me` / CSRF 预检，同时比较原员工 ID；不匹配时不发送业务请求。无有效原员工、关闭员工认证或用于不支持的读取/认证接口时拒绝，不静默降级。
- 没有指定该选项的既有请求保持原行为；未启用认证的普通预览仍原样转发。选项不会传入底层 fetch。不新增凭据缓存、登录系统或插件认证要求。

原员工核对是客户端意图保护，不是新的权限控制；后端认证和会话绑定 CSRF 仍是安全边界。预检后 cookie 切换的组合测试由真实 Express middleware 拒绝。服务端创建业务在本测试中使用合成回执夹具，不等同真实 PostgreSQL 事务验收。

## 范围与分工

冻结文件：`frontend/dashboard/src/auth/employeeFetch.js`、`frontend/dashboard/src/streamers/lib/create-streamer.js`、`test/employee-fetch.test.js`、`test/streamer-create-client.test.js`，以及根 TODO/本记录。

KISS / DRY：员工比较与获取 CSRF 共用一次原预检，不额外查两次身份。SRP：传输层检查员工，创建客户端维护请求结果。YAGNI：未引入通用队列、后台自动重试或第二套认证；未修改表单、数据口径、阶段历史、后端、迁移、采集、实际数据单与工作量。旧历史自动导入仍暂停。

## 验证

- 先红：`.runtime/t4b2a-red.log`，16 项中 11 通过、5 失败，分别捕获后续拒绝丢失原请求、缺少员工检查及组合边界。
- 修复后专项：`.runtime/t4b2a-focused.log`，**16/16**，0 失败/跳过，退出 0。包括未知后 400/401/403/404/409/422、畸形回执后换员工、同请求重复提交、读取当前档案，以及真实创建客户端 → Web 预检 → Express/CSRF 的组合测试。
- 构建：`.runtime/t4b2a-build.log`，退出 0，13.79 秒；仍有既有大 chunk 提示。
- 完整串行：`.runtime/t4b2a-full-serial.log`，`npm run test:serial`，**2763 通过、0 失败、2 条件跳过**，共 2765 项，208.42 秒，退出 0。包含原草稿与产品表单实际 React 浏览器测试的 1440/390 两尺寸；独立 PostgreSQL route/service/repository/domain gate、截图备份 PostgreSQL/encryption gate 未配置，跳过不计通过。
- 四文件严格 UTF-8 无 BOM；两个已跟踪修改文件 `git diff --check` 通过。创建客户端和对应测试为前批累计未跟踪文件，未以 Git 已跟踪差异冒充其完整变更统计。既有其他 WIP 保留。
- 迁移两文件 SHA-256 与 T4b1 一致；本批未运行 PG gate。未改视觉布局，沿用完整测试中的实际 React 桌面/手机表单回归，不将前批视觉 smoke 记为本批新结果。

## 未完成与下一步

`StreamersView` 本批尚未提供原员工参数：员工一致性保护目前仅完成可选客户端能力及组合回归，不能宣称页面已完成员工隔离恢复。未知后拒绝保留原编号的修复不依赖该参数，已用于现有创建客户端。

下一子批接同员工的未知创建跨导航/整页刷新恢复，使用原表单展示、显式核对，不自动 POST；还须明确浏览器保存范围与失败处理、验证换员工不可恢复他人请求。当前没有新增浏览器持久保存，不保证强制关闭/刷新后仍保留请求。列表品筛选/摘要和生命周期动作也未接完，整个 T4 尚未完成，不可发布半套前后端。
