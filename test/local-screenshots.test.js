const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const localScreenshotsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "lib",
  "localScreenshots.js"
);

function imageFile(name, webkitRelativePath) {
  return {
    name,
    webkitRelativePath,
    type: "image/png",
    lastModified: 1,
    size: 1024,
  };
}

function sheet(overrides = {}) {
  return {
    businessDate: "2026-07-06",
    roomName: "吹风机直播间",
    accountName: "小号",
    startMinute: 440,
    endMinute: 660,
    ...overrides,
  };
}

test("本地截图匹配忽略用户选择的根目录名称", async () => {
  const { matchLocalScreenshots, screenshotMatchPath } = await import(
    pathToFileURL(localScreenshotsFile).href
  );

  const wrongOnlyByRoot = imageFile(
    "20260706_1030.png",
    "吹风机直播间-小号根目录/水泵直播间/大号/直播大屏/20260706_1030.png"
  );
  const correct = imageFile(
    "20260706_1030.png",
    "截图根目录/吹风机直播间/小号/直播大屏/20260706_1030.png"
  );

  assert.equal(
    screenshotMatchPath(wrongOnlyByRoot),
    "水泵直播间/大号/直播大屏/20260706_1030.png"
  );
  assert.deepEqual(
    matchLocalScreenshots(
      [wrongOnlyByRoot, correct],
      sheet(),
      ["直播大屏", "compass_live_dashboard"]
    ),
    [correct]
  );
});

test("本地截图匹配必须命中当前页面类型", async () => {
  const { matchLocalScreenshots } = await import(
    pathToFileURL(localScreenshotsFile).href
  );

  const wrongPage = imageFile(
    "20260706_1030.png",
    "截图根目录/吹风机直播间/小号/千川大屏/20260706_1030.png"
  );
  const correct = imageFile(
    "20260706_1030.png",
    "截图根目录/吹风机直播间/小号/直播大屏/20260706_1030.png"
  );

  assert.deepEqual(
    matchLocalScreenshots([wrongPage, correct], sheet(), ["直播大屏"]),
    [correct]
  );
});

test("本地截图匹配优先当前场次附近的截图", async () => {
  const { matchLocalScreenshots } = await import(
    pathToFileURL(localScreenshotsFile).href
  );

  const near = imageFile(
    "20260706_1105.png",
    "截图根目录/吹风机直播间/小号/直播大屏/20260706_1105.png"
  );
  const far = imageFile(
    "20260706_1430.png",
    "截图根目录/吹风机直播间/小号/直播大屏/20260706_1430.png"
  );

  assert.deepEqual(matchLocalScreenshots([near, far], sheet(), ["直播大屏"]), [
    near,
  ]);
});

test("本地截图匹配支持跨日场次", async () => {
  const { matchLocalScreenshots } = await import(
    pathToFileURL(localScreenshotsFile).href
  );

  const crossDay = imageFile(
    "20260707_0030.png",
    "截图根目录/吹风机直播间/小号/直播大屏/20260707_0030.png"
  );

  assert.deepEqual(
    matchLocalScreenshots(
      [crossDay],
      sheet({ startMinute: 1320, endMinute: 1500 }),
      ["直播大屏"]
    ),
    [crossDay]
  );
});
