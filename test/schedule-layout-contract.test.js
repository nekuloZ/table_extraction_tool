const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const css = fs.readFileSync(
  path.join(__dirname, "..", "public", "styles.css"),
  "utf8"
);

test("周一至周日七列自适应铺满可视宽度", () => {
  assert.match(
    css,
    /\.weekly-timeline-canvas\s*\{[^}]*width:\s*100%/s
  );
  assert.match(
    css,
    /\.week-headers\s*\{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(0,\s*1fr\)\)/s
  );
  assert.match(
    css,
    /\.day-columns\s*\{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(0,\s*1fr\)\)/s
  );
});

test("桌面周排班画布使用视口剩余高度完整显示 24 小时", () => {
  assert.match(
    css,
    /\.schedule-page\s*\{[^}]*height:\s*100dvh/s
  );
  assert.match(
    css,
    /\.weekly-timeline-canvas\s*\{[^}]*--day-grid-height:\s*calc\(/s
  );
  assert.match(css, /\.day-column\s*\{[^}]*height:\s*var\(--day-grid-height\)/s);
  assert.match(
    css,
    /\.weekly-timeline-shell\s*\{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)/s
  );
});

test("移动端排班操作使用两列网格避免按钮裁切", () => {
  assert.match(
    css,
    /@media \(max-width:\s*680px\)[\s\S]*?\.schedule-primary-actions\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s
  );
});

test("时间块提供明确的选中、长按拖动和框选反馈", () => {
  assert.match(
    css,
    /\.weekly-schedule-card\s*\{[^}]*cursor:\s*grab/s
  );
  assert.match(
    css,
    /\.weekly-schedule-card\.is-selected\s*\{[^}]*outline:/s
  );
  assert.match(
    css,
    /\.weekly-schedule-card\.is-dragging\s*\{[^}]*cursor:\s*grabbing/s
  );
  assert.match(
    css,
    /\.selection-marquee\s*\{[^}]*position:\s*fixed/s
  );
  assert.match(
    css,
    /\.schedule-selection-toolbar\s*\{[^}]*display:\s*flex/s
  );
});

test("时间块以紧凑层级展示时长、账号和运营", () => {
  assert.match(
    css,
    /\.schedule-card-heading\s*\{[^}]*display:\s*flex/s
  );
  assert.match(
    css,
    /\.schedule-card-duration\s*\{[^}]*white-space:\s*nowrap/s
  );
  assert.match(
    css,
    /\.weekly-schedule-card\s+\.schedule-card-meta\s*\{[^}]*text-overflow:\s*ellipsis/s
  );
});

test("表内新增预览和快捷帮助不挤占时间轴高度", () => {
  assert.match(
    css,
    /\.schedule-create-selection\s*\{[^}]*position:\s*absolute/s
  );
  assert.match(
    css,
    /\.shortcut-help-button\s*\{[^}]*border-radius:\s*50%/s
  );
  assert.match(
    css,
    /\.shortcut-help-dialog\s*\{[^}]*width:\s*min\(/s
  );
  assert.match(
    css,
    /\.schedule-draft-preview\s*\{[^}]*background:/s
  );
});
