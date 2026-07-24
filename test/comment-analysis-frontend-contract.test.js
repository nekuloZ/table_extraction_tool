const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const dashboardSrc = path.join(root, "frontend", "dashboard", "src");

function read(relative) {
  return fs.readFileSync(path.join(root, relative), "utf8");
}

test("评论分析 View 串联四 tab 并保持挂载", () => {
  const view = read("frontend/dashboard/src/views/CommentAnalysisView.jsx");
  assert.match(view, /QuickReplyTab/);
  assert.match(view, /CommentAnalysisTab/);
  assert.match(view, /ReplyLibraryTab/);
  assert.match(view, /PendingUpgradesTab/);
  assert.match(view, /activeTab.*quick-reply/);
  assert.match(view, /hidden/);
});

test("快捷回复 tab 引用匹配引擎", () => {
  const quickReply = read("frontend/dashboard/src/comment-analysis/components/QuickReplyTab.jsx");
  assert.match(quickReply, /createMatcher/);
  assert.match(quickReply, /commentMatcher/);
});

test("评论分析 tab 支持语料回归", () => {
  const analysis = read("frontend/dashboard/src/comment-analysis/components/CommentAnalysisTab.jsx");
  assert.match(analysis, /runQuickReplyRegression/);
  assert.match(analysis, /无匹配/);
  assert.match(analysis, /已覆盖/);
  assert.match(analysis, /撞车/);
  assert.match(analysis, /禁发区/);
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

test("快捷回复结果区包含 aria-live 便于屏幕阅读器感知", () => {
  const quickReply = read("frontend/dashboard/src/comment-analysis/components/QuickReplyTab.jsx");
  assert.match(quickReply, /aria-live/);
});

test("无匹配日志失败不会伪装为成功，并允许用户重试", () => {
  const quickReply = read("frontend/dashboard/src/comment-analysis/components/QuickReplyTab.jsx");
  assert.match(quickReply, /status: "failed"/);
  assert.match(quickReply, /重试记录/);
  assert.match(quickReply, /noMatchLog\.status === "logged"/);
  assert.doesNotMatch(quickReply, /\.catch\(\(\) => \{\}\)/);
});

test("禁发区显示包含「转人工」文字", () => {
  const quickReply = read("frontend/dashboard/src/comment-analysis/components/QuickReplyTab.jsx");
  assert.match(quickReply, /转人工/);
});

test("Library tab 保存后按 warnings 决定是否关闭 drawer", () => {
  const library = read("frontend/dashboard/src/comment-analysis/components/ReplyLibraryTab.jsx");
  assert.match(library, /setDrawerWarnings\(warnings\)/);
  assert.match(library, /if\s*\(\s*warnings\.length\s*===\s*0\s*\)\s*\{\s*setEditingEntry\(null\)\s*;/);
});

test("话术库支持导入导出", () => {
  const library = read("frontend/dashboard/src/comment-analysis/components/ReplyLibraryTab.jsx");
  assert.match(library, /导出全部/);
  assert.match(library, /导入 JSON \/ Markdown/);
  assert.match(library, /quick-replies-export-/);
});

test("待升级话术 tab 支持列表与导出", () => {
  const pending = read("frontend/dashboard/src/comment-analysis/components/PendingUpgradesTab.jsx");
  assert.match(pending, /no-match-log/);
  assert.match(pending, /导出给 AI 升级/);
  assert.match(pending, /pending-upgrades-/);
});
