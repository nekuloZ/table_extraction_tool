const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const rendererRoot = path.join(__dirname, "..", "desktop", "collector", "renderer");

test("终端首屏只呈现抖店会话，不暴露任务调度或原始状态", () => {
  const html = fs.readFileSync(path.join(rendererRoot, "index.html"), "utf8");
  const renderer = fs.readFileSync(path.join(rendererRoot, "renderer.js"), "utf8");

  assert.match(html, /<h1[^>]*>抖店会话<\/h1>/);
  assert.match(html, /添加抖店会话/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /<dialog id="rename-dialog"/);
  assert.match(html, /<dialog id="delete-dialog"/);
  assert.doesNotMatch(html, /当前任务|打开工作台|本机桥接/);
  assert.match(renderer, /const view = source\.display/);
  assert.match(renderer, /上次确认未完成/);
  assert.match(renderer, /等待终端确认/);
  assert.match(renderer, /工作台同步待重试/);
  assert.doesNotMatch(renderer, /sessionStateLabel/);
});

test("终端弹窗支持 Esc 关闭后的焦点恢复，窄窗口会把行操作换行", () => {
  const renderer = fs.readFileSync(path.join(rendererRoot, "renderer.js"), "utf8");
  const css = fs.readFileSync(path.join(rendererRoot, "style.css"), "utf8");

  assert.match(renderer, /renameDialog\.addEventListener\("close", restoreDialogFocus\)/);
  assert.match(renderer, /deleteDialog\.addEventListener\("close", restoreDialogFocus\)/);
  assert.match(css, /@media \(max-width: 680px\)/);
  assert.match(css, /\.page-header, \.session-row \{ flex-direction: column; \}/);
  assert.match(css, /:focus-visible/);
});

test("终端提供系统信息页，用于确认运行来源和版本兼容性", () => {
  const html = fs.readFileSync(path.join(rendererRoot, "index.html"), "utf8");
  const renderer = fs.readFileSync(path.join(rendererRoot, "renderer.js"), "utf8");

  assert.match(html, /id="system-info-page"/);
  assert.match(renderer, /getSystemInfo/);
  assert.match(renderer, /终端版本/);
  assert.match(renderer, /页面采集插件/);
  assert.match(renderer, /采集协议/);
  assert.match(renderer, /运行来源/);
  assert.match(renderer, /setPage\("system"\)/);
});
