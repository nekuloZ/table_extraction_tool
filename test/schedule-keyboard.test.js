const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modulePath = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "lib",
  "keyboard-shortcuts.js"
);

async function loadKeyboardShortcuts() {
  return import(pathToFileURL(modulePath).href);
}

test("排班快捷键忽略输入控件和重复按键", async () => {
  const { resolveScheduleKeyboardAction } = await loadKeyboardShortcuts();

  assert.equal(
    resolveScheduleKeyboardAction(
      { key: "Delete", target: { tagName: "INPUT" } },
      { selectedCount: 1 }
    ),
    null
  );
  assert.equal(
    resolveScheduleKeyboardAction(
      { key: "ArrowDown", repeat: true },
      { selectedCount: 1 }
    ),
    null
  );
});

test("排班快捷键解析复制粘贴撤销和 Escape 优先级", async () => {
  const { resolveScheduleKeyboardAction } = await loadKeyboardShortcuts();

  assert.deepEqual(
    resolveScheduleKeyboardAction({ key: "c", ctrlKey: true }),
    { type: "copy" }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction({ key: "v", metaKey: true }),
    { type: "paste" }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction({ key: "z", ctrlKey: true }),
    { type: "undo" }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction(
      { key: "Escape" },
      {
        hasContextMenu: true,
        hasClipboardTemplate: true,
        selectedCount: 1,
      }
    ),
    { type: "closeContextMenu" }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction(
      { key: "Escape" },
      { hasClipboardTemplate: true, selectedCount: 1 }
    ),
    { type: "clearClipboard" }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction({ key: "Escape" }, { selectedCount: 1 }),
    { type: "clearSelection" }
  );
});

test("排班快捷键解析删除和三十分钟移动", async () => {
  const { resolveScheduleKeyboardAction } = await loadKeyboardShortcuts();

  assert.deepEqual(
    resolveScheduleKeyboardAction({ key: "Delete" }, { selectedCount: 2 }),
    { type: "deleteSelected" }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction(
      { key: "ArrowUp" },
      { selectedCount: 2, stepMinutes: 30 }
    ),
    { type: "moveSelected", deltaMinutes: -30 }
  );
  assert.deepEqual(
    resolveScheduleKeyboardAction(
      { key: "ArrowDown", shiftKey: true },
      { selectedCount: 2, stepMinutes: 30 }
    ),
    { type: "moveSelected", deltaMinutes: 60 }
  );
  assert.equal(
    resolveScheduleKeyboardAction(
      { key: "ArrowDown" },
      { selectedCount: 0, stepMinutes: 30 }
    ),
    null
  );
});
