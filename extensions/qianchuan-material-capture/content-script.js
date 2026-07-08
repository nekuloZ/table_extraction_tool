const TAB_LABELS = {
  live_room: ["直播间画面", "直播间"],
  video: ["视频"],
  aigc: ["AIGC"],
};

const BUYIN_COMPETITOR_DEFAULT_PAGE =
  "https://buyin.jinritemai.com/dashboard/servicehall/daren-square?previous_page_name=3&previous_page_type=4";
const BUYIN_TARGET_METRICS = [
  "viewer",
  "viewer_peak",
  "exposed_num",
  "average_online_number",
  "transaction_num",
];
const BUYIN_METRIC_VALUES = [
  "viewer",
  "viewer_peak",
  "exposed_num",
  "average_online_number",
  "transaction_num",
  "goods_main_cate",
  "main_price",
  "live_sale_settle",
  "average_watching_time",
  "live_gpm_settle",
  "engagement_sum",
];
const DASHBOARD_BRIDGE_SOURCE = "table-extraction-dashboard";
const EXTENSION_BRIDGE_SOURCE = "page-capture-extension";

const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const AUTO_CAPTURE_INTERVAL_MS = 60 * 60 * 1000;
const OPTIONAL_MATERIAL_TABS = new Set(["aigc"]);
const MATERIAL_TABLE_STABLE_ATTEMPTS = 18;
const MATERIAL_TABLE_STABLE_INTERVAL_MS = 700;
const BUYIN_SCENE_TABLE_MAX_PAGES = 20;

const MATERIAL_COLUMNS = {
  video: {
    materialInfo: 0,
    reviewStatus: 2,
    materialSuggestion: 3,
    tags: 4,
    legacyVideoData: 5,
    chaseStatus: 6,
    videoType: 7,
    createdAt: 8,
    impressions: 9,
    clicks: 10,
    clickRate: 11,
    conversionRate: 12,
    orders: 13,
    revenue: 14,
    revenueShare: 15,
    spend: 16,
    spendShare: 17,
    baseSpend: 18,
    payRoi: 19,
    costPerOrder: 20,
    actualPayAmount: 21,
    cpm: 22,
    clickCost: 23,
    netRoi: 29,
    netRevenue: 30,
    netOrders: 31,
    netCostPerOrder: 32,
    netSettlementRate: 33,
    oneHourRefundRate: 34,
  },
  live_room: {
    materialInfo: 0,
    impressions: 2,
    clicks: 3,
    clickRate: 4,
    conversionRate: 5,
    orders: 6,
    revenue: 7,
    revenueShare: 8,
    spend: 9,
    spendShare: 10,
    baseSpend: 11,
    costPerOrder: 12,
    actualPayAmount: 13,
    cpm: 14,
    clickCost: 15,
    netRoi: 21,
    netRevenue: 22,
    netOrders: 23,
    netCostPerOrder: 24,
    netSettlementRate: 25,
    oneHourRefundRate: 26,
    newFans: 27,
    comments: 28,
    likes: 29,
  },
  aigc: {
    materialInfo: 1,
    createdAt: 2,
    impressions: 3,
    clicks: 4,
    clickRate: 5,
    conversionRate: 6,
    orders: 7,
    revenue: 8,
    revenueShare: 9,
    spend: 10,
    spendShare: 11,
    baseSpend: 12,
    payRoi: 13,
    costPerOrder: 14,
    actualPayAmount: 15,
    cpm: 16,
    clickCost: 17,
    netRoi: 23,
    netRevenue: 24,
    netOrders: 25,
    netCostPerOrder: 26,
    netSettlementRate: 27,
    oneHourRefundRate: 28,
  },
};

const DEFAULT_MATERIAL_COLUMNS = MATERIAL_COLUMNS.video;

let captureRunning = false;
let lastCompletedTaskId = null;
let labRunning = false;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        const message = chrome.runtime.lastError.message || "";
        reject(
          new Error(
            message.includes("Extension context invalidated")
              ? "浏览器插件刚重载，请刷新当前系统页面后重试。"
              : message
          )
        );
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error || "插件消息处理失败"));
        return;
      }
      resolve(response);
    });
  });
}

function isQianchuanCapturePage() {
  return (
    isQianchuanMaterialPage() ||
    isQianchuanDashboardPage() ||
    isCompassLiveDashboardPage()
  );
}

function isQianchuanMaterialPage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/uni-prom/detail")
  );
}

function isQianchuanDashboardPage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/board-next")
  );
}

function isCompassLiveDashboardPage() {
  return (
    location.hostname === "compass.jinritemai.com" &&
    location.pathname.startsWith("/screen/live/talent")
  );
}

function isBuyinPage() {
  return location.hostname === "buyin.jinritemai.com";
}

function isBuyinDarenSquarePage() {
  return (
    isBuyinPage() &&
    location.pathname.startsWith("/dashboard/servicehall/daren-square")
  );
}

function isBuyinDarenProfilePage() {
  return (
    isBuyinPage() &&
    location.pathname.startsWith("/dashboard/servicehall/daren-profile")
  );
}

function isWorkbenchCompetitorPage() {
  return (
    ["127.0.0.1", "localhost", "159.75.92.235"].includes(location.hostname) &&
    location.pathname.startsWith("/competitors")
  );
}

function normalizeInlineText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function isBuyinLoginPage() {
  return /login|passport/i.test(location.href) || document.title.includes("登录");
}

function setNativeInputValue(input, value) {
  if (input?.isContentEditable) {
    input.textContent = value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: value }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const proto = Object.getPrototypeOf(input);
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) descriptor.set.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function closestClickable(element) {
  return (
    element?.closest?.(
      'button,a,[role="button"],[tabindex],[class*="btn"],[class*="button"]'
    ) || element
  );
}

function findTextAction(text) {
  const seen = new Set();
  const elements = Array.from(
    document.querySelectorAll(
      'button, div, span, a, [role="button"], [tabindex], [class*="btn"], [class*="button"]'
    )
  );
  for (const element of elements) {
    if (!isVisible(element) || normalizeInlineText(element.textContent) !== text) {
      continue;
    }
    const clickable = closestClickable(element);
    if (!clickable || seen.has(clickable)) continue;
    seen.add(clickable);
    return clickable;
  }
  return null;
}

function buyinSearchCandidateText(element) {
  const wrapper = element.closest?.(
    ".auxo-input-affix-wrapper, .auxo-select, .auxo-form-item, .auxo-space, td, div"
  );
  return normalizeInlineText(
    [
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.getAttribute("data-placeholder"),
      wrapper?.textContent,
    ].join(" ")
  );
}

function findBuyinSearchInput() {
  const selectors = [
    'input[placeholder*="搜索"]',
    'input[placeholder*="达人"]',
    'input[placeholder*="昵称"]',
    'input[placeholder*="关键词"]',
    'input[aria-label*="搜索"]',
    'input[role="combobox"]',
    "textarea",
    '[contenteditable="true"]',
    ".auxo-select-selection-search-input",
    ".auxo-input",
    "input",
  ];
  const elements = selectors.flatMap((selector) =>
    Array.from(document.querySelectorAll(selector))
  );
  const visibleCandidates = Array.from(new Set(elements)).filter((element) => {
    const tagName = element.tagName?.toLowerCase();
    if (tagName === "input" && element.type === "hidden") return false;
    return isVisible(element) || element.id === "rc_select_0";
  });
  const idInput = document.querySelector("#rc_select_0, [id^='rc_select_']");
  const candidates =
    idInput && !visibleCandidates.includes(idInput)
      ? [idInput, ...visibleCandidates.filter((input) => input !== idInput)]
      : visibleCandidates;
  return (
    candidates.find((element) =>
      /搜索|达人|请输入|昵称|关键词|厂商/.test(
        buyinSearchCandidateText(element)
      )
    ) ||
    candidates[0] ||
    null
  );
}

async function waitForBuyinSearchInput(timeoutMs = 20000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const input = findBuyinSearchInput();
    if (input) return input;
    await wait(500);
  }
  return null;
}

function buyinSearchDebugText() {
  return normalizeInlineText(
    [
      `url=${location.href}`,
      `title=${document.title}`,
      `ready=${document.readyState}`,
      `inputs=${document.querySelectorAll("input").length}`,
      `rows=${document.querySelectorAll("tr[data-row-key]").length}`,
      normalizeInlineText(document.body?.innerText || "").slice(0, 160),
    ].join(" | ")
  );
}

function findBuyinSearchButton() {
  return ["搜索", "查询"].map(findTextAction).find(Boolean) || null;
}

function dispatchKeyboardEnter(element) {
  for (const type of ["keydown", "keypress", "keyup"]) {
    element.dispatchEvent(
      new KeyboardEvent(type, {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      })
    );
  }
}

function clickElement(element) {
  if (!element) return false;
  const target = closestClickable(element);
  target.scrollIntoView({ block: "center", inline: "center" });
  target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  target.click();
  return true;
}

function buyinListSignature() {
  return collectBuyinDarenList(20)
    .map((item) => `${item.uid}:${item.name}`)
    .join("|");
}

async function waitForBuyinSearchResult(previousSignature, timeoutMs = 12000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    await wait(500);
    const currentSignature = buyinListSignature();
    if (currentSignature && currentSignature !== previousSignature) return true;
  }
  return false;
}

async function runBuyinSearch(keyword) {
  const safeKeyword = normalizeInlineText(keyword);
  if (!safeKeyword) return { searched: false, keyword: "" };
  const input = await waitForBuyinSearchInput();
  if (!input) {
    throw new Error(`未找到达人广场搜索输入框：${buyinSearchDebugText()}`);
  }

  const previousSignature = buyinListSignature();
  input.scrollIntoView({ block: "center", inline: "center" });
  input.focus();
  setNativeInputValue(input, "");
  await wait(80);
  setNativeInputValue(input, safeKeyword);
  await wait(300);

  dispatchKeyboardEnter(input);
  await wait(500);
  const clicked = clickElement(findBuyinSearchButton());
  const changed = await waitForBuyinSearchResult(previousSignature);
  if (!changed) await wait(2500);
  return {
    searched: true,
    keyword: safeKeyword,
    clicked,
    changed,
  };
}

function buyinProfileUrl(uid) {
  return `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${encodeURIComponent(
    uid
  )}&enter_from=1&scene=1&author_type=1`;
}

function normalizeImageUrl(value) {
  const text = normalizeInlineText(value);
  if (!text) return "";
  if (text.startsWith("//")) return `https:${text}`;
  return text;
}

function isUsableImageUrl(value) {
  const text = normalizeImageUrl(value);
  if (!text) return false;
  if (/^data:image\/(gif|svg\+xml)/i.test(text)) return false;
  if (/auxo_empty_no_content|empty|placeholder/i.test(text)) return false;
  return /^https?:\/\//i.test(text);
}

function firstImageFromSrcset(value) {
  return (
    normalizeInlineText(value)
      .split(",")
      .map((item) => normalizeImageUrl(item.trim().split(/\s+/)[0]))
      .find(isUsableImageUrl) || ""
  );
}

function imageUrlFromElement(element) {
  if (!element) return "";
  const candidates = [
    element.currentSrc ||
    element.src ||
    element.getAttribute("src") ||
      "",
    firstImageFromSrcset(element.getAttribute("srcset")),
    element.getAttribute("data-src") ||
      element.getAttribute("data-original") ||
      element.getAttribute("data-lazy-src") ||
      "",
  ];
  return candidates.map(normalizeImageUrl).find(isUsableImageUrl) || "";
}

