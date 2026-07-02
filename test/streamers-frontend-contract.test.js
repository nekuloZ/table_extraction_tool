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
const statusFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "lib",
  "streamer-status.js"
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
const statusLib = fs.readFileSync(statusFile, "utf8");

test("主播管理是独立子路由并复用直播模块侧栏", () => {
  assert.match(sidebar, /Sidebar/);
  assert.match(sidebar, /\/schedule/);
  assert.match(sidebar, /\/streamers/);
  assert.match(sidebar, /\/live-data/);
  assert.match(view, /新增主播/);
  assert.match(view, /主播列表/);
  assert.match(view, /所属直播间/);
  assert.match(view, /可排班直播间/);
  assert.match(view, /合作状态/);
  assert.match(view, /合作开始/);
  assert.match(view, /试播日期/);
  assert.match(view, /人员备注/);
  assert.match(view, /按状态查看|全部状态/);
  assert.match(view, /按直播间查看/);
  assert.match(view, /\/api\/schedules\/rooms/);
  assert.match(view, /\/api\/schedules\/streamers/);
  assert.match(view, /roomNames/);
  assert.match(view, /cooperationStatus/);
  assert.match(view, /startedOn/);
  assert.match(view, /trialStartedOn/);
  assert.match(view, /setRoomFilter/);
  assert.match(view, /setStatusFilter/);
  assert.match(view, /handleCreate/);
  assert.match(view, /handleUpdate/);
  assert.match(view, /handleDelete/);
  assert.match(statusLib, /trialing/);
  assert.match(statusLib, /full_time/);
  assert.match(statusLib, /part_time/);
  assert.match(statusLib, /trial_converted_full_time/);
  assert.match(statusLib, /trial_converted_part_time/);
  assert.match(statusLib, /trial_abandoned/);
  assert.match(statusLib, /试播后放弃/);
});

test("主播管理列表支持行内快速调整", () => {
  assert.match(view, /handleQuickUpdate/);
  assert.match(view, /handleQuickStatusChange/);
  assert.match(view, /handleQuickRoomToggle/);
  assert.match(view, /savedStreamerPayload/);
  assert.match(view, /aria-pressed/);
  assert.match(view, /至少保留一个直播间/);
  assert.match(view, /更多字段/);
});
