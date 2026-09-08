const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "../frontend/dashboard/src");
const read = name => fs.readFileSync(path.join(root, name), "utf8");

test("两个比较页共享筛选层级，但不改变各自应用条件和账号范围", () => {
  const live = read("comparison/App.jsx");
  const streamer = read("streamer-comparison/StreamerComparisonPage.jsx");
  for (const page of [live, streamer]) {
    assert.match(page, /import .*comparisonFilters.css/);
    const panel = page.slice(page.indexOf('<section className="comparison-filter-panel"'));
    assert.ok(panel.indexOf('comparison-filter-fields') < panel.indexOf('comparison-filter-dates'));
    assert.match(panel, /aria-label="日期范围"/);
    assert.match(panel, /comparison-filter-note/);
  }
  assert.match(live, /onChange=\{handleRangeChange\}/);
  assert.match(live, /initialAccountId=\{accountId\}/);
  assert.match(streamer, /onClick=\{applyComparison\}/);
  assert.match(streamer, /条件待应用/);
  assert.match(streamer, /id: "account", label: "按账号"/);
  assert.doesNotMatch(streamer, /streamer-comparison-account|1\. 经营品/);
});

test("日期展平样式仅限两个筛选区，日期弹层与窄屏触控保留", () => {
  const css = read("comparison/comparisonFilters.css");
  const date = read("comparison/components/DateRangeFilter.jsx");
  assert.match(css, /\.comparison-filter-panel \.date-range-filter/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /\.date-range-popover \{ max-width: 100%/);
  assert.match(date, /date-range-filter rounded-xl border/);
  assert.match(date, /aria-expanded=\{customOpen\}/);
  assert.match(date, /aria-expanded=\{moreOpen\}/);
  assert.match(date, /aria-pressed=\{params.dateRangeType === type.id\}/);
});
