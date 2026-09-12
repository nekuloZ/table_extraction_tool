const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,'../frontend/dashboard/src',name),'utf8');
test('performance page uses one scoped request and right-side single-host evidence', () => {
  const page=read('streamer-comparison/StreamerComparisonPage.jsx');
  const hook=read('streamer-comparison/useStreamerPerformance.js');
  assert.match(page,/useStreamerPerformance/);
  assert.doesNotMatch(page,/fetchStreamerAvailability|fetchStreamerComparisonOverview/);
  assert.doesNotMatch(page,/expandedRowKeys|renderExpandedContent|getSubRows/);
  assert.match(page,/CompetitorTaskDrawer/);
  assert.match(page,/panelId="streamer-performance-drawer"/);
  assert.match(page,/aria-haspopup="dialog"/);
  assert.match(page,/<h1>主播表现<\/h1>/);
  assert.match(page,/PerformanceComparisonValue/);
  assert.doesNotMatch(page,/仅展示本期值/);
  assert.match(read('components/Sidebar.jsx'),/label: "主播表现"/);
  assert.match(page,/performanceColumns/);
  assert.match(hook,/AbortController/);
  assert.match(hook,/reducePerformanceRequest/);
  const detail=read('streamer-comparison/PerformanceDetail.jsx');
  assert.match(detail,/evidenceSheetDestination/);
  assert.match(detail,/target="_blank"/);
  assert.match(detail,/<details/);
});

test('team comparisons reuse server values, drawer keeps complete metrics and evidence hierarchy', () => {
  const detail=read('streamer-comparison/PerformanceDetail.jsx');
  assert.match(detail,/performanceComparisonView\(row,metricKey\)/);
  assert.match(detail,/view\.relativeStatus \|\| "环比 "\+view\.relative/);
  for(const section of ['统计口径','流量转化','经营明细','核对证据']) assert.ok(detail.includes(section));
  assert.doesNotMatch(detail,/onCollapse|收起 \{row\.name\}/);
  const css=read('streamer-comparison/performance.css');
  assert.match(css,/#streamer-performance-drawer/);
  assert.match(css,/prefers-reduced-motion/);
});
test('table extensions are opt-in and restored preferences preserve mandatory columns', () => {
  const table=read('comparison/components/DataTable.jsx');
  assert.match(table,/expandedViewportFit = false/);
  assert.match(table,/visibilityLocked/);
  assert.match(table,/getExpandLabel/);
  assert.match(table,/moveColumnBy/);
});

test('drawer scope uses a compact identity and paired date layout', () => {
  const detail=read('streamer-comparison/PerformanceDetail.jsx');
  assert.match(detail,/className="performance-scope-bar"/);
  assert.match(detail,/<dl className="performance-scope-periods">/);
  assert.equal((detail.match(/<time dateTime=/g)||[]).length,4);
  assert.doesNotMatch(detail,/01 \/ 统计口径/);
  const css=read('streamer-comparison/performance.css');
  assert.match(css,/performance-scope-identity \{ flex-basis:100%; \}/);
});

test('streamer copy keeps scope warnings but removes repeated operating instructions', () => {
  const page=read('streamer-comparison/StreamerComparisonPage.jsx');
  const detail=read('streamer-comparison/PerformanceDetail.jsx');
  assert.doesNotMatch(page,/点击主播，在右侧|关闭后继续| · 查看详情/);
  assert.doesNotMatch(detail,/在表内向下滚动|各阶段为当前范围汇总，并非/);
  assert.match(detail,/<summary>口径说明<\/summary>/);
  assert.match(detail,/row\.compositionChanged &&/);
  assert.match(page,/与上方待查询范围不同/);
});
test('explicit demo performance fixture satisfies both source response contracts', async () => {
  const {pathToFileURL}=require('node:url');
  const fixture=await import(pathToFileURL(path.join(__dirname,'../frontend/dashboard/src/demo/fixtures/streamerPerformance.js')).href);
  const state=await import(pathToFileURL(path.join(__dirname,'../frontend/dashboard/src/streamer-comparison/performanceState.js')).href);
  for(const source of ['live','qianchuan']) {
    const scope={source,productId:901,startDate:'2026-09-01',endDate:'2026-09-07'};
    const data=fixture.buildDemoStreamerPerformance(scope);
    const pending=state.reducePerformanceRequest(state.initialPerformanceState(),{type:'start',id:1,scope});
    const complete=state.reducePerformanceRequest(pending,{type:'success',id:1,data,receivedAt:1});
    assert.equal(complete.status,'success');
    assert.match(data.scope.productName,/虚构样本/);
    assert.equal(data.streamers.length,1);
    assert.ok(data.evidenceById[source+':1']);
    assert.equal(fixture.buildDemoStreamerPerformance({...scope,productId:902}).streamers.length,0);
  }
});
