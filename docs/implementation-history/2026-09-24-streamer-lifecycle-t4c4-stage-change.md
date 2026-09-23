# T4c4：原主播抽屉变更合作阶段

日期：2026-09-24。状态：本批本地验证完成；完整 T4 未完成。未提交、未部署。

## 范围与实现

实施树 `.runtime/streamer-lifecycle-20260922`，基线 `131d158`；保留前序全部 WIP。本批只改四个文件：

- `frontend/dashboard/src/streamers/lib/lifecycle-client.js`
- `frontend/dashboard/src/streamers/components/StreamerEditDrawer.jsx`
- `test/streamer-lifecycle-client.test.js`
- `test/streamer-lifecycle-browser.test.js`

在原“人员生命周期”区增加变更阶段入口，不新建表单或请求框架。新阶段、生效日期及原因显式填写；当前合作段、阶段与开始日取自详情读取，缺历史、未核对旧段和无效日期不推断。新阶段生效日必须晚于当前阶段开始日，同日录错提示走历史更正，不制造重叠段。

提交只带 `change_stage` 契约字段，不传姓名、品、旧结束日等其他操作字段。复用公共 writer、原员工核对、固定 requestId/body、回执后 GET 当前档案。旧 revision 由服务端拒绝，不自动换版本；未知结果冻结字段，刷新后恢复原请求。

未改后端、迁移、采集、排班计时或工作量；历史更正、独立详情仍是后续批次。自动 `legacy_import` 继续暂停，不写生产映射，不连接生产库。

## 验证记录

- 先红：新客户端回归因尚无 `stageChangeContext` 失败（4 通过/1 预期失败），随后实现通过；未降低原断言。
- `.runtime/t4c4-client.log`：70/70，退出 0。含真实领域输入规范化与原阶段日期/撤销规则相邻测试。
- `.runtime/t4c4-browser.log`：11/11，退出 0。实际管理页、实际客户端与员工请求处理，HTTP/状态使用本地可控样本。新增阶段提交调用真实 `planStreamerTransition`，但不代表真实数据库事务或生产验收。
- 页面覆盖：缺阶段历史不提交；阶段/日期不默认猜值；同阶段、同日阻断；明确生效日；旧版本拒绝且草稿保留；提交后响应中断、刷新不自动 POST、同请求重放、读回中断后仅 GET；原创建恢复/基本资料草稿/结束合作/撤销/再次合作均保留。
- `.runtime/t4c4-build.log`：构建通过，退出 0，仅既有 bundle 大小提示。
- `.runtime/t4c4-full.log`：完整串行 2802 通过、0 失败、2 条件跳过（共 2804），退出 0，229.89 秒。跳过项为需显式配置 `POSTGRES_GATE_URL` 的实际路由/服务/仓储 gate 与截图备份 PostgreSQL gate；本批未另跑 PG，前批 PG 不算本批结果。
- `.runtime/t4c4-visual.log`：既有前端视觉 smoke 31/31，退出 0；报告 `output/frontend-design/smoke-20260923T170439Z/summary.md`（目录时间为 UTC，本地日期 9 月 24 日）。新增阶段操作的实际交互与截图由上述页面回归验证，不把演示页 smoke 当作真实写入验收。
- 桌面 1440 和手机 390 均真实点击验证，无 pageerror、无水平越界；截图已查看。沿用原测试中途切换视口：`t4c4-stage-390.png` 实际为 1440，`t4c4-stage-1440.png` 实际为 390，文件后缀表示测试初始宽度。
- 四文件严格 UTF-8 无 BOM 检查通过，`git diff --check` 无错误（既有 CRLF 提示保留）。
- `src/db/migrations.js` SHA256：`D5307A42DF072D6B8251905A6F8CD023D1405EB576D1E827AB06E81B9E5BD9F6`。
- `src/db/streamer-lifecycle-migrations.js` SHA256：`AFB5EA38AF138C07134D3BF2E2A9F112912904AB4BE99E34A74F6ACC1E339AB9`。两项与前批一致。

## 剩余边界

完整 T4 未完成，不单独发布半套前后端。下一批继续历史更正及独立详情接线；本次不将全量本地测试等同生产业务验收，不重报前批 PG 为本批结果。
