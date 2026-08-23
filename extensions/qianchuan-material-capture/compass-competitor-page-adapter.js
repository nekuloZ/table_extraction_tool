// 罗盘同行采集页面适配器：只处理榜单 DOM 的检索、精确匹配和详情入口。
(function initCompassCompetitorPageAdapter(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CompassCompetitorPageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createCompassCompetitorPageAdapterApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      location: pageLocation = globalThis.location,
      KeyboardEvent: KeyboardEventImplementation = globalThis.KeyboardEvent,
      wait,
      normalizeInlineText,
      cellText,
      setNativeInputValue,
      waitForInputValueSettled,
      imageUrlFromElement,
      isCompassCompetitorRankPage,
      compassDomDiagnostic,
      requestCompassIdentityCandidatesFromMainWorld,
      searchCompassRankByName: searchCompassRankByNameOverride,
      now = () => new Date(),
    } = dependencies;

    // 真实页面采样（2026-07-23）：商家视角罗盘「市场 - 达人榜单」使用 aurora table，
    // 搜索框只接受达人名称。这里以表头而不是 CSS hash 识别页面，避免把其他罗盘表格误采集。
    const COMPASS_RANK_REQUIRED_HEADERS = new Set(["排名", "账号", "品牌", "机构"]);

    function compassComparableText(value) {
      return normalizeInlineText(value).replace(/\s+/g, "").toLowerCase();
    }

    function compassRankTable() {
      for (const table of Array.from(pageDocument.querySelectorAll("table"))) {
        const headers = Array.from(table.querySelectorAll("thead th, thead [role='columnheader']"))
          .map(cellText)
          .filter(Boolean);
        if (headers.length && Array.from(COMPASS_RANK_REQUIRED_HEADERS).every((name) => headers.includes(name))) {
          return { table, headers };
        }
      }
      return null;
    }

    function compassRankRows(rankTable = compassRankTable()) {
      if (!rankTable?.table) return [];
      return Array.from(rankTable.table.querySelectorAll("tbody tr"))
        .filter((row) => !row.classList.contains("aurora-table-measure-row"))
        .map((row) => Array.from(row.querySelectorAll("td")).map(cellText))
        .filter((cells) => cells.length === rankTable.headers.length && cells.some(Boolean));
    }

    function compassRankSignature() {
      const rankTable = compassRankTable();
      if (!rankTable) return "";
      return [rankTable.headers.join("|"), ...compassRankRows(rankTable).slice(0, 3).map((row) => row.join("|"))].join("||");
    }

    function findCompassRankSearchInput() {
      return Array.from(pageDocument.querySelectorAll("input[type='text'], input:not([type])"))
        .find((input) => String(input.placeholder || "").includes("达人名"));
    }

    async function waitForCompassRankSearchInput(timeoutMs = 15000) {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        const input = findCompassRankSearchInput();
        if (input) return input;
        await wait(300);
      }
      return null;
    }

    function compassRankIsEmpty() {
      const rankTable = compassRankTable();
      if (!rankTable?.table) return false;
      const scope =
        rankTable.table.closest("[class*='table'], [role='grid']") ||
        rankTable.table.parentElement;
      return Array.from(scope?.querySelectorAll("*") || []).some(
        (element) => normalizeInlineText(element.textContent) === "暂无数据"
      );
    }

    async function waitForCompassRankResultsSettled(previousSignature, timeoutMs = 12000) {
      const startedAt = Date.now();
      let signature = previousSignature;
      let changedAt = 0;
      while (Date.now() - startedAt < timeoutMs) {
        await wait(250);
        if (compassRankIsEmpty()) return { empty: true, timedOut: false };
        const currentSignature = compassRankSignature();
        if (currentSignature !== signature) {
          signature = currentSignature;
          changedAt = Date.now();
        }
        // 罗盘会先清空旧榜单再异步渲染。等新榜单稳定后再定位“查看详情”，
        // 不能在输入事件刚发出时读取上一轮搜索结果。
        if (signature && changedAt && Date.now() - changedAt >= 800) {
          return { empty: false, timedOut: false };
        }
      }
      return { empty: false, timedOut: true };
    }

    async function searchCompassRankByName(name) {
      const query = normalizeInlineText(name);
      if (!query) return { searched: false, query: "" };
      const input = await waitForCompassRankSearchInput();
      if (!input) throw new Error("罗盘达人榜单未找到按达人名搜索框");
      const previousSignature = compassRankSignature();
      setNativeInputValue(input, query);
      if (!await waitForInputValueSettled(input, query)) {
        throw new Error("罗盘搜索框未完成关键词更新");
      }
      await wait(200);
      input.dispatchEvent(new KeyboardEventImplementation("keydown", { key: "Enter", code: "Enter", bubbles: true }));
      input.dispatchEvent(new KeyboardEventImplementation("keyup", { key: "Enter", code: "Enter", bubbles: true }));
      return { searched: true, query, ...await waitForCompassRankResultsSettled(previousSignature) };
    }

    function compassAccountName(value) {
      return normalizeInlineText(value).replace(/\s*粉丝数[:：].*$/u, "").trim();
    }

    function compassFollowerCount(value) {
      return normalizeInlineText(value).match(/粉丝数[:：]\s*([^\s]+)/u)?.[1] || "";
    }

    function compassRankRecord(headers, cells) {
      const fields = Object.fromEntries(headers.map((header, index) => [header, cells[index] || ""]));
      const account = fields["账号"] || "";
      return {
        rank: fields["排名"] || "",
        accountName: compassAccountName(account),
        followerCount: compassFollowerCount(account),
        brand: fields["品牌"] || "",
        organization: fields["机构"] || "",
        paymentAmount: fields["用户支付金额"] || "",
        dealCount: fields["成交件数"] || "",
        productClicks: fields["商品点击次数"] || "",
        paymentGrowth: fields["用户支付金额增速"] || "",
        fields,
      };
    }

    // 罗盘榜单 DOM 不把 author_id 写进 data-* 或链接；它保留在当前行的
    // React record 中。只读取这一行的公开榜单字段，避免打开详情页再依赖
    // 不稳定的 CDP response body。
    function compassAuthorFromRow(row, expectedAccountName) {
      const expected = compassComparableText(expectedAccountName);
      const seeds = [row, ...row?.querySelectorAll?.("*") || []];
      for (const seed of seeds) {
        const fiberKey = Object.keys(seed || {}).find((key) => key.startsWith("__reactFiber$"));
        let fiber = fiberKey ? seed[fiberKey] : null;
        for (let depth = 0; fiber && depth < 24; depth += 1, fiber = fiber.return) {
          const author = fiber.memoizedProps?.record?.author;
          if (!author || typeof author !== "object") continue;
          const canonicalPlatformUid = normalizeInlineText(author.author_id);
          if (!canonicalPlatformUid) continue;
          const candidate = {
            canonicalPlatformUid,
            shortId: normalizeInlineText(author.short_id),
            accountName: normalizeInlineText(author.nick_name),
            followerCount: normalizeInlineText(author.fans_cnt),
          };
          if (expected && compassComparableText(candidate.accountName) !== expected) continue;
          return candidate;
        }
      }
      return null;
    }

    function compassRankRecordFromRow(headers, row, resolvedAuthor = null) {
      const cells = Array.from(row?.querySelectorAll?.("td") || []).map(cellText);
      const record = compassRankRecord(headers, cells);
      // content script 的隔离世界看不到 React fiber。仅当主世界桥未提供候选时
      // 才保留这条兼容读取路径，不能把它当作企业号执行期的身份来源。
      const author = resolvedAuthor || compassAuthorFromRow(row, record.accountName);
      // 罗盘榜单的头像只存在于当前行 img，不在 React 的 author record 内。
      // 先随榜单记录回传，详情页的 DOM 读取失败时仍能写入达人档案。
      const avatar = imageUrlFromElement(row?.querySelector?.("img"));
      return {
        ...record,
        ...(author || {}),
        accountName: author?.accountName || record.accountName,
        followerCount: author?.followerCount || record.followerCount,
        avatar,
      };
    }

    function compassTargetMatchesRow(target, row, headers, resolvedAuthor = null) {
      const record = compassRankRecordFromRow(headers, row, resolvedAuthor);
      const targetId = normalizeInlineText(target?.douyinAccountId);
      return {
        // 企业号在创建时由人工从候选中确认罗盘 Author ID。执行阶段绝不能因为
        // 同名就回退到首行，否则会把另一个企业号的历史写进当前目标。
        matched: Boolean(targetId && record.canonicalPlatformUid === targetId),
        record,
      };
    }

    function compassBridgeCandidateMatchesTarget(target, candidate, accountName) {
      return (
        normalizeInlineText(candidate?.canonicalPlatformUid) === normalizeInlineText(target?.douyinAccountId) &&
        compassComparableText(candidate?.name || candidate?.accountName) === compassComparableText(accountName)
      );
    }

    function compassMatchedRowIndex(rows, headers, accountName, candidate) {
      const rowIndex = candidate?.rowIndex;
      if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= rows.length) return -1;
      // rowIndex 由 MAIN world 在读取 Author ID 的同一轮 DOM 扫描中产生。账号名只用于
      // 检查搜索结果尚未重排；绝不能因“唯一同名”重新选择另一行。
      const rowAccountName = compassRankRecordFromRow(headers, rows[rowIndex]).accountName;
      return compassComparableText(rowAccountName) === compassComparableText(accountName) ? rowIndex : -1;
    }

    function compassCandidateDiagnostic(candidates = []) {
      return candidates.slice(0, 5).map((candidate) => ({
        canonicalPlatformUid: normalizeInlineText(candidate?.canonicalPlatformUid),
        accountName: normalizeInlineText(candidate?.name || candidate?.accountName),
      }));
    }

    async function captureCompassCompetitor(target) {
      if (!isCompassCompetitorRankPage()) {
        return { errorCode: "page_context_lost", errorMessage: "同行任务未打开商家视角罗盘的市场-达人榜单页面" };
      }
      const canonicalPlatformUid = normalizeInlineText(target?.douyinAccountId);
      if (!canonicalPlatformUid) {
        return {
          errorCode: "TARGET_IDENTITY_UNCONFIRMED",
          errorMessage: "企业号尚未确认罗盘 Author ID，请在工作台重新查询并人工选择对应账号。",
        };
      }
      const accountName = normalizeInlineText(target.name);
      if (!accountName) {
        return {
          errorCode: "target_name_required",
          errorMessage: "企业号需要填写与罗盘榜单完全一致的账号名；罗盘不支持按纯数字抖音号搜索",
        };
      }
      const search = await (searchCompassRankByNameOverride || searchCompassRankByName)(accountName);
      let bridgeCandidates = [];
      try {
        if (typeof requestCompassIdentityCandidatesFromMainWorld !== "function") {
          throw new Error("罗盘企业号身份桥未就绪，请重新加载页面采集插件");
        }
        // 这里必须从 MAIN world 读取 author_id。搜索行在隔离世界可见，React record 不可见；
        // 若继续读取 DOM fiber，会让每一条已搜索到的企业号都无法完成精确匹配。
        bridgeCandidates = await requestCompassIdentityCandidatesFromMainWorld(accountName);
      } catch (error) {
        return {
          errorCode: "TARGET_IDENTITY_UNCONFIRMED",
          errorMessage: error?.message || "罗盘未返回可确认的企业号 Author ID",
          diagnostic: {
            ...compassDomDiagnostic(),
            search: { query: accountName, empty: Boolean(search.empty), timedOut: Boolean(search.timedOut) },
          },
        };
      }
      // bridge 会执行同一关键词的主世界搜索，必须在它返回后重新读取 DOM；否则 bridge
      // 的 rowIndex 可能指向重渲染前的行数组。这里保持 Author ID 与 rowIndex 同轮绑定。
      const rankTable = compassRankTable();
      const rows = Array.from(rankTable?.table?.querySelectorAll("tbody tr") || [])
        .filter((row) => !row.classList.contains("aurora-table-measure-row"));
      const matchedCandidate = bridgeCandidates.find((candidate) =>
        compassBridgeCandidateMatchesTarget(target, candidate, accountName)
      );
      const matchedRowIndex = matchedCandidate
        ? compassMatchedRowIndex(rows, rankTable?.headers || [], accountName, matchedCandidate)
        : -1;
      const matchedRow = rows[matchedRowIndex] || null;
      const matched = matchedRow && matchedCandidate
        ? {
          row: matchedRow,
          ...compassTargetMatchesRow(target, matchedRow, rankTable?.headers || [], {
            ...matchedCandidate,
            accountName: matchedCandidate.name || matchedCandidate.accountName,
          }),
        }
        : null;
      if (!matched) {
        const hasVisibleRows = rows.some((row) =>
          compassComparableText(compassRankRecordFromRow(rankTable?.headers || [], row).accountName) ===
          compassComparableText(accountName)
        );
        const identityUnconfirmed = hasVisibleRows || bridgeCandidates.length > 0;
        return {
          errorCode: search.timedOut
            ? "search_not_settled"
            : identityUnconfirmed
              ? "TARGET_IDENTITY_UNCONFIRMED"
              : "category_scope_mismatch",
          errorMessage: search.timedOut
            ? "罗盘搜索结果未刷新完成，未进入详情采集"
            : identityUnconfirmed
              ? "罗盘已返回同名企业号，但未回显与当前目标绑定的 Author ID；请在工作台重新查询并人工选择对应账号"
            : search.empty
            ? "罗盘按店铺名“" + accountName + "”搜索返回“暂无数据”。当前抖店会话的一级、二级类目范围不一致，请换同类目会话后重试"
            : "罗盘当前类目范围内没有与配置店铺名完全一致的企业号，请换同一级、二级类目的抖店会话后重试",
          diagnostic: {
            ...compassDomDiagnostic(),
            search: { query: accountName, empty: Boolean(search.empty), timedOut: Boolean(search.timedOut) },
            candidates: compassCandidateDiagnostic(bridgeCandidates),
          },
        };
      }
      const record = matched.record;
      return {
        resultSnapshot: {
          schemaVersion: 1,
          snapshotState: "records",
          sourceType: "compass",
          pageRoute: "compass",
          target: {
            douyinAccountId: target.douyinAccountId,
            targetKind: target.targetKind,
            name: accountName,
          },
          capturedAt: now().toISOString(),
          search: { query: accountName, searched: Boolean(search.searched) },
          profile: {
            // 罗盘榜单不公开 Buyin uid；用目标抖音号作为稳定的企业号归属键。
            uid: "compass:" + normalizeInlineText(target.douyinAccountId),
            profileUrl: pageLocation.href,
            name: record.accountName,
            avatar: record.avatar || "",
            followerCount: record.followerCount,
            summary: "罗盘达人榜单 · 排名 " + (record.rank || "-") + " · " + (record.paymentAmount || "用户支付金额未公开"),
          },
          overview: { cards: [
            { title: "排名", num: record.rank || "-", desc: "罗盘达人榜单" },
            { title: "用户支付金额", num: record.paymentAmount || "-", desc: "榜单区间" },
            { title: "成交件数", num: record.dealCount || "-", desc: "榜单区间" },
            { title: "粉丝数", num: record.followerCount || "-", desc: "账号公开信息" },
          ] },
          history: {
            headers: rankTable.headers,
            rows: [Array.from(matched.row.querySelectorAll("td")).map(cellText)],
            rowCount: 1,
            completeness: "complete",
            completenessReason: "single_rank_row",
          },
          records: [record],
          recordCount: 1,
        },
        matchedRowIndex,
      };
    }

    // 详情 URL 由罗盘页面在点击后向平台请求，不能从抖音号或榜单文本猜测。
    // 罗盘详情入口会拒绝 content script 伪造的 click 事件；此处只负责精确定位
    // 按钮并返回可点击坐标，由后台通过 CDP Input 发出可信浏览器输入。
    async function openCompassCompetitorDetail(target) {
      const captured = await captureCompassCompetitor(target);
      if (captured.errorCode) return captured;
      const rankTable = compassRankTable();
      const matchedRow = Array.from(rankTable?.table?.querySelectorAll("tbody tr") || [])
        .filter((row) => !row.classList.contains("aurora-table-measure-row"))
        [Number(captured.matchedRowIndex)];
      const detailButton = Array.from(matchedRow?.querySelectorAll("button, a") || []).find(
        (element) => normalizeInlineText(element.textContent) === "查看详情"
      );
      if (!detailButton) {
        return {
          errorCode: "detail_entry_not_found",
          errorMessage: "罗盘榜单已找到企业号，但未找到“查看详情”入口",
        };
      }
      detailButton.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const rect = detailButton.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;
      if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || rect.width <= 0 || rect.height <= 0) {
        return {
          errorCode: "detail_entry_not_clickable",
          errorMessage: "罗盘榜单已找到企业号，但“查看详情”入口当前不可点击",
        };
      }
      return {
        detail: {
          rankRecord: captured.resultSnapshot.records[0],
          profile: captured.resultSnapshot.profile,
        },
        clickTarget: {
          clientX,
          clientY,
          rowFingerprint: {
            rowIndex: Number(captured.matchedRowIndex),
            canonicalPlatformUid: normalizeInlineText(captured.resultSnapshot.records[0]?.canonicalPlatformUid),
            accountName: normalizeInlineText(captured.resultSnapshot.records[0]?.accountName),
          },
        },
      };
    }

    return {
      compassRankTable,
      captureCompassCompetitor,
      compassTargetMatchesRow,
      openCompassCompetitorDetail,
    };
  }

  return { create };
});
