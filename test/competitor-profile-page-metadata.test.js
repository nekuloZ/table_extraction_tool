const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Adapter = require("../extensions/qianchuan-material-capture/buyin-profile-page-adapter");
const Controller = require("../extensions/qianchuan-material-capture/competitor-page-message-controller");
const url = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page-1";

test("metadata reads only final page fields without history or identity fabrication", () => {
  let avatarCalls = 0;
  const adapter = Adapter.create({
    document: { title: "达人主页", querySelectorAll: () => [{ textContent: "页面名称" }], querySelector: () => null },
    location: { href: url }, normalizeInlineText: value => String(value || "").trim(),
    collectBuyinProfileAvatar: (source, uid) => {
      assert.deepEqual(source, {}); assert.equal(uid, "page-1"); avatarCalls++;
      return "";
    },
    clickElement: () => { throw new Error("must not click"); },
  });
  assert.deepEqual(adapter.readProfileMetadata("page-1"), {
    name: "页面名称", pageUid: "page-1", profileUrl: url, avatar: "",
  });
  for (const expected of ["other", "", undefined]) {
    assert.throws(() => adapter.readProfileMetadata(expected), { code: "PROFILE_CONFIRMATION_PAGE_MISMATCH" });
  }
  assert.equal(avatarCalls, 1);
});

test("metadata rejects bridge URLs and incomplete page names", () => {
  for (const href of [url + "&token=secret", "https://example.com/?uid=page-1", url]) {
    const adapter = Adapter.create({ location: { href },
      document: { title: "达人主页", querySelectorAll: () => [], querySelector: () => null },
      normalizeInlineText: value => String(value || "").trim() });
    assert.throws(() => adapter.readProfileMetadata("page-1"), {
      code: href === url ? "PROFILE_METADATA_NOT_READY" : "PROFILE_CONFIRMATION_PAGE_MISMATCH",
    });
  }
});

test("metadata message rejects login and restricted pages before extraction", () => {
  for (const blocked of [true, false]) {
    let calls = 0, response;
    const controller = Controller.create({
      isBuyinDarenProfilePage: () => true, isBuyinLoginPage: () => blocked,
      isBuyinAccessDenied: () => false, isBuyinWorkbenchMismatch: () => false,
      readBuyinProfileMetadata: uid => { calls++; return { pageUid: uid }; },
    });
    assert.equal(controller.handle({ type: "BUYIN_PROFILE_METADATA_READ", payload: { expectedPageUid: "p" } },
      value => { response = value; }), true);
    assert.equal(response.ok, !blocked);
    assert.equal(calls, blocked ? 0 : 1);
  }
});

test("static and dynamic injection load URL contract before profile adapter", () => {
  const base = path.join(__dirname, "../extensions/qianchuan-material-capture");
  const manifest = JSON.parse(fs.readFileSync(path.join(base, "manifest.json"), "utf8"));
  const files = manifest.content_scripts.find(entry => entry.js.includes("buyin-profile-page-adapter.js")).js;
  assert.ok(files.indexOf("competitor-profile-url.js") >= 0);
  assert.ok(files.indexOf("competitor-profile-url.js") < files.indexOf("buyin-profile-page-adapter.js"));
  for (const file of ["background.js", "popup.js"]) {
    assert.match(fs.readFileSync(path.join(base, file), "utf8"),
      /"competitor-profile-url.js", "buyin-profile-page-adapter.js"/);
  }
});
