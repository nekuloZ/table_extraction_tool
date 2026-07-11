const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "BrowserSessionsView.jsx"
);
const routerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "router.jsx"
);
const sidebarFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "Sidebar.jsx"
);

test("浏览器会话授权页面存在并接入核心依赖", () => {
  assert.ok(fs.existsSync(viewFile), "BrowserSessionsView.jsx 应存在");
  const view = fs.readFileSync(viewFile, "utf-8");
  assert.match(view, /import\s+\{[^}]*Layout[^}]*\}\s+from\s+["']@\/components\/Layout["']/);
  assert.match(view, /import\s+\{[^}]*api[^}]*\}\s+from\s+["']@\/api["']/);
  assert.match(view, /import\s+DataTable\s+from\s+["']@\/comparison\/components\/DataTable["']/);
});

test("浏览器会话授权页面调用后端设备与连接接口", () => {
  const view = fs.readFileSync(viewFile, "utf-8");
  assert.match(view, /api\.get\s*\(\s*["']\/api\/browser-sessions\/devices["']/);
  assert.match(view, /api\.get\s*\(\s*["']\/api\/browser-sessions\/connections["']/);
  assert.match(view, /api\.post\s*\(\s*`\/api\/browser-sessions\/devices\/\$\{[^}]*\}\/authorize`/);
  assert.match(view, /api\.post\s*\(\s*`\/api\/browser-sessions\/devices\/\$\{[^}]*\}\/revoke`/);
});

test("路由配置包含浏览器会话授权页面", () => {
  const router = fs.readFileSync(routerFile, "utf-8");
  assert.match(router, /import\s+\{[^}]*BrowserSessionsView[^}]*\}\s+from\s+["']\.\/views\/BrowserSessionsView["']/);
  assert.match(router, /path:\s*["']\/browser-sessions["']/);
  assert.match(router, /element:\s*<BrowserSessionsView\s*\/>/);
});

test("侧边栏包含设备授权导航入口", () => {
  const sidebar = fs.readFileSync(sidebarFile, "utf-8");
  assert.match(sidebar, /to:\s*["']\/browser-sessions["']/);
  assert.match(sidebar, /label:\s*["']设备授权["']/);
});
