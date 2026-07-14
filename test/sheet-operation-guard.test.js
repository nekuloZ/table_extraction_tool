const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const guardFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "lib",
  "sheetOperationGuard.js"
);

function deferred() {
  let resolve;
  const promise = new Promise((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

test("旧数据单异步操作完成后不能提交到新数据单的本地状态", async () => {
  const {
    activateSheetOperationContext,
    beginSheetOperation,
  } = await import(pathToFileURL(guardFile).href);
  const activeSheetIdRef = { current: 1 };
  const operationSequenceRef = { current: 0 };
  const pending = deferred();
  const isCurrentOperation = beginSheetOperation(
    activeSheetIdRef,
    operationSequenceRef,
    1
  );
  const completion = pending.promise.then(() => isCurrentOperation());

  activateSheetOperationContext(
    activeSheetIdRef,
    operationSequenceRef,
    2
  );
  pending.resolve();

  assert.equal(await completion, false);
});

test("同一数据单只允许最后发起的异步操作更新本地状态", async () => {
  const { beginSheetOperation } = await import(pathToFileURL(guardFile).href);
  const activeSheetIdRef = { current: 1 };
  const operationSequenceRef = { current: 0 };
  const first = beginSheetOperation(activeSheetIdRef, operationSequenceRef, 1);
  const second = beginSheetOperation(activeSheetIdRef, operationSequenceRef, 1);

  assert.equal(first(), false);
  assert.equal(second(), true);
});

test("草稿修改只失效草稿版本并保留上传操作反馈资格", async () => {
  const {
    beginDraftRevision,
    beginSheetOperation,
    invalidateDraftRevision,
  } = await import(pathToFileURL(guardFile).href);
  const activeSheetIdRef = { current: 1 };
  const operationSequenceRef = { current: 0 };
  const draftRevisionRef = { current: 0 };
  const pending = deferred();
  const isCurrentOperation = beginSheetOperation(
    activeSheetIdRef,
    operationSequenceRef,
    1
  );
  const isCurrentDraftRevision = beginDraftRevision(draftRevisionRef);
  const completion = pending.promise.then(() => ({
    operation: isCurrentOperation(),
    draft: isCurrentDraftRevision(),
  }));

  invalidateDraftRevision(draftRevisionRef);
  pending.resolve();

  assert.deepEqual(await completion, {
    operation: true,
    draft: false,
  });
});
