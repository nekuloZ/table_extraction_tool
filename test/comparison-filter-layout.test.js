const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "../frontend/dashboard/src");
const read = name => fs.readFileSync(path.join(root, name), "utf8");

test("两个比较页自动应用各自统计范围，主播页保留账号单选", () => {
  const live = read("comparison/App.jsx");
  const streamer = read("streamer-comparison/StreamerComparisonPage.jsx");
  assert.match(streamer, /aria-label="分析范围"/);
  assert.match(streamer, /DateRangeFilter/);
  assert.match(streamer, /useStreamerPerformance/);
  assert.match(live, /GlobalComparisonFilters applied=\{filters\}/);
  assert.match(live, /onApply=\{applyFilters\}/);
  const form=read("comparison/components/GlobalComparisonFilters.jsx");
  assert.match(form,/onSubmit=\{submit\}/);
  assert.match(form,/createFilterAutoApply/);
  assert.match(form,/autoApply\.cancel\(\)/);
  assert.doesNotMatch(form,/global-apply|type="submit"|点击查询/);
  assert.match(form,/role="status" aria-live="polite"/);
  assert.match(form,/账号/); assert.match(form,/主播/); assert.match(form,/每日时段/);
  assert.doesNotMatch(streamer, /applyComparison|条件待应用|开始对比/);
  assert.match(streamer, /PerformanceDetail/);
  assert.doesNotMatch(streamer, /streamer-comparison-account|1\. 经营品/);
});

test("分析筛选栏共用受控展示，不接管两页业务状态", () => {
  const shared=read("components/analysis/AnalysisFilterBar.jsx");
  const live=read("comparison/components/GlobalComparisonFilters.jsx");
  const streamer=read("streamer-comparison/StreamerComparisonPage.jsx");
  for(const page of [live,streamer]) {
    assert.match(page, /<AnalysisFilterBar/);
    assert.match(page, /dateFilter=\{/);
    assert.match(page, /onSourceChange=\{/);
    assert.match(page, /onProductChange=\{/);
  }
  assert.match(shared, /\{dateFilter\}/);
  assert.match(shared, /\{children\}/);
  assert.match(shared, /aria-pressed=\{source===id\}/);
  assert.doesNotMatch(shared, /useState|useEffect|fetch\(|api\.|useSearchParams/);
  assert.match(live, /IdentityPicker label="账号"/);
  assert.match(streamer, /select aria-label="账号" value=\{selectedAccount\}/);
  assert.doesNotMatch(streamer, /IdentityPicker|每日时段/);
  assert.match(streamer, /if\(!Object.hasOwn\(fields,"accountId"\)\) next.delete\("accountId"\)/);
  const css=read("components/analysis/analysisFilterBar.css");
  assert.match(css, /flex-wrap:wrap/);
  assert.match(css, /min-height:44px/);
  assert.match(css, /position:fixed/);
  assert.doesNotMatch(read("comparison/globalFilters.css"), /\.global-date-presets/);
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
