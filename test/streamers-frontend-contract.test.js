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
  assert.match(view, /合作阶段/);
  assert.match(view, /合作开始/);
  assert.match(view, /试播日期/);
  assert.match(view, /人员备注/);
  assert.match(view, /管理视角/);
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
  assert.match(statusLib, /normalizeStreamerStatus/);
  assert.doesNotMatch(statusLib, /试播后/);
});

test("主播管理列表以摘要展示并通过抽屉编辑", () => {
  assert.match(view, /StreamerEditDrawer/);
  assert.match(view, /onEdit/);
  assert.match(view, /savedStreamerPayload/);
  assert.match(view, /aria-pressed/);
  assert.match(view, /roomSummary/);
  assert.match(view, /AttentionBadges/);
  assert.match(view, /编辑档案/);
  assert.match(view, /主播档案/);
  assert.match(view, /至少选择一个直播间/);
  assert.match(view, /移出/);
  assert.match(view, /加入/);
  assert.doesNotMatch(view, /handleQuickUpdate/);
  assert.doesNotMatch(view, /CompactRoomSelect|QuickRoomButtons|更多字段/);
});

test("主播合作阶段只提供三种基础阶段", () => {
  assert.match(view, /CooperationStatusSelect/);
  assert.match(view, /批量合作阶段/);
  assert.match(view, /应用阶段/);
  assert.match(view, /全部阶段/);
  assert.doesNotMatch(view, /COOPERATION_STATUS_GROUPS/);
  assert.doesNotMatch(view, /试播后录用|试播后放弃|试播流转/);
  assert.doesNotMatch(view, /批量流转目标|应用流转|会归档并移出排班候选/);
  assert.doesNotMatch(view, /StatusFlowEditor|StatusTransitionActions/);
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
  assert.match(view, /RosterStatePill/);
  assert.match(view, /录用池/);
  assert.match(view, /需处理/);
  assert.match(view, /已录用/);
  assert.match(view, /已归档/);
  assert.match(view, /批量录用/);
  assert.match(view, /批量归档/);
  assert.doesNotMatch(view, /启用主播|已停用|批量启用|批量停用/);
});