function isBuyinAuthorRecord(value, rowUid = "") {
  const base = value?.author_base;
  if (!base || typeof base !== "object") return false;
  return !rowUid || base.uid === rowUid || Boolean(base.nickname || base.avatar);
}

function findBuyinAuthorRecord(value, rowUid = "") {
  const queue = [value];
  const seen = new WeakSet();
  let inspected = 0;
  while (queue.length && inspected < 160) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    inspected += 1;
    if (isBuyinAuthorRecord(current, rowUid)) return current;
    [
      current.props?.record,
      current.record,
      current.memoizedProps,
      current.pendingProps,
      current.props,
      current.ref?.current,
      current.children,
    ].forEach((item) => {
      if (!item) return;
      if (Array.isArray(item)) {
        item.forEach((child) => queue.push(child));
        return;
      }
      queue.push(item);
    });
  }
  return null;
}

function buyinAuthorRecordFromRow(row, uid = "") {
  if (!row) return null;
  for (const key of Object.keys(row)) {
    if (!key.startsWith("__react")) continue;
    const record = findBuyinAuthorRecord(row[key], uid);
    if (record) return record;
  }
  return null;
}

function buyinAuthorRecordFromPage(uid = "") {
  const candidates = Array.from(
    document.querySelectorAll(
      [
        '[class*="info-card"]',
        '[class*="info-wrapper"]',
        '[class*="profile"]',
        '[class*="avatar"]',
        ".auxo-dorami-info-card",
        "img",
      ].join(",")
    )
  ).slice(0, 160);

  for (const element of candidates) {
    for (const key of Object.keys(element)) {
      if (!key.startsWith("__react")) continue;
      const record = findBuyinAuthorRecord(element[key], uid);
      if (record) return record;
    }
  }
  return null;
}

function buyinAuthorAvatarFromRecord(record = {}) {
  const base = record?.author_base || {};
  return normalizeImageUrl(base.avatar) || normalizeImageUrl(base.avatar_big) || "";
}

function buyinProfileAvatarFromMeta() {
  const selectors = [
    'meta[property="og:image"]',
    'meta[property="og:image:secure_url"]',
    'meta[name="twitter:image"]',
    'link[rel~="image_src"]',
  ];
  return (
    selectors
      .map((selector) => document.querySelector(selector))
      .map((element) => element?.content || element?.href || "")
      .map(normalizeImageUrl)
      .find(isUsableImageUrl) || ""
  );
}

function buyinProfileAvatarFromImage() {
  const selectors = [
    'img[alt*="达人头像"]',
    'img[alt*="头像"]',
    '[class*="avatar"] img',
    '[class*="Avatar"] img',
    '[class*="info-card"] img',
    '[class*="info-wrapper"] img',
    ".auxo-dorami-info-card img",
    'img[src*="avatar"]',
    'img[src*="aweme"]',
    'img[src*="douyinpic"]',
  ];
  return (
    selectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .map(imageUrlFromElement)
      .find(isUsableImageUrl) || ""
  );
}

function collectBuyinProfileAvatar(sourceProfile = {}, uid = "") {
  const pageRecord = buyinAuthorRecordFromPage(uid);
  return (
    [
      sourceProfile.avatar,
      buyinAuthorAvatarFromRecord(pageRecord),
      buyinProfileAvatarFromImage(),
      buyinProfileAvatarFromMeta(),
    ]
      .map(normalizeImageUrl)
      .find(isUsableImageUrl) || ""
  );
}

function collectBuyinDarenList(limit = 20) {
  const rows = Array.from(document.querySelectorAll("tr.auxo-table-row, tr")).filter(
    (row) => row.getAttribute("data-row-key")
  );
  return rows.slice(0, Math.max(1, Number(limit) || 20)).map((row, index) => {
    const rowUid = row.getAttribute("data-row-key") || "";
    const record = buyinAuthorRecordFromRow(row, rowUid);
    const authorBase = record?.author_base || {};
    const nameElement =
      row.querySelector(".index-module__title___MZNea") ||
      row.querySelector(".auxo-dorami-info-card-title-content span");
    const avatarElement = row.querySelector('img[alt="达人头像"], img');
    const cells = Array.from(row.querySelectorAll("td"))
      .map((cell) => normalizeInlineText(cell.textContent))
      .filter(Boolean);
    const uid = authorBase.uid || rowUid;
    return {
      index,
      uid,
      name: normalizeInlineText(authorBase.nickname || nameElement?.textContent),
      summary: buyinFollowerCountText(authorBase, cells),
      followerCount: buyinFollowerCountText(authorBase, cells),
      avatar:
        [buyinAuthorAvatarFromRecord(record), imageUrlFromElement(avatarElement)]
          .map(normalizeImageUrl)
          .find(isUsableImageUrl) || "",
      profileUrl: uid ? buyinProfileUrl(uid) : "",
    };
  });
}

function formatBuyinFollowerNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number >= 100000000) {
    return `${Number((number / 100000000).toFixed(2))}亿`;
  }
  if (number >= 10000) {
    return `${Number((number / 10000).toFixed(2))}万`;
  }
  return new Intl.NumberFormat("zh-CN").format(Math.round(number));
}

function buyinFollowerCountText(authorBase = {}, cells = []) {
  const numeric = [
    authorBase.follower_count,
    authorBase.fans_count,
    authorBase.fans_num,
    authorBase.followers,
    authorBase.followerNum,
    authorBase.fansNum,
  ]
    .map(formatBuyinFollowerNumber)
    .find(Boolean);
  if (numeric) return numeric;
  return (
    cells.find((cell) => /粉丝/.test(cell))?.replace(/粉丝/g, "").trim() ||
    cells.find((cell) => /^\d+(?:\.\d+)?[万亿]?$/.test(cell)) ||
    cells[1] ||
    ""
  );
}

function buyinUidFromLocation() {
  try {
    return new URL(location.href).searchParams.get("uid") || "";
  } catch {
    return "";
  }
}

function isInvalidBuyinProfileName(value) {
  const text = normalizeInlineText(value);
  return (
    !text ||
    text === "达人主页" ||
    text === "达人昵称" ||
    text === "达人名称" ||
    text === "达人名" ||
    text === "详情" ||
    text === "添加达人库" ||
    text === "在线沟通" ||
    /^(首页|推商品|找达人|管合作|看数据)$/.test(text) ||
    /粉丝|履约分|带货评价|关联企业|签约机构|达人简介/.test(text)
  );
}

function inferBuyinProfileName() {
  const selectors = [
    '[class*="info-card"] [class*="title"]',
    '[class*="info-wrapper"] [class*="title"]',
    ".auxo-dorami-info-card-title-content span",
    ".index-module__title___MZNea",
    "h1",
    "h2",
  ];
  const candidates = selectors
    .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
    .map((element) => normalizeInlineText(element.textContent))
    .filter((text) => !isInvalidBuyinProfileName(text));
  if (candidates[0]) return candidates[0];

  const infoText =
    document.querySelector('[class*="info-card"]')?.innerText ||
    document.querySelector('[class*="info-wrapper"]')?.innerText ||
    "";
  const line = String(infoText)
    .split(/\n+/)
    .map(normalizeInlineText)
    .find((text) => !isInvalidBuyinProfileName(text) && text.length <= 40);
  if (line) return line;

  const title = normalizeInlineText(document.title).replace(/[-_].*$/, "");
  return isInvalidBuyinProfileName(title) ? "" : title;
}

function collectBuyinOverview() {
  const overview = {};
  const matchItems = Array.from(
    document.querySelectorAll(
      '[class*="index-module__match-data-item"], [class*="index-module__match-data-highlight"]'
    )
  );
  overview.match = matchItems.map((element) => normalizeInlineText(element.textContent)).filter(Boolean);
  const cards = Array.from(
    document.querySelectorAll('[class*="index-module__detail-data-container"]')
  );
  overview.cards = cards.map((card) => {
    const title = card.querySelector(".card-title");
    const num = card.querySelector('[class*="index-module__detail-data-num"]');
    const desc = card.querySelector('[class*="index-module__detail-data-desc"]');
    return {
      title: normalizeInlineText(title?.textContent),
      num: normalizeInlineText(num?.textContent),
      desc: normalizeInlineText(desc?.textContent),
    };
  });
  overview.baseInfo = Array.from(
    document.querySelectorAll('[class*="auxo-dorami-info-card"]')
  )
    .map((element) => normalizeInlineText(element.textContent))
    .filter((text) => text.length > 0 && text.length < 300);
  return overview;
}

function findBuyinSceneAnalysisTab() {
  const selectors = ['[role="tab"]', "a", "button"];
  const candidates = selectors.flatMap((selector) =>
    Array.from(document.querySelectorAll(selector))
  );
  const visibleCandidates = Array.from(new Set(candidates)).filter(isVisible);
  return (
    visibleCandidates.find(
      (element) => normalizeInlineText(element.textContent) === "场景分析"
    ) ||
    visibleCandidates.find((element) =>
      normalizeInlineText(element.textContent).includes("场景分析")
    ) ||
    null
  );
}

async function waitForBuyinSceneAnalysisTab(timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const tab = findBuyinSceneAnalysisTab();
    if (tab) return tab;
    await wait(500);
  }
  return null;
}

function buyinProfileDebugText() {
  const visibleTabs = Array.from(document.querySelectorAll('[role="tab"], button'))
    .map((element) => normalizeInlineText(element.textContent))
    .filter(Boolean)
    .slice(0, 12)
    .join(" / ");
  return normalizeInlineText(
    [
      `url=${location.href}`,
      `title=${document.title}`,
      `ready=${document.readyState}`,
      `tabs=${visibleTabs || "-"}`,
      normalizeInlineText(document.body?.innerText || "").slice(0, 160),
    ].join(" | ")
  );
}

async function waitForBuyinSceneAnalysisReady(timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const pageText = normalizeInlineText(document.body?.innerText || "");
    const hasLiveSelector = Boolean(
      document.querySelector('input[type="radio"][value="2"]')
    );
    if (hasLiveSelector && pageText.includes("数据详情")) return true;
    await wait(500);
  }
  return false;
}

async function clickBuyinSceneAnalysis() {
  const tab = await waitForBuyinSceneAnalysisTab();
  if (!tab) {
    throw new Error(`未找到场景分析 tab：${buyinProfileDebugText()}`);
  }
  clickElement(tab);
  const ready = await waitForBuyinSceneAnalysisReady();
  if (!ready) {
    throw new Error(`场景分析区域未加载完成：${buyinProfileDebugText()}`);
  }
}

function findBuyinLiveSceneRadio() {
  return Array.from(document.querySelectorAll('input[type="radio"]')).find(
    (radio) =>
      radio.value === "2" &&
      normalizeInlineText(radio.closest("label")?.textContent) === "直播"
  );
}

async function selectBuyinLiveSceneType() {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 12000) {
    const radio = findBuyinLiveSceneRadio();
    if (radio?.checked) {
      await wait(1000);
      return true;
    }
    if (radio) {
      clickElement(radio.closest("label") || radio);
      await wait(2000);
      const refreshed = findBuyinLiveSceneRadio();
      if (refreshed?.checked) return true;
    }
    await wait(500);
  }
  throw new Error(`未能切换到直播场景分析：${buyinProfileDebugText()}`);
}

