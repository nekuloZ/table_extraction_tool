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
  assert.match(view, /主播花名册/);
  assert.match(view, /所属直播间/);
  assert.match(view, /可排班直播间/);
  assert.match(view, /合作状态/);
  assert.match(view, /合作开始/);
  assert.match(view, /试播日期/);
  assert.match(view, /人员备注/);
  assert.match(view, /录用范围/);
  assert.match(view, /合作阶段/);
  assert.match(view, /直播间/);
  assert.match(view, /\/api\/schedules\/rooms/);
  assert.match(view, /\/api\/schedules\/streamers/);
  assert.match(view, /roomNames/);
  assert.match(view, /cooperationStatus/);
  assert.match(view, /startedOn/);
  assert.match(view, /trialStartedOn/);
  assert.match(view, /setRoomFilter/);
  assert.match(view, /setRosterFilter/);
  assert.match(view, /setStageFilter/);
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
  assert.match(view, /CompactRoomSelect/);
  assert.match(view, /roomSelectionSummary/);
  assert.match(view, /保留/);
  assert.match(view, /移出/);
  assert.match(view, /加入/);
  assert.match(view, /更多字段/);
});

test("主播合作状态按业务流转分组切换", () => {
  assert.match(view, /StatusFlowEditor/);
  assert.match(view, /StatusTransitionActions/);
  assert.match(view, /CooperationStatusSelect/);
  assert.match(view, /COOPERATION_STATUS_GROUPS/);
  assert.match(view, /STATUS_FLOW_ACTIONS/);
  assert.match(view, /正式合作/);
  assert.match(view, /试播流转/);
  assert.match(view, /直接进入可排班主播池/);
  assert.match(view, /先试播，再记录转全职、转兼职或放弃/);
  assert.match(view, /批量流转目标/);
  assert.match(view, /应用流转/);
  assert.match(view, /下一步/);
  assert.match(view, /会归档并移出排班候选/);
  assert.match(view, /流转/);
  assert.doesNotMatch(view, /CooperationStatusSwitch/);
  assert.doesNotMatch(view, /function StatusSelect/);
});

test("主播管理支持花名册和表格批量处理", () => {
  assert.match(view, /viewMode/);
  assert.match(view, /ViewModeToggle/);
  assert.match(view, /花名册/);
  assert.match(view, /表格/);
  assert.match(view, /BatchActionBar/);
  assert.match(view, /selectedIds/);
  assert.match(view, /toggleVisibleSelection/);
  assert.match(view, /选择当前结果/);
  assert.match(view, /handleBulkPatch/);
  assert.match(view, /handleBulkStatus/);
  assert.match(view, /handleBulkRoom/);
  assert.match(view, /StreamerRosterCard/);
  assert.match(view, /StreamersTable/);
  assert.match(view, /RosterStateControl/);
  assert.match(view, /录用池/);
  assert.match(view, /已录用/);
  assert.match(view, /已归档/);
  assert.match(view, /批量录用/);
  assert.match(view, /批量归档/);
  assert.doesNotMatch(view, /启用主播|已停用|批量启用|批量停用/);
});
