const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const dashboardSrc = path.join(root, "frontend", "dashboard", "src");

function read(relative) {
  return fs.readFileSync(path.join(root, relative), "utf8");
}

test("评论分析 View 串联两 tab 并保持挂载", () => {
  const view = read("frontend/dashboard/src/views/CommentAnalysisView.jsx");
  assert.match(view, /CommentMatcherTab/);
  assert.match(view, /ReplyLibraryTab/);
  assert.match(view, /activeTab.*matcher/);
  assert.match(view, /hidden/);
});

test("匹配器 tab 引用匹配引擎", () => {
  const matcher = read("frontend/dashboard/src/comment-analysis/components/CommentMatcherTab.jsx");
  assert.match(matcher, /createMatcher/);
  assert.match(matcher, /commentMatcher/);
});

test("评论分析路由已在 router.jsx 注册", () => {
  const router = read("frontend/dashboard/src/router.jsx");
  assert.match(router, /CommentAnalysisView/);
  assert.match(router, /path:\s*"\/comment-analysis"/);
  assert.match(router, /element:\s*<CommentAnalysisView\s*\/>/);
});

test("Sidebar 分析组包含评论分析导航项", () => {
  const sidebar = read("frontend/dashboard/src/components/Sidebar.jsx");
  assert.match(sidebar, /MessageSquareText/);
  assert.match(sidebar, /to:\s*"\/comment-analysis"/);
  assert.match(sidebar, /label:\s*"评论分析"/);
});

test("src/app.js spaRoutes 包含 /comment-analysis 防止刷新 404", () => {
  const app = read("src/app.js");
  const spaMatch = app.match(/const\s+spaRoutes\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(spaMatch, "未找到 spaRoutes 数组");
  assert.match(spaMatch[1], /"\/comment-analysis"/);
});

test("复制工具包含 execCommand fallback", () => {
  const copy = read("frontend/dashboard/src/comment-analysis/lib/copyText.js");
  assert.match(copy, /navigator\.clipboard\.writeText/);
  assert.match(copy, /document\.execCommand\("copy"\)/);
});

test("匹配结果区包含 aria-live 便于屏幕阅读器感知", () => {
  const matcher = read("frontend/dashboard/src/comment-analysis/components/CommentMatcherTab.jsx");
  assert.match(matcher, /aria-live/);
});

test("禁发区卡片包含「转人工」文字", () => {
  const matcher = read("frontend/dashboard/src/comment-analysis/components/CommentMatcherTab.jsx");
  assert.match(matcher, /转人工/);
});

test("Library tab 保存后按 warnings 决定是否关闭 drawer", () => {
  const library = read("frontend/dashboard/src/comment-analysis/components/ReplyLibraryTab.jsx");
  assert.match(library, /setDrawerWarnings\(warnings\)/);
  assert.match(library, /if\s*\(\s*warnings\.length\s*===\s*0\s*\)\s*\{\s*setEditingEntry\(null\)\s*;/);
});
