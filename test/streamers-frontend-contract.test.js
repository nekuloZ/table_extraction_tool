const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(
  path.join(__dirname, "..", "streamers.html"),
  "utf8"
);
const app = fs.readFileSync(
  path.join(__dirname, "..", "public", "streamers.js"),
  "utf8"
);

test("主播管理是独立子路由并复用直播模块侧栏", () => {
  assert.match(html, /class="app-sidebar"/);
  assert.match(html, /href="\/schedule"/);
  assert.match(html, /href="\/streamers"/);
  assert.match(html, /href="\/live-data"/);
  assert.match(html, /id="streamerForm"/);
  assert.match(html, /id="streamerList"/);
  assert.match(app, /\/api\/schedules\/streamers/);
  assert.match(app, /createStreamer/);
  assert.match(app, /updateStreamer/);
  assert.match(app, /deleteStreamer/);
});
