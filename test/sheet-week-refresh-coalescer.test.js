const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const moduleUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "hooks",
    "sheetWeekRefreshCoalescer.js"
  )
).href;

function deferred() {
  let resolve;
  const promise = new Promise((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

test("周视图实时刷新保留进行中的一次请求和至多一次尾随请求", async () => {
  const { createWeekRefreshCoalescer } = await import(moduleUrl);
  const calls = [];
  const coalescer = createWeekRefreshCoalescer(() => {
    const next = deferred();
    calls.push(next);
    return next.promise;
  });

  const first = coalescer.request();
  coalescer.request();
  coalescer.request();
  assert.equal(calls.length, 1);

  calls[0].resolve({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 2);

  coalescer.request();
  coalescer.request();
  calls[1].resolve({ ok: true });
  await first;
  assert.equal(calls.length, 2);
});
