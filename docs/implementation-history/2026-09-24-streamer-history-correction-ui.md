# 主播历史更正：原抽屉接线与验收边界

日期：2026-09-24。实施树 `.runtime/streamer-lifecycle-20260922`。状态：页面已实现，真实数据库页面验收尚未通过；未提交、未部署。

## 已实现

- 原 `StreamerEditDrawer` 增加“更正合作历史”，在用与归档档案均可进入。先真实读取，再显式选合作段；不从当前阶段标签或今天推断旧日期。
- 同一原抽屉内编辑合作段与其阶段，前后值可见，原因必填并显式确认；修改任一字段或原因后原确认失效。相邻日期不自动补改。
- 复用 `history-correction` 生成最小字段 patch；原生命周期 writer 负责认证、原请求编号、会话内备份、回执与当前档案读回。没有新保存接口、认证绕过或独立表单。
- 原草稿值与基准版本保持成对；重新读取最新后逐项选择“保留我的修改 / 采用最新值”，明确采用核对结果才建立新基准。未改字段采用最新值，不把旧整份快照写回。
- 待核对请求只显示不可变原 patch；刷新后不伪造旧基准，不自动重报，不允许更换目标。新展示组件没有网络和保存逻辑。

实际文件为 TODO 已冻结的 7 个源码/测试文件。KISS/DRY：沿用原抽屉、writer 与模型；SRP：展示组件只表达状态，纯函数负责差异与核对；YAGNI：不建立全局历史编辑平台，不改采集、薪资或后端期间规则。

## 验证

实施树 `.runtime/`：

- `history-ui-model.log`：9/9。
- `history-ui-targeted.log`：13/13，包含真实 React 管理页、模型、原生命周期页面相邻回归。1440/390/320，活动与归档、相邻日期缺口拒绝、版本冲突、读取失败保留、原请求响应丢失/刷新恢复、不重复写入。常规场景使用真实领域函数与受控状态，不是实际 SQL 成功证明。
- `history-ui-build.log`：构建通过，原大 bundle 警告保留。构建之后仅追加 history.loading 时禁用整个生命周期 fieldset 及读取状态文字，最终构建与相关回归仍待重跑。
- 首轮 `history-ui-browser.log` 因脚本 dismiss beforeunload 导致刷新超时。修正测试为接受 beforeunload、其余确认仍 dismiss，再跑上述 13/13；未修改生产离开保护。
- `.runtime/history-ui-1440.png`、390、320 已生成；主代理查看桌面及390，文字/确认/主按钮可读，横向几何断言通过。并非完整发布视觉 gate。
- `history-ui-pg.log`：原 73 场景通过，新历史整页无法加载：隔离 app 遗漏实际 accountProductPeriodService。已按生产装配补齐，产品 API 增加 200/数据断言。
- `history-ui-pg-final.log`：原 73 场景通过，新历史整页能进入，但首个写请求 403，原“单边日期缺口应 409”断言未通过。认证 publicBaseUrl 为 `https://workbench.example`，浏览器为随机 localhost HTTP；`src/auth/employee-http.js:43–47` 要求精确 Origin，不能用放松认证修复测试配置。本轮未继续第三次尝试；按 executing-plans 连续失败暂停。
- diff 检查通过，迁移 SHA-256 与 T5 一致。Docker 只读查询未发现剩余 `table-extraction-gate-*` 容器。

## 下一步

仅先修隔离 harness：服务开始监听后，以实际监听地址装配 employee access/auth 的 publicBaseUrl，明确 allowHttp 用于本机测试，不改生产规则，也不改请求 Origin 假装生产地址。随后重跑同一真实页面 → HTTP → SQL → 回执读回断言，再运行最终构建、相邻/全量、视觉 gate。

历史更正尚未达到完整验收；主播升级不能宣布全部完成或发布。旧历史自动导入仍暂停，未写任何生产资料。

## 续验结果（2026-09-24，替代上面的暂停状态）

测试服务器监听后用实际 localhost Origin 装配原员工认证，保留真实 CSRF 检查，并新增错误 Origin 携有效 token 仍返回403的断言；没有改生产认证。`history-ui-pg-origin.log` 74/74，实际桌面/手机 React 页面到 SQL 的保存、冲突、回执丢失与重试已执行。`history-ui-eligibility-pg.log` 原39/39通过。`history-ui-build-final.log` 最终构建通过；`history-ui-full.log` 2821通过、0失败、2条件跳过；`history-ui-visual-smoke.log` 31/31、`history-ui-visual-full.log` 136/136，含200%与手机。历史更正本地验证完成，但整模块旧档案兼容、发布核对、用户验收仍未完成。用户随后明确授权仅本地补旧待核实记录及隔离验证；没有生产写入或发布。
