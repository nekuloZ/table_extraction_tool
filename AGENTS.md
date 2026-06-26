# AGENTS.md

## 项目身份

这是“直播运营工作台 / table-extraction-tool”。当前 worktree：

```text
E:\Seafile\Jarvis\projects\table-extraction-tool\.worktrees\vps-history-refactor
```

默认用简体中文沟通。代码标识符、API 路径、错误信息保持英文或原文。

## 必读文件

接入本项目后端 API 或继续开发前先读：

1. `README.md`：业务规则和页面/API 总览。
2. `docs/api-ports-and-agent-integration.md`：端口、API、预览隧道、外部 agent 接入方式。
3. `docs/deployment.md`：正式部署与回滚流程。

如果任务涉及前端、图表、布局或日报页，还要读：

- `frontend/comparison/index.html`
- `frontend/comparison/src/App.jsx`
- `frontend/comparison/src/views/*.jsx`
- `frontend/comparison/src/components/**/*.jsx`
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

常用命令：

```powershell
npm test
npm run build:comparison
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

## 当前重点

日报/数据对比页面：`/live-comparison`。

该页面主要文件：

- `frontend/comparison/index.html`
- `frontend/comparison/src/App.jsx`
- `frontend/comparison/src/views/BossView.jsx`
- `frontend/comparison/src/views/OperatorView.jsx`
- `frontend/comparison/src/views/HostView.jsx`
- `test/comparison-frontend-contract.test.js`