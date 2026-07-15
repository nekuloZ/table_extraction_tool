const assert = require("node:assert/strict");
const test = require("node:test");

const {
  sameQianchuanDashboardUrl,
  sameCompassLiveDashboardUrl,
  sameDashboardPageUrl,
} = require("../extensions/qianchuan-material-capture/live-dashboard-page-scope");

const baseUrl = "https://qianchuan.jinritemai.com/board-next?live_room_id=room-1&anchorId=anchor-1&aavid=account-a";

test("同一会话中的千川大屏按直播间与 aavid 共同区分", () => {
  assert.equal(
    sameQianchuanDashboardUrl(baseUrl + "&fromModule=first", baseUrl + "&fromModule=second"),
    true
  );
  assert.equal(
    sameQianchuanDashboardUrl(baseUrl, baseUrl.replace("account-a", "account-b")),
    false
  );
});

test("旧网址未携带 aavid 时只能与同样缺少 aavid 的页面按直播间回退匹配", () => {
  const legacyUrl = "https://qianchuan.jinritemai.com/board-next?live_room_id=room-1";
  assert.equal(sameQianchuanDashboardUrl(legacyUrl, legacyUrl + "&fromModule=legacy"), true);
  assert.equal(sameQianchuanDashboardUrl(legacyUrl, baseUrl), false);
});
test("抽屉字段必须按所选连接的页面身份严格匹配", () => {
  const compassA = "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-1&aavid=account-a";
  const compassB = "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-2&aavid=account-a";

  assert.equal(sameCompassLiveDashboardUrl(compassA, compassA + "&from_page=list"), true);
  assert.equal(sameCompassLiveDashboardUrl(compassA, compassB), false);
  assert.equal(sameDashboardPageUrl("qianchuan", baseUrl, baseUrl.replace("account-a", "account-b")), false);
  assert.equal(sameDashboardPageUrl("compass", compassA, compassA + "&source=list"), true);
  assert.equal(sameDashboardPageUrl("shop", compassA, compassA), false);
});