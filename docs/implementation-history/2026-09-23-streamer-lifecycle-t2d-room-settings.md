# 主播全生命周期：T2d 直播间品设置

日期：2026-09-23。状态 `T2D_ROOM_SETTINGS_LOCAL_VERIFIED`，整体仍 `in_progress`，不可单独发布。

## 范围与顺序

用户继续下一步后，按 executing-plans 核对已批准契约。新建主播要求档案、首段合作记录与留痕原子保存，不能只把房间按钮换成品按钮就称完成；主播创建/编辑由后续 T3/T4 一起接入。本批先完成不依赖新增期间的直播间品设置。

代码仍在 `.runtime/streamer-lifecycle-20260922` / `codex/streamer-lifecycle-20260922`。保留原设置弹窗、可用账号、发送配置与排班入口；不改后端、生命周期状态、实际单据时间、采集、公式或工作量。未提交、生产映射或部署。

## 7 个源码/测试文件

1. `frontend/dashboard/src/schedule/lib/roomSettings.js`：提取本模块打开快照、品字典规范化与提交参数纯规则。稳定 roomId 和 expectedRevision 成对固定；提交 productId 而非文本 productName，未配置用显式 null。
2. `frontend/dashboard/src/schedule/hooks/useScheduleRoomSettings.js`：复用现有 accountProductApi 和 requestSequence，字典加载/重试与关闭后的旧响应隔离。保存期间单请求保护；前台切换房间或刷新对象不能把原草稿提交到另一个房间/新版本。冲突保留输入，不自动换版本；沿现有关闭、刷新、重新打开流程核对。保存成功但字典刷新失败单独提示已保存，不提示再次提交。
3. `frontend/dashboard/src/schedule/components/ScheduleLarkSettingsDialog.jsx`：旧弹窗内文本品名改为统一字典下拉；保留未知原品占位并阻止误存，明确未配品不能新排班；失败和空字典不混同。保留账号配置和发送配置说明，手机内部滚动限制高度。
4. `frontend/dashboard/src/views/ScheduleView.jsx`：仅连接新的品选择/加载/失败/重试属性，不增加新的表单或状态平台。
5. `test/schedule-room-settings.test.js`：稳定目标/版本、数字字符串、非法/重复/溢出 ID、空字典、未知原品与显式空品。
6. `test/schedule-room-settings-browser.test.js`：真实 React hook/弹窗/API 客户端与本地受控 HTTP，桌面及手机覆盖读取失败保草稿、重试、双击单次提交、切换房间后固定原 ID/revision、409 保留输入、关闭重开更新基准、提交成功刷新失败、未知原品、显式 null、畸形响应、乱序响应隔离。
7. `test/schedule-frontend-contract.test.js`：旧静态断言从实时 activeRoomRecord.slotIndex 改成打开时 baseline.roomId，并检查快照来源。真实跨房间提交断言在浏览器回归中验证，非只改文本测试。

## 核对与验证

- 初轮专项 51/52：失败是旧静态断言要求实时活动房间 ID；改为打开时 ID 并补真实组件验证后 **52/52**。
- 字典真实仓储 `account-product-period-repository.js` 直接返回 SQL 行；`operating_products.id` 为 BIGSERIAL，不能只接受数字型 mock。前端规范化数字字符串为安全整数，拒绝布尔、指数文本、溢出及归一后重复；浏览器接口样本已改为字符串 ID，专项和浏览器合计 **5/5**。
- 初轮乱序场景因 Chrome 对相同 URL 请求的缓存等待导致超时；测试启用 setCacheEnabled(false)，并为等待控制响应增加 5 秒上限。仅清理已核实的本次测试进程树，未关闭用户会话、服务或删除文件。修正装配后桌面/手机 **3/3**，未放宽乱序断言。
- 已查看 `output/playwright/streamer-t2d/conflict-1440.png`、`conflict-390.png`，保存/取消和冲突文案可见，未产生页面横向溢出。
- 最终 `npm run build:dashboard` 通过，日志 `.runtime/t2d-final-build.log`；既有 chunk 大小警告保留。
- 前端设计 smoke **31/31**，报告 `output/frontend-design/smoke-20260922T183555Z/summary.md`。
- Chrome 全量串行回归 **2554 通过 / 0 失败 / 2 条件跳过**（2556 tests），退出码 0，日志 `.runtime/t2d-full-tests-chrome.log`。两个跳过为未配置专用 PG URL 的账号对标和截图备份 gate，未声称本批执行了它们。
- `git diff --check` 通过；本批 7 个源码/测试文件 UTF-8 无 BOM。

本批浏览器使用受控 HTTP 响应，不冒充真实数据库保存验收。本批没有重跑 PostgreSQL；上批 29 组结果仍属于上批。完整真实 API/数据库/页面串联、正式映射和生产业务仍待统一验收。

## 原则与下一步

KISS/DRY：复用原弹窗、API 和请求序列；SRP：参数规范化与界面编排分开；YAGNI：不另建品管理或冲突合并框架。关键风险是打开后目标/版本漂移及数字字符串契约，已通过实际组件提交参数核对覆盖。

下一批进入 T3 合作期间及生命周期事务，再接 T4 主播按品创建/编辑与草稿基准，补齐 T2 中相关创建必填约束。实际工作量只按直播数据单，不以排班替代。根目录规范文档仍受 ignore 影响，发布前须显式纳入交付。
