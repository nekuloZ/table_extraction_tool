# T4c2：主播模块请求恢复最小抽取

开工日期：2026-09-23；本地验证完成：2026-09-24（跨零点）。状态：本批本地验证通过，T4 整体未完成。未提交、未部署。

## 授权与边界

用户确认上轮提出的 3 个实现文件、3 个测试文件小范围重构。实施树为 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，保留此前累计 WIP；本记录和根 TODO 不在实施树。

本批只为下一步原抽屉生命周期操作复用恢复逻辑，不换创建/编辑表单，不新建全局框架或认证流程，不改后端、迁移、采集、实际数据单、工作量或生产名单；自动旧历史导入继续暂停。

## 实际文件与职责

1. 新增 `frontend/dashboard/src/streamers/lib/streamer-command-writer.js`：由原创建 writer 抽出固定请求、提交结果未知保留、最小回执、读回当前数据、原请求清理顺序。适配器分别提供字段规范化、发送、当前档案读取和目标回执校验。规范化内容必须包含命令目标与全部身份字段，不把旧回执当作当前档案。
2. `frontend/dashboard/src/streamers/lib/create-streamer.js`：保留创建字段规则、原 POST/GET 路径、返回结构和错误文案，调用抽出的恢复逻辑。只有创建页面已接入；生命周期页面尚未接线。
3. `frontend/dashboard/src/streamers/lib/create-request-storage.js`：仅允许 create/lifecycle 两种本模块范围，按员工分别保存一条待核对请求。默认键 `workbench:streamer-create:v1:<employeeId>` 和 v1 envelope 不变；不会读取或迁移另一范围记录。
4. 新增 `test/streamer-command-client.test.js`：非创建负载、固定目标/动作/版本、并发去重、未知后拒绝、错误目标回执、恢复/读回/员工变化、坏备份及深层快照隔离。
5. `test/streamer-create-client.test.js`：新增原创建接口、字段、员工选项与返回结构兼容断言。
6. `test/streamer-create-storage.test.js`：直接放入旧 v1 JSON 验证兼容，不由新实现生成样本；另验证两范围、两员工不互相消费，以及非法范围拒绝。

KISS/YAGNI：只抽当前确需复用的协议，不建立任务队列或全局状态框架。DRY/SRP：恢复协议与创建字段/接口各自负责，存储沿用现有实现。难点是抽取不能丢掉原未知请求，也不能把创建专用 productIds 浅拷贝带入其他命令；保持旧键/字段顺序，并对保留请求及快照做独立拷贝。

员工认证仍由原 `useStreamerCreation`、employee session controller 和 employeeFetch 负责，本批未重新实现或替换；公共 writer 沿用 expectedEmployeeId 与 beforeComplete 入口。

## 验证证据

日志均在实施树 `.runtime/`：

- 抽取前 `t4c2-red.log`：14 通过、7 预期失败；6 个新公共协议测试因模块尚不存在失败，另一个因旧 storage 不隔离范围失败。旧 v1 兼容断言已通过，不以缺模块红灯声称复现线上故障。
- `t4c2-focused.log`：30/30，包含公共 writer、旧创建、存储和 employeeFetch；退出 0。
- `t4c2-browser.log`：11/11，原创建恢复、原品表单、草稿的实际浏览器回归，桌面/手机均执行；退出 0。
- `t4c2-build.log`：构建通过，退出 0；保留既有大 chunk 提示，未顺手拆包。
- 六文件语法、严格 UTF-8 无 BOM 通过；`git diff --check` 退出 0（既有 CRLF 提示不代表失败）。
- 完整串行回归 `t4c2-full.log`：2794 通过、0 失败、2 条件跳过（总计 2796），退出 0，耗时 271.16 秒。跳过项为需要显式 `POSTGRES_GATE_URL` 的真实路由 PG gate 与 screenshot backup PG gate，不计作通过。

本批未改视觉布局，未单独跑全站视觉 smoke；不把组件回归当作新生命周期按钮验收。协议测试使用测试适配器，不能代表真实生命周期 HTTP 或业务验收。未重跑隔离 PG；上一批 67/67 是历史证据，不冒充本次执行。

迁移指纹未变：

- `src/db/migrations.js`：`D5307A42DF072D6B8251905A6F8CD023D1405EB576D1E827AB06E81B9E5BD9F6`
- `src/db/streamer-lifecycle-migrations.js`：`AFB5EA38AF138C07134D3BF2E2A9F112912904AB4BE99E34A74F6ACC1E339AB9`

## 下一步

本批恢复逻辑抽取本地完成；T4 整体仍未完成。后续在原抽屉接真实 lifecycle 命令、明确合作段/日期/原因、归档预览与冲突处理，复用本协议和原员工认证；必须再做真实页面与接口边界验证，不能单独发布当前半套功能。
