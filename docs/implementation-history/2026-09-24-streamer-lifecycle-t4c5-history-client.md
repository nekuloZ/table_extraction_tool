# T4c5：历史更正最小字段差异与客户端恢复

日期：2026-09-24。状态：本子批本地验证完成，历史更正 UI 未接线，完整 T4 未完成；未提交、未部署。

## 本批边界

实施树 `.runtime/streamer-lifecycle-20260922`，原基线 `131d158`。仅三个源码/测试文件：

- 新增 `frontend/dashboard/src/streamers/lib/history-correction.js`。
- 修改既有 `frontend/dashboard/src/streamers/lib/lifecycle-client.js`。
- 新增 `test/streamer-history-client.test.js`。

没有提前开放历史更正表单；原抽屉、创建、基本资料保存、阶段变更及归档交互保持不变。没有改后端、数据库迁移、采集、工作量或生产映射；不提交、不部署。自动 `legacy_import` 仍暂停。

## 实现与契约

1. `createHistoryCorrectionBase` 从明确的合作段 ID 读取阶段目标，生成与来源分离、冻结的基准值/版本。缺合作段、缺阶段、重复 ID、跨主播归属或无效日期不猜测。
2. 编辑者复制基准后，`buildHistoryCorrectionCommand` 只生成实际变化字段，不回传整份旧档案；不能换主播、合作段、阶段 ID 或基准 revision。未改的未知旧日期/阶段仍为未知；`legacyUnverified: false` 必须显式更正，不自动替人确认。
3. 相邻阶段边界须显式一起更正，模型不挪动其他阶段补洞；完整期间、状态和实际记录冲突仍由现有后端负责，不复制 SQL/业务校验。
4. `correct_history` 使用原客户端、员工传输、writer、请求存储与当前详情读取。数组和字段顺序稳定，重复规范化不改变请求；无父段修改时省略 `cooperationChanges`，不能发送后端明确拒绝的空对象。
5. `null` 只允许用于后端可清空的结束日期/结束类型，不能清空已知开始日或阶段。共享日期校验与后端一致拒绝 `0000` 年；其余动作字段保持兼容。

KISS/YAGNI：仅补当前动作所需差异模型，没有新建历史回放系统。DRY/SRP：复用原请求恢复、员工校验及日期/ID 校验；模型仅生成差异，后端仍负责完整期间规则。

## 验证证据

- 先红：新增 5 组回归因尚无 `correct_history` 适配/模型失败；实现后通过。
- 新 HTTP 回归首轮 7 通过/1 失败：测试夹具给后续独立操作复用了首个请求 UUID，触发相同编号不同内容断言，未到预期旧版本分支。只修夹具使独立操作使用新 UUID，原操作重试继续原 UUID；未降低业务保护或删除断言。
- `.runtime/t4c5-client.log`：**67/67**，退出 0。包含差异生成、真实领域规范化/计划、原存储与 writer 相邻回归。
- 新 HTTP 场景使用实际 lifecycle client、employee fetch、request store 和真实领域规则；HTTP 服务端状态是受控内存样本，不是 SQL 或生产验收。覆盖提交后响应丢失、恢复不自动 POST、不同目标拒绝、换员工不发送、回执后读回失败、后续仅 GET、后来的姓名/备注/品保留、旧版本及外来阶段拒绝；写入计数保持一次。
- `.runtime/t4c5-browser.log`：**11/11**，退出 0，10.11 秒。原创建恢复、档案草稿及生命周期桌面/手机回归；这不是新历史更正 UI 验收（入口尚未接线）。
- `.runtime/t4c5-build.log`：构建通过，退出 0；仅原有大 bundle 提示。
- `.runtime/t4c5-full.log`：完整串行 **2810 通过、0 失败、2 条件跳过**（共 2812），退出 0，229.15 秒。跳过项为需配置 `POSTGRES_GATE_URL` 的实际路由/服务/仓储 gate 与截图备份 PostgreSQL gate，不计为通过。
- 三文件严格 UTF-8 无 BOM 通过；`git diff --check` 通过（原有换行提示保留）。
- 迁移 SHA256 与前批一致：`migrations.js` 为 `D5307A42DF072D6B8251905A6F8CD023D1405EB576D1E827AB06E81B9E5BD9F6`；`streamer-lifecycle-migrations.js` 为 `AFB5EA38AF138C07134D3BF2E2A9F112912904AB4BE99E34A74F6ACC1E339AB9`。
- 本批没有视觉/布局改动，未重跑全站视觉 smoke；未重跑真实 PostgreSQL gate，不将前批结果当本批证据。

## 下一批

在原生命周期区域接历史更正字段及更正前后核对，复用本批基准/最小差异与固定请求恢复；再继续独立详情和工作量。完整 T4 未完成，不能发布半套功能；页面与实际数据库组合、真实业务验收仍分别执行。
