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
  "StreamersView.jsx"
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

const view = fs.readFileSync(viewFile, "utf8");
const sidebar = fs.readFileSync(sidebarFile, "utf8");

test("主播管理是独立子路由并复用直播模块侧栏", () => {
  assert.match(sidebar, /Sidebar/);
  assert.match(sidebar, /\/schedule/);
  assert.match(sidebar, /\/streamers/);
  assert.match(sidebar, /\/live-data/);
  assert.match(view, /新增主播/);
  assert.match(view, /主播列表/);
  assert.match(view, /所属直播间/);
  assert.match(view, /可排班直播间/);
  assert.match(view, /按直播间查看/);
  assert.match(view, /\/api\/schedules\/rooms/);
  assert.match(view, /\/api\/schedules\/streamers/);
  assert.match(view, /roomNames/);
  assert.match(view, /setRoomFilter/);
  assert.match(view, /handleCreate/);
  assert.match(view, /handleUpdate/);
  assert.match(view, /handleDelete/);
});
