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
const qianchuanDataViewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "QianchuanDataView.jsx"
);
const captureExecutorsViewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "CaptureExecutorsView.jsx"
);
const captureLabViewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "CaptureLabView.jsx"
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
const extensionContentScriptFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "content-script.js"
);
const extensionManifestFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "manifest.json"
);
const extensionBackgroundFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "background.js"
);
const extensionPopupFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "popup.html"
);
const extensionPopupScriptFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "popup.js"
);

test("千川素材数据模块提供独立路由和侧边栏入口", () => {
  const router = fs.readFileSync(routerFile, "utf8");
  const sidebar = fs.readFileSync(sidebarFile, "utf8");

  assert.match(router, /QianchuanMaterialsView/);
  assert.match(router, /\/qianchuan-materials/);
  assert.match(sidebar, /素材数据/);
  assert.match(sidebar, /\/qianchuan-materials", label: "素材数据", icon: Film/);
  assert.match(router, /CaptureExecutorsView/);
  assert.match(router, /\/capture-executors/);
  assert.match(sidebar, /采集执行器/);
  assert.match(sidebar, /\/capture-executors", label: "采集执行器", icon: PlugZap/);
  assert.match(router, /CaptureLabView/);
  assert.match(router, /\/capture-lab/);
  assert.match(sidebar, /采集实验台/);
  assert.match(sidebar, /\/capture-lab", label: "采集实验台", icon: FlaskConical/);
  assert.doesNotMatch(sidebar, /\/qianchuan-materials".*level:\s*1/);
});

test("千川素材数据页提供执行器补采、导入和记录查看入口", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /补采当前场次/);
  assert.match(view, /生成补采任务/);
  assert.match(view, /去千川数据配置/);
  assert.match(view, /缺千川账号链接/);
  assert.match(view, /导入抓取 JSON \/ CSV/);
  assert.match(view, /查看抓取记录/);
  assert.match(view, /直播间画面/);
  assert.match(view, /视频/);
  assert.match(view, /成交金额占比/);
  assert.match(view, /消耗占比/);
  assert.match(view, /客单价/);
  assert.match(view, /成交订单成本/);
  assert.match(view, /千次展现成交金额/);
  assert.match(view, /千次展现成交订单/);
  assert.match(view, /selectedRoom/);
  assert.match(view, /roomsInSheets/);
  assert.match(view, /roomSheets/);
  assert.match(view, /当前直播间暂无千川数据单/);
  assert.match(view, /requestCaptureTask/);
  assert.match(view, /\/api\/capture\/tasks\/material/);
  assert.match(view, /importMaterials/);
  assert.match(view, /\/api\/qianchuan-materials\/tasks/);
  assert.match(view, /\/api\/qianchuan-materials\/import/);
  assert.match(view, /不上传 Cookie/);
  assert.match(view, /执行器密钥/);
  assert.doesNotMatch(view, /window\.prompt/);
  assert.doesNotMatch(view, /configureCurrentLink/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/links/);
  assert.doesNotMatch(view, /复制 token/);
  assert.doesNotMatch(view, /sendTaskToExtension/);
  assert.doesNotMatch(view, /window\.open/);
});

test("采集执行器页面展示执行器和任务状态", () => {
  const view = fs.readFileSync(captureExecutorsViewFile, "utf8");

  assert.match(view, /采集执行器/);
  assert.match(view, /\/api\/capture\/executors/);
  assert.match(view, /\/api\/capture\/tasks\?targetType=qianchuan_material_sheet/);
  assert.match(view, /执行器列表/);
  assert.match(view, /最近采集任务/);
  assert.match(view, /待领取/);
  assert.match(view, /失败任务/);
});

test("采集实验台只展示旁路稳定性日志，不写正式素材数据", () => {
  const view = fs.readFileSync(captureLabViewFile, "utf8");

  assert.match(view, /采集实验台/);
  assert.match(view, /\/api\/capture-lab\/runs\?limit=80/);
  assert.match(view, /成功率/);
  assert.match(view, /平均耗时/);
  assert.match(view, /平均字段完整率/);
  assert.match(view, /不绑定排班/);
  assert.match(view, /不写入正式素材数据/);
  assert.match(view, /直播间画面/);
  assert.match(view, /视频/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/import/);
  assert.doesNotMatch(view, /\/api\/capture\/tasks\/material/);
});

test("千川数据模块负责配置直播间账号对应的千川推广详情页", () => {
  const view = fs.readFileSync(qianchuanDataViewFile, "utf8");

  assert.match(view, /千川账号链接配置/);
  assert.match(view, /直播间 \+ 账号/);
  assert.match(view, /指定 adId/);
  assert.match(view, /buildLinkRows/);
  assert.match(view, /\/api\/qianchuan-materials\/tasks/);
  assert.match(view, /\/api\/qianchuan-materials\/links/);
  assert.match(view, /qianchuan\.jinritemai\.com\/uni-prom\/detail/);
});

test("千川素材插件按真实表格固定列位精确抽取", () => {
  const contentScript = fs.readFileSync(extensionContentScriptFile, "utf8");

  assert.match(contentScript, /MATERIAL_COLUMNS/);
  assert.match(contentScript, /video:\s*\{/);
  assert.match(contentScript, /video:[\s\S]*materialInfo:\s*1/);
  assert.match(contentScript, /video:[\s\S]*impressions:\s*10/);
  assert.match(contentScript, /video:[\s\S]*revenueShare:\s*16/);
  assert.match(contentScript, /video:[\s\S]*spend:\s*17/);
  assert.match(contentScript, /video:[\s\S]*spendShare:\s*18/);
  assert.match(contentScript, /video:[\s\S]*payRoi:\s*20/);
  assert.match(contentScript, /video:[\s\S]*averageOrderValue:\s*21/);
  assert.match(contentScript, /video:[\s\S]*costPerOrder:\s*22/);
  assert.match(contentScript, /video:[\s\S]*thousandImpressionRevenue:\s*23/);
  assert.match(contentScript, /video:[\s\S]*thousandImpressionOrders:\s*24/);
  assert.match(contentScript, /video:[\s\S]*netRoi:\s*30/);
  assert.match(contentScript, /video:[\s\S]*oneHourRefundRate:\s*35/);
  assert.match(contentScript, /live_room:\s*\{/);
  assert.match(contentScript, /live_room:[\s\S]*impressions:\s*3/);
  assert.match(contentScript, /live_room:[\s\S]*revenueShare:\s*9/);
  assert.match(contentScript, /live_room:[\s\S]*spend:\s*10/);
  assert.match(contentScript, /materialInfoIndex/);
  assert.doesNotMatch(contentScript, /REQUIRED_COLUMN_COUNT/);
  assert.match(contentScript, /recordFromMaterialCells/);
  assert.match(contentScript, /recordFromVideoCells/);
  assert.match(contentScript, /recordFromLiveRoomCells/);
  assert.match(contentScript, /liveRoomMaterialInfo/);
  assert.match(contentScript, /collectTableFragmentRows/);
  assert.match(contentScript, /source:\s*"table_fragments"/);
  assert.match(contentScript, /collectVisibleMaterialRecords/);
  assert.match(contentScript, /source:\s*"visible_text"/);
  assert.match(contentScript, /generated_from_live_room/);
  assert.match(contentScript, /live_room:\$\{hashText/);
  assert.match(contentScript, /素材\\s\*ID/);
  assert.match(contentScript, /findTableHeaderByText/);
  assert.match(contentScript, /clickTableHeader/);
  assert.match(contentScript, /整体消耗\(元\)/);
  assert.doesNotMatch(contentScript, /clickByText\(\["整体消耗", "消耗", "千川消耗"\]\)/);
  assert.doesNotMatch(contentScript, /hasSavableMaterialRecord/);
  assert.doesNotMatch(contentScript, /scoreHeaders/);
});

test("千川素材插件只在千川推广详情页自动触发", () => {
  const contentScript = fs.readFileSync(extensionContentScriptFile, "utf8");
  const manifest = fs.readFileSync(extensionManifestFile, "utf8");

  assert.match(contentScript, /hostname === "qianchuan\.jinritemai\.com"/);
  assert.match(contentScript, /pathname\.startsWith\("\/uni-prom\/detail"\)/);
  assert.match(contentScript, /pageMatchesTask/);
  assert.match(contentScript, /EXECUTOR_CLAIM_TASK/);
  assert.match(contentScript, /EXECUTOR_UPLOAD_TASK/);
  assert.match(contentScript, /EXECUTOR_FAIL_TASK/);
  assert.match(contentScript, /HEARTBEAT_INTERVAL_MS\s*=\s*60\s*\*\s*1000/);
  assert.match(
    contentScript,
    /AUTO_CAPTURE_INTERVAL_MS\s*=\s*60\s*\*\s*60\s*\*\s*1000/
  );
  assert.match(contentScript, /setInterval\([\s\S]*HEARTBEAT_INTERVAL_MS/);
  assert.doesNotMatch(contentScript, /wait\([^)]*\)\.then\(runPendingCapture\)/);
  assert.doesNotMatch(contentScript, /runPendingCapture\(\)\.catch/);
  assert.doesNotMatch(contentScript, /},\s*15000\)/);
  assert.doesNotMatch(contentScript, /hostname\.includes\("jinritemai\.com"\)/);
  assert.doesNotMatch(manifest, /\*\.jinritemai\.com/);
});

test("千川素材插件提供采集实验模式并按自然整点上报实验日志", () => {
  const contentScript = fs.readFileSync(extensionContentScriptFile, "utf8");
  const background = fs.readFileSync(extensionBackgroundFile, "utf8");
  const manifest = fs.readFileSync(extensionManifestFile, "utf8");
  const popup = fs.readFileSync(extensionPopupFile, "utf8");
  const popupScript = fs.readFileSync(extensionPopupScriptFile, "utf8");

  assert.match(contentScript, /runCaptureLab/);
  assert.match(contentScript, /CAPTURE_LAB_UPLOAD/);
  assert.match(contentScript, /CAPTURE_LAB_RUN_ONCE/);
  assert.match(contentScript, /CAPTURE_LAB_RUN_SCHEDULED/);
  assert.match(contentScript, /AUTO_CAPTURE_INTERVAL_MS\s*=\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.match(contentScript, /triggerType:\s*"scheduled"/);
  assert.doesNotMatch(contentScript, /labStartTimer\s*=\s*window\.setTimeout/);
  assert.doesNotMatch(contentScript, /labIntervalTimer\s*=\s*window\.setInterval/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_START/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_STOP/);
  assert.doesNotMatch(contentScript, /triggerType:\s*"initial"/);
  assert.match(contentScript, /tab_capture_partial/);
  assert.match(contentScript, /runStatus\s*=\s*totalRecords\s*>\s*0\s*\?\s*"succeeded"\s*:\s*"failed"/);
  assert.match(contentScript, /\$\{tabLabel\}没有识别到素材表格/);
  assert.match(manifest, /"alarms"/);
  assert.match(background, /function alarmApi/);
  assert.match(background, /function requireAlarmApi/);
  assert.match(background, /当前插件没有 alarms 权限/);
  assert.match(background, /alarms\.create/);
  assert.match(background, /alarmApi\(\)\?\.onAlarm\?\.addListener/);
  assert.match(background, /nextAlignedCaptureDelay/);
  assert.match(background, /CAPTURE_LAB_START/);
  assert.match(background, /CAPTURE_LAB_STOP/);
  assert.match(background, /CAPTURE_LAB_RUN_SCHEDULED/);
  assert.match(background, /capture_lab_no_tab/);
  assert.match(background, /capture_lab_tab_failed/);
  assert.match(background, /capture_lab_tab_unreachable/);
  assert.match(popupScript, /intervalMs:\s*labIntervalMs\(\)/);
  assert.match(background, /\/api\/capture-lab\/runs/);
  assert.match(popup, /采集实验模式/);
  assert.match(popup, /按自然整点触发/);
  assert.match(popup, /id="captureLabSchedule"/);
  assert.match(popup, /id="heartbeatHint"/);
  assert.match(popup, /实验抓一次/);
  assert.match(popup, /开始定时实验/);
  assert.match(popup, /value="60"/);
  assert.match(popupScript, /renderCaptureLabSchedule/);
  assert.match(popupScript, /renderHeartbeatHint/);
  assert.match(popupScript, /formatNextNaturalRun/);
  assert.match(popupScript, /60 分钟 = 每个整点 00 分/);
  assert.match(popupScript, /按自然整点抓取/);
  assert.match(popupScript, /Receiving end does not exist/);
  assert.match(popupScript, /当前标签页没有采集脚本/);
});

test("千川素材插件使用执行器注册和领取任务，不再依赖 token", () => {
  const background = fs.readFileSync(extensionBackgroundFile, "utf8");
  const popup = fs.readFileSync(extensionPopupFile, "utf8");

  assert.match(background, /EXECUTOR_REGISTER/);
  assert.match(background, /EXECUTOR_CLAIM_TASK/);
  assert.match(background, /activeCaptureTask/);
  assert.match(popup, /绑定当前浏览器为执行器/);
  assert.doesNotMatch(background, /pendingMaterialCaptureTask/);
  assert.doesNotMatch(popup, /任务 token/);
});
