const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "sheets",
    "sheetDomainContext.js"
  )
).href;

test("数据单域链接保留日期、房间和直播数据单标识，并兼容旧深链字段", async () => {
  const {
    buildDataSheetDomainDestination,
    buildSheetContextSearch,
    parseSheetDomainContext,
  } = await import(modelUrl);
  const destination = buildDataSheetDomainDestination("/qianchuan-data", {
    date: "2026-08-21",
    room: "悦家 严选",
    liveSheetId: 42,
  });
  const url = new URL(destination, "https://dashboard.local");

  assert.equal(url.pathname, "/qianchuan-data");
  assert.equal(url.searchParams.get("date"), "2026-08-21");
  assert.equal(url.searchParams.get("room"), "悦家 严选");
  assert.equal(url.searchParams.get("liveSheetId"), "42");
  assert.equal(
    buildSheetContextSearch("sheetId=8&candidateId=9", {
      date: "2026-08-21",
      room: "悦家 严选",
      liveSheetId: 42,
    }),
    "sheetId=8&candidateId=9&date=2026-08-21&room=%E6%82%A6%E5%AE%B6+%E4%B8%A5%E9%80%89&liveSheetId=42"
  );
  assert.deepEqual(
    parseSheetDomainContext("?date=2026-08-21&room=%E6%82%A6%E5%AE%B6&liveSheetId=42&sheetId=8&candidateId=9", "2026-08-22"),
    {
      date: "2026-08-21",
      room: "悦家",
      liveSheetId: 42,
      sheetId: 8,
      candidateId: 9,
      openContext: "",
      returnTo: "",
    }
  );
  assert.deepEqual(
    parseSheetDomainContext("?date=2026-08-21&sheetId=8&openContext=actual-streamer&returnTo=%2Fstreamer-comparison%3FroomId%3D1", "2026-08-22"),
    {
      date: "2026-08-21",
      room: "",
      liveSheetId: null,
      sheetId: 8,
      candidateId: null,
      openContext: "actual-streamer",
      returnTo: "/streamer-comparison?roomId=1",
    }
  );
});

test("跨域定位优先精确关联直播数据单，缺失时按房间回退或给出空态", async () => {
  const { resolveDomainSheetContext } = await import(modelUrl);
  const qianchuanSheets = [
    { id: 101, roomName: "悦家", liveDataSheetId: 42 },
    { id: 102, roomName: "悦家", liveDataSheetId: 43 },
    { id: 103, roomName: "另一间", liveDataSheetId: 44 },
  ];

  assert.deepEqual(
    resolveDomainSheetContext(qianchuanSheets, {
      domain: "qianchuan",
      room: "悦家",
      liveSheetId: 42,
    }),
    { match: "counterpart", sheetId: 101, room: "悦家" }
  );
  assert.deepEqual(
    resolveDomainSheetContext(qianchuanSheets, {
      domain: "qianchuan",
      room: "悦家",
      liveSheetId: 99,
    }),
    { match: "room_fallback", sheetId: 101, room: "悦家" }
  );
  assert.deepEqual(
    resolveDomainSheetContext([], {
      domain: "live",
      room: "悦家",
      liveSheetId: 42,
    }),
    { match: "room_empty", sheetId: null, room: "悦家" }
  );
});