function buyinMetricCheckbox(value) {
  return Array.from(document.querySelectorAll('input[type="checkbox"]')).find(
    (checkbox) => checkbox.value === value
  );
}

function buyinCheckedMetricValues() {
  return BUYIN_METRIC_VALUES.filter((value) => buyinMetricCheckbox(value)?.checked);
}

async function selectBuyinTargetMetrics() {
  const clickBox = (checkbox) => {
    const label = checkbox.closest("label");
    const inner =
      checkbox.parentElement &&
      checkbox.parentElement.querySelector(".auxo-checkbox-inner");
    clickElement(label || inner || checkbox);
  };
  for (let round = 0; round < 6; round += 1) {
    let changed = 0;
    for (const value of BUYIN_METRIC_VALUES) {
      if (BUYIN_TARGET_METRICS.includes(value)) continue;
      const checkbox = buyinMetricCheckbox(value);
      if (checkbox?.checked) {
        clickBox(checkbox);
        changed += 1;
        await wait(500);
      }
    }
    for (const value of BUYIN_TARGET_METRICS) {
      const checkbox = buyinMetricCheckbox(value);
      if (checkbox && !checkbox.checked) {
        clickBox(checkbox);
        changed += 1;
        await wait(700);
      }
    }
    const checked = buyinCheckedMetricValues();
    const targetReady = BUYIN_TARGET_METRICS.every((value) => checked.includes(value));
    const extraChecked = checked.some((value) => !BUYIN_TARGET_METRICS.includes(value));
    if (targetReady && !extraChecked) break;
    if (changed === 0) break;
    await wait(500);
  }
  await wait(1500);
}

function collectBuyinSceneTable() {
  const tables = Array.from(document.querySelectorAll("table"));
  const dataTable = tables.reduce((best, table) => {
    const rows = table.querySelectorAll("tbody tr").length;
    return rows > (best ? best.rows : 0) ? { element: table, rows } : best;
  }, null);
  if (!dataTable) return { headers: [], rowCount: 0, rows: [], element: null };
  const table = dataTable.element;
  const headers = Array.from(table.querySelectorAll("thead th, th")).map((header) =>
    normalizeInlineText(header.textContent)
  );
  const rows = Array.from(table.querySelectorAll("tbody tr"))
    .map((row) =>
      Array.from(row.querySelectorAll("td")).map((cell) =>
        normalizeInlineText(cell.textContent)
      )
    )
    .filter((row) => row.length > 1 && !row.join("").includes("暂无数据"));
  return { headers, rowCount: rows.length, rows, element: table };
}

function buyinSceneTableSignature(tableData = collectBuyinSceneTable()) {
  return tableData.rows
    .map((row) => row.join("\u0001"))
    .join("\u0002");
}

function isDisabledBuyinPaginationElement(element) {
  if (!element) return true;
  const disabledScope = element.closest?.(
    '[aria-disabled="true"], .auxo-pagination-disabled, .ant-pagination-disabled, [class*="disabled"]'
  );
  return (
    element.disabled ||
    element.getAttribute("aria-disabled") === "true" ||
    element.classList.contains("auxo-pagination-disabled") ||
    /disabled/i.test(element.className || "") ||
    Boolean(disabledScope)
  );
}

function paginationScoreFromTable(pagination, tableElement) {
  if (!tableElement) return 0;
  const tableRect = tableElement.getBoundingClientRect();
  const rect = pagination.getBoundingClientRect();
  const tableCenter = (tableRect.left + tableRect.right) / 2;
  const paginationCenter = (rect.left + rect.right) / 2;
  const beforePenalty = rect.bottom < tableRect.top ? 100000 : 0;
  return (
    beforePenalty +
    Math.abs(rect.top - tableRect.bottom) +
    Math.abs(paginationCenter - tableCenter) / 10
  );
}

function buyinSceneTablePaginationScopes(tableElement = null) {
  const paginations = Array.from(
    document.querySelectorAll(
      ".auxo-pagination, .ant-pagination, [class*='pagination']"
    )
  )
    .filter(isVisible)
    .sort(
      (a, b) =>
        paginationScoreFromTable(a, tableElement) -
        paginationScoreFromTable(b, tableElement)
    );
  return paginations.length ? paginations : [document];
}

function findBuyinSceneTableNextButton(tableElement = null) {
  const scopes = buyinSceneTablePaginationScopes(tableElement);
  const selectors = [
    ".auxo-pagination-next",
    ".ant-pagination-next",
    '[title="下一页"]',
    '[aria-label="Next Page"]',
    '[aria-label*="下一页"]',
    "button",
    "li",
  ];

  for (const scope of scopes) {
    const candidates = selectors.flatMap((selector) =>
      Array.from(scope.querySelectorAll(selector))
    );
    const next = Array.from(new Set(candidates)).find((element) => {
      if (!isVisible(element)) return false;
      const text = normalizeInlineText(element.textContent);
      const label = normalizeInlineText(
        [
          element.getAttribute("aria-label"),
          element.getAttribute("title"),
          element.getAttribute("class"),
        ].join(" ")
      );
      return (
        (text === "下一页" ||
          text === ">" ||
          text === "›" ||
          /下一页|Next|pagination-next/.test(label)) &&
        !isDisabledBuyinPaginationElement(element) &&
        !isDisabledBuyinPaginationElement(closestClickable(element))
      );
    });
    if (next) return closestClickable(next);
  }
  return null;
}

function findBuyinSceneTablePageButton(tableElement = null, pageNumber = 1) {
  const scopes = buyinSceneTablePaginationScopes(tableElement);
  const itemSelectors = [
    `.auxo-pagination-item-${pageNumber}`,
    `.ant-pagination-item-${pageNumber}`,
    `[title="${pageNumber}"]`,
  ];

  for (const scope of scopes) {
    const candidates = itemSelectors.flatMap((selector) =>
      Array.from(scope.querySelectorAll(selector))
    );
    const item = Array.from(new Set(candidates)).find((element) => {
      if (!isVisible(element)) return false;
      if (/active/i.test(element.className || "")) return false;
      return normalizeInlineText(element.textContent) === String(pageNumber);
    });
    if (!item || isDisabledBuyinPaginationElement(item)) continue;
    return closestClickable(item.querySelector("a,button") || item);
  }
  return null;
}

async function waitForBuyinSceneTableChange(previousSignature, timeoutMs = 10000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    await wait(500);
    const current = buyinSceneTableSignature();
    if (current && current !== previousSignature) return true;
  }
  return false;
}

async function resetBuyinSceneTableToFirstPage() {
  const current = collectBuyinSceneTable();
  const firstButton = findBuyinSceneTablePageButton(current.element, 1);
  if (!firstButton) return false;
  const previousSignature = buyinSceneTableSignature(current);
  clickElement(firstButton);
  return waitForBuyinSceneTableChange(previousSignature, 8000);
}

async function collectBuyinSceneTablePages(maxPages = BUYIN_SCENE_TABLE_MAX_PAGES) {
  const pages = [];
  const rows = [];
  const rowKeys = new Set();
  let headers = [];

  await resetBuyinSceneTableToFirstPage();

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const current = collectBuyinSceneTable();
    if (current.headers.length) headers = current.headers;
    const newRows = current.rows.filter((row) => {
      const key = row.join("\u0001");
      if (!key || rowKeys.has(key)) return false;
      rowKeys.add(key);
      return true;
    });
    rows.push(...newRows);
    pages.push({
      pageIndex: pageIndex + 1,
      rowCount: current.rows.length,
      newRowCount: newRows.length,
    });

    const nextButton = findBuyinSceneTableNextButton(current.element);
    if (!nextButton || isDisabledBuyinPaginationElement(nextButton)) break;
    const previousSignature = buyinSceneTableSignature(current);
    clickElement(nextButton);
    const changed = await waitForBuyinSceneTableChange(previousSignature);
    if (!changed) break;
  }

  return {
    headers,
    rowCount: rows.length,
    rows,
    pageCount: pages.length,
    pages,
  };
}

async function collectBuyinProfileDetail(keyword = "", sourceProfile = {}) {
  const uid = buyinUidFromLocation();
  if (!uid) throw new Error("当前达人详情页缺少 uid");
  const sourceName = normalizeInlineText(sourceProfile.name);
  const inferredName = inferBuyinProfileName();
  const opened = {
    uid,
    profileUrl: sourceProfile.profileUrl || sourceProfile.profile_url || location.href,
    name: isInvalidBuyinProfileName(sourceName) ? inferredName : sourceName,
    summary: normalizeInlineText(sourceProfile.summary),
    followerCount: normalizeInlineText(sourceProfile.followerCount || sourceProfile.summary),
    avatar: collectBuyinProfileAvatar(sourceProfile, uid),
  };
  const overview = collectBuyinOverview();
  await clickBuyinSceneAnalysis();
  await selectBuyinLiveSceneType();
  await selectBuyinTargetMetrics();
  const sceneTable = await collectBuyinSceneTablePages();
  return {
    kind: "profile_detail",
    payload: {
      keyword: normalizeInlineText(keyword),
      opened,
      overview,
      sceneTable,
    },
  };
}

async function captureBuyinCompetitor(payload = {}) {
  if (!isBuyinPage()) throw new Error("当前页面不是 buyin 页面");
  if (isBuyinLoginPage()) {
    return {
      kind: "login_required",
      loginRequired: true,
      pageUrl: location.href,
      pageTitle: document.title,
    };
  }
  const keyword = normalizeInlineText(payload.keyword);
  const limit = 1;
  if (isBuyinDarenProfilePage()) {
    return collectBuyinProfileDetail(keyword, payload.profile || {});
  }
  if (!isBuyinDarenSquarePage()) {
    return {
      kind: "unsupported",
      pageUrl: location.href,
      pageTitle: document.title,
      message: "请打开 buyin 达人广场或达人详情页后再采集。",
    };
  }
  const searchResult = keyword
    ? await runBuyinSearch(keyword)
    : { searched: false, keyword: "" };
  const items = collectBuyinDarenList(limit);
  return {
    kind: "search_list",
    payload: {
      keyword,
      search: searchResult,
      count: items.length,
      items,
    },
  };
}

function pageMatchesTask(task = {}) {
  if (!task.qianchuanUrl) return false;
  try {
    const current = new URL(location.href);
    const target = new URL(task.qianchuanUrl);
    const currentAdId = current.searchParams.get("adId");
    const targetAdId = target.searchParams.get("adId");
    return (
      current.hostname === "qianchuan.jinritemai.com" &&
      current.hostname === target.hostname &&
      current.pathname === target.pathname &&
      Boolean(currentAdId) &&
      currentAdId === targetAdId
    );
  } catch {
    return false;
  }
}

function visibleText(element) {
  return Array.from(element.querySelectorAll("*"))
    .filter((node) => {
      const style = window.getComputedStyle(node);
      return style.display !== "none" && style.visibility !== "hidden";
    })
    .map((node) => node.textContent)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function isVisible(element) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.display !== "none" &&
    style.visibility !== "hidden"
  );
}

