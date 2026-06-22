const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const css = fs.readFileSync(
  path.join(__dirname, "..", "public", "styles.css"),
  "utf8"
);

test("五个直播间列自适应铺满可视宽度", () => {
  assert.match(
    css,
    /\.timeline-canvas-vertical\s*\{[^}]*width:\s*100%/s
  );
  assert.match(
    css,
    /\.room-headers\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s
  );
  assert.match(
    css,
    /\.room-columns\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s
  );
});

test("表头从网格首行开始且时间轴不产生内部纵向滚动", () => {
  assert.match(
    css,
    /\.timeline-canvas-vertical \.timeline-corner\s*\{[^}]*top:\s*auto/s
  );
  assert.match(css, /\.room-headers\s*\{[^}]*top:\s*auto/s);
  assert.match(
    css,
    /\.timeline-scroller\s*\{[^}]*overflow-y:\s*hidden/s
  );
});

test("首尾时间标签保持在时间轴可视范围内", () => {
  assert.match(css, /\.time-tick:first-child span\s*\{/);
  assert.match(css, /\.time-tick:last-child span\s*\{/);
});

test("移动端排班操作使用两列网格避免按钮裁切", () => {
  assert.match(
    css,
    /@media \(max-width:\s*680px\)[\s\S]*?\.schedule-primary-actions\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s
  );
});
