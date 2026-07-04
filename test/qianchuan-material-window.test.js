const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  accountWindowsFromSheets,
  formatMinuteLabel,
  selectSheetForMaterialUpload,
  uploadMinuteInShanghai,
  windowContainsMinute,
} = require("../src/services/qianchuan-material-window");

function sheet(id, startMinute, endMinute) {
  return {
    id,
    start_minute: startMinute,
    end_minute: endMinute,
    room_name: "水泵直播间",
    account_name: "大号",
  };
}

test("素材上传时间按上海时区换算为当天分钟", () => {
  assert.equal(
    uploadMinuteInShanghai(
      "2026-07-03T08:30:00.000Z",
      new Date("2026-07-03T00:00:00.000Z")
    ),
    16 * 60 + 30
  );
  assert.equal(
    uploadMinuteInShanghai(
      "not-a-date",
      new Date("2026-07-03T12:05:00.000Z")
    ),
    20 * 60 + 5
  );
});

test("连续账号开播块会合并为一个素材入库窗口，但匹配具体所在时段", () => {
  const rows = [sheet(1, 10 * 60, 12 * 60), sheet(2, 12 * 60, 14 * 60)];
  const windows = accountWindowsFromSheets(rows);
  assert.equal(windows.length, 1);
  assert.deepEqual(
    windows.map((window) => [window.startMinute, window.endMinute]),
    [[10 * 60, 14 * 60]]
  );

  const { matched, matchedWindow } = selectSheetForMaterialUpload(
    rows,
    12 * 60 + 30
  );
  assert.equal(matched.id, 2);
  assert.equal(matchedWindow.startMinute, 10 * 60);
  assert.equal(matchedWindow.endMinute, 14 * 60);
});

test("跨日账号开播窗口支持凌晨采集时间归入上一晚时段", () => {
  const rows = [sheet(7, 21 * 60, 25 * 60)];
  const { matched, matchedWindow } = selectSheetForMaterialUpload(rows, 30);

  assert.equal(matched.id, 7);
  assert.equal(matchedWindow.startMinute, 21 * 60);
  assert.equal(matchedWindow.endMinute, 25 * 60);
  assert.equal(windowContainsMinute(matchedWindow, 30), true);
  assert.equal(formatMinuteLabel(matchedWindow.endMinute), "01:00");
});

test("素材入库窗口只在显式宽限内接受边界外采集时间", () => {
  const window = {
    startMinute: 16 * 60,
    endMinute: 20 * 60,
    rows: [sheet(1, 16 * 60, 20 * 60)],
  };

  assert.equal(windowContainsMinute(window, 20 * 60 + 4, 5), true);
  assert.equal(windowContainsMinute(window, 20 * 60 + 6, 5), false);
});

test("窗口时间标签按自然日显示，支持负数和超过 24 点", () => {
  assert.equal(formatMinuteLabel(-30), "23:30");
  assert.equal(formatMinuteLabel(24 * 60), "00:00");
  assert.equal(formatMinuteLabel(25 * 60 + 15), "01:15");
});
