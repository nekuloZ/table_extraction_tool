const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(
  path.join(__dirname, "..", "schedule.html"),
  "utf8"
);
const app = fs.readFileSync(
  path.join(__dirname, "..", "public", "schedule.js"),
  "utf8"
);

test("排班页面包含导入、预览和增删改查入口", () => {
  assert.match(html, /id="importButton"/);
  assert.match(html, /id="addEntryButton"/);
  assert.match(html, /id="schedulePaste"/);
  assert.match(html, /accept="\.xlsx,\.csv"/);
  assert.match(html, /id="confirmImportButton"/);
  assert.match(app, /data-action="edit"/);
  assert.match(app, /data-action="delete"/);
});
