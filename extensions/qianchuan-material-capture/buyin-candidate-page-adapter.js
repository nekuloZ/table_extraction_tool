// Buyin 候选适配器：只从可见列表、React 公开记录和头像读取候选身份。
(function initBuyinCandidatePageAdapter(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BuyinCandidatePageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createBuyinCandidatePageAdapterApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      normalizeInlineText,
      normalizeImageUrl,
      isUsableImageUrl,
      imageUrlFromElement,
      buyinProfileUrl,
    } = dependencies;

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
        pageDocument.querySelectorAll(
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
          .map((selector) => pageDocument.querySelector(selector))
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
          .flatMap((selector) => Array.from(pageDocument.querySelectorAll(selector)))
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
    
    function buyinDouyinAccountIdFromCells(cells, authorBaseId = "") {
      const normalizedCells = cells.map(normalizeInlineText).filter(Boolean);
      // 达人广场列表中，抖音号常以 @xxx 形式出现在单元格文本里
      const atMatch = normalizedCells.find((text) => /^@[A-Za-z0-9_.-]{2,30}$/.test(text));
      if (atMatch) return atMatch.replace(/^@/, "");
      if (authorBaseId) return authorBaseId;
      // 兜底：找一个看起来像短 ID 的单元格文本，但避免纯数字（那是 uid）
      const shortId = normalizedCells.find(
        (text) => /^[A-Za-z][A-Za-z0-9_.-]{1,29}$/.test(text) && !/^\d+$/.test(text)
      );
      return shortId || "";
    }
    
    function collectBuyinDarenList(limit = 20, keyword = "", identityCandidates = []) {
      const rows = Array.from(pageDocument.querySelectorAll("tr.auxo-table-row, tr")).filter(
        (row) => row.getAttribute("data-row-key")
      );
      const normalizedKeyword = normalizeInlineText(keyword);
      const keywordLower = normalizedKeyword.toLowerCase();
      const identitiesByRowKey = new Map(
        (Array.isArray(identityCandidates) ? identityCandidates : [])
          .map((candidate) => [normalizeInlineText(candidate?.rowKey), candidate])
          .filter(([rowKey]) => rowKey)
      );
      return rows.slice(0, Math.max(1, Number(limit) || 20)).map((row, index) => {
        const rowUid = row.getAttribute("data-row-key") || "";
        const bridgeIdentity = identitiesByRowKey.get(normalizeInlineText(rowUid)) || {};
        const record = buyinAuthorRecordFromRow(row, rowUid);
        const authorBase = record?.author_base || {};
        const nameElement =
          row.querySelector(".index-module__title___MZNea") ||
          row.querySelector(".auxo-dorami-info-card-title-content span");
        const avatarElement = row.querySelector('img[alt="达人头像"], img');
        const cells = Array.from(row.querySelectorAll("td"))
          .map((cell) => normalizeInlineText(cell.textContent))
          .filter(Boolean);
        // DOM 优先：Ant Design 列表的 data-row-key 就是 uid；React props 里的 author_base 字段名不稳定，只做 fallback。
        const uid = rowUid || normalizeInlineText(bridgeIdentity.uid) || authorBase.uid || "";
        const awemeId = normalizeInlineText(bridgeIdentity.awemeId || authorBase.aweme_id);
        const authorBaseDouyinAccountId = normalizeInlineText(
          bridgeIdentity.douyinAccountId ||
            authorBase.aweme_id ||
            authorBase.awemeId ||
            authorBase.unique_id ||
            authorBase.short_id ||
            authorBase.douyin_id ||
            authorBase.account_id ||
            record?.aweme_id ||
            record?.awemeId ||
            record?.unique_id ||
            record?.short_id ||
            record?.account_id ||
            ""
        );
        const douyinAccountId = buyinDouyinAccountIdFromCells(cells, authorBaseDouyinAccountId);
        // 昵称优先读可见 DOM，而不是 author_base.nickname；避免 React 属性为空时 name 丢失。
        const name = normalizeInlineText(nameElement?.textContent || bridgeIdentity.name || authorBase.nickname || "");
        const identityValues = Array.isArray(bridgeIdentity.identityValues)
          ? bridgeIdentity.identityValues.map(normalizeInlineText).filter(Boolean)
          : [];
        const matched = Boolean(
          normalizedKeyword &&
            (name.toLowerCase().includes(keywordLower) ||
              uid === normalizedKeyword ||
              awemeId === normalizedKeyword ||
              douyinAccountId === normalizedKeyword ||
              identityValues.includes(normalizedKeyword) ||
              cells.some((cell) => cell.toLowerCase().includes(keywordLower)))
        );
        return {
          index,
          uid,
          awemeId,
          douyinAccountId,
          name,
          summary: buyinFollowerCountText(authorBase, cells),
          followerCount: buyinFollowerCountText(authorBase, cells),
          avatar:
            [buyinAuthorAvatarFromRecord(record), imageUrlFromElement(avatarElement)]
              .map(normalizeImageUrl)
              .find(isUsableImageUrl) || "",
          profileUrl: uid ? buyinProfileUrl(uid) : "",
          matched,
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
    

    return { collectBuyinDarenList, collectBuyinProfileAvatar };
  }

  return { create };
});