function cellText(cell) {
  return String(cell?.innerText || cell?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
}

function comparableText(value) {
  return String(value || "")
    .replace(/[↑↓↕▲▼△▽]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function columnsForTab(tabType) {
  return MATERIAL_COLUMNS[tabType] || DEFAULT_MATERIAL_COLUMNS;
}

function materialInfoLabelsForTab(tabType) {
  if (tabType === "live_room") return ["直播间画面"];
  if (tabType === "aigc") return ["AIGC素材", "AIGC"];
  return ["视频"];
}

function isOptionalMaterialTab(tabType) {
  return OPTIONAL_MATERIAL_TABS.has(tabType);
}

function isSummaryOnlyMaterialTab(tabType) {
  return tabType === "aigc";
}

function materialTabNotFoundMessage(tabType) {
  const label = TAB_LABELS[tabType]?.[0] || tabType;
  return `没有找到${label}标签`;
}

function isMaterialTabNotFoundError(error, tabType) {
  return String(error?.message || "").includes(materialTabNotFoundMessage(tabType));
}

function materialTabEmptyMessage(tabType) {
  const label = TAB_LABELS[tabType]?.[0] || tabType;
  return `${label}没有识别到汇总行或素材表格`;
}

function headerColumnsFromCells(cells, tabType) {
  const normalized = cells.map(comparableText);
  const findExact = (labels) => {
    const labelSet = new Set(labels.map(comparableText));
    return normalized.findIndex((text) => labelSet.has(text));
  };
  const findMatched = (labels, reject = []) => {
    const normalizedLabels = labels.map(comparableText);
    const normalizedReject = reject.map(comparableText);
    return normalized.findIndex((text) => {
      if (!text) return false;
      if (normalizedReject.some((label) => text.includes(label))) return false;
      return normalizedLabels.some((label) => text === label || text.includes(label));
    });
  };

  const detected = {};
  const assign = (key, index) => {
    if (index >= 0) detected[key] = index;
  };
  const firstFound = (...indexes) =>
    indexes.find((index) => Number.isInteger(index) && index >= 0) ?? -1;

  assign(
    "materialInfo",
    firstFound(
      findExact(materialInfoLabelsForTab(tabType)),
      findMatched(materialInfoLabelsForTab(tabType), ["素材建议", "素材追投"])
    )
  );
  assign("reviewStatus", findExact(["审核状态"]));
  assign("materialSuggestion", findExact(["素材建议"]));
  assign("tags", findExact(["标签"]));
  assign("legacyVideoData", findMatched(["视频追投(旧版数据)", "视频追投旧版数据", "视频追投"]));
  assign("chaseStatus", findExact(["素材追投"]));
  assign("videoType", findExact(["视频类型"]));
  assign("createdAt", findExact(["创建时间"]));
  assign("impressions", findMatched(["整体展现次数", "整体展示次数", "展现次数", "展示次数", "曝光次数"]));
  assign("clicks", findMatched(["整体点击次数", "点击次数"], ["点击率"]));
  assign("clickRate", findMatched(["整体点击率", "点击率"], ["点击次数"]));
  assign("conversionRate", findMatched(["整体转化率", "转化率"]));
  assign("orders", findMatched(["整体成交订单数", "成交订单数"]));
  assign("revenueShare", findMatched(["整体成交金额占比", "成交金额占比"]));
  assign("revenue", findMatched(["整体成交金额", "成交金额"], ["占比"]));
  assign("spendShare", findMatched(["整体消耗占比", "消耗占比"]));
  assign("spend", findMatched(["整体消耗(元)", "整体消耗", "消耗(元)", "消耗"], ["占比"]));
  assign("baseSpend", findMatched(["基础消耗"]));
  assign("payRoi", findMatched(["整体支付ROI", "支付ROI"]));
  assign("averageOrderValue", findMatched(["客单价"]));
  assign("costPerOrder", findMatched(["整体成交订单成本", "成交订单成本"]));
  assign("actualPayAmount", findMatched(["用户实际支付金额", "实际支付金额"]));
  assign("cpm", findMatched(["整体千次展现费用", "千次展现费用"]));
  assign("clickCost", findMatched(["整体点击单价", "点击单价"]));
  assign("thousandImpressionRevenue", findExact(["千次展现成交金额"]));
  assign("thousandImpressionOrders", findExact(["千次展现成交订单"]));
  assign("netRoi", findMatched(["净成交ROI"]));
  assign("netRevenue", findMatched(["净成交金额"]));
  assign("netOrders", findMatched(["净成交订单数"]));
  assign("netCostPerOrder", findMatched(["净成交订单成本"]));
  assign("netSettlementRate", findMatched(["净成交金额结算率"]));
  assign("oneHourRefundRate", findMatched(["1小时内退款率", "1小时退款率", "1H退款率"]));
  assign("newFans", findMatched(["新增粉丝数"]));
  assign("comments", findMatched(["直播间评论次数", "评论次数"]));
  assign("likes", findMatched(["直播间点赞次数", "点赞次数"]));

  const metricCount = Object.keys(detected).filter((key) => key !== "materialInfo").length;
  if (metricCount < 3) return null;
  return detected;
}

function headerColumnsFromRows(rows, tabType) {
  for (const row of rows) {
    const cells = row.cells || row;
    const columns = headerColumnsFromCells(cells, tabType);
    if (columns) return columns;
  }
  return null;
}

function materialInfoIndex(cells, columns) {
  const fixed = Number(columns?.materialInfo);
  if (Number.isFinite(fixed) && splitMaterialInfo(cells[fixed])) return fixed;
  return cells.findIndex((cell) => Boolean(splitMaterialInfo(cell)));
}

function splitMaterialInfo(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const match = text.match(/素材\s*ID[:：]\s*([0-9A-Za-z_-]+)/i);
  if (!match) return null;
  return {
    materialId: match[1],
    title: text.slice(0, match.index).trim(),
  };
}

function hashText(value) {
  const text = String(value || "");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function valueAt(cells, key, columns, offset = 0) {
  const index = columns?.[key];
  if (!Number.isFinite(index)) return "";
  const actualIndex = index + offset;
  if (actualIndex < 0) return "";
  return cells[actualIndex] || "";
}

function recordWithMetricCells(cells, tabType, material, offset, columnsOverride) {
  const columns = columnsOverride || columnsForTab(tabType);

  return {
    tabType,
    materialId: material.materialId,
    title: material.title,
    reviewStatus: valueAt(cells, "reviewStatus", columns, offset),
    materialSuggestion: valueAt(cells, "materialSuggestion", columns, offset),
    tags: valueAt(cells, "tags", columns, offset),
    legacyVideoData: valueAt(cells, "legacyVideoData", columns, offset),
    chaseStatus: valueAt(cells, "chaseStatus", columns, offset),
    videoType: valueAt(cells, "videoType", columns, offset),
    createdAt: valueAt(cells, "createdAt", columns, offset),
    impressions: valueAt(cells, "impressions", columns, offset),
    clicks: valueAt(cells, "clicks", columns, offset),
    clickRate: valueAt(cells, "clickRate", columns, offset),
    conversionRate: valueAt(cells, "conversionRate", columns, offset),
    orders: valueAt(cells, "orders", columns, offset),
    revenue: valueAt(cells, "revenue", columns, offset),
    revenueShare: valueAt(cells, "revenueShare", columns, offset),
    spend: valueAt(cells, "spend", columns, offset),
    spendShare: valueAt(cells, "spendShare", columns, offset),
    baseSpend: valueAt(cells, "baseSpend", columns, offset),
    cpm: valueAt(cells, "cpm", columns, offset),
    clickCost: valueAt(cells, "clickCost", columns, offset),
    payRoi: valueAt(cells, "payRoi", columns, offset),
    actualPayAmount: valueAt(cells, "actualPayAmount", columns, offset),
    averageOrderValue: valueAt(cells, "averageOrderValue", columns, offset),
    costPerOrder: valueAt(cells, "costPerOrder", columns, offset),
    thousandImpressionRevenue: valueAt(
      cells,
      "thousandImpressionRevenue",
      columns,
      offset
    ),
    thousandImpressionOrders: valueAt(
      cells,
      "thousandImpressionOrders",
      columns,
      offset
    ),
    netRoi: valueAt(cells, "netRoi", columns, offset),
    netRevenue: valueAt(cells, "netRevenue", columns, offset),
    netOrders: valueAt(cells, "netOrders", columns, offset),
    netCostPerOrder: valueAt(cells, "netCostPerOrder", columns, offset),
    netSettlementRate: valueAt(cells, "netSettlementRate", columns, offset),
    oneHourRefundRate: valueAt(cells, "oneHourRefundRate", columns, offset),
    newFans: valueAt(cells, "newFans", columns, offset),
    comments: valueAt(cells, "comments", columns, offset),
    likes: valueAt(cells, "likes", columns, offset),
    rawCells: cells,
  };
}

function recordFromVideoCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  const columns = columnsOverride;
  const infoIndex = materialInfoIndex(cells, columns);
  if (infoIndex < 0) return null;

  const material = splitMaterialInfo(cells[infoIndex]);
  if (!material) return null;
  const offset = infoIndex - Number(columns.materialInfo || 0);
  return recordWithMetricCells(cells, tabType, material, offset, columns);
}

function isSummaryOrHeaderRow(cells) {
  const text = comparableText(cells.join(" "));
  if (!text) return true;
  if (/^共\d+/.test(text) || /条记录$/.test(text)) return true;
  return /^(视频|直播间画面|操作|审核状态|素材建议|标签|创建时间|整体展现)/.test(
    text
  );
}

function cleanLiveRoomTitle(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const compact = comparableText(text);
  if (!compact || compact === "-" || compact === "—") return "";
  if (/^\d+(\.\d+)?%?$/.test(compact)) return "";
  if (/^(分析|追投|编辑|操作|审核通过|未追投|已暂停|自选投放视频)$/.test(compact)) {
    return "";
  }
  if (
    /^(直播间画面|视频|审核状态|素材建议|标签|创建时间|整体|基础|用户|成交|消耗|ROI|千次)/.test(
      compact
    )
  ) {
    return "";
  }
  if (/^共\d+/.test(compact) || /条记录$/.test(compact)) return "";
  return text;
}

function liveRoomMaterialInfo(cells, columns) {
  const idIndex = materialInfoIndex(cells, columns);
  if (idIndex >= 0) {
    const material = splitMaterialInfo(cells[idIndex]);
    if (material) return { ...material, index: idIndex, generated: false };
  }

  const fixed = Number(columns?.materialInfo);
  if (Number.isFinite(fixed)) {
    const fixedTitle = cleanLiveRoomTitle(cells[fixed]);
    if (fixedTitle) {
      return {
        index: fixed,
        materialId: `live_room:${hashText(fixedTitle)}`,
        title: fixedTitle,
        generated: true,
      };
    }
  }

  const index = cells.findIndex((cell) => cleanLiveRoomTitle(cell));
  if (index < 0) return null;
  const title = cleanLiveRoomTitle(cells[index]);
  return {
    index,
    materialId: `live_room:${hashText(title || cells.join("|"))}`,
    title,
    generated: true,
  };
}

function recordFromLiveRoomCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  if (isSummaryOrHeaderRow(cells)) return null;
  const columns = columnsOverride;
  const material = liveRoomMaterialInfo(cells, columns);
  if (!material) return null;
  const offset = material.index - Number(columns.materialInfo || 0);
  const record = recordWithMetricCells(cells, tabType, material, offset, columns);
  record.materialIdSource = material.generated ? "generated_from_live_room" : "native";
  return record;
}

function recordFromMaterialCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  if (tabType === "aigc") return null;
  if (tabType === "live_room") {
    return recordFromLiveRoomCells(cells, tabType, columnsOverride);
  }
  return recordFromVideoCells(cells, tabType, columnsOverride);
}

function rowCellsFromTable(table) {
  return Array.from(table.querySelectorAll("tbody tr, tr, [role='row'], .ovui-tr"))
    .filter(isVisible)
    .map((row) =>
      Array.from(
        row.querySelectorAll(
          "td,th,[role='cell'],[role='columnheader'],.ovui-td,.ovui-th"
        )
      ).map(cellText)
    )
    .filter((cells) => cells.some(Boolean));
}

function materialRowsFromTable(table, tabType) {
  const rows = rowCellsFromTable(table);
  const columns = headerColumnsFromRows(rows, tabType);
  if (!columns) return [];
  return rows.filter((cells) => Boolean(recordFromMaterialCells(cells, tabType, columns)));
}

function collectTableFragmentRows() {
  const rows = Array.from(document.querySelectorAll("table tr, [role='row'], .ovui-tr"))
    .filter(isVisible)
    .map((row) => {
      const rect = row.getBoundingClientRect();
      const cells = Array.from(
        row.querySelectorAll(
          "td,th,[role='cell'],[role='columnheader'],.ovui-td,.ovui-th"
        )
      )
        .map(cellText);
      return {
        cells,
        left: rect.left,
        top: rect.top,
        centerY: rect.top + rect.height / 2,
      };
    })
    .filter((row) => row.cells.some(Boolean));

  const groups = [];
  rows
    .sort((left, right) => left.centerY - right.centerY || left.left - right.left)
    .forEach((row) => {
      const group = groups.find(
        (item) => Math.abs(item.centerY - row.centerY) <= 4
      );
      if (group) {
        group.parts.push(row);
        group.centerY =
          (group.centerY * (group.parts.length - 1) + row.centerY) /
          group.parts.length;
        return;
      }
      groups.push({ centerY: row.centerY, parts: [row] });
    });

  return groups.map((group) => {
    const cells = group.parts
      .sort((left, right) => left.left - right.left)
      .flatMap((part) => part.cells);
    return {
      cells,
      partCount: group.parts.length,
      maxColumnCount: cells.length,
    };
  });
}

function recordsFromCellsRows(rows, tabType, columnsOverride = null) {
  const columns = columnsOverride || headerColumnsFromRows(rows, tabType);
  if (!columns) return [];
  return rows
    .map((row) => recordFromMaterialCells(row.cells || row, tabType, columns))
    .filter(Boolean);
}

function summaryLabelPattern(tabType) {
  if (tabType === "live_room") return /^共\s*\d+\s*(个)?(直播间画面|直播间)/;
  if (tabType === "aigc") {
    return /^(共\s*\d+\s*(个)?(AIGC素材|AIGC)|AIGC动态创意.*素材集合)$/i;
  }
  return /^共\s*\d+\s*(个)?视频/;
}

function isTabSummaryRow(cells, tabType) {
  return tabSummaryLabelIndex(cells, tabType) >= 0;
}

function tabSummaryLabelIndex(cells, tabType) {
  if (!Array.isArray(cells)) return -1;
  return cells.findIndex((cell) =>
    summaryLabelPattern(tabType).test(comparableText(cell))
  );
}

function totalItemsFromSummaryLabel(value) {
  const match = String(value || "").match(/共\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function aigcTotalItemsFromBanners() {
  const text = visibleText(document.body);
  const match = text.match(/AIGC动态创意为您提升在投素材数\s*(\d+)\s*条/);
  return match ? Number(match[1]) : null;
}

function totalItemsFromTabSummary(tabType, label) {
  const labelTotal = totalItemsFromSummaryLabel(label);
  if (Number.isFinite(labelTotal)) return labelTotal;
  if (tabType === "aigc") return aigcTotalItemsFromBanners() || 1;
  return labelTotal;
}

function isMetricLikeCell(value) {
  const text = comparableText(value);
  return /^[-—]?$/.test(text) || /^[￥¥]?\d[\d,]*(\.\d+)?%?$/.test(text);
}

function firstSummaryMetricIndex(cells, labelIndex) {
  for (let index = labelIndex + 1; index < cells.length; index += 1) {
    const value = comparableText(cells[index]);
    if (!value) continue;
    if (!isMetricLikeCell(value)) continue;

    const nextValues = cells
      .slice(index + 1, index + 5)
      .filter((cell) => comparableText(cell));
    const metricLikeNextCount = nextValues.filter(isMetricLikeCell).length;
    if (metricLikeNextCount >= 2) return index;
  }
  return -1;
}

function summaryMetricColumnsFromCells(cells, labelIndex) {
  const start = firstSummaryMetricIndex(cells, labelIndex);
  if (start < 0) return null;
  return {
    materialInfo: labelIndex,
    impressions: start,
    clicks: start + 1,
    clickRate: start + 2,
    conversionRate: start + 3,
    orders: start + 4,
    revenue: start + 5,
    revenueShare: start + 6,
    spend: start + 7,
    spendShare: start + 8,
    baseSpend: start + 9,
    payRoi: start + 10,
    costPerOrder: start + 11,
    actualPayAmount: start + 12,
    cpm: start + 13,
    clickCost: start + 14,
    netRoi: start + 20,
    netRevenue: start + 21,
    netOrders: start + 22,
    netCostPerOrder: start + 23,
    netSettlementRate: start + 24,
    oneHourRefundRate: start + 25,
  };
}

function tabSummaryFromCells(cells, tabType, columns) {
  if (!columns || !isTabSummaryRow(cells, tabType)) return null;
  const labelIndex = tabSummaryLabelIndex(cells, tabType);
  if (labelIndex < 0) return null;
  const label = String(cells[labelIndex] || "").trim();
  if (tabType === "aigc") {
    const offset = labelIndex - Number(columns.materialInfo || 0);
    const summary = recordWithMetricCells(
      cells,
      tabType,
      {
        materialId: null,
        title: label,
      },
      offset,
      columns
    );
    return {
      ...summary,
      totalItems: totalItemsFromTabSummary(tabType, label),
      label,
      rawCells: cells,
    };
  }
  const summaryColumns = summaryMetricColumnsFromCells(cells, labelIndex);
  if (!summaryColumns) return null;
  const summary = recordWithMetricCells(
    cells,
    tabType,
    {
      materialId: null,
      title: label,
    },
    0,
    summaryColumns
  );
  return {
    ...summary,
    totalItems: totalItemsFromSummaryLabel(label),
    label,
    rawCells: cells,
  };
}

function collectTabSummary(tabType) {
  const rows = collectTableFragmentRows();
  const columns =
    headerColumnsFromRows(rows, tabType) ||
    (tabType === "aigc" ? columnsForTab(tabType) : null);
  if (!columns) return null;
  for (const row of rows) {
    const cells = row.cells || row;
    const summary = tabSummaryFromCells(cells, tabType, columns);
    if (summary) return summary;
  }
  return null;
}

function collectMaterialRecords(tabType) {
  const tables = Array.from(document.querySelectorAll("table,.ovui-table"));
  const fragmentRows = collectTableFragmentRows();
  const fragmentRecords = recordsFromCellsRows(fragmentRows, tabType);
  if (fragmentRecords.length) {
    return {
      records: fragmentRecords,
      meta: {
        source: "table_fragments",
        tableCount: tables.length,
        tableIndex: null,
        rowCount: fragmentRows.length,
        maxColumnCount: fragmentRows.reduce(
          (max, row) => Math.max(max, row.maxColumnCount || 0),
          0
        ),
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };
  }

  const candidates = tables
    .map((table, tableIndex) => {
      const cellsRows = rowCellsFromTable(table);
      const columns = headerColumnsFromRows(cellsRows, tabType);
      const records = recordsFromCellsRows(cellsRows, tabType, columns);
      return {
        tableIndex,
        records,
        rowCount: cellsRows.length,
        maxColumnCount: cellsRows.reduce(
          (max, cells) => Math.max(max, cells.length),
          0
        ),
      };
    })
    .filter((candidate) => candidate.records.length);
  const best = candidates.sort(
    (left, right) => right.records.length - left.records.length
  )[0];
  // 这里不能再用整页 visible text 兜底。
  // 千川页面未加载完成或 DOM 结构不匹配时，整页文案会被误识别成素材行，
  // 造成“39 条全 0”的污染数据。宁可失败，也不要保存假数据。
  const fallbackRecords = [];
  return {
    records: best?.records || fallbackRecords,
    meta: {
      source: best ? "table" : "none",
      tableCount: tables.length,
      tableIndex: best?.tableIndex ?? null,
      rowCount: best?.rowCount || fallbackRecords.length || 0,
      maxColumnCount: best?.maxColumnCount || 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function materialRecordKey(record) {
  return [
    record.tabType || "",
    record.materialId || "",
    comparableText(record.title || ""),
  ].join("::");
}

function dedupeMaterialRecords(records) {
  const byKey = new Map();
  for (const record of records) {
    const key = materialRecordKey(record);
    if (!key.replace(/:/g, "")) continue;
    if (!byKey.has(key)) {
      byKey.set(key, record);
    }
  }
  return Array.from(byKey.values());
}

function materialPageSignature(records) {
  return records.map(materialRecordKey).join("|");
}

function paginationRoot() {
  return (
    Array.from(document.querySelectorAll(".oc-table-pagination,.ovui-pagination"))
      .filter(isVisible)
      .at(-1) || document
  );
}

function isDisabledPaginationControl(element) {
  if (!element) return true;
  const ariaDisabled = String(element.getAttribute?.("aria-disabled") || "");
  const className = String(element.className || "");
  return Boolean(
    element.disabled ||
      ariaDisabled === "true" ||
      /disabled|disable|forbid|ban/i.test(className) ||
      element.closest?.("[disabled],[aria-disabled='true'],[class*='disabled']")
  );
}

function pageNumberFromElement(element) {
  const text = comparableText(cellText(element));
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

function currentMaterialPageNumber() {
  const root = paginationRoot();
  const active = Array.from(
    root.querySelectorAll(
      ".ovui-page-turner__item-active,[class*='page'][class*='active'],[aria-current='page']"
    )
  )
    .filter(isVisible)
    .map(pageNumberFromElement)
    .find((value) => Number.isInteger(value));
  return active || 1;
}

function nextMaterialPageButton() {
  const root = paginationRoot();
  const current = currentMaterialPageNumber();
  const candidates = Array.from(
    root.querySelectorAll("button,a,[role='button'],.ovui-page-turner__item")
  ).filter((element) => isVisible(element) && !isDisabledPaginationControl(element));
  const nextNumber = candidates.find(
    (element) => pageNumberFromElement(element) === current + 1
  );
  if (nextNumber) return nextNumber;

  return candidates.find((element) => {
    const text = comparableText(
      [
        cellText(element),
        element.getAttribute?.("aria-label"),
        element.getAttribute?.("title"),
        element.className,
      ].join(" ")
    ).toLowerCase();
    return (
      /下一页|下一|next|pageright|right|arrowright/.test(text) ||
      text === ">" ||
      text === "›" ||
      text === "»"
    );
  });
}

async function clickMaterialPage(pageNumber) {
  const root = paginationRoot();
  const target = Array.from(
    root.querySelectorAll("button,a,[role='button'],.ovui-page-turner__item")
  )
    .filter(isVisible)
    .find((element) => pageNumberFromElement(element) === pageNumber);
  if (!target) return false;
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  return true;
}

async function clickNextMaterialPage() {
  const beforePage = currentMaterialPageNumber();
  const target = nextMaterialPageButton();
  if (!target) {
    return {
      moved: false,
      reason: "no_next_page_control",
      beforePage,
      afterPage: beforePage,
    };
  }
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  const afterPage = currentMaterialPageNumber();
  return {
    moved: true,
    reason: afterPage === beforePage ? "clicked_next_but_page_number_unchanged" : "",
    beforePage,
    afterPage,
  };
}

function findClickableByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      "button,a,[role='tab'],[role='button'],th,td,span,div"
    )
  ).filter(isVisible);
  return (
    candidates.find((element) =>
      labels.some((label) => cellText(element) === label)
    ) ||
    candidates.find((element) =>
      labels.some((label) => cellText(element).includes(label))
    )
  );
}

function findMaterialTypeTabByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      ".ovui-radio-group .ovui-radio-item,.ovui-radio-item,[role='tab'],[role='radio']"
    )
  ).filter(isVisible);
  const matches = (element) => {
    const text = comparableText(cellText(element));
    return labels.some((label) => text === comparableText(label));
  };
  return candidates.find(matches) || null;
}

function activeMaterialTypeTabText() {
  const active = Array.from(
    document.querySelectorAll(
      ".ovui-radio-item--checked,.ovui-radio-item[aria-checked='true'],[role='tab'][aria-selected='true'],[role='radio'][aria-checked='true']"
    )
  ).find(isVisible);
  return comparableText(cellText(active));
}

async function clickMaterialTypeTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  const normalizedLabels = labels.map(comparableText);
  const activeText = activeMaterialTypeTabText();
  if (normalizedLabels.includes(activeText)) return true;

  const target = findMaterialTypeTabByText(labels);
  if (!target) return false;
  target.click();
  await wait(1000);

  const nextActiveText = activeMaterialTypeTabText();
  return normalizedLabels.includes(nextActiveText);
}

async function clickByText(labels) {
  const target = findClickableByText(labels);
  if (!target) return false;
  target.click();
  await wait(900);
  return true;
}

const DASHBOARD_MODULE_FULLSCREEN_ICON = 'iconpark-icon[name="oc-icon-full-screen"]';
const DASHBOARD_MODULE_EXIT_FULLSCREEN_ICON = 'iconpark-icon[name="oc-icon-off-screen"]';

function isDashboardPageLevelControl(element) {
  return Boolean(
    element?.closest?.(
      ".header-op,.op-item,.board-common-button,[class*='header-op']"
    )
  );
}

function dashboardModuleIconControl(icon) {
  if (!isVisible(icon) || isDashboardPageLevelControl(icon)) return null;
  const control =
    icon.closest?.(".board-common-icon-container-content") ||
    icon.closest?.(".board-common-icon-container") ||
    icon.closest?.(".custom-icon-op-wrapper") ||
    icon;
  if (!isVisible(control) || isDashboardPageLevelControl(control)) return null;
  return control;
}

function dashboardModuleIconControls(selector) {
  return Array.from(document.querySelectorAll(selector))
    .map((icon) => {
      const control = dashboardModuleIconControl(icon);
      if (!control) return null;
      const rect = control.getBoundingClientRect();
      return { element: control, rect };
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        left.rect.top - right.rect.top ||
        right.rect.left - left.rect.left
    );
}

function dashboardModuleFullscreenButton() {
  const [candidate] = dashboardModuleIconControls(DASHBOARD_MODULE_FULLSCREEN_ICON);
  if (!candidate) return null;
  return {
    element: candidate.element,
    strategy: "module-icon:oc-icon-full-screen:first-visible",
  };
}

function dashboardModuleExitFullscreenButtons() {
  return dashboardModuleIconControls(DASHBOARD_MODULE_EXIT_FULLSCREEN_ICON);
}

function clickElementAtCenter(element) {
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const target = document.elementFromPoint(x, y) || element;
  const pointerEvents = ["pointerover", "pointermove", "pointerdown", "pointerup"];
  pointerEvents.forEach((eventName) => {
    const EventConstructor = window.PointerEvent || window.MouseEvent;
    target.dispatchEvent(
      new EventConstructor(eventName, {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: x,
        clientY: y,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: 0,
        buttons: eventName === "pointerdown" ? 1 : 0,
      })
    );
  });
  ["mouseover", "mousemove", "mousedown", "mouseup", "click"].forEach(
    (eventName) => {
      target.dispatchEvent(
        new MouseEvent(eventName, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX: x,
          clientY: y,
          button: 0,
          buttons: eventName === "mousedown" ? 1 : 0,
        })
      );
    }
  );
}

function isDashboardModuleFullscreenLike() {
  return dashboardModuleExitFullscreenButtons().length > 0;
}

async function waitForDashboardModuleFullscreen(attempts = 12) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (isDashboardModuleFullscreenLike()) return true;
    await wait(300);
  }
  return false;
}

