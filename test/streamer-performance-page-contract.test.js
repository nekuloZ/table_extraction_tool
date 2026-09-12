const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,'../frontend/dashboard/src',name),'utf8');
test('performance page uses one scoped request and inline single-host evidence', () => {
  const page=read('streamer-comparison/StreamerComparisonPage.jsx');
  const hook=read('streamer-comparison/useStreamerPerformance.js');
  assert.match(page,/useStreamerPerformance/);
  assert.doesNotMatch(page,/fetchStreamerAvailability|fetchStreamerComparisonOverview/);
  assert.match(page,/expandedRowKeys/);
  assert.match(page,/performanceColumns/);
  assert.match(hook,/AbortController/);
  assert.match(hook,/reducePerformanceRequest/);
  const detail=read('streamer-comparison/PerformanceDetail.jsx');
  assert.match(detail,/evidenceSheetDestination/);
  assert.match(detail,/target="_blank"/);
  assert.match(detail,/<details/);
});
test('table extensions are opt-in and restored preferences preserve mandatory columns', () => {
  const table=read('comparison/components/DataTable.jsx');
  assert.match(table,/expandedViewportFit = false/);
  assert.match(table,/visibilityLocked/);
  assert.match(table,/getExpandLabel/);
  assert.match(table,/moveColumnBy/);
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
