const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const cases = require("./fixtures/streamer-product-eligibility.json");
const backend = require("../src/domain/streamer-product-eligibility");
const loadFrontend = () => import(pathToFileURL(path.resolve(__dirname,
  "../frontend/dashboard/src/schedule/productEligibility.js")));

for (const sample of cases) {
  test("双环境品资格：" + sample.name, async () => {
    const front = await loadFrontend();
    assert.deepEqual(front.evaluateStreamerProductEligibility(sample.input), sample.expected);
    assert.deepEqual(front.evaluateStreamerProductEligibility(sample.input),
      backend.evaluateStreamerProductEligibility(sample.input));
  });
}
test("排班候选只按稳定品匹配，旧历史过滤接口不受影响", async () => {
  const front=await loadFrontend();
  const streamers=[{id:1,isActive:true,productIds:[2],roomIds:[5]},
    {id:2,isActive:true,productIds:[1],roomIds:[1]},
    {id:3,isActive:false,productIds:[2]}];
  assert.deepEqual(front.filterScheduleStreamers(streamers,{slotIndex:1,productId:2}).map(x=>x.id),[1]);
  assert.deepEqual(front.filterScheduleStreamers(streamers,{slotIndex:1,productId:null}),[]);
});
test("原引用可读可保留，移动时段不能沿用已失效资格", async () => {
  const {scheduleSelectionState}=await loadFrontend();
  const initial={id:1,roomId:1,roomName:"直播间",streamerId:7,hostNameSnapshot:"历史姓名",
    hostNames:["历史姓名"],scheduleDate:"2099-09-23",startMinute:600,endMinute:660};
  const input={form:{...initial,notes:"改备注"},initial,
    rooms:[{slotIndex:1,name:"直播间",productId:2}],
    streamers:[{id:7,name:"新姓名",isActive:false,productIds:[2]}]};
  assert.equal(scheduleSelectionState(input).error,"");
  assert.equal(scheduleSelectionState(input).retainedLabel,"历史姓名");
  assert.deepEqual(scheduleSelectionState(input).candidates,[]);
  assert.match(scheduleSelectionState({...input,form:{...initial,startMinute:601}}).error,/归档/);
  assert.match(scheduleSelectionState({...input,form:{...initial,id:null}}).error,/归档/);
});
