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

const products = [{ id: 1, name: '水泵' }, { id: 2, name: '吹风机' }];
test('按品筛选不从旧房间推断，未分品不等于全部', async () => {
  const { filterAndSortStreamers, productSummary, attentionReasons, hasStreamerRosterFilters } = await loadRoster();
  const rows = [
    { id: 1, name: '甲', isActive: true, cooperationStatus: 'full_time', productIds: [1], roomNames: ['吹风机旧房间'] },
    { id: 2, name: '乙', isActive: true, cooperationStatus: 'full_time', productIds: [1, 2] },
    { id: 3, name: '丙', isActive: true, cooperationStatus: 'full_time', productIds: [], roomNames: ['水泵旧房间'] },
    { id: 4, name: '丁', isActive: false, cooperationStatus: 'part_time', productIds: [2] },
  ];
  assert.deepEqual(filterAndSortStreamers(rows, { productFilter: '2', products }).map(row => row.id), [2]);
  assert.deepEqual(filterAndSortStreamers(rows, { productFilter: '2', rosterFilter: 'archived', products }).map(row => row.id), [4]);
  assert.deepEqual(filterAndSortStreamers(rows, { query: '水泵', products }).map(row => row.id).sort(), [1, 2]);
  assert.deepEqual(filterAndSortStreamers(rows, { query: '旧房间', products }), []);
  assert.equal(productSummary(rows[2], products), '未分品');
  assert.equal(productSummary(rows[1], products), '水泵、吹风机');
  assert.deepEqual(attentionReasons(rows[2], products), ['归属品待配置']);
  assert.equal(hasStreamerRosterFilters({ productFilter: '1' }), true);
  assert.equal(productSummary({ productIds: [9] }, products), '品 #9（待核对）');
  assert.deepEqual(attentionReasons({ productIds: [9], isActive: true, cooperationStatus: 'full_time' }, products), ['归属品待核对']);
  assert.deepEqual(filterAndSortStreamers(rows, { productFilter: '99', products }), []);
});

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
].map((row, index) => ({ ...row, productIds: [[2], [1, 2], [], [2], [1]][index] }));

test("主播花名册统计区分录用、正式、试播和归档", async () => {
  const { buildStreamerRosterStats } = await loadRoster();

  assert.deepEqual(buildStreamerRosterStats(streamers, products), {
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
      productFilter: "2", products,
    }).map((streamer) => streamer.name),
    ["曾广钰", "邓旋颖"]
  );
  assert.deepEqual(
    filterAndSortStreamers(streamers, { rosterFilter: "attention", products }).map(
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

test("品 ID 规范化保持只读，空品不推断房间", async () => {
  const { streamerProductIds, productSummary, hasStreamerRosterFilters } = await loadRoster();
  const row = { productIds: [1, "1", "2", null, true, -1, "x"], roomNames: ["旧房间"] };
  const before = structuredClone(row);
  assert.deepEqual(streamerProductIds(row), [1, 2]);
  assert.deepEqual(row, before);
  assert.equal(productSummary({ roomNames: ["水泵"] }, products), "未分品");
  assert.equal(hasStreamerRosterFilters(), false);
  assert.equal(hasStreamerRosterFilters({ query: "  邓  " }), true);
});
