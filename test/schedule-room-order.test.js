const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const roomOrderFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "room-order.js"
);

test("直播间标签拖放按目标标签前插入，并保持原对象", async () => {
  const { reorderRoomsBySlot } = await import(pathToFileURL(roomOrderFile).href);
  const rooms = [
    { slotIndex: 1, name: "吹风机1组" },
    { slotIndex: 2, name: "水泵1组" },
    { slotIndex: 3, name: "吹风机2组" },
  ];

  const result = reorderRoomsBySlot(rooms, 3, 1);

  assert.deepEqual(result.map((room) => room.slotIndex), [3, 1, 2]);
  assert.equal(result[1], rooms[0]);
  assert.deepEqual(
    reorderRoomsBySlot(rooms, 1, 3).map((room) => room.slotIndex),
    [2, 1, 3]
  );
  assert.deepEqual(rooms.map((room) => room.slotIndex), [1, 2, 3]);
});
