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