function reloadPageAfterCapture(delayMs = 1200) {
  window.setTimeout(() => {
    window.location.reload();
  }, delayMs);
  return {
    reloadScheduled: true,
    delayMs,
  };
}

async function enterDashboardFullscreen() {
  if (!isQianchuanDashboardPage()) {
    throw new Error("请先打开千川大屏页面。");
  }
  if (isDashboardModuleFullscreenLike()) {
    return {
      clicked: false,
      alreadyFullscreen: true,
      strategy: "module-icon:already-fullscreen",
      moduleFullscreenLike: true,
    };
  }

  const target = dashboardModuleFullscreenButton();
  if (!target?.element) {
    throw new Error(
      "没有找到千川大屏数据模块内的「全屏」按钮：需要可见的 iconpark-icon[name='oc-icon-full-screen']，且不能是页面右上角全屏。"
    );
  }
  clickElementAtCenter(target.element);
  const moduleFullscreenLike = await waitForDashboardModuleFullscreen();
  if (!moduleFullscreenLike) {
    throw new Error(
      `已点击千川大屏数据模块全屏按钮，但没有检测到 oc-icon-off-screen，策略：${target.strategy}`
    );
  }
  return {
    clicked: true,
    strategy: target.strategy,
    moduleFullscreenLike,
  };
}

