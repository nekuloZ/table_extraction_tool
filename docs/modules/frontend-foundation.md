# 仪表盘前端基础设施

更新日期：2026-08-11

## 1. 模块职责

本模块提供 React/Vite 仪表盘的启动、路由、HTTP client、全局布局、主题、可访问性和共享表格基础。

只负责：

- 通过 `frontend/dashboard/src/main.jsx` 启动 React，并初始化持久主题。
- 通过 `router.jsx` 管理 Browser Router 与 Demo 模式的 Hash Router。
- 通过 `api.js` 统一 JSON 请求、下载错误处理和协作 SSE URL。
- 提供 `Layout`、`Sidebar`、主题、skip link、移动导航和共享数据表能力。
- 复用 `DataTable` 的排序、展开、固定列、列显示、列顺序和 localStorage 偏好。

不负责：

- 在 JSX 内定义经营指标、接播扣减或 SQL。
- 绕过后端 API 访问数据库、浏览器 profile 或本机终端。
- 在 Demo 模式连接真实后端。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营、管理者、主播 |
| 前端根目录 | `frontend/dashboard/` |
| 默认路由 | `/` 重定向到 `/live-data` |
| 当前业务路由 | 14 个非根路由，定义于 `frontend/dashboard/src/router.jsx` |
| Primary action | 在一致的布局和反馈状态下完成模块级运营操作 |

## 3. 分层与复用

| 层 | 文件或目录 | 职责 |
| --- | --- | --- |
| 启动与路由 | `src/main.jsx`、`src/App.jsx`、`src/router.jsx` | React root、RouterProvider、业务路由 |
| HTTP 与事件 | `src/api.js` | `GET/POST/PUT/PATCH/DELETE`、下载、`/api/events` SSE URL |
| 全局框架 | `src/components/Layout.jsx`、`Sidebar.jsx` | 导航、主题、移动端菜单、主内容和 skip link |
| 通用状态 | `src/hooks/*`、`src/lib/*` | 主题、实时刷新、周视图、日期、指标和状态文案 |
| 业务页面 | `src/views/*`、`src/live-data/*`、`src/qianchuan-data/*`、`src/schedule/*` 等 | 模块请求、副作用和页面状态编排 |
| 复杂表格 | `src/comparison/components/DataTable.jsx` | 排序、展开、列设置、固定列、键盘可达性与表格偏好 |

新增 UI 前先检查[前端组件复用清单](../frontend-component-reuse.md)和根目录 `design.md`。页面必须明确 loading、empty、refresh error、partial 与 success，不把业务规则复制到展示组件。

## 4. 核心规则

- `VITE_API_BASE` 缺省时使用同源 API；所有 JSON 成功响应按 `data`，失败按 HTTP status 与 `error` 处理。
- `VITE_DEMO_MODE=true` 使用 Hash Router，并由布局标明“数据为模拟、不连接真实后端”。
- `Layout` 提供跳转主内容的 skip link、主题切换和小屏导航；可访问性语义不能因新增页面回退。
- `DataTable` 的列偏好用表 ID 派生 localStorage key；新增列必须兼容已有偏好并提供稳定 key。
- 前端只消费 API 和前端 model/hook 的结果。指标口径、状态机和事务规则分别留在 domain、service、repository。

## 5. 测试

```powershell
npm run build:dashboard
node --test test\frontend-contract.test.js test\frontend-theme-contract.test.js test\app-static.test.js
node --test test\comparison-frontend-contract.test.js test\browser-sessions-frontend-contract.test.js
```

涉及视觉或交互时还需启动 Demo 环境，按[测试矩阵](../testing.md#4-双主题视觉与状态回归)核对 14 个仪表盘路由的三档视口和双主题。

## 6. 新功能添加指南

1. 先在 router 中决定路由及页面入口，再选择现有 view、hook、model 和共享组件。
2. 请求必须经 `api.js` 或现有模块 API 封装；错误状态保留最近成功数据时要明确提示 refresh error。
3. 表格优先复用 `DataTable`；新列提供稳定 `key`、格式化、移动端宽度和必要的可访问性属性。
4. 依次运行构建、前端契约测试和浏览器视觉检查，并同步更新模块文档。

## 7. 已知风险

- 静态测试已覆盖路由、主题和契约；各浏览器真实视觉与辅助技术行为：`unknown`，本轮未启动浏览器进行人工验证。
- `DataTable` 同时承载列偏好和复杂交互；修改其默认 key、localStorage 前缀或可访问性属性会影响多个业务页面。
