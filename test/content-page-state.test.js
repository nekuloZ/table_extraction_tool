const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const ContentPageState = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "content-page-state.js"
));

function stateFor(href, { bodyText = "", title = "", readyState = "complete" } = {}) {
  const url = new URL(href);
  return ContentPageState.create({
    URL,
    document: { body: { innerText: bodyText }, readyState, title },
    location: {
      href: url.href,
      hostname: url.hostname,
      pathname: url.pathname,
    },
  });
}

test("页面状态按罗盘账号参数确认连接范围", () => {
  const state = stateFor(
    "https://compass.jinritemai.com/screen/live/talent?anchorId=anchor-1&aavid=account-1",
    { bodyText: "直播间 A 当前直播", title: "抖音罗盘" }
  );

  assert.equal(state.isCompassLiveDashboardPage(), true);
  assert.equal(state.isQianchuanCapturePage(), true);
  assert.deepEqual(
    state.captureContextSnapshot({
      roomName: "直播间 A",
      accountName: "账号 A",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent?aavid=account-1",
    }).scope,
    { roomMatched: true, accountMatched: true, scopeMatched: true }
  );
});

test("精选联盟工作台不匹配不被识别为登录失效", () => {
  const state = stateFor("https://buyin.jinritemai.com/dashboard/servicehall/daren-square", {
    bodyText: "该链接不属于作者工作台，请确认重新登录",
    title: "精选联盟",
  });

  assert.equal(state.isBuyinLoginPage(), false);
  assert.equal(state.isBuyinWorkbenchMismatch(), true);
  assert.equal(state.isBuyinAccessDenied(), false);
});
