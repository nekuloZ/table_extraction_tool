const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const model = import(pathToFileURL(path.resolve(__dirname,
  "../frontend/dashboard/src/schedule/lib/roomSettings.js")));

test("房间设置以打开时 ID/revision 保存，不再发送文本品名", async () => {
  const {roomSettingsDraft,roomSettingsPayload} = await model;
  const baseline=roomSettingsDraft({slotIndex:2,revision:7,name:"水泵",productId:901,accountIds:[3]});
  const payload=roomSettingsPayload({baseline,name:"新名称",productId:"902",accountIds:[3],
    products:[{id:901},{id:902}]});
  assert.deepEqual(payload,{name:"新名称",productId:902,accountIds:[3],expectedRevision:7});
  assert.equal(baseline.roomId,2);
  assert.equal(baseline.productId,"901");
  assert.equal(Object.hasOwn(payload,"productName"),false);
  assert.throws(()=>roomSettingsDraft({slotIndex:2,name:"旧响应"}),/版本缺失/);
});

test("品字典失败、未知原品和显式空品严格区分", async () => {
  const {roomProductOptions,roomSettingsPayload} = await model;
  for(const value of [null,{},[{id:1}], [{id:1,name:"甲"},{id:"1",name:"乙"}],
    [{id:"9007199254740993",name:"超范围"}], [{id:true,name:"布尔"}], [{id:"1e2",name:"指数"}]]) {
    assert.throws(()=>roomProductOptions(value),/响应无效/);
  }
  assert.deepEqual(roomProductOptions([]),[]);
  assert.deepEqual(roomProductOptions([{id:"901",name:"数据库品"}]),[{id:901,name:"数据库品"}]);
  assert.deepEqual(roomProductOptions([{id:1,name:"甲"},{id:2,name:"乙",isActive:false}]),[{id:1,name:"甲"}]);
  const input={baseline:{expectedRevision:3},name:"房间",productId:"999",accountIds:[],products:[]};
  assert.throws(()=>roomSettingsPayload(input),/不会自动清空/);
  assert.equal(roomSettingsPayload({...input,productId:""}).productId,null);
  assert.throws(()=>roomSettingsPayload({...input,name:" "}),/直播间名称/);
});
