const test = require('node:test');
const assert = require('node:assert/strict');
const {createScheduleService} = require('../src/services/schedule-service');

const current = () => ({id:7, name:'主播原名', notes:'保留备注', revision:3,
  cooperation_status:'part_time', started_on:'2026-09-01', trial_started_on:'2026-08-28',
  is_active:true, room_ids:[1], room_names:['旧房间'], products:[{id:901,name:'水泵'}]});
function setup(row = current()) {
  const calls = [];
  const service = createScheduleService({repository:{
    async getStreamer(){return row;},
    async listRooms(){throw new Error('basic edit must not infer room assignments');},
    async findStreamerByName(){return null;},
    async updateStreamer(id,input,revision){
      calls.push({id,input,revision});
      return {...row,name:input.name,notes:input.notes ?? row.notes,revision:revision+1};
    }
  }});
  return {service,calls};
}
test('basic edit accepts name/notes/products without room lookup or lifecycle defaults',async()=>{
  const f=setup();const result=await f.service.updateStreamer(7,{expectedRevision:3,name:'主播新名',notes:'新备注',productIds:[901]});
  assert.equal(result.cooperationStatus,'part_time');assert.equal(result.startedOn,'2026-09-01');
  assert.equal(result.trialStartedOn,'2026-08-28');assert.equal(result.isActive,true);
  assert.equal(f.calls.length,1);
});
for (const [field,value] of [['cooperationStatus','full_time'],['startedOn','2026-09-02'],
  ['trialStartedOn',null],['isActive',false],['cooperationStatus','trial_abandoned']]) {
  test(`basic edit rejects lifecycle change in ${field}=${value}`,async()=>{
    const f=setup();await assert.rejects(f.service.updateStreamer(7,{expectedRevision:3,name:'主播原名',[field]:value}),
      {status:400,code:'STREAMER_LIFECYCLE_ACTION_REQUIRED'});
    assert.equal(f.calls.length,0);
  });
}
test('same-valued legacy fields are compatible; old room assignments are not resolved',async()=>{
  const f=setup();await f.service.updateStreamer(7,{expectedRevision:3,name:'主播原名',
    cooperationStatus:'trial_converted_part_time',startedOn:'2026-09-01',trialStartedOn:'2026-08-28',
    isActive:true,roomIds:[2],roomNames:['不存在的旧房间']});
  assert.equal(f.calls.length,1);
});
test('archived profile permits a basic edit without restoring it',async()=>{
  const f=setup({...current(),is_active:false});
  const result=await f.service.updateStreamer(7,{expectedRevision:3,name:'归档新名'});
  assert.equal(result.isActive,false);assert.equal(result.notes,'保留备注');
});
test('stale version stays a conflict before comparing old lifecycle fields',async()=>{
  const f=setup();await assert.rejects(f.service.updateStreamer(7,{expectedRevision:2,name:'旧姓名',isActive:false}),
    {status:409,code:'REVISION_CONFLICT'});assert.equal(f.calls.length,0);
});
test('malformed and unknown inputs do not reach the write repository',async()=>{
  for(const extra of [{productIds:[]},{productIds:[901,901]},{productIds:['bad']},{name:7},
    {notes:{}},{cooperation_status:'full_time'},{actor:{id:'1'}}]) {
    const f=setup();await assert.rejects(f.service.updateStreamer(7,{expectedRevision:3,name:'主播原名',...extra}),
      {status:400,code:'STREAMER_INPUT_INVALID'});assert.equal(f.calls.length,0);
  }
});
