const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.join(__dirname, "..");

function readRepoFile(...parts) {
  return fs.readFileSync(path.join(repoRoot, ...parts), "utf8");
}

test("同行对比页使用浏览器插件作为主采集入口", () => {
  const view = readRepoFile(
    "frontend",
    "dashboard",
    "src",
    "views",
    "CompetitorsView.jsx"
  );
  const tableModel = readRepoFile(
    "frontend",
    "dashboard",
    "src",
    "competitors",
    "competitorTableModel.js"
  );


  assert.match(view, /requestCapturePlugin/);
  assert.match(view, /COMPETITOR_STATUS/);
  assert.match(view, /COMPETITOR_OPEN_BUYIN/);
  assert.match(view, /COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.match(view, /COMPETITOR_SCHEDULE_STATUS/);
  assert.match(view, /COMPETITOR_SCHEDULE_START/);
  assert.match(view, /COMPETITOR_SCHEDULE_STOP/);
  assert.doesNotMatch(view, /COMPETITOR_SCHEDULE_RUN_ONCE/);
  assert.match(view, /浏览器插件刚重载/);
  assert.match(view, /检测插件/);
  assert.match(view, /导入第一个达人/);
  assert.match(view, /每日采集时间/);
  assert.match(view, /开启定时/);
  assert.match(view, /立即批量采集/);
  assert.match(view, /scheduleTimeOfDay/);
  assert.match(view, /DEFAULT_COMPETITOR_SCHEDULE_TIME/);
  assert.match(view, /type="time"/);
  assert.match(view, /timeOfDay:\s*scheduleTimeOfDay/);
  assert.match(view, /runCompetitorScheduleOnce/);
  assert.match(view, /captureProfileDetails\(collectableProfiles/);
  assert.match(view, /采集详情/);
  assert.match(view, /profile_detail/);
  assert.match(view, /search_and_detail/);
  assert.match(view, /输入抖音号搜索同行/);
  assert.match(view, /const \[keyword, setKeyword\] = useState\(""\)/);
  assert.doesNotMatch(view, /setLimit/);
  assert.doesNotMatch(view, /抓取数量/);
  assert.match(view, /api\.get\("\/api\/competitors\/profiles"\)/);
  assert.match(view, /api\.get\("\/api\/competitors\/sessions"\)/);
  assert.doesNotMatch(view, /api\.get\(`\/api\/competitors\/profiles\$\{suffix\}`\)/);
  assert.doesNotMatch(view, /api\.get\(`\/api\/competitors\/sessions\$\{suffix\}`\)/);
  assert.match(view, /当前 buyin/);
  assert.match(view, /workflowSteps/);
  assert.match(view, /当前可采/);
  assert.doesNotMatch(view, /手动商品标签/);
  assert.doesNotMatch(view, /ProductTagBoard/);
  assert.match(view, /同行直播证据/);
  assert.match(view, /默认按最近开播排序/);
  assert.match(view, /管理同行配置/);
  assert.match(view, /key: "latestLiveStartedAt"/);
  assert.doesNotMatch(view, /按商品标签筛选/);
  assert.doesNotMatch(view, /ProfileTagEditor/);
  assert.doesNotMatch(view, /profileTagEditor/);
  assert.doesNotMatch(view, /\/api\/competitors\/profiles\/\$\{encodeURIComponent\(profile\.uid\)\}\/tags/);
  assert.doesNotMatch(view, /activeProductTag/);
  assert.doesNotMatch(view, /productTagOptions/);
  assert.doesNotMatch(view, /filteredSessions/);
  assert.doesNotMatch(view, /filteredProfiles/);
  assert.doesNotMatch(view, /profileManualTags/);
  assert.doesNotMatch(view, /manualTagText/);
  assert.doesNotMatch(view, /\[object Object\]/);
  assert.doesNotMatch(view, /sessionProductTags/);
  assert.doesNotMatch(view, /按场景分析里的商品字段/);
  assert.match(view, /达人详情失败明细/);
  assert.match(view, /captureFailures/);
  assert.match(view, /buildCompetitorTableRows/);
  assert.match(view, /tableId="competitor-analysis"/);
  assert.match(view, /expandedProfileKeys/);
  assert.doesNotMatch(view, /profileViewMode/);
  assert.doesNotMatch(view, /<table\b/);
  assert.match(view, /sceneSortKey/);
  assert.match(tableModel, /groupSortValue/);
  assert.match(tableModel, /sessionSortValue/);
  assert.match(view, /sceneSortDirection/);
  assert.match(tableModel, /sortKey === "profileLabel"/);
  assert.match(view, /达人档案父行；展开后为单场场景证据/);
  assert.match(view, /sortValue:\s*\(row\) => timestampValue\(row\.latestLiveStartedAt\)/);
  assert.match(tableModel, /timestampValue\(session\.liveStartedAt\) > timestampValue\(latest\)/);
  assert.doesNotMatch(view, />\s*排序\s*<select/);
  assert.match(view, /观看成交率/);
  assert.match(view, /点击率/);
  assert.match(view, /观看人数 \/ 曝光人数/);
  assert.match(view, /ProfileAvatar/);
  assert.match(view, /referrerPolicy="no-referrer"/);
  assert.match(view, /clearCompetitorData/);
  assert.match(view, /清空同行数据/);
  assert.match(view, /api\.delete\("\/api\/competitors"\)/);
  assert.match(view, /import DataTable/);
  assert.doesNotMatch(view, /sceneColumns/);
  assert.doesNotMatch(view, /sceneRows/);
  assert.match(view, /sceneMetricColumn/);
  assert.match(view, /CompetitorSceneCell/);
  assert.doesNotMatch(view, /tableId="competitor-scene-analysis"/);
  assert.match(view, /getSubRows/);
  assert.match(view, /expandedRowKeys/);
  assert.match(view, /onExpandedRowKeysChange/);
  assert.match(view, /truncate: false/);
  assert.match(view, /达人 \/ 单场/);
  assert.match(view, /场景 \/ 成交/);
  assert.match(view, /曝光人数/);
  assert.match(view, /观看人数/);
  assert.match(view, /成交人数/);
  assert.match(view, /峰值在线/);
  assert.match(view, /平均在线/);
  assert.match(view, /label:\s*"抖音号"/);
  assert.match(view, /INVALID_COMPETITOR_NAMES/);
  assert.match(view, /名称待修/);
  assert.match(view, /缺字段/);
  assert.match(view, /api\.delete\(`\/api\/competitors\/profiles/);
  assert.doesNotMatch(view, /MetricCell/);
  assert.doesNotMatch(view, /CompactMetricPair/);
  assert.doesNotMatch(view, /商品数/);
  assert.doesNotMatch(view, /formatProductsSummary/);
  assert.doesNotMatch(view, /曝光 \/ 观看/);
  assert.doesNotMatch(view, /成交 \/ 转化/);
  assert.doesNotMatch(view, /峰值 \/ 均值/);
  assert.doesNotMatch(view, /MetricStack/);
  assert.doesNotMatch(view, /搜索入库/);
  assert.doesNotMatch(view, /采集未完成/);
  assert.doesNotMatch(view, /流量规模/);
  assert.doesNotMatch(view, /成交效率/);
  assert.doesNotMatch(view, /在线承接/);
  assert.doesNotMatch(view, /商品 \/ 备注/);
  assert.doesNotMatch(view, /采集任务/);
  assert.doesNotMatch(view, /scrape-runs/);
  assert.doesNotMatch(view, /setRuns/);
  assert.doesNotMatch(view, /Kimi WebBridge/);
  assert.doesNotMatch(view, /LOCAL_EXECUTOR_BASE/);
  assert.doesNotMatch(view, /buyin-competitor-runner\.py --server/);
  assert.doesNotMatch(view, /补采/);
  assert.doesNotMatch(view, /补齐缺失场次/);
  assert.doesNotMatch(view, /scheduleIntervalMinutes/);
  assert.doesNotMatch(view, /SCHEDULE_INTERVAL_OPTIONS/);

  const dataTable = readRepoFile(
    "frontend",
    "dashboard",
    "src",
    "comparison",
    "components",
    "DataTable.jsx"
  );
  assert.match(dataTable, /expandedRowKeys/);
  assert.match(dataTable, /onExpandedRowKeysChange/);
  assert.match(dataTable, /truncate === false/);
  assert.match(dataTable, /sortValue/);
});

test("同行对比后端不再暴露旧版采集任务入口", () => {
  const route = readRepoFile("src", "routes", "competitors.js");
  const service = readRepoFile("src", "services", "competitor-service.js");

  assert.match(route, /router\.delete\("\/profiles\/:uid"/);
  assert.match(route, /router\.delete\("\/"/);
  assert.match(service, /deleteProfile/);
  assert.match(service, /clearAllData/);
  assert.doesNotMatch(route, /scrape-runs/);
  assert.doesNotMatch(service, /createRun/);
  assert.doesNotMatch(service, /claimNextRun/);
});

test("页面采集插件支持 buyin 同行采集和工作台桥接", () => {
  const manifest = JSON.parse(
    readRepoFile("extensions", "qianchuan-material-capture", "manifest.json")
  );
  const background = readRepoFile(
    "extensions",
    "qianchuan-material-capture",
    "background.js"
  );
  const contentScript = readRepoFile(
    "extensions",
    "qianchuan-material-capture",
    "content-script.js"
  );
  const popup = readRepoFile("extensions", "qianchuan-material-capture", "popup.html");
  const popupScript = readRepoFile(
    "extensions",
    "qianchuan-material-capture",
    "popup.js"
  );

  assert.ok(
    manifest.host_permissions.includes("https://buyin.jinritemai.com/*")
  );
  assert.ok(
    manifest.content_scripts.some((entry) => entry.matches.includes("https://buyin.jinritemai.com/*"))
  );
  assert.ok(manifest.permissions.includes("debugger"));
  assert.match(background, /BUYIN_COMPETITOR_DEFAULT_PAGE/);
  assert.match(background, /COMPETITOR_SCHEDULE_KEY/);
  assert.match(background, /COMPETITOR_ALARM_NAME/);
  assert.match(background, /COMPETITOR_OPEN_BUYIN/);
  assert.match(background, /COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.match(background, /COMPETITOR_SCHEDULE_STATUS/);
  assert.match(background, /COMPETITOR_SCHEDULE_START/);
  assert.match(background, /COMPETITOR_SCHEDULE_STOP/);
  assert.match(background, /COMPETITOR_SCHEDULE_RUN_ONCE/);
  assert.match(background, /Extension context invalidated/);
  assert.match(background, /\/api\/competitors\/import/);
  assert.match(background, /\/api\/competitors\/profiles/);
  assert.match(background, /runScheduledCompetitorBackfill/);
  assert.match(background, /competitorProfileNeedsBackfill/);
  assert.match(background, /competitorProfileCanCollect/);
  assert.match(background, /collectMode/);
  assert.match(background, /同行立即批量采集/);
  assert.match(background, /DEFAULT_COMPETITOR_SCHEDULE_TIME/);
  assert.match(background, /normalizeCompetitorTimeOfDay/);
  assert.match(background, /timeOfDay/);
  assert.match(background, /periodInMinutes:\s*24 \* 60/);
  assert.match(background, /COMPETITOR_BACKFILL_BATCH_LIMIT/);
  assert.match(background, /createCompetitorCdpTab/);
  assert.match(background, /captureCompetitorProfileDetail/);
  assert.match(background, /captureCompetitorSearchAndDetails/);
  assert.match(background, /Math\.min\(Number\(input\.limit\) \|\| 1,\s*1\)/);
  assert.match(background, /profile:\s*item/);
  assert.match(background, /profile,\s*\n\s*limit:\s*1/);
  assert.match(background, /navigateBuyinTabWithCdp/);
  assert.match(background, /达人详情页未返回场景分析数据/);
  assert.match(background, /Page\.navigate/);
  assert.match(background, /captureEngine:\s*"cdp-debugger"/);
  assert.match(background, /backgroundCapture:\s*true/);
  assert.match(background, /chrome\.tabs\.create\(\{\s*url: "about:blank",\s*active: false/s);
  assert.match(background, /detailProfileCount/);
  assert.match(contentScript, /BUYIN_COMPETITOR_CAPTURE/);
  assert.match(contentScript, /captureBuyinCompetitor/);
  assert.match(contentScript, /collectBuyinProfileDetail/);
  assert.match(contentScript, /isInvalidBuyinProfileName/);
  assert.match(contentScript, /payload\.profile/);
  assert.match(contentScript, /clickBuyinSceneAnalysis/);
  assert.match(contentScript, /waitForBuyinSceneAnalysisTab/);
  assert.match(contentScript, /selectBuyinLiveSceneType/);
  assert.match(contentScript, /input\[type="radio"\]\[value="2"\]/);
  assert.match(contentScript, /buyinProfileDebugText/);
  assert.match(contentScript, /selectBuyinTargetMetrics/);
  assert.match(contentScript, /buyinCheckedMetricValues/);
  assert.match(contentScript, /collectBuyinSceneTable/);
  assert.match(contentScript, /collectBuyinSceneTablePages/);
  assert.match(contentScript, /BUYIN_SCENE_TABLE_MAX_PAGES/);
  assert.match(contentScript, /findBuyinSceneTableNextButton/);
  assert.match(contentScript, /const limit = 1/);
  assert.match(contentScript, /followerCount/);
  assert.match(contentScript, /runBuyinSearch\(keyword\)/);
  assert.match(contentScript, /findBuyinSearchInput/);
  assert.match(contentScript, /waitForBuyinSearchInput/);
  assert.match(contentScript, /buyinSearchDebugText/);
  assert.match(contentScript, /imageUrlFromElement/);
  assert.match(contentScript, /buyinAuthorRecordFromRow/);
  assert.match(contentScript, /buyinAuthorRecordFromPage/);
  assert.match(contentScript, /collectBuyinProfileAvatar/);
  assert.match(contentScript, /record\?\.author_base/);
  assert.match(contentScript, /author_base/);
  assert.match(contentScript, /avatar_big/);
  assert.match(contentScript, /og:image/);
  assert.match(contentScript, /isUsableImageUrl/);
  assert.match(contentScript, /srcset/);
  assert.match(contentScript, /data-src/);
  assert.match(contentScript, /findBuyinSearchButton/);
  assert.match(contentScript, /KeyboardEvent/);
  assert.match(contentScript, /buyinListSignature/);
  assert.match(contentScript, /search:\s*searchResult/);
  assert.match(contentScript, /table-extraction-dashboard/);
  assert.match(contentScript, /浏览器插件刚重载/);
  assert.doesNotMatch(popup, /同行采集状态/);
  assert.doesNotMatch(popup, /打开 buyin/);
  assert.match(popupScript, /Extension context invalidated/);
  assert.doesNotMatch(popup, /competitorCaptureButton/);
});
