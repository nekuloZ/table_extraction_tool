const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const load = () => import(pathToFileURL(path.resolve(__dirname, "../frontend/dashboard/src/streamers/lib/create-streamer.js")).href);
const input = { name: " 新主播 ", stage: "trialing", startDate: "2026-09-23", productIds: [2,1], notes: "备注", roomIds: [999] };
const receipt = (id) => ({ data: { operation: { operationId: id, resultRevision: 1, replayed: true }, streamer: { id: 7, name: "旧回执", revision: 1 } } });

test("创建适配保留原路径、字段顺序、员工选项与当前列表返回结构", async () => {
  const { createStreamerWriter } = await load();
  const current = [{ id: 7, name: "当前档案", revision: 8 }];
  const calls = [];
  const writer = createStreamerWriter({
    post: async (...args) => { calls.push(args); return receipt(args[1].requestId); },
    get: async path => { assert.equal(path, "/api/schedules/streamers"); return { data: current }; },
  }, { newId: () => "fixed-id", expectedEmployeeId: "8" });
  assert.deepEqual(await writer.submit(input), { streamer: current[0], streamers: current });
  assert.deepEqual(calls, [["/api/schedules/streamers", {
    name: "新主播", stage: "trialing", startDate: "2026-09-23", productIds: [1, 2], notes: "备注", requestId: "fixed-id",
  }, { expectedEmployeeId: "8" }]]);
});

test("未知提交之后的明确拒绝不清除原请求，换内容仍拒绝", async () => {
  const { createStreamerWriter } = await load();
  for (const status of [400, 401, 403, 404, 409, 422]) {
    const posts = [], states = []; let ids = 0;
    const writer = createStreamerWriter({
      post: async (p, body) => {
        posts.push(body);
        if (posts.length === 1) throw Error("response lost");
        if (posts.length === 2) throw Object.assign(Error("later rejection"), { status });
        return receipt(body.requestId);
      }, get: async () => ({ data: [{ id: 7, revision: 4 }] }),
    }, { newId: () => "same-request-" + ++ids, onPending: value => states.push(value) });
    await assert.rejects(writer.submit(input), /response lost/);
    await assert.rejects(writer.submit(input), /later rejection/);
    assert.notEqual(states.at(-1), null, "later HTTP " + status + " cannot settle earlier outcome");
    await assert.rejects(writer.submit({ ...input, name: "不能另建" }), /原请求/);
    await writer.submit(input);
    assert.equal(ids, 1); assert.equal(posts.length, 3);
    posts.forEach(body => assert.deepEqual(body, posts[0]));
    assert.equal(states.at(-1), null);
  }
});

test("畸形成功回执后登录失败仍保留请求，所有写入带原员工选项", async () => {
  const { createStreamerWriter } = await load();
  const posts = []; let ids = 0;
  const writer = createStreamerWriter({
    post: async (p, body, options) => {
      posts.push({ body, options });
      if (posts.length === 1) return { data: { id: 7 } };
      if (posts.length === 2) throw Object.assign(Error("owner changed"), { status: 403, code: "EMPLOYEE_REQUEST_OWNER_MISMATCH" });
      return receipt(body.requestId);
    }, get: async () => ({ data: [{ id: 7, revision: 5 }] }),
  }, { newId: () => "request-" + ++ids, expectedEmployeeId: "8" });
  await assert.rejects(writer.submit(input), /回执/);
  await assert.rejects(writer.submit(input), /owner changed/);
  await assert.rejects(writer.submit({ ...input, notes: "changed" }), /原请求/);
  await writer.submit(input);
  assert.equal(ids, 1);
  posts.forEach(post => {
    assert.deepEqual(post.options, { expectedEmployeeId: "8" });
    assert.equal(Object.hasOwn(post.body, "expectedEmployeeId"), false);
    assert.deepEqual(post.body, posts[0].body);
  });
});
test("创建未知结果重试沿用原请求，读取当前档案而非采用旧回执", async () => {
  const { createStreamerWriter } = await load();
  const posts=[]; let fail=true; const states=[];
  const writer=createStreamerWriter({post:async(p,b)=>{posts.push(b);if(fail){fail=false;throw Error("offline");}return receipt(b.requestId);},
    get:async()=>({data:[{id:7,name:"最新档案",revision:3}]})},{newId:()=>"request-1",onPending:v=>states.push(v)});
  await assert.rejects(writer.submit(input),/offline/);
  await assert.rejects(writer.submit({...input,name:"另一个"}),/原请求/);
  const result=await writer.submit(input);
  assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);
  assert.deepEqual(Object.keys(posts[0]).sort(),["name","notes","productIds","requestId","stage","startDate"].sort());
  assert.equal(result.streamer.name,"最新档案");assert.equal(states.at(-1),null);
});
test("创建已确认但当前列表读取失败，仅重读，不能再次创建",async()=>{
  const { createStreamerWriter }=await load();let posts=0,reads=0;
  const writer=createStreamerWriter({post:async(p,b)=>{posts++;return receipt(b.requestId);},
    get:async()=>{if(++reads===1)throw Error("read failed");return {data:[{id:7,revision:4,name:"最新"}]};}},{newId:()=>"request-2"});
  await assert.rejects(writer.submit(input),/read failed/);
  assert.equal((await writer.submit(input)).streamer.revision,4);assert.equal(posts,1);
});
test("明确拒绝后允许修改，缺字段和畸形回执不得报成功",async()=>{
  const { createStreamerWriter }=await load();let reject=true,seq=0;
  const writer=createStreamerWriter({post:async()=>{if(reject)throw Object.assign(Error("invalid"),{status:400});return {data:{id:7}};},
    get:async()=>{throw Error("must not read");}},{newId:()=>String(++seq)});
  await assert.rejects(writer.submit({...input,stage:""}),/阶段/);
  assert.equal(seq,0);
  await assert.rejects(writer.submit(input),/invalid/);
  reject=false;
  await assert.rejects(writer.submit({...input,name:"新名字"}),/回执/);
  assert.equal(seq,2);
  await assert.rejects(writer.submit(input),/原请求/);
});
test("空品或无效日期拒绝，旧 roomIds 不作为归属品",async()=>{
  const { createStreamerWriter }=await load();
  const writer=createStreamerWriter({post:async()=>{throw Error("unexpected post");}});
  for(const patch of [{productIds:[]},{startDate:"2026-02-30"},{productIds:[0]}])
    await assert.rejects(writer.submit({...input,...patch}),/品|日期/);
});

test("同内容并发提交只发送一次，进行中换内容拒绝",async()=>{
  const { createStreamerWriter }=await load();let release,posts=0;
  const writer=createStreamerWriter({post:async(p,b)=>{posts++;await new Promise(resolve=>{release=resolve});return receipt(b.requestId);},
    get:async()=>({data:[{id:7,revision:1,name:"新主播"}]})},{newId:()=>"request-3"});
  const first=writer.submit(input),second=writer.submit({...input,productIds:[1,2,1]});
  await assert.rejects(writer.submit({...input,name:"另一主播"}),/原请求/);
  release();const results=await Promise.all([first,second]);
  assert.equal(posts,1);assert.deepEqual(results[0],results[1]);
});
