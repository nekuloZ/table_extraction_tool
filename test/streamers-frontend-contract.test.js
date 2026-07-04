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
const rosterLibFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "lib",
  "roster.js"
);
const controlsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "components",
  "StreamerControls.jsx"
);
const createFormFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "components",
  "StreamerCreateForm.jsx"
);
const rosterListFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "components",
  "StreamerRosterList.jsx"
);
const editDrawerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "components",
  "StreamerEditDrawer.jsx"
);
const statusBadgesFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "components",
  "StreamerStatusBadges.jsx"
);
const draftHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "hooks",
  "useStreamerDraft.js"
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
const rosterLib = fs.readFileSync(rosterLibFile, "utf8");
const controls = fs.readFileSync(controlsFile, "utf8");
const createForm = fs.readFileSync(createFormFile, "utf8");
const rosterList = fs.readFileSync(rosterListFile, "utf8");
const editDrawer = fs.readFileSync(editDrawerFile, "utf8");
const statusBadges = fs.readFileSync(statusBadgesFile, "utf8");
const draftHook = fs.readFileSync(draftHookFile, "utf8");
const streamerUi = [
  view,
  controls,
  createForm,
  rosterList,
  editDrawer,
  statusBadges,
].join("\n");

test("主播管理是独立子路由并复用直播模块侧栏", () => {
  assert.match(sidebar, /Sidebar/);
  assert.match(sidebar, /\/schedule/);
  assert.match(sidebar, /\/streamers/);
  assert.match(sidebar, /\/live-data/);
  assert.match(streamerUi, /新增主播/);
  assert.match(streamerUi, /主播花名册/);
  assert.match(streamerUi, /所属直播间/);
  assert.match(streamerUi, /可排班直播间/);
  assert.match(streamerUi, /合作阶段/);
  assert.match(streamerUi, /人员备注/);
  assert.match(view, /管理视角/);
  assert.match(view, /合作阶段/);
  assert.match(view, /直播间/);
  assert.match(view, /\/api\/schedules\/rooms/);
  assert.match(view, /\/api\/schedules\/streamers/);
  assert.match(view, /roomNames/);
  assert.match(view, /cooperationStatus/);
  assert.match(view, /setRoomFilter/);
  assert.match(view, /setRosterFilter/);
  assert.match(view, /setStageFilter/);
  assert.match(view, /handleCreate/);
  assert.match(view, /handleUpdate/);
  assert.match(view, /handleDelete/);
  assert.match(view, /@\/streamers\/lib\/roster/);
  assert.match(view, /@\/streamers\/components\/StreamerCreateForm/);
  assert.match(view, /@\/streamers\/components\/StreamerRosterList/);
  assert.match(view, /@\/streamers\/components\/StreamerEditDrawer/);
  assert.match(rosterLib, /buildStreamerRosterStats/);
  assert.match(rosterLib, /filterAndSortStreamers/);
  assert.match(rosterLib, /normalizeRoomSelection/);
  assert.match(controls, /SummaryTile/);
  assert.match(createForm, /StreamerCreateForm/);
  assert.match(rosterList, /StreamerRosterCard/);
  assert.match(editDrawer, /StreamerEditDrawer/);
  assert.match(statusBadges, /CooperationStatusSelect/);
  assert.match(draftHook, /useStreamerDraft/);
  assert.match(statusLib, /trialing/);
  assert.match(statusLib, /full_time/);
  assert.match(statusLib, /part_time/);
  assert.match(statusLib, /trial_converted_full_time/);
  assert.match(statusLib, /trial_converted_part_time/);
  assert.match(statusLib, /trial_abandoned/);
  assert.match(statusLib, /normalizeStreamerStatus/);
  assert.doesNotMatch(statusLib, /试播后/);
});

test("主播管理不再维护合作和试播日期", () => {
  assert.doesNotMatch(streamerUi, /合作开始|试播日期/);
  assert.doesNotMatch(streamerUi, /缺合作开始|缺试播日期/);
  assert.doesNotMatch(streamerUi, /startedOn|trialStartedOn/);
  assert.doesNotMatch(streamerUi, /setStartedOn|setTrialStartedOn/);
  assert.doesNotMatch(streamerUi, /compactDate|MetaItem/);
});

test("主播管理列表以摘要展示并通过抽屉编辑", () => {
  assert.match(view, /StreamerEditDrawer/);
  assert.match(rosterList, /onEdit/);
  assert.match(streamerUi, /aria-pressed/);
  assert.match(rosterList, /roomSummary/);
  assert.match(streamerUi, /AttentionBadges/);
  assert.match(rosterList, /编辑档案/);
  assert.match(editDrawer, /主播档案/);
  assert.match(editDrawer, /至少选择一个直播间/);
  assert.doesNotMatch(streamerUi, /handleQuickUpdate/);
  assert.doesNotMatch(streamerUi, /CompactRoomSelect|QuickRoomButtons|更多字段/);
  assert.doesNotMatch(view, /function attentionReasons|function roomSummary|function streamerSearchText/);
  assert.doesNotMatch(view, /function StreamerRosterCard|function StreamersTable|function StreamerEditDrawer|function useStreamerDraft|function RosterStatePill/);
});

test("主播合作阶段只提供三种基础阶段", () => {
  assert.match(statusBadges, /CooperationStatusSelect/);
  assert.match(view, /全部阶段/);
  assert.doesNotMatch(streamerUi, /COOPERATION_STATUS_GROUPS/);
  assert.doesNotMatch(streamerUi, /试播后录用|试播后放弃|试播流转/);
  assert.doesNotMatch(streamerUi, /批量合作阶段|应用阶段|批量流转目标|应用流转|会归档并移出排班候选/);
  assert.doesNotMatch(streamerUi, /StatusFlowEditor|StatusTransitionActions/);
  assert.doesNotMatch(streamerUi, /CooperationStatusSwitch/);
  assert.doesNotMatch(streamerUi, /function StatusSelect/);
});

test("主播管理支持花名册和表格视图，暂不提供批量操作", () => {
  assert.match(view, /viewMode/);
  assert.match(controls, /ViewModeToggle/);
  assert.match(streamerUi, /花名册/);
  assert.match(streamerUi, /表格/);
  assert.match(rosterList, /StreamerRosterCard/);
  assert.match(rosterList, /StreamersTable/);
  assert.match(statusBadges, /RosterStatePill/);
  assert.match(view, /录用池/);
  assert.match(view, /需处理/);
  assert.match(rosterLib, /已录用/);
  assert.match(streamerUi, /已归档/);
  assert.doesNotMatch(streamerUi, /BatchActionBar|selectedIds|toggleVisibleSelection/);
  assert.doesNotMatch(streamerUi, /选择当前结果|取消当前选择|已选/);
  assert.doesNotMatch(streamerUi, /handleBulkPatch|handleBulkStatus|handleBulkRoom/);
  assert.doesNotMatch(streamerUi, /批量录用|批量归档|批量启用|批量停用|批量操作/);
  assert.doesNotMatch(streamerUi, /type="checkbox"|启用主播|已停用/);
});
