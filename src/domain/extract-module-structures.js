const CHANNEL_HEADERS = [
  { key: "channel", label: "渠道名称" },
  { key: "trafficShare", label: "流量占比" },
  { key: "revenueShare", label: "成交金额占比" },
  { key: "revenuePerThousand", label: "渠道千次观看成交" },
];

const PRODUCT_METRICS = [
  { key: "recentRevenue", label: "近5分钟成交金额" },
  { key: "recentClicks", label: "近5分钟商品点击次数" },
  { key: "totalRevenue", label: "累计成交金额" },
  { key: "unpaidOrders", label: "未支付订单数" },
];

function entry(detection, getBox, normalizeText) {
  return {
    detection,
    text: String(detection.DetectedText || "").trim(),
    normalized: normalizeText(detection.DetectedText),
    box: getBox(detection),
  };
}

function nearestColumn(columns, centerX) {
  return columns.reduce((best, column) => {
    const distance = Math.abs(centerX - column.centerX);
    return !best || distance < best.distance
      ? { ...column, distance }
      : best;
  }, null);
}

function clusterRows(entries, tolerance = 6) {
  const rows = [];
  for (const item of [...entries].sort(
    (a, b) => a.box.centerY - b.box.centerY || a.box.left - b.box.left
  )) {
    let row = rows.find(
      (candidate) =>
        Math.abs(candidate.centerY - item.box.centerY) <= tolerance
    );
    if (!row) {
      row = { centerY: item.box.centerY, items: [] };
      rows.push(row);
    }
    row.items.push(item);
    row.centerY =
      row.items.reduce((sum, current) => sum + current.box.centerY, 0) /
      row.items.length;
  }
  return rows;
}

function extractChannelTable(entries, width, height) {
  const headerEntries = entries.filter(
    (item) =>
      CHANNEL_HEADERS.some(
        (header) => item.normalized === header.label
      ) && item.box.centerY > height * 0.6
  );
  const groupStarts = headerEntries
    .filter((item) => item.normalized === "渠道名称")
    .sort((a, b) => a.box.left - b.box.left);

  const rows = [];
  groupStarts.forEach((start, groupIndex) => {
    const endX =
      groupStarts[groupIndex + 1]?.box.left ?? Math.min(width, start.box.left + width * 0.37);
    const columns = CHANNEL_HEADERS.map((header) => {
      const match = headerEntries.find(
        (item) =>
          item.normalized === header.label &&
          item.box.left >= start.box.left &&
          item.box.left < endX
      );
      return match
        ? {
            key: header.key,
            centerX: match.box.centerX,
            bottom: match.box.bottom,
          }
        : null;
    }).filter(Boolean);

    if (columns.length < 4) return;
    const headerBottom = Math.max(...columns.map((column) => column.bottom));
    const dataEntries = entries.filter(
      (item) =>
        item.box.centerX >= start.box.left &&
        item.box.centerX < endX &&
        item.box.top > headerBottom &&
        item.box.top < height * 0.88 &&
        item.normalized !== "全部流量渠道>"
    );

    for (const row of clusterRows(dataEntries)) {
      const structured = {};
      for (const item of row.items) {
        const column = nearestColumn(columns, item.box.centerX);
        if (column && structured[column.key] === undefined) {
          structured[column.key] = item.text;
        }
      }
      if (structured.channel && structured.trafficShare) {
        rows.push({
          ...structured,
          groupIndex,
          order: row.centerY,
        });
      }
    }
  });

  return {
    columns: CHANNEL_HEADERS,
    rows: rows
      .sort((a, b) => a.groupIndex - b.groupIndex || a.order - b.order)
      .map(({ groupIndex, order, ...row }) => row),
  };
}

function findValueBelow(entries, label) {
  return entries
    .filter((item) => {
      const verticalGap = item.box.top - label.box.bottom;
      const horizontalGap = Math.abs(item.box.left - label.box.left);
      return (
        item !== label &&
        verticalGap >= -2 &&
        verticalGap <= 45 &&
        horizontalGap <= Math.max(label.box.width * 0.75, 70) &&
        /^[-￥¥\d,.万%]+$/.test(item.text)
      );
    })
    .sort((a, b) => {
      const aScore =
        (a.box.top - label.box.bottom) * 4 +
        Math.abs(a.box.left - label.box.left);
      const bScore =
        (b.box.top - label.box.bottom) * 4 +
        Math.abs(b.box.left - label.box.left);
      return aScore - bScore;
    })[0];
}

function extractProductCard(entries, height) {
  const productEntries = entries.filter(
    (item) => item.box.centerY > height * 0.88
  );
  const title = productEntries.find((item) => /^\[.+/.test(item.text));
  const stockLine = productEntries.find((item) =>
    item.normalized.includes("库存")
  );
  const metrics = {};

  for (const definition of PRODUCT_METRICS) {
    const label = productEntries.find(
      (item) => item.normalized === definition.label
    );
    const value = label && findValueBelow(productEntries, label);
    if (value) metrics[definition.key] = value.text;
  }

  const stockMatch = stockLine?.text.match(/库存\s*([\d,.]+万?)/);
  const cartMatch = stockLine?.text.match(/购物车序号\s*(\d+)/);
  return {
    title: title?.text || "",
    cartIndex: cartMatch?.[1] || "",
    stock: stockMatch?.[1] || "",
    metrics,
  };
}

function extractTrendSummary(entries, width, height) {
  const trendEntries = entries.filter(
    (item) =>
      item.box.centerX < width * 0.78 &&
      item.box.centerY >= height * 0.23 &&
      item.box.centerY < height * 0.68
  );
  const diagnostics = trendEntries
    .filter((item) => /开始投放|故本场|预警|异常/.test(item.text))
    .map((item) => item.text.replace(/^[●•·]\s*/, ""));
  const timeRange =
    trendEntries.find((item) => /^近\d+(小时|分钟)$/.test(item.text))
      ?.text || "";
  const series = [
    ...new Set(
      trendEntries
        .filter((item) => /直播推荐|短视频引流/.test(item.text))
        .map((item) =>
          item.text
            .replace(/^[●•·]\s*/, "")
            .replace(/[x×]$/i, "")
        )
    ),
  ];
  const timeLabels = trendEntries
    .filter((item) => /^\d{1,2}:\d{2}$/.test(item.text))
    .sort((a, b) => a.box.left - b.box.left)
    .map((item) => item.text);

  return {
    diagnostics,
    timeRange,
    series,
    timeLabels,
  };
}

function extractModuleStructures({
  detections,
  width,
  height,
  getBox,
  normalizeText,
}) {
  const entries = detections
    .map((detection) => entry(detection, getBox, normalizeText))
    .filter((item) => item.text);

  return {
    channels: extractChannelTable(entries, width, height),
    products: extractProductCard(entries, height),
    trend: extractTrendSummary(entries, width, height),
  };
}

module.exports = {
  extractChannelTable,
  extractModuleStructures,
  extractProductCard,
  extractTrendSummary,
};
