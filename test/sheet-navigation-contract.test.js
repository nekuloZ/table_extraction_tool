const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
const navigationHook = fs.readFileSync(
  path.join(root, "hooks", "useSheetNavigation.js"),
  "utf8"
);
const controls = fs.readFileSync(
  path.join(root, "components", "SheetNavigationControls.jsx"),
  "utf8"
);
const liveView = fs.readFileSync(path.join(root, "views", "LiveDataView.jsx"), "utf8");
const qianchuanView = fs.readFileSync(
  path.join(root, "views", "QianchuanDataView.jsx"),
  "utf8"
);

test("数据单快捷切换统一提供按钮与不抢输入的键盘快捷键", () => {
  assert.match(navigationHook, /event\.key === "ArrowUp"/);
  assert.match(navigationHook, /event\.key === "ArrowDown"/);
  assert.match(navigationHook, /input, textarea, select/);
  assert.match(navigationHook, /\[role='dialog'\]/);
  assert.match(controls, /上一条（Alt \+ ↑）/);
  assert.match(controls, /下一条（Alt \+ ↓）/);
  assert.match(controls, /aria-keyshortcuts="Alt\+ArrowUp"/);
  assert.match(controls, /aria-keyshortcuts="Alt\+ArrowDown"/);
  assert.match(navigationHook, /findNextActionableSheet/);
  assert.match(controls, /下一条待处理/);
  assert.match(liveView, /useSheetNavigation/);
  assert.match(qianchuanView, /useSheetNavigation/);
});
