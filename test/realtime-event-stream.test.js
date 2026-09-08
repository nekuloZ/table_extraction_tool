const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function harness() {
  const streams = [];
  const listeners = {};
  const window = {addEventListener:(type,fn)=>(listeners[type] ??= new Set()).add(fn),removeEventListener:(type,fn)=>listeners[type]?.delete(fn)};
  class EventSource {
    constructor(url) { this.url = url; this.listeners = {}; streams.push(this); }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    removeEventListener(type) { delete this.listeners[type]; }
    close() { this.closed = true; }
    emit(type, event = {}) { this.listeners[type]?.(event); }
  }
  const code = fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/hooks/realtimeEventStream.js"),"utf8").replace("export function", "function");
  const context = vm.createContext({EventSource,window});
  vm.runInContext(code + "\nthis.subscribe = subscribeRealtimeEvents;", context);
  return {streams, subscribe: context.subscribe, emit:type=>listeners[type]?.forEach(fn=>fn())};
}

test("three module subscriptions share one transport; partial cleanup retains other listeners", () => {
  const {streams, subscribe} = harness();
  const hits = [0, 0, 0];
  const stops = hits.map((_,i)=>subscribe("/api/events",{changed:()=>hits[i]++}));
  assert.equal(streams.length, 1);
  streams[0].emit("changed");
  assert.deepEqual(hits, [1,1,1]);
  stops[1](); streams[0].emit("changed");
  assert.deepEqual(hits, [2,1,2]);
  assert.equal(streams[0].closed, undefined);
  stops[0](); stops[2](); stops[2]();
  assert.equal(streams[0].closed, true);
  assert.deepEqual(streams[0].listeners, {});
});

test("document departure releases socket; bfcache return reconnects existing subscribers", () => {
  const {streams, subscribe, emit} = harness();
  let ready=0, errors=0, changes=0;
  const stop=subscribe("/api/events",{ready:()=>ready++,error:()=>errors++,changed:()=>changes++});
  streams[0].emit("ready");
  const late = streams[0].listeners.changed;
  emit("pagehide"); assert.equal(streams[0].closed,true); assert.equal(errors,1);
  late({}); assert.equal(changes,0);
  emit("pageshow"); emit("pageshow"); assert.equal(streams.length,2);
  streams[1].emit("ready"); assert.equal(ready,2);
  streams[1].emit("changed"); assert.equal(changes,1);
  stop(); emit("pageshow"); assert.equal(streams.length,2);
});

test("late subscribers recover ready state; disconnect clears ready until real reconnect", () => {
  const {streams, subscribe} = harness();
  let ready = 0, errors = 0;
  const stops = [subscribe("/api/events",{ready:()=>ready++, error:()=>errors++})];
  streams[0].emit("ready");
  stops.push(subscribe("/api/events",{ready:()=>ready++}));
  assert.equal(ready, 2);
  streams[0].emit("error");
  stops.push(subscribe("/api/events",{ready:()=>ready++}));
  assert.equal(ready, 2); assert.equal(errors, 1);
  streams[0].emit("ready");
  assert.equal(ready, 5); assert.equal(streams.length, 1);
  stops.forEach(stop=>stop());
});

test("StrictMode remount closes old transport and ignores late old events; URL scopes are separate", () => {
  const {streams, subscribe} = harness();
  let hits = 0;
  const stop = subscribe("/api/events",{changed:()=>hits++});
  const stale = streams[0].listeners.changed;
  stop();
  const stopNext = subscribe("/api/events",{changed:()=>hits++});
  stale({}); assert.equal(hits, 0);
  const stopOther = subscribe("/other/events",{changed:()=>hits+=10});
  streams[1].emit("changed"); assert.equal(hits, 1);
  assert.equal(streams.length, 3); assert.equal(streams[0].closed, true);
  stopNext(); stopOther();
  assert.ok(streams.every(stream=>stream.closed));
});
