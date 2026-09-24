const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../frontend/dashboard/src/streamers/lib/detail-link.js'),'utf8');
test('stable identity links, whitelisted management return scope and source business date',async()=>{
  const {streamerDetailHref,streamerReturnTarget,stableStreamerId,streamerSheetHref}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  for(const value of ['姓名','7x','1e2',0,-1,Infinity,9007199254740992])assert.equal(stableStreamerId(value),null);
  for(const value of ['https://evil.example','//evil.example','/streamers/7','/streamers-evil','/streamers#x'])assert.equal(streamerReturnTarget(value),'/streamers');
  const target='/streamers?scope=all&productId=901&selected=7&scrollY=110&startDate=2026-09-01&endDate=2026-09-24&pendingOnly=true&query='+encodeURIComponent('改名主播');
  const href=streamerDetailHref(7,target+'&returnTo=https://evil.example&room=旧房间');
  assert.equal(new URL(href,'https://workbench.example').pathname,'/streamers/7');
  assert.equal(new URL(href,'https://workbench.example').searchParams.get('returnTo'),streamerReturnTarget(target));
  const context=new URL(href,'https://workbench.example').searchParams;
  assert.equal(context.get('startDate'),'2026-09-01');assert.equal(context.get('endDate'),'2026-09-24');
  assert.equal(context.get('pendingOnly'),'true');
  assert.equal(new URL(streamerReturnTarget(target+'&edit=1'),'https://workbench.example').searchParams.has('edit'),false);
  const sheet=new URL(streamerSheetHref({liveSheetId:12,businessDate:'2026-09-21',actualRoomName:'水泵店'}),'https://workbench.example');
  assert.equal(sheet.searchParams.get('date'),'2026-09-21');assert.equal(sheet.searchParams.get('liveSheetId'),'12');
});
