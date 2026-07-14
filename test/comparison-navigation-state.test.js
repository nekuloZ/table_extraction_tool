const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const navigationStateFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "comparison",
  "navigationState.js"
);

test("comparison navigation state serializes only deterministic UI context", async () => {
  const { serializeComparisonNavigationState, restoreComparisonNavigationState } =
    await import(pathToFileURL(navigationStateFile).href);
  const input = {
    source: "live-data",
    room: "一号直播间",
    sort: { key: "revenue", direction: "desc" },
    expandedKeys: ["host/2", "host/1", "host/2"],
    scrollTop: 184.5,
    rows: [{ key: "business-data-must-not-be-serialized" }],
  };

  const serialized = serializeComparisonNavigationState(input);

  assert.equal(
    serialized,
    '{"source":"live-data","room":"一号直播间","sort":{"key":"revenue","direction":"desc"},"expandedKeys":["host/1","host/2"],"scrollTop":184.5}'
  );
  assert.deepEqual(restoreComparisonNavigationState(serialized), {
    source: "live-data",
    room: "一号直播间",
    sort: { key: "revenue", direction: "desc" },
    expandedKeys: ["host/1", "host/2"],
    scrollTop: 184.5,
  });
});

test("comparison navigation state restores malformed input to safe defaults", async () => {
  const { restoreComparisonNavigationState } = await import(
    pathToFileURL(navigationStateFile).href
  );

  assert.deepEqual(restoreComparisonNavigationState("not-json"), {
    source: "",
    room: "",
    sort: { key: "", direction: "asc" },
    expandedKeys: [],
    scrollTop: 0,
  });
  assert.deepEqual(
    restoreComparisonNavigationState({
      source: 42,
      room: null,
      sort: { key: "revenue", direction: "invalid" },
      expandedKeys: ["x", 2, "x", null],
      scrollTop: -10,
      rows: ["business data"],
    }),
    {
      source: "",
      room: "",
      sort: { key: "revenue", direction: "asc" },
      expandedKeys: ["2", "x"],
      scrollTop: 0,
    }
  );
});

test("comparison row helpers preserve explicit identity across sorting", async () => {
  const helpers = await import(pathToFileURL(navigationStateFile).href);
  const parent = { key: "parent" };
  const sibling = { id: 0 };
  const resolveKey = helpers.createComparisonRowKeyResolver();

  const before = [
    resolveKey(parent, { rowIndex: 0 }),
    resolveKey(sibling, { rowIndex: 1 }),
  ];
  const after = [
    resolveKey(sibling, { rowIndex: 0 }),
    resolveKey(parent, { rowIndex: 1 }),
  ];

  assert.deepEqual(before, ["parent", "0"]);
  assert.deepEqual(after, ["0", "parent"]);
  assert.notEqual(
    helpers.comparisonRowDomId(before[0]),
    helpers.comparisonRowGroupId(before[0])
  );
});

test("comparison DOM tokens are injective and row keys require stable identity", async () => {
  const helpers = await import(pathToFileURL(navigationStateFile).href);
  const tokens = ["a/b", "a_2Fb", "a%2Fb"].map(helpers.comparisonDomToken);
  assert.deepEqual(tokens, ["a%2Fb", "a_2Fb", "a%252Fb"]);
  assert.equal(new Set(tokens).size, 3);
  assert.equal(new Set(tokens.map(helpers.comparisonRowDomId)).size, 3);

  const resolveKey = helpers.createComparisonRowKeyResolver();
  assert.throws(
    () => resolveKey({ value: "clone" }),
    (error) => error instanceof TypeError && /getRowKey/.test(error.message)
  );

  const getRowKey = (row) => row.recordId;
  const original = { recordId: "stable" };
  const clone = { ...original };
  assert.equal(resolveKey(original, { getRowKey }), "stable");
  assert.equal(resolveKey(clone, { getRowKey }), "stable");
  assert.equal(resolveKey({ recordId: 0 }, { getRowKey }), "0");
  assert.throws(
    () => resolveKey({ recordId: "" }, { getRowKey }),
    (error) => error instanceof TypeError && /getRowKey/.test(error.message)
  );
});

test("visible comparison row keys must be globally unique", async () => {
  const { assertUniqueComparisonRowKeys } = await import(
    pathToFileURL(navigationStateFile).href
  );
  const uniqueEntries = [{ rowKey: "parent" }, { rowKey: "child" }];
  assert.strictEqual(assertUniqueComparisonRowKeys(uniqueEntries), uniqueEntries);

  for (const entries of [
    [{ rowKey: "parent", depth: 0 }, { rowKey: "parent", depth: 0 }],
    [{ rowKey: "parent", depth: 0 }, { rowKey: "parent", depth: 1 }],
  ]) {
    assert.throws(
      () => assertUniqueComparisonRowKeys(entries),
      (error) =>
        /duplicate key/.test(error.message) &&
        /key\/id\/getRowKey must be unique/.test(error.message)
    );
  }
});

test("comparison aria-sort applies only to sortable columns", async () => {
  const { comparisonAriaSort } = await import(
    pathToFileURL(navigationStateFile).href
  );
  assert.equal(comparisonAriaSort(false, false, "asc"), undefined);
  assert.equal(comparisonAriaSort(true, false, "asc"), "none");
  assert.equal(comparisonAriaSort(true, true, "asc"), "ascending");
  assert.equal(comparisonAriaSort(true, true, "desc"), "descending");
});

