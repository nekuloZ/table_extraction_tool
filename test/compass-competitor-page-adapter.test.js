const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const CompassCompetitorPageAdapter = require(path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "compass-competitor-page-adapter.js"
));

function createAdapter({ isRankPage }) {
  return CompassCompetitorPageAdapter.create({
    document: { querySelectorAll: () => [] },
    location: { href: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    normalizeInlineText: (value) => String(value || "").trim(),
    isCompassCompetitorRankPage: () => isRankPage,
  });
}

test("罗盘同行适配器在错误页面或缺少企业号时不触发 DOM 搜索", async () => {
  assert.deepEqual(
    await createAdapter({ isRankPage: false }).captureCompassCompetitor({ name: "店铺 A" }),
    {
      errorCode: "page_context_lost",
      errorMessage: "同行任务未打开商家视角罗盘的市场-达人榜单页面",
    }
  );

  assert.deepEqual(
    await createAdapter({ isRankPage: true }).captureCompassCompetitor({ douyinAccountId: "61488535860" }),
    {
      errorCode: "target_name_required",
      errorMessage: "企业号需要填写与罗盘榜单完全一致的账号名；罗盘不支持按纯数字抖音号搜索",
    }
  );
});

test("企业号执行只匹配人工确认的罗盘 Author ID，不按同名回退", async () => {
  const cell = (textContent) => ({ textContent });
  const row = {
    querySelectorAll(selector) {
      if (selector === "td") return [cell("1"), cell("同名店 粉丝数：12万"), cell("品牌"), cell("机构")];
      return [];
    },
    querySelector() { return null; },
    __reactFiber$test: { memoizedProps: { record: { author: {
      author_id: "author-right", nick_name: "同名店", fans_cnt: "12万",
    } } } },
  };
  const adapter = CompassCompetitorPageAdapter.create({
    document: { querySelectorAll: () => [] },
    normalizeInlineText: (value) => String(value || "").trim(),
    cellText: (element) => String(element?.textContent || "").trim(),
    imageUrlFromElement: () => "",
  });

  assert.equal(
    adapter.compassTargetMatchesRow({ douyinAccountId: "author-other", name: "同名店" }, row, ["排名", "账号", "品牌", "机构"]).matched,
    false
  );
  assert.equal(
    adapter.compassTargetMatchesRow({ douyinAccountId: "author-right", name: "另一名称" }, row, ["排名", "账号", "品牌", "机构"]).matched,
    true
  );
});

test("企业号执行通过 MAIN world 候选读取 Author ID，不能因隔离世界读不到 React fiber 误报类目不匹配", async () => {
  const cell = (textContent) => ({ textContent });
  const detailButton = {
    textContent: "查看详情",
    scrollIntoView: () => {},
    getBoundingClientRect: () => ({ left: 100, top: 200, width: 80, height: 32 }),
  };
  const row = {
    classList: { contains: () => false },
    querySelectorAll(selector) {
      if (selector === "td") return [cell("1"), cell("华强北高速吹风机源头工厂 粉丝数：68266"), cell("品牌"), cell("机构")];
      if (selector === "button, a") return [detailButton];
      return [];
    },
    querySelector: () => null,
  };
  const table = {
    querySelectorAll(selector) {
      if (selector.includes("thead")) return [cell("排名"), cell("账号"), cell("品牌"), cell("机构")];
      if (selector === "tbody tr") return [row];
      return [];
    },
  };
  const adapter = CompassCompetitorPageAdapter.create({
    document: { querySelectorAll: (selector) => selector === "table" ? [table] : [] },
    location: { href: "https://compass.jinritemai.com/shop/chance/rank-talent" },
    normalizeInlineText: (value) => String(value || "").trim(),
    cellText: (element) => String(element?.textContent || "").trim(),
    imageUrlFromElement: () => "",
    isCompassCompetitorRankPage: () => true,
    compassDomDiagnostic: () => ({ tableHeaders: ["排名", "账号", "品牌", "机构"] }),
    searchCompassRankByName: async () => ({ searched: true, query: "华强北高速吹风机源头工厂", empty: false, timedOut: false }),
    requestCompassIdentityCandidatesFromMainWorld: async () => [{
      canonicalPlatformUid: "7496793301111129148",
      name: "华强北高速吹风机源头工厂",
      followerCount: "68266",
      rowIndex: 0,
    }],
  });

  const captured = await adapter.captureCompassCompetitor({
    douyinAccountId: "7496793301111129148",
    name: "华强北高速吹风机源头工厂",
    targetKind: "enterprise",
  });

  assert.equal(captured.errorCode, undefined);
  assert.equal(captured.matchedRowIndex, 0);
  assert.equal(captured.resultSnapshot.records[0].canonicalPlatformUid, "7496793301111129148");
  assert.equal(captured.resultSnapshot.records[0].accountName, "华强北高速吹风机源头工厂");

  const opened = await adapter.openCompassCompetitorDetail({
    douyinAccountId: "7496793301111129148",
    name: "华强北高速吹风机源头工厂",
    targetKind: "enterprise",
  });
  assert.equal(opened.detail.rankRecord.canonicalPlatformUid, "7496793301111129148");
  assert.deepEqual(opened.clickTarget, {
    clientX: 140,
    clientY: 216,
    rowFingerprint: {
      rowIndex: 0,
      canonicalPlatformUid: "7496793301111129148",
      accountName: "华强北高速吹风机源头工厂",
    },
  });
});

test("企业号执行缺少 bridge 原始行序号时拒绝同名定位", async () => {
  const cell = (textContent) => ({ textContent });
  const row = {
    classList: { contains: () => false },
    querySelectorAll(selector) {
      if (selector === "td") return [cell("1"), cell("唯一同名店 粉丝数：1万")];
      return [];
    },
    querySelector: () => null,
  };
  const table = {
    querySelectorAll(selector) {
      if (selector.includes("thead")) return [cell("排名"), cell("账号")];
      if (selector === "tbody tr") return [row];
      return [];
    },
  };
  const adapter = CompassCompetitorPageAdapter.create({
    document: { querySelectorAll: (selector) => selector === "table" ? [table] : [] },
    normalizeInlineText: (value) => String(value || "").trim(),
    cellText: (element) => String(element?.textContent || "").trim(),
    imageUrlFromElement: () => "",
    isCompassCompetitorRankPage: () => true,
    compassDomDiagnostic: () => ({}),
    searchCompassRankByName: async () => ({ searched: true, empty: false, timedOut: false }),
    requestCompassIdentityCandidatesFromMainWorld: async () => [{
      canonicalPlatformUid: "author-1",
      name: "唯一同名店",
    }],
  });

  const captured = await adapter.captureCompassCompetitor({
    douyinAccountId: "author-1",
    name: "唯一同名店",
    targetKind: "enterprise",
  });

  assert.equal(captured.errorCode, "TARGET_IDENTITY_UNCONFIRMED");
});
