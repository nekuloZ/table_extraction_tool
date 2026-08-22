# AGENTS.md

## 项目身份

这是“直播运营工作台 / table-extraction-tool”。当前 worktree：

```text
E:\Seafile\Jarvis\projects\table-extraction-tool
```

默认用简体中文沟通。代码标识符、API 路径、错误信息保持英文或原文。

## 必读文件

接入本项目后端 API 或继续开发前先读：

1. `README.md`：项目总览和快速启动。
2. `docs/README.md`：长期开发文档入口。
3. `docs/architecture.md`：模块边界、数据流和分层职责。
4. `docs/data-contract.md`：直播、千川、素材、数据对比的字段和公式口径。
5. `docs/api-contract.md`：后端 API 契约。
6. `docs/api-ports-and-agent-integration.md`：端口、预览隧道、外部 agent 接入方式。
7. `docs/testing.md`：模块测试矩阵。
8. `docs/deployment.md`：正式部署与回滚流程。

如果任务涉及前端、图表、布局或日报页，还要读：

- `frontend/dashboard/src/main.jsx`
- `frontend/dashboard/src/App.jsx`
- `frontend/dashboard/src/views/*.jsx`
- `frontend/dashboard/src/components/**/*.jsx`
- `test/comparison-frontend-contract.test.js`

## 端口

- 本地应用：`http://127.0.0.1:27890`
- 生产应用：`http://159.75.92.235:27890`
- VPS 预览：`127.0.0.1:27891`
- 本机 SSH 隧道预览：`http://127.0.0.1:27910`

不要随意改生产端口 `27890`。

## API 接入重点

外部 agent 获取后端数据时，优先配置一个 `BASE_URL`：

```text
本地开发：BASE_URL=http://127.0.0.1:27890
本机隧道：BASE_URL=http://127.0.0.1:27910
生产服务：BASE_URL=http://159.75.92.235:27890
```

常用读取接口：

- `GET /health`：健康检查。
- `GET /api/live-data-sheets?date=YYYY-MM-DD`：日报、图表、主播对比的核心数据来源。
- `GET /api/live-data-sheets/:id`：单条直播数据单详情。
- `GET /api/schedules?date=YYYY-MM-DD`：当天排班。
- `GET /api/schedules/streamers`：主播列表。
- `GET /api/snapshots?date=YYYY-MM-DD`：历史截图 / OCR 快照。
- `POST /api/live-comparison/share`：生成或分享日报图。

成功响应通常读取 JSON 的 `data` 字段；失败响应通常读取 `error` 字段。

## 开发与验证

### 项目开发门槛

每次开发先定边界，默认只做用户明确点名的模块、页面、接口或数据口径。不要顺手清理无关模块，不要把一个功能需求扩成全局架构整理。

默认目标是 MVP：正确跑通、关键规则可单测、代码分工清楚。业务规则优先放到 `domain` / `lib` / `model`，页面只负责状态编排和渲染，service 只负责流程编排，repository 只负责 SQL 和持久化。

只抽取已经重复、已经混杂、或当前需求绕不开的逻辑。不为了“以后可能会用”提前设计复杂抽象、状态机、防御框架或大规模重写。

如果发现必须重构，先汇报并等待确认：

1. 为什么当前改动绕不开。
2. 最小拆分范围是什么。
3. 会改哪些文件。
4. 对应验证或测试是什么。

每次收尾必须说明：改了什么、没改什么、测试结果、是否已部署。涉及前端视觉或交互时，仍按 `design.md` 和浏览器验证要求执行。

常用命令：

```powershell
npm test
npm run build:dashboard
node --test test\comparison-frontend-contract.test.js
```

前端视觉修改必须浏览器验证桌面和移动端，不能只看代码或只跑单元测试。

## 生产安全

正式部署必须按 `docs/deployment.md`。

禁止：

- 删除 `/opt/table-extraction-shared`。
- 删除数据库 volume。
- 执行 `docker compose down -v`。
- 把 `.env`、Token、Secret 打包、提交或粘贴。

## 当前审查基线

架构级 Review 的共享文档入口：`docs/reviews/wave-0/`。业务代码与模块文档的后续修改必须先冻结实际文件范围和验证 gate，不能把静态发现结论直接当作完成实现。

仪表盘前端统一位于 `frontend/dashboard/`；`/live-comparison` 的主要文件为：

- `frontend/dashboard/src/router.jsx`
- `frontend/dashboard/src/views/ComparisonView.jsx`
- `frontend/dashboard/src/comparison/components/*`
- `test/comparison-frontend-contract.test.js`