test("primitive rows require caller-provided getRowKey", async () => {
  const { createComparisonRowKeyResolver } = await import(
    pathToFileURL(navigationStateFile).href
  );
  const resolveKey = createComparisonRowKeyResolver();

  assert.throws(
    () => resolveKey("duplicate primitive row"),
    (error) =>
      error instanceof TypeError &&
      /getRowKey/.test(error.message) &&
      /primitive/.test(error.message)
  );
});

test("anomaly activation waits for controlled expansion before focusing and calling back", async () => {
  const helpers = await import(pathToFileURL(navigationStateFile).href);
  const parent = { key: "parent" };
  const firstAnomalyRow = { key: "child-1", isAnomaly: true };
  const request = helpers.resolveComparisonAnomalyActivation({
    entry: {
      row: parent,
      rowKey: "parent",
      depth: 0,
      expanded: false,
      hasSubRows: true,
    },
    subRows: [firstAnomalyRow, { key: "child-2" }],
  });

  assert.deepEqual(
    {
      row: request.row,
      firstAnomalyRow: request.firstAnomalyRow,
      rowKey: request.rowKey,
      targetRowKey: request.targetRowKey,
      requiresExpansion: request.requiresExpansion,
    },
    {
      row: parent,
      firstAnomalyRow,
      rowKey: "parent",
      targetRowKey: "child-1",
      requiresExpansion: true,
    }
  );

  const events = [];
  let callbackPayload;
  const rowRefs = new Map();
  const onActivate = (payload) => {
    events.push("callback");
    callbackPayload = payload;
  };

  assert.equal(
    helpers.completeComparisonAnomalyActivation(request, rowRefs, onActivate),
    false
  );
  assert.deepEqual(events, []);
  assert.equal(callbackPayload, undefined);

  const target = {
    focus() {
      events.push("focus");
    },
  };
  rowRefs.set("child-1", target);
  assert.equal(
    helpers.completeComparisonAnomalyActivation(request, rowRefs, onActivate),
    true
  );
  assert.deepEqual(events, ["focus", "callback"]);
  assert.deepEqual(callbackPayload, {
    row: parent,
    firstAnomalyRow,
    rowKey: "parent",
  });
});

test("sortable keyboard helper sorts only on Enter or Space", async () => {
  const { handleComparisonSortKeyDown } = await import(
    pathToFileURL(navigationStateFile).href
  );
  const sortedKeys = [];
  const events = [];
  const event = (key) => ({
    key,
    preventDefault() {
      events.push("preventDefault");
    },
  });

  assert.equal(
    handleComparisonSortKeyDown(event("Enter"), true, (key) => sortedKeys.push(key), "revenue"),
    true
  );
  assert.equal(
    handleComparisonSortKeyDown(event(" "), true, (key) => sortedKeys.push(key), "revenue"),
    true
  );
  assert.deepEqual(sortedKeys, ["revenue", "revenue"]);
  assert.deepEqual(events, ["preventDefault", "preventDefault"]);

  const nonSortableEvent = event("Enter");
  assert.equal(
    handleComparisonSortKeyDown(nonSortableEvent, false, () => sortedKeys.push("bad"), "cost"),
    false
  );
  assert.deepEqual(sortedKeys, ["revenue", "revenue"]);
  assert.deepEqual(events, ["preventDefault", "preventDefault"]);
});

test("settings dialog focus helper focuses an opened dialog ref", async () => {
  const { focusComparisonSettingsDialog } = await import(
    pathToFileURL(navigationStateFile).href
  );
  let focusCount = 0;
  assert.equal(
    focusComparisonSettingsDialog({
      current: {
        focus() {
          focusCount += 1;
        },
      },
    }),
    true
  );
  assert.equal(focusCount, 1);
  assert.equal(focusComparisonSettingsDialog({ current: null }), false);
});

test("settings Escape helper closes and returns focus through the supplied callback", async () => {
  const helpers = await import(pathToFileURL(navigationStateFile).href);
  let stopped = false;
  let closed = false;

  assert.equal(
    helpers.handleComparisonSettingsKeyDown(
      {
        key: "Escape",
        stopPropagation() {
          stopped = true;
        },
      },
      () => {
        closed = true;
      }
    ),
    true
  );
  assert.equal(stopped, true);
  assert.equal(closed, true);
});

test("settings outside-pointer helper only dismisses interactions outside its table", async () => {
  const { isComparisonSettingsOutsidePointer } = await import(
    pathToFileURL(navigationStateFile).href
  );
  const insideTarget = {};
  const outsideTarget = {};
  const container = {
    contains(target) {
      return target === insideTarget;
    },
  };

  assert.equal(
    isComparisonSettingsOutsidePointer(container, insideTarget),
    false
  );
  assert.equal(
    isComparisonSettingsOutsidePointer(container, outsideTarget),
    true
  );
  assert.equal(isComparisonSettingsOutsidePointer(null, outsideTarget), false);
  assert.equal(isComparisonSettingsOutsidePointer(container, null), false);
});
