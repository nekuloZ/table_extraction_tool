(function initLiveDashboardBridge(root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
    return;
  }
  root.LiveDashboardBridge = factory();
})(typeof globalThis === "object" ? globalThis : self, function createBridge() {
  const LIVE_BASE_INFO_ATTRIBUTE = "data-qianchuan-live-base-info";

  const REQUIRED_METRICS = [
    "liveRevenue",
    "dealPeople",
    "dealItems",
    "averageOnlineUsers",
    "exposureViewRate",
  ];

  const METRIC_DEFINITIONS = [
    { key: "liveRevenue", label: "直播间成交金额", kind: "currency" },
    { key: "gpm", label: "千次观看成交金额", kind: "currency" },
    { key: "dealPeople", label: "成交人数", kind: "number" },
    { key: "dealItems", label: "成交件数", kind: "number" },
    { key: "viewConversionRate", label: "观看-成交率(人数)", kind: "ratio" },
    { key: "productClickConversionRate", label: "商品点击-成交率(人数)", kind: "ratio" },
    { key: "exposureViewRate", label: "曝光-观看率(次数)", kind: "ratio" },
    { key: "liveRevenueWithAbnormal", label: "直播间成交金额（含异常交易）", kind: "currency" },
    { key: "cumulativeViewers", label: "累计观看人数", kind: "number" },
    { key: "exposureCount", label: "曝光次数", kind: "number" },
    { key: "refundAmount", label: "退款金额", kind: "currency" },
    { key: "qianchuanSpend", label: "千川消耗", kind: "currency" },
    { key: "averageOnlineUsers", label: "实时在线人数", aliases: ["平均在线人数"], kind: "number" },
    { key: "averageWatchDuration", label: "人均观看时长", kind: "seconds" },
    { key: "viewInteractionRate", label: "观看-互动率(人数)", kind: "ratio" },
    { key: "newFollowers", label: "新增粉丝数", kind: "number" },
  ];

  const PRODUCT_COLUMN_DEFINITIONS = [
    { key: "name", labels: ["商品信息"], kind: "text" },
    { key: "price", labels: ["到手价"], kind: "currency" },
    { key: "clicks", labels: ["商品点击人数"], kind: "number" },
    {
      key: "clickConversionRate",
      labels: ["点击-成交转化率"],
      kind: "ratio",
    },
    { key: "dealAmount", labels: ["累计成交金额"], kind: "currency" },
    {
      key: "maxMinuteDealAmount",
      labels: ["分钟最高成交金额"],
      kind: "currency",
    },
    { key: "dealItems", labels: ["累计成交件数"], kind: "number" },
  ];

  function definitionLabels(definition) {
    return [definition.label, ...(definition.aliases || [])];
  }
  const KNOWN_LABELS = new Set([
    ...METRIC_DEFINITIONS.flatMap(definitionLabels),
    ...PRODUCT_COLUMN_DEFINITIONS.flatMap((item) => item.labels),
  ]);

  function cleanText(value) {
    return String(value || "").replace(/\u00a0/g, " ").trim();
  }

  function bodyLines(document) {
    return String(document?.body?.innerText || "")
      .split(/\r?\n/)
      .map(cleanText)
      .filter(Boolean);
  }

  function normalizeLabel(value) {
    return cleanText(value).replace(/\s+/g, "");
  }

  function parseNumber(value, kind = "number") {
    const raw = cleanText(value);
    if (!raw || raw === "-") return null;
    const compact = raw.replace(/\s/g, "").replace(/[¥￥$]/g, "");
    const match = compact.match(/-?\d[\d,]*(?:\.\d+)?/);
    if (!match) return null;
    const token = match[0];
    let number = Number(token.replace(/,/g, ""));
    if (!Number.isFinite(number)) return null;
    const isAbbreviatedWan =
      /万/.test(compact) &&
      !token.includes(",") &&
      (token.includes(".") || Math.abs(number) < 1000);
    if (isAbbreviatedWan) number *= 10000;
    if (/亿/.test(compact)) number *= 100000000;
    if (kind === "ratio") {
      number = /%/.test(compact) ? number / 100 : number;
    }
    return number;
  }

  function metricValue(raw, kind, label) {
    const value = kind === "text" ? cleanText(raw) : parseNumber(raw, kind);
    if (value === null || value === "") return null;
    return { value, raw: cleanText(raw), sourceLabel: label, kind };
  }

  function containsLabel(line, label) {
    const normalizedLine = normalizeLabel(line);
    const normalizedLabel = normalizeLabel(label);
    if (normalizedLine === normalizedLabel) return true;
    if (!normalizedLine.startsWith(normalizedLabel)) return false;
    const suffix = normalizedLine.slice(normalizedLabel.length);
    return /^[-+]?\d/.test(suffix) || /^[¥￥$]/.test(suffix);
  }

  function isKnownLabelLine(line) {
    return Array.from(KNOWN_LABELS).some((label) => containsLabel(line, label));
  }

  function inlineMetricValue(line, label, kind) {
    const normalizedLine = normalizeLabel(line);
    const normalizedLabel = normalizeLabel(label);
    if (!normalizedLine.startsWith(normalizedLabel)) return null;
    const suffix = normalizedLine.slice(normalizedLabel.length);
    if (!/^[-+]?\d/.test(suffix) && !/^[¥￥$]/.test(suffix)) return null;
    return metricValue(suffix, kind, label);
  }

  function readMetricFromLines(lines, definition) {
    for (const label of definitionLabels(definition)) {
      for (let index = 0; index < lines.length; index += 1) {
        if (!containsLabel(lines[index], label)) continue;
        const inline = inlineMetricValue(lines[index], label, definition.kind);
        if (inline) return inline;
        for (let next = index + 1; next < Math.min(lines.length, index + 6); next += 1) {
          if (isKnownLabelLine(lines[next])) break;
          const value = metricValue(lines[next], definition.kind, label);
          if (value) return value;
        }
      }
    }
    return null;
  }
  function elementText(element) {
    return cleanText(element?.innerText || element?.textContent);
  }

  function isMetricLabelElement(element, definition) {
    const rawText = elementText(element);
    const text = normalizeLabel(rawText);
    return definitionLabels(definition).some((label) => {
      const normalizedLabel = normalizeLabel(label);
      if (text === normalizedLabel) return true;
      if (rawText.includes(String.fromCharCode(10)) || !text.startsWith(normalizedLabel)) return false;
      const suffix = text.slice(normalizedLabel.length);
      return /^[-+]?\d/.test(suffix) || /^[¥￥$]/.test(suffix);
    });
  }

  function metricValueFromText(text, definition) {
    const value = metricValue(text, definition.kind, definition.label);
    return value && value.value !== null ? value : null;
  }

  function domMetricCandidates(document, definition) {
    const elements = Array.from(document?.querySelectorAll?.("*") || []).filter(
      (element) => !element.closest?.("#jarvis-live-dashboard-drawer")
    );
    const candidates = [];
    const addCandidate = (text, score) => {
      const value = metricValueFromText(text, definition);
      if (value) candidates.push({ value, score });
    };

    for (const element of elements) {
      if (!isMetricLabelElement(element, definition)) continue;
      const labelText = normalizeLabel(elementText(element));
      const matchedLabel = definitionLabels(definition).find((label) =>
        labelText.startsWith(normalizeLabel(label))
      );
      if (!matchedLabel) continue;

      const inline = inlineMetricValue(elementText(element), matchedLabel, definition.kind);
      if (inline) candidates.push({ value: inline, score: 120 });

      let current = element;
      for (let depth = 0; depth < 4 && current; depth += 1) {
        const parent = current.parentElement;
        if (!parent) break;
        const children = Array.from(parent.children || []);
        const index = children.indexOf(current);
        const siblingOffsets = [1, -1, 2, -2];
        for (const offset of siblingOffsets) {
          const sibling = children[index + offset];
          if (!sibling || isMetricLabelElement(sibling, definition)) continue;
          addCandidate(elementText(sibling), 110 - depth * 18 - Math.abs(offset) * 4);
        }

        const lines = elementText(parent).split(/\r?\n/).filter(Boolean);
        const labelIndex = lines.findIndex((line) =>
          definitionLabels(definition).some((label) =>
            normalizeLabel(line) === normalizeLabel(label)
          )
        );
        if (labelIndex >= 0 && lines[labelIndex + 1]) {
          addCandidate(lines[labelIndex + 1], 100 - depth * 18);
        }
        current = parent;
      }
    }

    return candidates
      .sort((left, right) => right.score - left.score)
      .map((candidate) => candidate.value);
  }

  function readMetric(document, lines, definition) {
    return domMetricCandidates(document, definition)[0] || readMetricFromLines(lines, definition);
  }
  function readDateTime(lines, label) {
    const pattern = /\d{4}[/-]\d{2}[/-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?/;
    for (let index = 0; index < lines.length; index += 1) {
      if (!normalizeLabel(lines[index]).includes(normalizeLabel(label))) continue;
      const inline = lines[index].match(pattern);
      if (inline) return inline[0];
      for (const line of lines.slice(index + 1, index + 4)) {
        const match = line.match(pattern);
        if (match) return match[0];
      }
    }
    return null;
  }

  function normalizeLiveBaseInfo(payload) {
    const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
    if (!data || typeof data !== "object") return {};
    const liveStartTime = cleanText(data.live_start_time || data.liveStartTime);
    const liveEndTime = cleanText(data.live_end_time || data.liveEndTime);
    const status = Number(data.live_status ?? data.liveStatus);
    if (!liveStartTime && !liveEndTime) return {};
    return {
      liveStartTime,
      liveEndTime,
      liveStatus: Number.isFinite(status) ? status : null,
    };
  }

  function writeLiveBaseInfo(document, payload) {
    const value = normalizeLiveBaseInfo(payload);
    if (!document?.documentElement || (!value.liveStartTime && !value.liveEndTime)) return false;
    document.documentElement.setAttribute(
      LIVE_BASE_INFO_ATTRIBUTE,
      JSON.stringify({
        source: "qianchuan-material-capture-live-base-info",
        ...value,
        receivedAt: new Date().toISOString(),
      })
    );
    return true;
  }

  function readLiveBaseInfo(document) {
    const raw = document?.documentElement?.getAttribute?.(LIVE_BASE_INFO_ATTRIBUTE);
    if (!raw) return {};
    try {
      const value = JSON.parse(raw);
      if (value?.source !== "qianchuan-material-capture-live-base-info") return {};
      return normalizeLiveBaseInfo(value);
    } catch {
      return {};
    }
  }

  function readRoomName(lines) {
    const ignored = new Set([
      "直播大屏",
      "专业版",
      "开播时间",
      "返回旧版",
      "网络正常",
    ]);
    return (
      lines.find((line) => {
        const value = normalizeLabel(line);
        return value && !ignored.has(value) && !/^(¥|\d|开播|已结束|共)/.test(value);
      }) || ""
    );
  }

  function readPagination(lines, rowCount) {
    const match = lines.join(" ").match(/共\s*(\d+)\s*条/);
    const totalRows = match ? Number(match[1]) : null;
    return {
      totalRows: Number.isFinite(totalRows) ? totalRows : null,
      visibleRows: rowCount,
      complete: totalRows === null || rowCount >= totalRows,
    };
  }

  function tableHeaders(table) {
    return Array.from(table?.querySelectorAll?.("thead th") || []).map((cell) =>
      cleanText(cell.innerText || cell.textContent)
    );
  }

  function tableRows(table) {
    return Array.from(table?.querySelectorAll?.("tbody tr") || []).map((row) =>
      Array.from(row.querySelectorAll?.("td") || []).map((cell) =>
        cleanText(cell.innerText || cell.textContent)
      )
    );
  }

  function readProducts(document, lines) {
    const tables = Array.from(document?.querySelectorAll?.("table") || []);
    const headers = tables.map(tableHeaders).find((items) =>
      items.some((item) => normalizeLabel(item) === "商品信息")
    ) || [];
    if (!headers.length) {
      return { headers: [], rows: [], pagination: readPagination(lines, 0) };
    }
    const rows = tables.flatMap(tableRows).filter((row) => row.length);
    const normalizedHeaders = headers.map(normalizeLabel);
    const mappedRows = rows.map((cells) => {
      const row = {};
      PRODUCT_COLUMN_DEFINITIONS.forEach((definition) => {
        const index = normalizedHeaders.findIndex((header) =>
          definition.labels.some((label) => normalizeLabel(label) === header)
        );
        if (index < 0 || cells[index] === undefined) return;
        const value = metricValue(cells[index], definition.kind, headers[index]);
        if (value) row[definition.key] = value;
      });
      return row;
    });
    return {
      headers,
      rows: mappedRows,
      pagination: readPagination(lines, mappedRows.length),
    };
  }

  function parseContext(pageUrl) {
    let url;
    try {
      url = new URL(pageUrl || "", "https://compass.jinritemai.com");
    } catch {
      url = null;
    }
    return {
      liveRoomId: url?.searchParams.get("live_room_id") || "",
      pageUrl: pageUrl || "",
    };
  }

  function stableValue(value) {
    if (Array.isArray(value)) return value.map(stableValue);
    if (!value || typeof value !== "object") return value;
    return Object.keys(value)
      .sort()
      .reduce((result, key) => {
        result[key] = stableValue(value[key]);
        return result;
      }, {});
  }

  function snapshotComparable(snapshot) {
    return stableValue({
      source: snapshot?.source || "",
      context: snapshot?.context || {},
      session: snapshot?.session || {},
      metrics: snapshot?.metrics || {},
      products: snapshot?.products || {},
    });
  }

  function shouldPublishLiveDashboardSnapshot(previous, next) {
    return JSON.stringify(snapshotComparable(previous)) !== JSON.stringify(snapshotComparable(next));
  }

  function readLiveDashboardSnapshot(document, { pageUrl = "", capturedAt = new Date().toISOString() } = {}) {
    const lines = bodyLines(document);
    const metrics = {};
    const missing = [];
    for (const definition of METRIC_DEFINITIONS) {
      const value = readMetric(document, lines, definition);
      if (value) metrics[definition.key] = value;
      else missing.push(definition.key);
    }
    const liveBaseInfo = readLiveBaseInfo(document);
    const liveStartTime = liveBaseInfo.liveStartTime || readDateTime(lines, "开播时间");
    const liveEndTime = liveBaseInfo.liveEndTime || readDateTime(lines, "结束时间");
    const hasEnded = Boolean(liveBaseInfo.liveEndTime) ||
      lines.some((line) => normalizeLabel(line).includes("已结束"));
    const hasStarted = Boolean(liveBaseInfo.liveStartTime) ||
      lines.some((line) => normalizeLabel(line).includes("开播"));
    const products = readProducts(document, lines);
    const context = parseContext(pageUrl);
    const snapshot = {
      source: "compass_live_dashboard",
      capturedAt,
      context,
      page: { title: cleanText(document?.title), url: pageUrl },
      session: {
        roomName: readRoomName(lines),
        liveStartTime,
        liveEndTime,
        platformLiveStatus: liveBaseInfo.liveStatus,
        status: hasEnded ? "ended" : hasStarted ? "live" : "unknown",
      },
      metrics,
      products,
      completeness: {
        requiredPresent: REQUIRED_METRICS.filter((key) => metrics[key]).length,
        requiredTotal: REQUIRED_METRICS.length,
        missing,
        productsComplete: products.pagination.complete,
      },
    };
    return {
      ...snapshot,
      contentFingerprint: JSON.stringify(snapshotComparable(snapshot)),
    };
  }

  return {
    LIVE_BASE_INFO_ATTRIBUTE,
    METRIC_DEFINITIONS,
    normalizeLiveBaseInfo,
    readLiveDashboardSnapshot,
    shouldPublishLiveDashboardSnapshot,
    writeLiveBaseInfo,
  };
});
