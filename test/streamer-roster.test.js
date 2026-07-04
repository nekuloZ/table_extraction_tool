const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modulePath = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "streamers",
  "lib",
  "roster.js"
);

async function loadRoster() {
  return import(pathToFileURL(modulePath).href);
}

const rooms = [
  { name: "吹风机直播间" },
  { name: "水泵直播间" },
  { name: "直播间 3" },
];

const streamers = [
  {
    id: 1,
    name: "曾广钰",
    roomNames: ["吹风机直播间"],
    cooperationStatus: "full_time",
    isActive: true,
    notes: "稳定",
  },
  {
    id: 2,
    name: "邓旋颖",
    roomNames: ["吹风机直播间", "水泵直播间"],
    cooperationStatus: "trialing",
    isActive: true,
    notes: "本周试播",
  },
  {
    id: 3,
    name: "伍佳怡",
    roomNames: [],
    cooperationStatus: "trialing",
    isActive: true,
    notes: "",
  },
  {
    id: 4,
    name: "施雨楠",
    roomNames: ["直播间 3"],
    cooperationStatus: "trial_abandoned",
    isActive: true,
    notes: "历史放弃",
  },
  {
    id: 5,
    name: "谢情",
    roomNames: ["水泵直播间"],
    cooperationStatus: "part_time",
    isActive: false,
    notes: "归档",
  },
];

test("主播花名册统计区分录用、正式、试播和归档", async () => {
  const { buildStreamerRosterStats } = await loadRoster();

  assert.deepEqual(buildStreamerRosterStats(streamers), {
    hiredCount: 3,
    attentionCount: 2,
    trialCount: 2,
    formalCount: 1,
    archivedCount: 2,
  });
});

test("主播花名册筛选排序保持纯函数且不改原数组", async () => {
  const { filterAndSortStreamers } = await loadRoster();
  const beforeIds = streamers.map((streamer) => streamer.id);

  assert.deepEqual(
    filterAndSortStreamers(streamers, {
      rosterFilter: "hired",
      roomFilter: "吹风机直播间",
    }).map((streamer) => streamer.name),
    ["曾广钰", "邓旋颖", "伍佳怡"]
  );
  assert.deepEqual(
    filterAndSortStreamers(streamers, { rosterFilter: "attention" }).map(
      (streamer) => streamer.name
    ),
    ["邓旋颖", "伍佳怡"]
  );
  assert.deepEqual(
    filterAndSortStreamers(streamers, {
      rosterFilter: "all",
      stageFilter: "part_time",
    }).map((streamer) => streamer.name),
    ["谢情"]
  );
  assert.deepEqual(streamers.map((streamer) => streamer.id), beforeIds);
});

test("主播花名册直播间摘要和编辑草稿房间归一化稳定", async () => {
  const { normalizeRoomSelection, roomSummary, hasStreamerRosterFilters } =
    await loadRoster();

  assert.deepEqual(
    normalizeRoomSelection(
      { roomNames: ["不存在直播间", "水泵直播间"] },
      rooms
    ),
    ["水泵直播间"]
  );
  assert.deepEqual(normalizeRoomSelection({ roomNames: [] }, rooms), [
    "吹风机直播间",
    "水泵直播间",
    "直播间 3",
  ]);
  assert.equal(
    roomSummary({ roomNames: ["吹风机直播间", "水泵直播间"] }, rooms),
    "吹风机直播间 +1"
  );
  assert.equal(hasStreamerRosterFilters(), false);
  assert.equal(hasStreamerRosterFilters({ query: "  邓  " }), true);
});
