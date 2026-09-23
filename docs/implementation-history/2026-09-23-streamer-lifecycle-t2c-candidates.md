# 主播全生命周期：T2c 排班候选与就绪检查

日期：2026-09-23。状态 `T2C_CANDIDATES_READINESS_LOCAL_VERIFIED`；整体仍 `in_progress`，不可单独发布。

## 边界与实现

用户“继续 下一步”后沿已批准计划顺序实施。代码仅在 `.runtime/streamer-lifecycle-20260922` / `codex/streamer-lifecycle-20260922`，保留此前未提交修改。本批不改主播实际工作量、工资、采集、原单归属或指标公式，不做生产映射或部署。排班资格不是工作量来源；后续工作量仍取实际直播数据单的时间。

保留 TimelineGrid、原排班编辑器、复制/导入入口、历史引用和发送配置。旧 `lib/streamers` 同时用于经营分析和实际单据更正，不能全局替换为新排班资格过滤。

### 13 个源码/测试文件

1. `src/services/schedule-readiness.js`：复用已有品资格纯规则，未来未取消排班按当前品与录用状态检查；显式未解析主播 ID 不回退为有效身份，已归档/异品/空品均提供具体问题。历史和已开始场次保留原处理。
2. `frontend/dashboard/src/schedule/productEligibility.js`：小型前端资格规则与候选/原引用判断；与后端共用 17 例 JSON 契约。按稳定品 ID 判断，不按旧 roomIds 或名字推断品。
3. `frontend/dashboard/src/schedule/components/ShiftEditor.jsx`：复用旧编辑器，接入同品候选、资格失败、原引用回显。相同 ID 及字典对象刷新不重新初始化草稿；原班次不移动可保留引用，调整时间/直播间/主播则重新校验。
4. `frontend/dashboard/src/schedule/components/ShiftEditorSections.jsx`：候选按 streamerId 高亮，说明空品及已失效原引用；候选触控高度保持至少 44px。
5. `frontend/dashboard/src/lib/api-recovery.js`：为 `SCHEDULE_PRODUCT_CONFLICT` / `SCHEDULE_ELIGIBILITY_BUSY` 提供保留草稿、刷新/手动重试文案。
6. `frontend/dashboard/src/views/ScheduleView.jsx`：现有待处理提示接入品资格问题；编辑器刷新同时刷新现有排班与字典，不另建状态系统。
7. `test/schedule-frontend-contract.test.js`：同步旧编辑器契约定位和新标签。
8. `test/schedule-share-readiness-guard.test.js`：原账号缺失场景补齐真实品资格字段，仍验证原问题。
9. `test/schedule-readiness.test.js`：覆盖同品忽略旧绑定、异品/空品/身份缺失/状态未知及取消场次。
10. `test/schedule-product-eligibility.test.js`：17 例双环境规则及历史引用/移动边界，不只验证源码文本。
11. `test/schedule-product-browser.test.js`：加载真实 React 编辑器、原 API 客户端、真实构建 CSS，在本地受控 HTTP 失败响应下验证桌面/手机交互；不是完整后端 HTTP 保存验收。
12. `scripts/verify-streamer-eligibility-postgres.js`：追加真实数据库读取 readiness、归档提示、原排班保留及恢复后重读。
13. `scripts/verify-streamer-lifecycle-postgres.js`：报告范围更新为已包含 T2c readiness；仍明确 HTTP/生产未验收。

## 验证记录

- 前端依赖在独立树中缺失，初次构建报找不到 vite；复用本机现有前端 node_modules junction 后构建通过，未安装新依赖。Vite 大 chunk 警告仍存在，不属于本批优化。
- 浏览器测试初稿 JSX 少一个闭括号，修正测试装配后真实组件 **3/3** 通过：1440×1000 与 390×844；同品/多品候选，历史归档引用，移动重校验，HTTP 409 后刷新保留备注，房间空品禁存，保存操作可见，无横向页面溢出及 pageerror。截图见任务树 `output/playwright/streamer-t2c/`；已查看桌面历史与手机空品截图。
- 隔离 PostgreSQL **29 组全部通过**，未连接生产库。最新报告：任务树 `.runtime/streamer-product-mapping-0fe9ff84-1bbe-45ff-96ac-c710f661ea95.json`。42 位主播/5 房间/2 品均为合成样本，不能当作正式映射已生效。
- `npm run verify:frontend-design:smoke` **31/31**，桌面/手机及明暗主题。报告：任务树 `output/frontend-design/smoke-20260922T175200Z/summary.md`。
- 全量串行测试首次使用旧用例默认 Edge，2491 通过 / 8 失败 / 2 条件跳过；8 个失败均为 `Failed to launch the browser process: Code: 0`，日志保留 `.runtime/t2c-full-tests.log`。通过现有 `PROFILE_TEST_BROWSER` 指定本机 Chrome 重跑 `npm run test:serial`，最终 **2549 通过 / 0 失败 / 2 条件跳过**（2551 tests，含此前未能启动的浏览器子用例），退出码 0。结果见 `.runtime/t2c-full-tests-chrome.log`；未放宽断言或改无关生产模块。
- 两个条件跳过是账号对标及截图备份的专用 PG gate，因本次全量测试未提供它们的 `POSTGRES_GATE_URL`；本模块另行运行的 29 组隔离 PG 全部通过，不能据此宣称两个跳过项已执行。
- `git diff --check` 通过；累计 35 个源码/测试文件严格 UTF-8 无 BOM。Git CRLF 转换提示不是乱码或 BOM。

## 原则与后续

KISS/DRY：复用编辑器和服务端领域规则，不复制保存流程。两个运行环境只保留小型资格函数，用同一组样本防止漂移。SRP：资格计算、页面交互和 SQL 读取各自保留原责任；YAGNI：不加全局资格框架，不把历史读取限制为当前可排班人员。

下一批先补齐 T2 剩余的按品创建/编辑必填、直播间设置从文本 productName 转为品字典稳定 ID 及相关入口验证，再按计划进入 T3–T7。正式映射切换、真实 HTTP/跨模块集成与业务验收尚未完成。规范文档仍在根目录且受现有 ignore 影响，后续交付必须显式纳入；当前未提交、未部署，不宣布全生命周期已完成。
