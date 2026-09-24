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
const detailViewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "StreamerDetailView.jsx"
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
  assert.match(rosterList, /归属品/);
  assert.match(streamerUi, /合作阶段/);
  assert.match(streamerUi, /人员备注/);
  assert.match(view, /管理视角/);
  assert.match(view, /合作阶段/);
  assert.match(view, /直播间/);
  assert.doesNotMatch(view, /\/api\/schedules\/rooms/);
  assert.match(view, /\/api\/schedules\/streamers/);
  assert.match(view, /products/);
  assert.match(editDrawer, /subject=\{subject\}/);
  assert.match(view, /setProductFilter/);
  assert.match(view, /setRosterFilter/);
  assert.match(view, /setStageFilter/);
  assert.match(view, /handleCreate/);
  assert.match(view, /handleUpdate/);
  assert.match(view, /handleDelete/);
  assert.match(view, /@\/streamers\/lib\/roster/);
  assert.doesNotMatch(view, /@\/streamers\/components\/StreamerCreateForm/);
  assert.match(view, /@\/streamers\/components\/StreamerRosterList/);
  assert.match(view, /@\/streamers\/components\/StreamerEditDrawer/);
  assert.match(rosterLib, /buildStreamerRosterStats/);
  assert.match(rosterLib, /filterAndSortStreamers/);
  assert.match(rosterLib, /streamerProductIds/);
  assert.match(controls, /SummaryTile/);
  assert.match(createForm, /StreamerCreateForm/);
  assert.match(rosterList, /StreamerRosterCard/);
  assert.match(editDrawer, /StreamerEditDrawer/);
  assert.match(statusBadges, /CooperationStatusSelect/);
  assert.match(draftHook, /useStreamerDraft/);
  assert.match(draftHook, /expectedRevision:\s*current\.current\.base\.revision/);
  assert.match(view, /expectedRevision:\s*streamer\.revision/);
  assert.match(statusLib, /trialing/);
  assert.match(statusLib, /full_time/);
  assert.match(statusLib, /part_time/);
  assert.match(statusLib, /trial_converted_full_time/);
  assert.match(statusLib, /trial_converted_part_time/);
  assert.match(statusLib, /trial_abandoned/);
  assert.match(statusLib, /normalizeStreamerStatus/);
  assert.doesNotMatch(statusLib, /试播后/);
});

test("主播清单在已有数据时展示试播和合作日期", () => {
  assert.match(rosterList, /试播 \$\{streamer\.trialStartedOn\}/);
  assert.match(rosterList, /合作 \$\{streamer\.startedOn\}/);
  assert.match(rosterList, /dateSummary/);
  assert.doesNotMatch(streamerUi, /setStartedOn|setTrialStartedOn/);
  assert.doesNotMatch(streamerUi, /compactDate|MetaItem/);
});

