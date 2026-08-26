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
  "lib",
  "streamers.js"
);

async function loadStreamersLib() {
  return import(pathToFileURL(modulePath).href);
}

test("排班候选主播按录用状态和直播间统一过滤", async () => {
  const { filterStreamersForRoom, isSchedulableStreamer } =
    await loadStreamersLib();
  const streamers = [
    {
      name: "默认直播间主播",
      roomNames: [],
      cooperationStatus: "full_time",
      isActive: true,
    },
    {
      name: "水泵主播",
      roomNames: ["水泵直播间"],
      cooperationStatus: "part_time",
      isActive: true,
    },
    {
      name: "吹风机主播",
      roomNames: ["吹风机直播间"],
      cooperationStatus: "full_time",
      isActive: true,
    },
    {
      name: "归档主播",
      roomNames: ["水泵直播间"],
      cooperationStatus: "full_time",
      isActive: false,
    },
    {
      name: "历史试播放弃",
      roomNames: ["水泵直播间"],
      cooperationStatus: "trial_abandoned",
      isActive: true,
    },
  ];

  assert.equal(isSchedulableStreamer(streamers[0]), true);
  assert.equal(isSchedulableStreamer(streamers[3]), false);
  assert.equal(isSchedulableStreamer(streamers[4]), false);
  assert.deepEqual(
    filterStreamersForRoom(streamers, "水泵直播间").map((streamer) => streamer.name),
    ["默认直播间主播", "水泵主播"]
  );
  assert.deepEqual(
    filterStreamersForRoom(streamers, "水泵直播间", {
      includeInactive: true,
    }).map((streamer) => streamer.name),
    ["默认直播间主播", "水泵主播", "归档主播", "历史试播放弃"]
  );
});

test("主播比较优先用 stable roomIds，旧 roomNames 和无限制名册才允许回退", async () => {
  const { filterStreamersForRoomId } = await loadStreamersLib();
  const room = { slotIndex: 3, name: "综合直播间" };
  const streamers = [
    { name: "稳定归属", roomIds: [3], roomNames: ["其他直播间"], isActive: true, cooperationStatus: "full_time" },
    { name: "稳定不匹配", roomIds: [2], roomNames: ["综合直播间"], isActive: true, cooperationStatus: "full_time" },
    { name: "旧名称归属", roomIds: [], roomNames: ["综合直播间"], isActive: true, cooperationStatus: "full_time" },
    { name: "无限制旧档案", roomIds: [], roomNames: [], isActive: true, cooperationStatus: "full_time" },
  ];

  assert.deepEqual(
    filterStreamersForRoomId(streamers, room).map((streamer) => streamer.name),
    ["稳定归属", "旧名称归属", "无限制旧档案"]
  );
});
