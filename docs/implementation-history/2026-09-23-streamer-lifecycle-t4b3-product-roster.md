# T4b3：主播列表按品接线与本地验证

日期：2026-09-23。实施树 `.runtime/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`。规范文档留在项目根 docs。

当前状态：用户确认续验后，本批本地门槛通过；下方失败与暂停保留作历史证据，不代表当前仍暂停。未提交、未部署，不代表完整 T4 或全生命周期已完成。

## 已实现

- 原列表、原抽屉复用经营品字典，按稳定 `productId` 筛选，按品名称搜索，集中计算摘要与待处理原因；未分品不等于全部品，字典缺失保留 ID 并提示待核对。
- 刷新后缺失筛选品不自动扩大范围；旧 room 查询提示重新选择，不推断主播品归属。
- 管理页详情链接由姓名改用主播 ID，返回上下文保存品筛选与选中项。独立新详情页面尚未接入，不能称完整详情链路验收。
- 实际浏览器捕获初次空列表清除 URL 选中项，已改为首次加载完成后再核对选择。
- 本轮最初冻结 7 个文件：roster.js、StreamersView.jsx、StreamerRosterList.jsx、StreamerEditDrawer.jsx 及模型、前端契约、新浏览器测试。后因旧恢复测试全页面定位同名品按钮误点侧栏，追加 `test/streamer-create-recovery-browser.test.js`，将选品点击限定到 form。

## 初轮证据与失败记录

- `.runtime/t4b3-red.log`：模型先红；`.runtime/t4b3-model-green.log`：21/21。
- `.runtime/t4b3-browser.log`：真实页面返回选中项先红；修复后 `.runtime/t4b3-browser-green.log` 3/3（桌面、手机及父测试），无写请求、无 room 读取依赖。
- 桌面 1440 与手机 390 的 `output/playwright/streamer-t4b3/missing-filter-*.png` 已人工查看；缺品提示清楚，未见水平越界。手机截图为展开档案状态，不代表所有页面状态已视觉验收。
- `.runtime/t4b3-build.log`：构建通过，保留既有大 chunk 警告。
- `.runtime/t4b3-focused.log`：51 通过/5 失败。恢复测试第 80 行点到侧栏水泵，触发正确草稿保护，后续保存等待超时。
- 限定点击到 `form button` 后，`.runtime/t4b3-focused-green.log`（文件名不代表通过）仍为 51 通过/5 失败：第 112 行全页面 `button[aria-pressed]` 的禁用断言包含正常可用的侧栏吹风机筛选按钮，四个场景及父测试失败。
- `git diff --check` 通过，存在既有 CRLF 提示。全量串行、视觉 smoke、最终编码和迁移哈希核对尚未执行。

## 初轮暂停

依 executing-plans 连续验证失败暂停本批，不宣布完成。下一步把恢复测试剩余品按钮断言限定为表单，并断言存在对应目标（不能用空数组 every 伪通过），保留原请求冻结/员工隔离/只 GET 回执核对等全部断言；再跑专项、完整串行、构建和视觉检查。

复用原列表/抽屉，产品摘要和待处理只在现有 roster 模型集中，体现 KISS/DRY/SRP；不新建管理平台，遵守 YAGNI。未改后端、迁移、采集和生产数据；未提交、部署或切换映射。全生命周期动作与工作量仍是后续批次，自动 legacy_import 继续暂停。

## 用户确认后的续验结果

本轮只修改已有恢复测试和根文档：将禁用状态查询限定 `form button[aria-pressed]`，断言目标数量为 1，再精确断言禁用状态 `[true]`，防止空数组伪通过；未删减原 UUID/请求内容、员工隔离、同标签页恢复、缺品服务端拒绝、回执只读核对和损坏备份断言。未调整产品代码来迎合测试。

| 验证 | 结果 | 证据（实施树内） |
| --- | --- | --- |
| 专项模型、实际 React/浏览器、创建/存储/员工检查 | 56 通过，0 失败，0 跳过 | `.runtime/t4b3-focused-final.log` |
| 完整串行 | 2780 总计：2778 通过，0 失败，2 条件跳过，退出 0 | `.runtime/t4b3-full-final.log` |
| Dashboard 构建 | 通过；保留既有大 chunk 警告 | `.runtime/t4b3-build-final.log` |
| 现有视觉 smoke | 31/31，退出 0 | `.runtime/t4b3-visual-final.log`、`output/frontend-design/smoke-20260923T144554Z/summary.md` |
| 本批 8 文件编码 | UTF-8 无 BOM 8/8 | 严格 UTF-8 解码及字节检查 |
| 差异检查 | `git diff --check` 退出 0 | 既有 CRLF 提示不作为修改全库编码的理由 |

两项跳过分别为 isolated PostgreSQL route/service/repository/domain gate 和截图备份 PostgreSQL 边界测试；未配置专用 PG gate，不能计作通过。本次只改前端/测试，没有运行新的真实数据库或生产验收。

迁移哈希与本批前一致：`src/db/migrations.js` 为 `D5307A42DF072D6B8251905A6F8CD023D1405EB576D1E827AB06E81B9E5BD9F6`；`src/db/streamer-lifecycle-migrations.js` 为 `AFB5EA38AF138C07134D3BF2E2A9F112912904AB4BE99E34A74F6ACC1E339AB9`。

重新查看桌面 1440 / 手机 390 缺品状态截图：原筛选范围和选中主播保留，缺品提示与禁用保存可见，无水平越界；实际页面回归验证只读筛选和草稿保护。详情返回只验证生成的返回上下文恢复，不夸大为后续独立详情已验收。

下一批按既定计划接生命周期动作，继续复用原抽屉及后端命令；独立详情、实际数据单工作量及上线映射仍待后续。本批到此收口，不扩展实现范围，不单独发布半套前后端。
