const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");
const root = path.join(__dirname, "../frontend/dashboard/src");

test("shared analysis key normalizes IDs and isolates source/product/account/dates/baseline/mode", async () => {
  const { accountProductScopeKey: key } = await import(pathToFileURL(path.join(root,"lib/accountProductScope.js")).href);
  const base = { productId: 1, accountId: 4, source:"live", startDate:"2026-09-01", endDate:"2026-09-07" };
  assert.equal(key(base), key({...base,productId:"1",accountId:"4",roomId:9}));
  for (const patch of [{productId:2},{accountId:5},{source:"qianchuan"},{mode:"self"},{startDate:"2026-09-02"},{endDate:"2026-09-08"},{baselineStartDate:"2026-08-01"},{baselineEndDate:"2026-08-07"}])
    assert.notEqual(key(base),key({...base,...patch}));
});

function harness(options = {}) {
  const listeners = {}, timers = new Map(), cleanups = [], pending = [];
  let timerId=0, stream;
  const document = {hidden:false,activeElement:null,addEventListener:(n,fn)=>listeners[n]=fn,removeEventListener:n=>delete listeners[n]};
  class EventSource {
    constructor(){ stream=this;this.handlers={}; }
    addEventListener(n,fn){this.handlers[n]=fn;}
    removeEventListener(n){delete this.handlers[n];}
    close(){this.closed=true;}
  }
  const window = {setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),
    addEventListener:(n,fn)=>listeners[n]=fn,removeEventListener:n=>delete listeners[n]};
  const code = fs.readFileSync(path.join(root,"hooks/useRealtimeRefresh.js"),"utf8")
    .replace(/^import[^\n]*\n/gm,"").replace("export function","function").replace("import.meta.env.VITE_DEMO_MODE","false");
  const sandbox = {EventSource,document,window,Set,JSON,Error,
    useRef:value=>({current:value}),useState:()=>[false,value=>pending.push(value)],useCallback:fn=>fn,
    useEffect:fn=>{const cleanup=fn();if(cleanup)cleanups.push(cleanup);},eventStreamUrl:()=>"/api/events"};
  const transport = fs.readFileSync(path.join(root,"hooks/realtimeEventStream.js"),"utf8").replace("export function","function");
  vm.createContext(sandbox);vm.runInContext(transport+"\n"+code+"\nthis.useHook=useRealtimeRefresh;",sandbox);
  const hook=sandbox.useHook({topics:["comparison"],refresh:()=>true,...options});
  return {document,stream,listeners,pending,hook,
    flush:async()=>{const batch=[...timers.values()];timers.clear();await Promise.all(batch.map(fn=>fn()));},
    cleanup:()=>cleanups.forEach(fn=>fn()),
    changed:()=>stream.handlers.changed({data:JSON.stringify({topics:["comparison"]})})};
}
test("default realtime behavior still defers editing; optional ready/reconnect restores missed events",async()=>{
  let count=0;const old=harness({refresh:()=>{count++;}});
  old.stream.handlers.ready();await old.flush();assert.equal(count,0);
  old.document.activeElement={matches:()=>true};old.changed();await old.flush();assert.equal(count,0);
  old.hook.applyPending();await old.flush();assert.equal(count,1);old.cleanup();
  const next=harness({recoverOnReconnect:true,refreshWhileEditing:true,refresh:()=>{count++;}});
  next.document.activeElement={matches:()=>true};next.stream.handlers.ready();await next.flush();assert.equal(count,2);
  next.changed();await next.flush();assert.equal(count,3);
  next.stream.handlers.error();assert.equal(next.pending.at(-1),true);
  next.stream.handlers.ready();await next.flush();assert.equal(count,4);
  next.listeners.focus();await next.flush();assert.equal(count,5);next.cleanup();
});
test("failed refresh stays pending, stale completion cannot clear a newer disconnect",async()=>{
  let done;const h=harness({recoverOnReconnect:true,refresh:()=>new Promise(resolve=>{done=resolve;})});
  h.changed();const running=h.flush();h.stream.handlers.error();done(true);await running;
  assert.equal(h.pending.at(-1),true);h.cleanup();
  const failed=harness({recoverOnReconnect:true,refresh:()=>false});failed.changed();await failed.flush();
  assert.equal(failed.pending.at(-1),true);failed.cleanup();
});
test("visibility recovery works even without received event and cleanup cancels queued reads",async()=>{
  let reads=0;const h=harness({recoverOnReconnect:true,refresh:()=>{reads++;}});
  h.document.hidden=true;h.stream.handlers.ready();await h.flush();assert.equal(reads,0);
  h.document.hidden=false;h.listeners.visibilitychange();await h.flush();assert.equal(reads,1);
  h.changed();h.cleanup();await h.flush();assert.equal(reads,1);assert.equal(h.stream.closed,true);
});

test("automatic refresh rechecks editing after debounce and on focus recovery", async () => {
  let reads = 0;
  const h = harness({ recoverOnReconnect: true, refresh: () => { reads++; return true; } });
  h.changed();
  h.document.activeElement = { matches: () => true };
  await h.flush();
  assert.equal(reads, 0, "editing begun after the event must still defer refresh");
  assert.equal(h.pending.at(-1), true);
  h.listeners.focus(); await h.flush();
  assert.equal(reads, 0, "window focus must not bypass editing protection");
  h.document.activeElement = null;
  h.listeners.focusout(); await h.flush();
  assert.equal(reads, 1, "finish editing drains the pending read");
  assert.equal(h.pending.at(-1), false);
  h.cleanup();
});

test("unfocused domain drafts block recovery until closed; manual refresh remains explicit", async () => {
  let blocked = true, reads = 0;
  const h = harness({ recoverOnReconnect: true, isRefreshBlocked: () => blocked,
    refresh: () => { reads++; return true; } });
  h.stream.handlers.ready(); await h.flush();
  assert.equal(reads, 0);
  h.listeners.focus(); await h.flush();
  assert.equal(reads, 0);
  h.hook.applyPending(); await h.flush();
  assert.equal(reads, 1);
  h.changed(); await h.flush();
  blocked = false; h.listeners.focusout(); await h.flush();
  assert.equal(reads, 2);
  h.cleanup();
});