test("主播管理列表以摘要展示，并以统一配置抽屉新增或编辑", () => {
  assert.match(view, /StreamerEditDrawer/);
  assert.match(view, /isCreatingStreamer/);
  assert.match(view, /onCreate=\{handleCreate\}/);
  assert.match(rosterList, /onEdit/);
  assert.match(streamerUi, /aria-pressed/);
  assert.match(rosterList, /productSummary/);
  assert.match(streamerUi, /AttentionBadges/);
  assert.match(rosterList, /编辑档案/);
  assert.match(editDrawer, /主播档案/);
  assert.match(editDrawer, /至少选择一个归属品/);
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

test("主播管理使用人事清单与只读工作区，编辑复用原抽屉", () => {
  assert.match(view, /streamer-hr-grid/);
  assert.match(view, /max-w-screen-2xl/);
  assert.doesNotMatch(view, /max-w-7xl/);
  assert.match(view, /StreamerSelectionList/);
  assert.match(view, /editorOpen/);
  assert.match(view, /StreamerHrDetail/);
  assert.match(view, /embedded/);
  assert.doesNotMatch(view, /ViewModeToggle/);
  assert.match(rosterList, /StreamerSelectionList/);
  assert.match(rosterList, /aria-current/);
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

test("人事工作区宽屏分栏、窄屏分步浏览，编辑保留原键盘行为", () => {
  const css = fs.readFileSync(path.join(path.dirname(viewFile), "../streamers/hr-workspace.css"), "utf8");
  assert.match(css, /grid-template-columns/);
  assert.match(css, /streamer-hr-open/);
  assert.match(view, /mobileDetailOpen/);
  assert.match(view, /embedded=\{false\}/);
  assert.match(view, /workbench/);
  assert.match(controls, /verticalAtWide/);
  assert.match(controls, /xl:flex-col xl:items-start/);
  assert.match(view, /<FilterGroup label="管理视角">/);
  assert.match(rosterList, /主播<\/span>/);
  assert.match(rosterList, /归属品<\/span>/);
  assert.match(rosterList, /xl:grid-cols-\[minmax\(9rem,1fr\)_5rem_minmax\(9rem,1fr\)_7rem_0\.75rem\]/);
  assert.match(editDrawer, /embedded\s*\?\s*"h-full min-h-0 border-0 shadow-none"/);
  assert.match(editDrawer, /"flex min-h-full flex-col"/);
  assert.match(editDrawer, /sticky bottom-0 z-10 mt-auto/);
  assert.match(editDrawer, /: "z-10 h-full max-w-xl border-l shadow-xl"/);
  assert.doesNotMatch(editDrawer, /min-h-\[calc\(100dvh-9rem\)\]/);
});

test("主播视觉统一保留双视图并完善空态和抽屉键盘路径", () => {
  assert.match(view, /loading && !hasLoaded/);
  assert.match(view, /还没有主播档案/);
  assert.match(view, /暂无匹配主播/);
  assert.match(view, /新建主播/);
  assert.match(view, /清除筛选/);
  assert.match(editDrawer, /role="dialog"/);
  assert.match(editDrawer, /aria-modal="true"/);
  assert.match(editDrawer, /event\.key === "Escape"/);
  assert.match(editDrawer, /initialFocusRef/);
  assert.match(editDrawer, /previousActiveElement/);
  assert.match(editDrawer, /document\.body\.style\.overflow/);
  assert.match(rosterList, /tabIndex=\{0\}/);
  assert.match(rosterList, /aria-label="主播表格"/);
  assert.match(rosterList, /title=\{streamer\.name\}/);
  assert.doesNotMatch(
    streamerUi,
    /tracking-|bg-white|text-white|(?:bg|text|border)-(?:red|emerald|green|amber)-\d+/
  );
  assert.match(view, /const \[hasLoaded, setHasLoaded\]/);
  assert.match(view, /!hasLoaded && feedback\?\.mode === "error"/);
  assert.match(view, /disabled=\{loading\}/);
  assert.match(view, /先保存或放弃当前草稿后刷新/);
  assert.match(view, /rosterHeadingRef/);
  assert.match(editDrawer, /fallbackFocusRef/);
  assert.match(editDrawer, /previousActiveElement\?\.isConnected/);
  assert.match(controls, /aria-pressed=\{active\}/);
  assert.match(view, /fallbackFocusRef=\{rosterHeadingRef\}/);

});

test("主播编辑抽屉在离开前保护未保存草稿，并固定窄屏操作区", () => {
  assert.match(draftHook, /draftFingerprint/);
  assert.match(draftHook, /isDirty/);
  assert.match(editDrawer, /requestClose/);
  assert.match(editDrawer, /leavePromptOpen/);
  assert.match(editDrawer, /保存并关闭/);
  assert.match(editDrawer, /放弃修改/);
  assert.match(editDrawer, /继续编辑/);
  assert.match(editDrawer, /requestSubmit/);
  assert.match(editDrawer, /sticky bottom-0/);
});

test("主播切换人员或范围前保护未保存草稿", () => {
  assert.match(view, /guardDraftNavigation/);
  assert.match(view, /pendingNavigation/);
  assert.match(view, /保存并继续/);
  assert.match(view, /放弃修改/);
  assert.match(view, /onSelect=\{\(streamer\) =>/);
  assert.match(editDrawer, /onDirtyChange/);
  assert.match(editDrawer, /saveRequest/);
  assert.match(editDrawer, /discardRequest/);
});

test("新建主播复用配置抽屉，一次填写姓名、阶段、开始日期、品和备注", () => {
  assert.match(editDrawer, /isNew = false/);
  assert.match(editDrawer, /NEW_STREAMER/);
  assert.match(editDrawer, /onCreate/);
  assert.match(editDrawer, /新增主播/);
  assert.match(editDrawer, /人员备注/);
  assert.match(editDrawer, /合作阶段/);
  assert.match(editDrawer, /归属品/);
  assert.match(editDrawer, /合作开始日期/);
  assert.match(editDrawer, /请选择阶段/);
});

test("主播并发冲突刷新后逐字段核对再保存", () => {
  assert.match(editDrawer, /REVISION_CONFLICT/);
  assert.match(editDrawer, /refreshConflictReview/);
  assert.match(editDrawer, /streamerConflictFields/);
  assert.match(editDrawer, /保留我的修改/);
  assert.match(editDrawer, /采用最新值/);
  assert.match(editDrawer, /saveBlocked/);
  assert.match(view, /onRefresh=\{handleRecoveryRefresh\}/);
});

test("主播详情返回恢复工作台范围、选中项和滚动位置", () => {
  const detailView = fs.readFileSync(detailViewFile, "utf8");
  const streamerComparison = fs.readFileSync(
    path.join(
      path.dirname(detailViewFile),
      "..",
      "streamer-comparison",
      "StreamerComparisonPage.jsx"
    ),
    "utf8"
  );
  assert.match(view, /detailHref/);
  assert.match(view, /returnTo/);
  assert.match(view, /scrollY/);
  assert.match(view, /restoredScrollY/);
  assert.match(editDrawer, /查看工作量/);
  assert.match(detailView, /returnTo/);
  const sharedDetail = fs.readFileSync(path.join(path.dirname(viewFile), "../streamers/components/StreamerHrDetail.jsx"), "utf8");
  assert.match(detailView, /StreamerHrDetail/);
  assert.match(sharedDetail, /focusStreamerId/);
  assert.match(streamerComparison, /navigate\(returnTo\)/);
});

test("主播读取快照过期时暂停写入但保留刷新入口", () => {
  assert.match(view, /dataMayBeStale/);
  assert.match(view, /guardDraftNavigation\(\(\) => load\(\)\)/);
  assert.match(editDrawer, /writesBlocked/);
  assert.match(editDrawer, /if \(mutationRef\.current \|\| writesBlocked\) return/);
  assert.match(editDrawer, /disabled=\{saving \|\| writesBlocked\}/);
});

test("归档前核对受影响未来排班，归档后交由准备度问题跟进", () => {
  assert.match(view, /handleArchivePreview/);
  const lifecycleClient = fs.readFileSync(path.join(__dirname, "../frontend/dashboard/src/streamers/lib/lifecycle-client.js"), "utf8");
  assert.match(lifecycleClient, /archive-preview/);
  assert.match(view, /previewLifecycleEnd/);
  assert.match(editDrawer, /onArchivePreview/);
  assert.match(editDrawer, /正在核对未来排班/);
  assert.match(editDrawer, /受影响日期/);
  assert.match(editDrawer, /archiveAffectedEntries\.length/);
  assert.match(editDrawer, /等待恢复或重新排班/);
  assert.match(editDrawer, /归档并标记待处理/);
  assert.match(editDrawer, /archivePreview\?\.loading/);
  assert.match(editDrawer, /重新核对/);
});

test("修改主播品归属冲突时展示受影响日期并回流排班", () => {
  assert.match(editDrawer, /SCHEDULE_PRODUCT_CONFLICT/);
  assert.match(editDrawer, /受影响条目/);
  assert.match(editDrawer, /受影响日期/);
  assert.match(editDrawer, /去处理关联排班/);
  assert.match(editDrawer, /onResolveRoomInUse/);
  assert.match(view, /handleResolveRoomInUse/);
  assert.match(view, /roomId/);
  assert.match(view, /entryId/);
});

test("主播改名冲突显示当前档案或历史别名的具体占用方", () => {
  const recovery = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "frontend",
      "dashboard",
      "src",
      "lib",
      "api-recovery.js"
    ),
    "utf8"
  );
  assert.match(recovery, /STREAMER_NAME_CONFLICT/);
  assert.match(recovery, /details\.ownerName/);
  assert.match(recovery, /历史别名占用/);
});

test("当前主播管理按品，不以旧房间绑定或姓名构造新入口", () => {
  assert.doesNotMatch(rosterList, /可排班直播间|全部直播间|roomSummary|streamerRoomNames/);
  assert.doesNotMatch(rosterLib, /isStreamerInRoom|默认全直播间/);
  assert.doesNotMatch(view, /setRoomFilter|encodeURIComponent\(streamer\.name\)/);
  assert.match(view, /context\.set\("productId", productFilter\)/);
  assert.match(view, /范围已保留/);
  assert.match(view, /请按经营品重新选择/);
});
