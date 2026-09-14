const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createTerminalSessionRegistry } = require('../desktop/collector/terminal-session-registry');
const { createCollectorRuntime } = require('../desktop/collector/collector-runtime');

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'collector-stale-attempt-'));
  let current = new Date('2026-09-09T02:00:00Z');
  const now = () => current;
  const registry = createTerminalSessionRegistry({ registryPath:path.join(root,'terminal-session-registry.v1.json'),now });
  await registry.load();
  await registry.upsertSession({containerId:'container-1',label:'水泵店',installationId:'install-1',deviceCredential:'synthetic',remoteSessionId:6,state:'ready'});
  return {root,registry,now,advance(ms){current=new Date(current.getTime()+ms);}};
}

for(const state of ['issued','dispatched','accepted']) {
  test(`签发前自动回收已过期 ${state}，未到期锁与其他容器不受影响`,async()=>{
    const f=await fixture();
    try {
      const old=await f.registry.issueAttempt({containerId:'container-1',kind:'collect',runId:240520,issuedAt:f.now().toISOString(),expiresAt:new Date(f.now().getTime()+60000).toISOString()});
      if(state!=='issued') await f.registry.transitionAttempt({attemptId:old.id,revision:old.revision,state});
      await assert.rejects(f.registry.issueAttempt({containerId:'container-1',kind:'collect',runId:247074}),{code:'terminal_session_registry_attempt_active'});
      await f.registry.upsertSession({containerId:'other',label:'吹风机',installationId:'install-other',deviceCredential:'synthetic-other',state:'ready'});
      const other=await f.registry.issueAttempt({containerId:'other',kind:'collect',expiresAt:new Date(f.now().getTime()+60000).toISOString()});
      f.advance(60000);
      const next=await f.registry.issueAttempt({containerId:'container-1',kind:'collect',runId:247074,expiresAt:new Date(f.now().getTime()+60000).toISOString()});
      assert.equal(next.revision,old.revision+1);
      assert.equal(f.registry.listAttempts().find(a=>a.id===old.id).state,'expired');
      assert.equal(f.registry.listAttempts().find(a=>a.id===other.id).state,'issued','不替其他容器签发或回收');
      assert.equal((await f.registry.transitionAttempt({attemptId:old.id,revision:old.revision,state:'accepted'})).accepted,false);
    } finally {await fs.rm(f.root,{recursive:true,force:true});}
  });
}

async function waitUntil(check) {
  const deadline=Date.now()+5000;
  while(!check()){if(Date.now()>deadline)throw new Error('runtime did not settle');await new Promise(r=>setTimeout(r,5));}
}
for(const kind of ['collect','identity_lookup']) for(const offline of [false,true]) {
  test(`${kind} 本地签发失败使用持久化回执，offline=${offline}，不能释放旧锁`,async()=>{
    const f=await fixture();
    let claimed=false,blockedAttempt,failedRequests=0,opened=0,allowReport=!offline;
    const reports=[];
    const response=(data,status=200)=>({ok:status<400,status,json:async()=>({data})});
    const runtime=createCollectorRuntime({agentRoot:f.root,terminalSessionRegistry:f.registry,bridgePort:0,now:f.now,
      setIntervalFn:()=>null,clearIntervalFn:()=>{},
      browserLauncher:{openContainer:async()=>{opened++;}},
      fetchImpl:async(url,options={})=>{
        const isIdentity=url.includes('/identity-lookups/claim');
        const isRun=url.includes('/runs/claim');
        if(isIdentity||isRun){
          if(claimed || (kind==='collect'?isIdentity:isRun))return response(null);
          claimed=true;
          // 模拟常驻进程收到新任务时，本地仍存在未到期执行锁。
          blockedAttempt=await f.registry.issueAttempt({containerId:'container-1',kind:'collect',runId:240520,expiresAt:new Date(f.now().getTime()+60000).toISOString()});
          return response({id:247074,collectionSessionId:6,claimToken:'synthetic-claim',pageRoute:'buyin',targetSnapshot:{targetKind:'creator'}});
        }
        if(url.endsWith('/247074/fail')){
          failedRequests++;
          const file=path.join(f.root,kind==='collect'?'collector-runtime-pending-reports.v2.json':'collector-runtime-pending-identity-lookups.v1.json');
          assert.match(await fs.readFile(file,'utf8'),/LOCAL_ATTEMPT_START_FAILED/,'先落盘再发送');
          reports.push(JSON.parse(options.body));
          return response({},allowReport?200:503);
        }
        return response({});
      },
    });
    try {
      await runtime.start();
      await waitUntil(()=>failedRequests>0 && runtime.getStatus().activeTasks.length===0 && runtime.getStatus().lastPollAt);
      assert.equal(opened,0);
      assert.equal(reports[0].errorCode,'LOCAL_ATTEMPT_START_FAILED');
      assert.match(reports[0].errorMessage,/已有进行中的执行租约/);
      assert.equal(reports[0].claimToken,'synthetic-claim');
      assert.equal(f.registry.listAttempts().find(a=>a.id===blockedAttempt.id).state,'issued');
      const pending=()=>kind==='collect'?runtime.getStatus().pendingCollectionReports:runtime.getStatus().pendingIdentityLookupReports;
      assert.equal(pending().length,offline?1:0);
      if(offline){allowReport=true;await runtime.poll();assert.equal(pending().length,0);assert.equal(failedRequests,2);}
    } finally {await runtime.stop();await fs.rm(f.root,{recursive:true,force:true});}
  });
}

test('终端已启动后残留过期锁，不重启即可分派新采集任务',async()=>{
  const f=await fixture();let claimed=false,old,opened=0;
  const response=data=>({ok:true,status:200,json:async()=>({data})});
  const runtime=createCollectorRuntime({agentRoot:f.root,terminalSessionRegistry:f.registry,bridgePort:0,now:f.now,setIntervalFn:()=>null,clearIntervalFn:()=>{},
    browserLauncher:{openContainer:async()=>{opened++;}},
    fetchImpl:async url=>{
      if(url.includes('/identity-lookups/claim'))return response(null);
      if(url.includes('/runs/claim')){
        if(claimed)return response(null);claimed=true;
        old=await f.registry.issueAttempt({containerId:'container-1',kind:'collect',runId:240520,issuedAt:new Date(f.now().getTime()-60000).toISOString(),expiresAt:new Date(f.now().getTime()-1000).toISOString()});
        return response({id:247074,collectionSessionId:6,claimToken:'synthetic',pageRoute:'buyin',targetSnapshot:{targetKind:'creator'}});
      }
      return response({});
    },
  });
  try{await runtime.start();await waitUntil(()=>opened===1 && runtime.getStatus().lastPollAt);
    assert.equal(f.registry.listAttempts().find(a=>a.id===old.id).state,'expired');
    assert.equal(runtime.getStatus().activeTasks[0].id,247074);
    assert.equal(runtime.getStatus().activeTasks[0].state,'ready');
  }finally{await runtime.stop();await fs.rm(f.root,{recursive:true,force:true});}
});