async function waitForRecords(tabType, attempts = 12) {
  let latest = {
    ...collectMaterialRecords(tabType),
    tabSummary: collectTabSummary(tabType),
  };
  let previousSignature = "";
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = collectMaterialRecords(tabType);
    const tabSummary = collectTabSummary(tabType);
    latest = {
      ...result,
      tabSummary,
    };

    const hasData = result.records.length || tabSummary;
    const signature = hasData
      ? materialTableStableSignature(result.records, tabSummary)
      : "";
    if (signature && signature === previousSignature) return latest;

    previousSignature = signature;
    await wait(hasData ? MATERIAL_TABLE_STABLE_INTERVAL_MS : 500);
  }
  return latest;
}

function materialTableStableSignature(records = [], tabSummary = null) {
  const summaryCells = Array.isArray(tabSummary?.rawCells)
    ? tabSummary.rawCells.join("|")
    : "";
  const recordSignature = records
    .slice(0, 8)
    .map((record) =>
      [
        record.materialId,
        record.title,
        record.impressions,
        record.clicks,
        record.orders,
        record.revenue,
        record.spend,
      ].join(":")
    )
    .join("|");
  return `${records.length}:${summaryCells}:${recordSignature}`;
}

async function collectAllMaterialPages(tabType) {
  const collectedRecords = [];
  const pages = [];
  let tabSummary = null;
  let previousSignature = "";
  let stopReason = "";
  const maxPages = 20;

  if (isSummaryOnlyMaterialTab(tabType)) {
    const result = await waitForRecords(tabType, MATERIAL_TABLE_STABLE_ATTEMPTS);
    const summary = result.tabSummary || collectTabSummary(tabType);
    return {
      records: [],
      tabSummary: summary,
      meta: {
        source: "summary_only",
        pageCount: 1,
        pages: [
          {
            page: 1,
            recordCount: 0,
            hasTabSummary: Boolean(summary),
            source: result.meta?.source || "",
          },
        ],
        stopReason: "summary_only_tab",
        tableCount: result.meta?.tableCount,
        tableIndex: result.meta?.tableIndex ?? null,
        rowCount: result.meta?.rowCount || 0,
        maxColumnCount: result.meta?.maxColumnCount || 0,
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };
  }

  await clickMaterialPage(1);

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const currentPage = currentMaterialPageNumber();
    const result = await waitForRecords(tabType, MATERIAL_TABLE_STABLE_ATTEMPTS);
    const records = result.records || [];
    const signature = materialPageSignature(records);
    const summary = result.tabSummary || collectTabSummary(tabType);
    if (!tabSummary && summary) tabSummary = summary;

    pages.push({
      page: currentPage,
      recordCount: records.length,
      source: result.meta?.source || "",
      signature,
    });
    collectedRecords.push(...records);

    if (pageIndex > 0 && signature && signature === previousSignature) {
      stopReason = "duplicated_page_signature";
      break;
    }
    previousSignature = signature;

    const moveResult = await clickNextMaterialPage();
    pages[pages.length - 1].nextPage = moveResult;
    if (!moveResult.moved) {
      stopReason = moveResult.reason || "no_next_page";
      break;
    }
  }
  if (!stopReason && pages.length >= maxPages) {
    stopReason = "max_pages_reached";
  }

  return {
    records: dedupeMaterialRecords(collectedRecords),
    tabSummary,
    meta: {
      source: "all_pages",
      pageCount: pages.length,
      pages,
      stopReason,
      tableCount: pages.length ? undefined : 0,
      rowCount: collectedRecords.length,
      maxColumnCount: 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

let statusPanelHideTimer = null;
let statusPanelVersion = 0;

function ensureStatusPanel() {
  let panel = document.getElementById("qianchuan-material-capture-status");
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "qianchuan-material-capture-status";
  panel.style.cssText = [
    "position: fixed",
    "right: 16px",
    "bottom: 16px",
    "z-index: 2147483647",
    "max-width: 360px",
    "padding: 12px 14px",
    "border-radius: 12px",
    "box-shadow: 0 16px 36px rgba(15, 23, 42, .18)",
    "background: #14213d",
    "color: white",
    "font-size: 13px",
    "line-height: 1.6",
    "cursor: pointer",
    "opacity: 1",
    "transform: translateY(0)",
    "transition: opacity .2s ease, transform .2s ease",
    "font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
  ].join(";");
  panel.title = "点击关闭";
  panel.addEventListener("click", () => hideStatusPanel(statusPanelVersion));
  document.documentElement.appendChild(panel);
  return panel;
}

function hideStatusPanel(version = statusPanelVersion) {
  const panel = document.getElementById("qianchuan-material-capture-status");
  if (!panel || version !== statusPanelVersion) return;
  panel.style.opacity = "0";
  panel.style.transform = "translateY(8px)";
  window.setTimeout(() => {
    if (version === statusPanelVersion) panel.remove();
  }, 220);
}

function setStatus(message, tone = "info") {
  statusPanelVersion += 1;
  if (statusPanelHideTimer) {
    window.clearTimeout(statusPanelHideTimer);
    statusPanelHideTimer = null;
  }
  const panel = ensureStatusPanel();
  panel.textContent = message;
  panel.style.background = tone === "error" ? "#991b1b" : tone === "success" ? "#047857" : "#14213d";
  panel.style.opacity = "1";
  panel.style.transform = "translateY(0)";

  const currentVersion = statusPanelVersion;
  const hideDelayMs = tone === "error" ? 12000 : tone === "success" ? 6000 : 10000;
  statusPanelHideTimer = window.setTimeout(
    () => hideStatusPanel(currentVersion),
    hideDelayMs
  );
}

async function captureTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  setStatus(`正在切换到${labels[0]}...`);
  await clickByText(["素材"]);
  const tabClicked = await clickMaterialTypeTab(tabType);
  if (!tabClicked) {
    throw new Error(materialTabNotFoundMessage(tabType));
  }
  setStatus(`正在按当前表格顺序读取${labels[0]}全量分页数据...`);
  const table = await collectAllMaterialPages(tabType);
  const records = table.records;
  return {
    tabType,
    records,
    tabSummary: table.tabSummary,
    rawPayload: {
      pageUrl: location.href,
      pageTitle: document.title,
      tabType,
      tableCount: table.meta.tableCount,
      tableIndex: table.meta.tableIndex,
      rowCount: table.meta.rowCount,
      maxColumnCount: table.meta.maxColumnCount,
      source: table.meta.source,
      recordCount: records.length,
      tabSummary: table.tabSummary,
      pages: table.meta.pages || [],
      pageCount: table.meta.pageCount || 1,
      stopReason: table.meta.stopReason || "",
      capturedAt: new Date().toISOString(),
      pageScope: "all_pages",
      collectionMode: "all_pages_natural_order",
      sortBy: "current_table_order",
      uploadedBy: "qianchuan-material-capture-extension",
    },
  };
}

async function runPendingCapture() {
  if (captureRunning) return;
  captureRunning = true;
  let task = null;

  try {
    const response = await sendRuntimeMessage({
      type: "EXECUTOR_CLAIM_TASK",
      payload: {
        pageUrl: location.href,
        pageTitle: document.title,
      },
    });
    task = response.task;
    if (!task?.id || task.id === lastCompletedTaskId) {
      captureRunning = false;
      return;
    }
    if (!pageMatchesTask(task)) {
      if (task.qianchuanUrl) {
        setStatus("已领取任务，正在切换到对应千川推广页...");
        location.href = task.qianchuanUrl;
        return;
      }
      await sendRuntimeMessage({
        type: "EXECUTOR_FAIL_TASK",
        payload: {
          taskId: task.id,
          errorCode: "page_mismatch",
          errorMessage: "当前页面与采集任务不匹配",
          pageUrl: location.href,
          pageTitle: document.title,
        },
      });
      captureRunning = false;
      return;
    }

    const sheet = task.sheet || {};
    setStatus(
      `开始抓取：${sheet.roomName || ""} · ${sheet.accountName || ""} · ${sheet.hostName || ""}`
    );
    const tabs = Array.isArray(task.tabs) && task.tabs.length
      ? task.tabs
      : ["live_room", "video", "aigc"];
    const capturedTabs = [];
    const tabLogs = [];

    for (const tabType of tabs) {
      try {
        const captured = await captureTab(tabType);
        if (!captured.records.length && !captured.tabSummary) {
          const errorMessage = materialTabEmptyMessage(tabType);
          tabLogs.push({
            tabType,
            status: isOptionalMaterialTab(tabType) ? "empty" : "failed",
            recordCount: 0,
            errorMessage,
          });
          if (isOptionalMaterialTab(tabType)) {
            setStatus(`${errorMessage}，已记为空数据。`);
            continue;
          }
          throw new Error(errorMessage);
        }
        capturedTabs.push(captured);
        tabLogs.push({
          tabType,
          status: "succeeded",
          recordCount: captured.records.length,
          hasTabSummary: Boolean(captured.tabSummary),
        });
      } catch (error) {
        if (isOptionalMaterialTab(tabType)) {
          const status = isMaterialTabNotFoundError(error, tabType) ? "skipped" : "failed";
          tabLogs.push({
            tabType,
            status,
            recordCount: 0,
            errorMessage: error.message || "可选素材区域采集失败",
          });
          setStatus(
            status === "skipped"
              ? `${error.message || "可选素材区域不存在"}，已记为跳过。`
              : `${error.message || "可选素材区域采集失败"}，已记为失败。`
          );
          continue;
        }
        throw error;
      }
    }
    if (!capturedTabs.length) throw new Error("没有识别到可上传的素材表格");

    setStatus("素材数据已读取，正在上传...");
    const uploadResponse = await sendRuntimeMessage({
      type: "EXECUTOR_UPLOAD_TASK",
      payload: {
        taskId: task.id,
        pageUrl: location.href,
        pageTitle: document.title,
        payload: {
          tabs: capturedTabs,
          rawPayload: {
            pageUrl: location.href,
            pageTitle: document.title,
            uploadedAt: new Date().toISOString(),
            requestedTabs: tabs,
            capturedTabs: tabLogs
              .filter((tab) => tab.status === "succeeded")
              .map((tab) => tab.tabType),
            emptyTabs: tabLogs
              .filter((tab) => tab.status === "empty")
              .map((tab) => tab.tabType),
            skippedTabs: tabLogs
              .filter((tab) => tab.status === "skipped")
              .map((tab) => tab.tabType),
            failedTabs: tabLogs
              .filter((tab) => tab.status === "failed")
              .map((tab) => tab.tabType),
            tabLogs,
          },
        },
      },
    });
    const batchCount = uploadResponse.data?.batches?.length || capturedTabs.length;
    setStatus(`上传成功：${batchCount} 个素材区域已保存。`, "success");
    lastCompletedTaskId = task.id;
  } catch (error) {
    if (task?.id) {
      await sendRuntimeMessage({
        type: "EXECUTOR_FAIL_TASK",
        payload: {
          taskId: task.id,
          errorCode: "capture_failed",
          errorMessage: error.message || "素材抓取失败",
          pageUrl: location.href,
          pageTitle: document.title,
        },
      }).catch(() => {});
    }
    setStatus(
      `${error.message || "素材抓取失败"}。已记录到系统，请在素材页查看失败原因。`,
      "error"
    );
  } finally {
    captureRunning = false;
  }
}

function collectFromTables(tabType = "video") {
  const result = collectMaterialRecords(tabType);
  return {
    records: result.records,
    tabSummary: collectTabSummary(tabType),
    meta: {
      ...result.meta,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function fieldCompleteness(records = []) {
  const fields = [
    "materialId",
    "title",
    "impressions",
    "clicks",
    "orders",
    "revenue",
    "spend",
    "payRoi",
    "averageOrderValue",
    "costPerOrder",
    "thousandImpressionRevenue",
    "thousandImpressionOrders",
  ];
  if (!records.length) return 0;
  const filled = records.reduce(
    (sum, record) =>
      sum +
      fields.filter((field) => {
        const value = record[field];
        return value !== null && value !== undefined && String(value).trim() !== "";
      }).length,
    0
  );
  return Number((filled / (records.length * fields.length)).toFixed(4));
}

async function runMaterialCaptureLab({
  executorInstanceId = "",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
  tabs = ["live_room", "video", "aigc"],
} = {}) {
  if (!isQianchuanMaterialPage()) {
    throw new Error("请先打开千川推广详情页，再执行页面采集。");
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();
  const tabResults = [];

  try {
    for (const tabType of tabs) {
      const tabLabel = TAB_LABELS[tabType]?.[0] || tabType;
      const optionalTab = isOptionalMaterialTab(tabType);
      try {
        const captured = await captureTab(tabType);
        const records = captured.records || [];
        const hasTabData = records.length > 0 || Boolean(captured.tabSummary);
        tabResults.push({
          tabType,
          status: hasTabData ? "succeeded" : optionalTab ? "empty" : "failed",
          recordCount: records.length,
          fieldCompleteness: fieldCompleteness(records),
          records,
          tabSummary: captured.tabSummary || null,
          meta: captured.rawPayload || {},
          rawPayload: captured.rawPayload || {},
          errorMessage: hasTabData
            ? ""
            : optionalTab
              ? materialTabEmptyMessage(tabType)
              : materialTabEmptyMessage(tabType),
        });
      } catch (error) {
        const optionalStatus =
          optionalTab && isMaterialTabNotFoundError(error, tabType)
            ? "skipped"
            : "failed";
        tabResults.push({
          tabType,
          status: optionalTab ? optionalStatus : "failed",
          recordCount: 0,
          fieldCompleteness: 0,
          records: [],
          meta: {
            pageUrl: location.href,
            pageTitle: document.title,
            capturedAt: new Date().toISOString(),
          },
          errorMessage: optionalTab
            ? error.message || "采集失败"
            : error.message || "采集失败",
        });
      }
    }

    const failedTabs = tabResults.filter((tab) => tab.status === "failed");
    const skippedTabs = tabResults.filter((tab) => tab.status === "skipped");
    const emptyTabs = tabResults.filter((tab) => tab.status === "empty");
    const totalRecords = tabResults.reduce((sum, tab) => sum + tab.recordCount, 0);
    const hasCapturedData = tabResults.some(
      (tab) => tab.recordCount > 0 || Boolean(tab.tabSummary)
    );
    const runStatus = hasCapturedData ? "succeeded" : "failed";
    const finishedAt = new Date();
    const payload = {
      pageUrl: location.href,
      pageTitle: document.title,
      triggerType,
      intervalMs,
      status: runStatus,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
      tabs: tabResults,
      requestedTabs: tabs,
      capturedTabs: tabResults
        .filter((tab) => tab.status === "succeeded")
        .map((tab) => tab.tabType),
      emptyTabs: emptyTabs.map((tab) => tab.tabType),
      skippedTabs: skippedTabs.map((tab) => tab.tabType),
      failedTabs: failedTabs.map((tab) => tab.tabType),
      errorCode: failedTabs.length
        ? runStatus === "succeeded"
          ? "tab_capture_partial"
          : "tab_capture_failed"
        : "",
      errorMessage: failedTabs.map((tab) => tab.errorMessage).filter(Boolean).join("；"),
      roomName,
      accountName,
      uploadedAt: finishedAt.toISOString(),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "formal_capture",
        executorInstanceId,
        profileId: "qianchuan_material",
        roomName,
        accountName,
        scheduleMode,
        scheduleMinute,
        requestedTabs: tabs,
        capturedTabs: tabResults
          .filter((tab) => tab.status === "succeeded")
          .map((tab) => tab.tabType),
        emptyTabs: emptyTabs.map((tab) => tab.tabType),
        skippedTabs: skippedTabs.map((tab) => tab.tabType),
        failedTabs: failedTabs.map((tab) => tab.tabType),
        tabLogs: tabResults.map((tab) => ({
          tabType: tab.tabType,
          status: tab.status,
          recordCount: tab.recordCount,
          hasTabSummary: Boolean(tab.tabSummary),
          errorMessage: tab.errorMessage || "",
          source: tab.meta?.source || "",
          pageCount: tab.meta?.pageCount || 0,
          rowCount: tab.meta?.rowCount || 0,
          maxColumnCount: tab.meta?.maxColumnCount || 0,
          stopReason: tab.meta?.stopReason || "",
          pages: tab.meta?.pages || [],
        })),
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };

    await sendRuntimeMessage({
      type: "FORMAL_CAPTURE_UPLOAD",
      payload,
    });
    setStatus(
      failedTabs.length
        ? `采集完成：已抓到 ${totalRecords} 条；未识别 ${failedTabs.length} 个区域。`
        : skippedTabs.length
          ? `采集成功：${totalRecords} 条记录；已跳过 ${skippedTabs.length} 个可选区域。`
        : `采集成功：${totalRecords} 条记录。`,
      runStatus === "succeeded" ? "success" : "error"
    );
    return payload;
  } finally {
    labRunning = false;
  }
}

const SCREENSHOT_CAPTURE_PROFILES = {
  qianchuan_dashboard: {
    label: "千川大屏",
    tabType: "dashboard_screenshot",
    isCurrentPage: isQianchuanDashboardPage,
    prepareStatus: "正在尝试进入千川大屏模式...",
    captureStatus: "正在保存千川大屏截图到本地...",
    afterSuccess: () => {
      setStatus("千川大屏截图已上传，页面即将刷新以恢复下次采集入口。", "success");
      return reloadPageAfterCapture();
    },
    prepare: async () => {
      try {
        return await enterDashboardFullscreen();
      } catch (error) {
        const message = error.message || "千川页面全屏按钮未生效";
        throw new Error(`${message}，已停止截图。`);
      }
    },
  },
  compass_live_dashboard: {
    label: "直播大屏",
    tabType: "live_dashboard_screenshot",
    isCurrentPage: isCompassLiveDashboardPage,
    prepareStatus: "正在准备直播大屏截图...",
    captureStatus: "正在保存直播大屏截图到本地...",
    prepare: async () => ({
      clicked: false,
      strategy: "direct-screenshot",
    }),
  },
};

function screenshotUploadStatusMessage(uploadResult, filename) {
  const attachment = uploadResult?.data?.screenshotAttachment || uploadResult?.data;
  if (attachment?.status === "attached") {
    return {
      tone: "success",
      message: `截图已保存本地，并已归档到${attachment.targetLabel || "数据单"} #${attachment.sheetId}。`,
    };
  }
  if (attachment?.status === "skipped") {
    const reason =
      attachment.reason === "missing_scope"
        ? "执行器没有绑定直播间和账号，无法安全匹配排班数据单，未调用 OCR"
        : attachment.reason === "no_match"
          ? "上传时间未匹配到排班结束时间 ±5 分钟内的数据单，未调用 OCR"
          : attachment.reason === "ambiguous"
            ? "匹配到多个候选排班，未调用 OCR"
            : "当前页面未进入 OCR 归档范围";
    return {
      tone: attachment.reason === "no_match" ? "success" : "error",
      message: `截图已保存本地并上传系统：${reason}。`,
    };
  }
  if (attachment?.status === "failed") {
    return {
      tone: "error",
      message: `截图已保存本地，但自动归档失败：${attachment.errorMessage || attachment.reason || "未知错误"}。`,
    };
  }
  return {
    tone: "success",
    message: `截图已保存到本地：${filename || "Downloads"}。`,
  };
}

async function runScreenshotCaptureLab({
  profileId,
  executorInstanceId = "",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
} = {}) {
  const profile = SCREENSHOT_CAPTURE_PROFILES[profileId];
  if (!profile) {
    throw new Error("未知截图页面类型。");
  }
  if (!profile.isCurrentPage()) {
    throw new Error(`请先打开${profile.label}页面，再执行截图采集。`);
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();

  try {
    setStatus(profile.prepareStatus);
    const prepareResult = await profile.prepare();
    setStatus(profile.captureStatus);
    const screenshotResponse = await sendRuntimeMessage({
      type: "CAPTURE_SCREENSHOT_DOWNLOAD",
      payload: {
        executorInstanceId,
        profileId,
        roomName,
        accountName,
        pageUrl: location.href,
        pageTitle: document.title,
        triggerType,
        startedAt: startedAt.toISOString(),
      },
    });
    const finishedAt = new Date();
    const screenshot = screenshotResponse.data || {};
    const payload = {
      pageUrl: location.href,
      pageTitle: document.title,
      triggerType,
      intervalMs,
      status: "succeeded",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
      tabs: [
        {
          tabType: profile.tabType,
          status: "succeeded",
          recordCount: 1,
          fieldCompleteness: 1,
          records: [],
          meta: {
            ...screenshot,
            prepare: prepareResult,
          },
          errorMessage: "",
        },
      ],
      summary: {
        status: "succeeded",
        tabCount: 1,
        durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
        failedTabs: 0,
        totalRecords: 1,
        succeededTabs: 1,
        averageFieldCompleteness: 1,
      },
      errorCode: "",
      errorMessage: "",
      roomName,
      accountName,
      uploadedAt: finishedAt.toISOString(),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "formal_capture",
        executorInstanceId,
        profileId,
        roomName,
        accountName,
        scheduleMode,
        scheduleMinute,
        screenshot,
      },
    };

    let uploadResult = null;
    try {
      uploadResult = await sendRuntimeMessage({
        type: "FORMAL_CAPTURE_UPLOAD",
        payload,
      });
    } catch (error) {
      const uploadErrorMessage = error.message || "上传系统失败";
      payload.status = "failed";
      payload.errorCode = "formal_capture_upload_failed";
      payload.errorMessage = `截图已保存本地，但上传/归档失败：${uploadErrorMessage}`;
      payload.summary = {
        ...payload.summary,
        status: "failed",
        failedTabs: 1,
        succeededTabs: 0,
      };
      payload.tabs = payload.tabs.map((tab) => ({
        ...tab,
        status: "failed",
        errorMessage: payload.errorMessage,
      }));
      payload.rawPayload = {
        ...payload.rawPayload,
        screenshotSavedLocally: true,
        uploadErrorMessage,
      };
      setStatus(payload.errorMessage, "error");
      return payload;
    }
    const uploadStatus = screenshotUploadStatusMessage(
      uploadResult,
      screenshot.filename
    );
    setStatus(uploadStatus.message, uploadStatus.tone);
    const afterSuccessResult =
      typeof profile.afterSuccess === "function"
        ? profile.afterSuccess({ uploadResult, screenshot, payload })
        : null;
    if (afterSuccessResult) {
      payload.rawPayload.afterSuccess = afterSuccessResult;
    }
    return payload;
  } finally {
    labRunning = false;
  }
}

async function runDashboardScreenshotLab(options = {}) {
  return runScreenshotCaptureLab({
    ...options,
    profileId: "qianchuan_dashboard",
  });
}

async function runCompassLiveDashboardScreenshotLab(options = {}) {
  return runScreenshotCaptureLab({
    ...options,
    profileId: "compass_live_dashboard",
  });
}

async function runCaptureLab({
  executorInstanceId = "",
  profileId = "qianchuan_material",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
  tabs = ["live_room", "video", "aigc"],
} = {}) {
  if (profileId === "qianchuan_dashboard") {
    return runDashboardScreenshotLab({
      executorInstanceId,
      roomName,
      accountName,
      triggerType,
      intervalMs,
      scheduleMode,
      scheduleMinute,
    });
  }
  if (profileId === "compass_live_dashboard") {
    return runCompassLiveDashboardScreenshotLab({
      executorInstanceId,
      roomName,
      accountName,
      triggerType,
      intervalMs,
      scheduleMode,
      scheduleMinute,
    });
  }
  return runMaterialCaptureLab({
    executorInstanceId,
    roomName,
    accountName,
    triggerType,
    intervalMs,
    scheduleMode,
    scheduleMinute,
    tabs,
  });
}

function postDashboardBridgeResponse(requestId, response) {
  window.postMessage(
    {
      source: EXTENSION_BRIDGE_SOURCE,
      requestId,
      ...response,
    },
    "*"
  );
}

function setupDashboardBridge() {
  if (!isWorkbenchCompetitorPage()) return;
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data || {};
    if (data.source !== DASHBOARD_BRIDGE_SOURCE || !data.type || !data.requestId) {
      return;
    }
    sendRuntimeMessage({
      type: data.type,
      payload: data.payload || {},
    })
      .then((response) => postDashboardBridgeResponse(data.requestId, response))
      .catch((error) =>
        postDashboardBridgeResponse(data.requestId, {
          ok: false,
          error: error.message || "插件调用失败",
        })
      );
  });
}

setupDashboardBridge();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "QIANCHUAN_CAPTURE_SCRIPT_PING") {
    sendResponse({
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      isCapturePage: isQianchuanCapturePage(),
      isBuyinPage: isBuyinPage(),
    });
    return true;
  }

  if (message?.type === "BUYIN_COMPETITOR_PING") {
    sendResponse({
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      isBuyinPage: isBuyinPage(),
      isBuyinDarenSquarePage: isBuyinDarenSquarePage(),
      isBuyinDarenProfilePage: isBuyinDarenProfilePage(),
      isLoginPage: isBuyinPage() && isBuyinLoginPage(),
    });
    return true;
  }

  if (message?.type === "BUYIN_COMPETITOR_CAPTURE") {
    captureBuyinCompetitor(message.payload || {})
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "同行采集失败" })
      );
    return true;
  }

  if (message?.type === "EXECUTOR_RUN_NOW") {
    runPendingCapture()
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "执行失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_RUN_ONCE") {
    runCaptureLab({
      triggerType: "manual",
      executorInstanceId: message.payload?.executorInstanceId || "",
      profileId: message.payload?.profileId || "qianchuan_material",
      roomName: message.payload?.roomName || "",
      accountName: message.payload?.accountName || "",
      intervalMs: message.payload?.intervalMs || null,
      scheduleMode: message.payload?.scheduleMode || null,
      scheduleMinute: message.payload?.scheduleMinute ?? null,
      tabs: message.payload?.tabs || ["live_room", "video", "aigc"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "采集失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_RUN_SCHEDULED") {
    runCaptureLab({
      triggerType: "scheduled",
      executorInstanceId: message.payload?.executorInstanceId || "",
      profileId: message.payload?.profileId || "qianchuan_material",
      roomName: message.payload?.roomName || "",
      accountName: message.payload?.accountName || "",
      intervalMs: message.payload?.intervalMs || AUTO_CAPTURE_INTERVAL_MS,
      scheduleMode: message.payload?.scheduleMode || null,
      scheduleMinute: message.payload?.scheduleMinute ?? null,
      tabs: message.payload?.tabs || ["live_room", "video", "aigc"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "定时采集失败" })
      );
    return true;
  }

  if (message?.type !== "QIANCHUAN_COLLECT_MATERIALS") return false;

  try {
    const tabType = message.tabType || "video";
    const result = collectFromTables(tabType);
    sendResponse({
      ok: true,
      tabType,
      records: result.records,
      tabSummary: result.tabSummary || null,
      meta: result.meta,
    });
  } catch (error) {
    sendResponse({
      ok: false,
      error: error.message || "采集失败",
    });
  }
  return true;
});

if (isQianchuanCapturePage()) {
  const sendExecutorHeartbeat = () =>
    sendRuntimeMessage({
      type: "EXECUTOR_HEARTBEAT",
      payload: {
        status: captureRunning ? "running" : "idle",
        pageUrl: location.href,
        pageTitle: document.title,
      },
    }).catch(() => {});
  sendExecutorHeartbeat();
  window.setInterval(sendExecutorHeartbeat, HEARTBEAT_INTERVAL_MS);
}
