# T4a：主播表单草稿与版本基准

日期：2026-09-23。状态：LOCAL_VERIFIED；未提交、未部署。

## 范围与依据

沿已确认 D12 和 T4，使用 executing-plans 将页面接线先拆出草稿安全小批。实施树为 `.runtime/streamer-lifecycle-20260922`，基线 `131d158`。本批仅修改：

- `frontend/dashboard/src/streamers/hooks/useStreamerDraft.js`
- `frontend/dashboard/src/streamers/components/StreamerEditDrawer.jsx`
- `test/streamers-frontend-contract.test.js`
- 新增 `test/streamer-draft-browser.test.js`

文档只更新根 `docs/TODOS.md` 和本记录。按品字段、创建、归档/恢复新命令、独立详情与工作量面板留到后续；不改后端、采集、实际数据单、统计公式或迁移。不启动旧档案自动 `legacy_import`，不写生产数据。

## 实现

原 hook 仅在主播 ID 改变时重置内容，却直接取最新 props 的 revision 提交。同 ID 刷新可能出现旧内容配新版本。现在草稿值、基准值和基准 revision 成对保存：无修改时刷新同步；有修改时保留旧基准，继续使用现有逐字段核对，用户明确保存时才采用核对版本。

核对期间再收到新 revision，清除过期选择；核对后又改字段，按当前值重新判断未核对差异。请求失败保留输入。保存成功以实际返回建立基准，只保留提交后继续编辑的字段；其他字段采用服务端规范化值。返回属于另一主播的请求不清空当前草稿，也不关闭当前档案。

没有另建表单或冲突框架。KISS/DRY：复用现有抽屉和逐字段核对；SRP：hook 管草稿/基准，抽屉管核对与保存交互；YAGNI：不提前加入工资、统计或跨模块状态机制。

## 验证证据

使用实际 React StrictMode、真实 hook 和 StreamerEditDrawer 的浏览器测试，HTTP 保存使用受控回执替身。此测试证明前端交互，不等于真实后端或业务验收。

- 原始红灯：`.runtime/t4a-red.log`，1440/390 两个视口均在干净同 ID 刷新未更新姓名处失败；没有依赖静态代码断言来证明修复。
- 第二个红灯：`.runtime/t4a-clean-refresh-red.log`，新增断言捕获修复中正常刷新产生虚假冲突。已修正为仅有本地修改时进入冲突核对，保留失败日志。
- 最新定向：`.runtime/t4a-focused.log`，**33/33**，0 失败/跳过。包含干净刷新、脏草稿刷新、字段核对后再编辑、第二次远端修改、失败后刷新、在途编辑、服务端规范化、切换主播后的迟到响应、Escape 保留草稿与焦点、无横向越界。
- 真实组件截图：`output/playwright/streamer-t4a/draft-1440.png`、`draft-390.png`，已人工查看；表单字段和底部保存操作可见。这里仍是旧表单字段，不将截图当按品页面已完成。
- 4 个文件严格 UTF-8 无 BOM、Node 测试脚本语法和已跟踪文件 diff-check 通过。
- Chrome 全量串行：**2750 通过、0 失败、2 条件跳过**，共 2752 项，215.90 秒，退出 0；`.runtime/t4a-full-serial.log`。两项跳过为独立 PostgreSQL route/service/domain gate 与截图备份 PostgreSQL/encryption gate，未计通过。
- 最终代码独立构建：退出 0，12.53 秒；`.runtime/t4a-build.log`。保留既有大 chunk 提示，不借此扩展拆包范围。`test:serial` 不触发 pretest，不能用测试通过替代构建。
- 项目视觉 smoke：**31/31**，退出 0；`.runtime/t4a-design-smoke.log`，报告 `output/frontend-design/smoke-20260923T100051Z/summary.md`。该演示 smoke 不能替代新生命周期命令的真实 HTTP 验收。

两份迁移 SHA-256 未变：`migrations.js` 为 `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6`；`streamer-lifecycle-migrations.js` 为 `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9`。本批未重跑数据库门槛；上一批数据库通过不能替代尚未接线的新页面端到端验收。

## 下一批与发布边界

T4 后续继续复用旧表单接明确的品字段、创建回执与生命周期动作；再接稳定 ID 详情及按实际直播数据单计算的工作量。不按排班推算工时。新旧前后端契约尚未整体接好，不能单独上线当前后端或称主播全生命周期已完成。
