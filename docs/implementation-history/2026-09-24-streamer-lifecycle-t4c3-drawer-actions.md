# T4c3：原主播抽屉生命周期操作接线

日期：2026-09-24。状态：本批本地验证完成；完整 T4 尚未完成。未提交、未部署。

## 本批边界

继续已确认的 T4，实施树 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`；保留此前全部 WIP。本批只接结束合作并归档、再次合作、撤销最近一次归档。未接阶段变更、历史更正、独立详情或工作量；未改后端、数据库迁移、采集、实际单据和公式。旧历史自动导入继续暂停，不能单独发布当前半套功能。

## 七文件与分工

1. 新增 `frontend/dashboard/src/streamers/lib/lifecycle-client.js`：字段/日期/目标规范化、详情响应验证、结束日预览范围及版本验证；实际写入仍调用原 `/api/schedules/streamers/:id/lifecycle`。恢复调用上一批公共 writer，HTTP body 不夹带客户端目标 ID；读回当前详情后才完成。
2. `streamers/hooks/useStreamerCreation.js`：原员工恢复编排增加 `useStreamerRequest`，原创建 hook 是默认参数入口；生命周期使用独立 scope/适配器。复用同一 employee session controller、expectedEmployeeId、提交后员工再核验和 sessionStorage，不另建认证流程。
3. `views/StreamersView.jsx`：移除只传 revision 的旧 archive/restore 请求，接原生命周期接口；未知请求定位原主播，禁止切换目标或另建操作；列表没有原目标时保留请求并提供核对入口，不绑定其他主播。桌面/手机共用同一个原抽屉实例，通过 embedded 属性变化适配，避免跨断点丢失生命周期草稿。
4. `streamers/components/StreamerEditDrawer.jsx`：沿用人员生命周期区域，不创建第二张主播资料表单。先读真实合作段/版本，明确填写日期、阶段与原因；归档必须先核对实际日期冲突和未来排班。改日期使旧预览失效，迟到响应不能重新启用提交。历史待核对与明确日期冲突分别显示，未来排班保留。再次合作与撤销最近归档使用不同命令，不猜阶段/日期。恢复期间字段冻结、原请求不可取消，已回执重试只读；开始生命周期前先处理基本资料草稿，生命周期编辑中不允许普通保存。长内容独立滚动，保持操作可触达。
5. 新增 `test/streamer-lifecycle-client.test.js`：明确字段、非法日期/期间/版本、三个动作差异、实际路径与请求字段、错误目标、旧回执与最新档案、预览范围和不完整读取。
6. 新增 `test/streamer-lifecycle-browser.test.js`：实际管理页/原抽屉、真实客户端和员工校验，经本地 HTTP 接收并调用真实领域输入校验；数据库状态与网络故障由固定样本控制。桌面 1440、手机 390，真实按钮点击，覆盖冲突阻止、迟到预览、响应中断、刷新、员工切换、固定 UUID、已回执 GET-only、当前姓名/版本、撤销操作 ID、再次合作字段及跨屏恢复。此测试不是生产或真实数据库验收。
7. `test/streamers-frontend-contract.test.js`：预览路径断言跟随客户端适配器，仍检查 view 使用该适配；原无批量选择/过期写保护/预览保护断言保留。

KISS/YAGNI：不建立新页面、通用流程框架或新审核。DRY：复用上一批 writer 和现有员工会话编排。SRP：字段/接口在客户端模型，页面编排列表，原抽屉负责交互；事务与冲突最终判定仍归后端。

## 验证与挑战

日志/截图位于实施树 `.runtime/`：

- `t4c3-client.log`：25/25，生命周期客户端加创建/公共 writer/备份相邻回归，退出 0。
- 首轮 `t4c3-browser.log`：26 通过、5 失败（包含父测试）。新页面测试等候被现有通知入口收起的成功文案而超时；改成核对原编辑区关闭、备份清除、当前档案与请求次数，不删业务断言。两个静态契约失败分别为选品 checkbox 与守卫表达式：选品恢复原按钮方式，写入守卫保留原检查并追加新条件，未放宽保护。
- `t4c3-browser-final.log`：31/31，退出 0；新生命周期页面及旧创建恢复、草稿、品表单、前端契约均通过，19.30 秒。
- `t4c3-build-final.log`：最终构建通过，退出 0；既有大 chunk 警告保留，不顺手拆包。
- `t4c3-1440.png` / `t4c3-390.png`：已查看桌面/手机归档预览截图；几何断言无横向溢出，按钮以实际点击验证，不只触发 DOM click。
- 七文件严格 UTF-8 无 BOM、`git diff --check` 通过；构建检查 JSX，客户端测试加载实际模块。
- 完整串行回归 `t4c3-full.log`：2801 通过、0 失败、2 条件跳过（共 2803），退出 0，221.90 秒。跳过的是显式隔离库 URL 的真实 route PG gate 与截图备份 PG gate，不当作通过。
- 视觉 `t4c3-visual.log`：31/31，退出 0；独立 demo bundle，包含主播管理浅色桌面/深色手机及相邻页面。报告 `output/frontend-design/smoke-20260923T163157Z/summary.md`（文件名为 UTC，执行日期为上海 9 月 24 日）。本批真实操作截图与业务断言来自上方独立页面测试，不用 demo 代替业务验收。

本批未重跑隔离 PostgreSQL；上一批 67/67 是历史证据，不写作本次验收。最终真实账号/存量映射/上线验收仍未执行。

迁移指纹保持：

- `src/db/migrations.js`：`D5307A42DF072D6B8251905A6F8CD023D1405EB576D1E827AB06E81B9E5BD9F6`
- `src/db/streamer-lifecycle-migrations.js`：`AFB5EA38AF138C07134D3BF2E2A9F112912904AB4BE99E34A74F6ACC1E339AB9`

## 后续

本批三项原抽屉操作已通过本地门槛。下一批按 T4 继续阶段变更/历史更正和详情入口，保留当前工作量从实际数据单读取的规则；不能把当前操作接线等同于全生命周期与人事核对已交付。
