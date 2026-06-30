const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "QianchuanMaterialsView.jsx"
);
const routerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "router.jsx"
);
const sidebarFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "Sidebar.jsx"
);

test("千川素材数据模块提供独立路由和侧边栏入口", () => {
  const router = fs.readFileSync(routerFile, "utf8");
  const sidebar = fs.readFileSync(sidebarFile, "utf8");

  assert.match(router, /QianchuanMaterialsView/);
  assert.match(router, /\/qianchuan-materials/);
  assert.match(sidebar, /素材数据/);
  assert.match(sidebar, /\/qianchuan-materials", label: "素材数据", icon: Film/);
  assert.doesNotMatch(sidebar, /\/qianchuan-materials".*level:\s*1/);
});

test("千川素材数据页提供单场一键抓取、导入和记录查看入口", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /一键抓取当前场次/);
  assert.match(view, /配置千川链接/);
  assert.match(view, /导入抓取 JSON \/ CSV/);
  assert.match(view, /查看抓取记录/);
  assert.match(view, /直播间画面/);
  assert.match(view, /视频/);
  assert.match(view, /selectedRoom/);
  assert.match(view, /roomsInSheets/);
  assert.match(view, /roomSheets/);
  assert.match(view, /当前直播间暂无千川数据单/);
  assert.match(view, /startCaptureTask/);
  assert.match(view, /QIANCHUAN_MATERIAL_START_CAPTURE/);
  assert.match(view, /importMaterials/);
  assert.match(view, /\/api\/qianchuan-materials\/tasks/);
  assert.match(view, /\/api\/qianchuan-materials\/links/);
  assert.match(view, /\/api\/qianchuan-materials\/import/);
  assert.match(view, /不上传 Cookie/);
  assert.doesNotMatch(view, /复制 token/);
});
