const { createHash } = require("node:crypto");
const { writeFile } = require("node:fs/promises");
const path = require("node:path");

const API_BASE = process.env.LIVE_DATA_SHEETS_API_BASE || "http://159.75.92.235:27890/api";
const OUTPUT_PATH = path.join(
  __dirname,
  "..",
  "test",
  "fixtures",
  "wave-3-historical-golden-samples.json"
);
const LIVE_METRIC_KEYS = [
  "liveRevenue",
  "refundAmount",
  "dealPeople",
  "dealItems",
  "cumulativeViewers",
  "exposureCount",
  "onlineViewers",
];

async function getJson(pathname) {
  const response = await fetch(`${API_BASE}${pathname}`);
  if (!response.ok) {
    throw new Error(`历史样本读取失败 ${pathname}: HTTP ${response.status}`);
  }
  return response.json();
}

function isWaterPumpCompleted(sheet) {
  return sheet.roomName === "水泵直播间" && sheet.status === "completed";
}

function selectFinalMetrics(finalMetrics = {}) {
  return Object.fromEntries(
    LIVE_METRIC_KEYS
      .filter((key) => Number.isFinite(Number(finalMetrics[key]?.value)))
      .map((key) => [key, { value: Number(finalMetrics[key].value) }])
  );
}

function uniqueById(rows) {
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

function anonymizeSample({ sampleId, source, sheets, entries, expectedCoverage, pairedLiveStatuses = null }) {
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const ordered = [...sheets].sort(
    (left, right) => left.startMinute - right.startMinute || left.id - right.id
  );
  const sourceIdMap = new Map(ordered.map((sheet, index) => [sheet.id, 10_000 + index + 1]));
  const entryIdMap = new Map(ordered.map((sheet, index) => [sheet.scheduleEntryId, 20_000 + index + 1]));
  const streamerIdMap = new Map();
  const hostNameMap = new Map();

  function anonymizedHost(entry) {
    if (!streamerIdMap.has(entry.streamerId)) {
      const ordinal = streamerIdMap.size + 1;
      streamerIdMap.set(entry.streamerId, 30_000 + ordinal);
      hostNameMap.set(entry.streamerId, `主播${String.fromCharCode(64 + ordinal)}`);
    }
    return {
      streamerId: streamerIdMap.get(entry.streamerId),
      hostName: hostNameMap.get(entry.streamerId),
    };
  }

  const sourceSheets = ordered.map((sheet) => {
    const entry = entryById.get(sheet.scheduleEntryId);
    if (!entry || !Number.isInteger(entry.streamerId)) {
      throw new Error(`${sampleId} 缺少稳定主播身份，不能作为 resolved 样本`);
    }
    const host = anonymizedHost(entry);
    return {
      id: sourceIdMap.get(sheet.id),
      scheduleEntryId: entryIdMap.get(sheet.scheduleEntryId),
      businessDate: sheet.businessDate,
      roomId: 1,
      roomName: "直播间 A",
      accountName: sheet.accountName === "大号" ? "账号 B" : "账号 A",
      hostName: host.hostName,
      streamerId: host.streamerId,
      startMinute: sheet.startMinute,
      endMinute: sheet.endMinute,
      predecessorSheetId: sourceIdMap.get(sheet.predecessorSheetId) ?? null,
      status: sheet.status,
      finalMetrics: source === "live" ? selectFinalMetrics(sheet.finalMetrics) : {},
    };
  });

  const scheduleEntries = ordered.map((sheet) => {
    const entry = entryById.get(sheet.scheduleEntryId);
    const host = anonymizedHost(entry);
    return {
      id: entryIdMap.get(sheet.scheduleEntryId),
      schedule_date: sheet.businessDate,
      room_id: 1,
      room_name: "直播间 A",
      account_name: sheet.accountName === "大号" ? "账号 B" : "账号 A",
      host_name_snapshot: host.hostName,
      streamer_id: host.streamerId,
      start_minute: sheet.startMinute,
      end_minute: sheet.endMinute,
    };
  });

  return {
    sampleId,
    source,
    historicalDate: ordered[0].businessDate,
    sourceSheets,
    scheduleEntries,
    pairedLiveStatuses,
    expectedCoverage,
  };
}

function anonymizeMissingSourceSample({ entries, pairedLiveStatuses }) {
  const ordered = [...entries].sort(
    (left, right) => left.startMinute - right.startMinute || left.id - right.id
  );
  const streamerIdMap = new Map();

  const scheduleEntries = ordered.map((entry, index) => {
    if (!Number.isInteger(entry.streamerId)) {
      throw new Error("W3-HIST-03 缺少稳定主播身份，不能作为缺失来源样本");
    }
    if (!streamerIdMap.has(entry.streamerId)) {
      streamerIdMap.set(entry.streamerId, streamerIdMap.size + 1);
    }
    const ordinal = streamerIdMap.get(entry.streamerId);
    return {
      id: 20_000 + index + 1,
      schedule_date: entry.scheduleDate,
      room_id: 1,
      room_name: "直播间 A",
      account_name: "账号 A",
      host_name_snapshot: `主播${String.fromCharCode(64 + ordinal)}`,
      streamer_id: 30_000 + ordinal,
      start_minute: entry.startMinute,
      end_minute: entry.endMinute,
    };
  });

  return {
    sampleId: "W3-HIST-03",
    source: "qianchuan",
    historicalDate: ordered[0].scheduleDate,
    sourceSheets: [],
    scheduleEntries,
    pairedLiveStatuses,
    expectedCoverage: { included: 0, pending: 0, needs_review: 0, missing_source: 2, identity_unresolved: 0 },
  };
}

async function main() {
  const [liveDayOne, scheduleDayOne, qianMissingDay, scheduleMissingDay, liveMissingDay] = await Promise.all([
    getJson("/live-data-sheets?date=2026-08-01"),
    getJson("/schedules?date=2026-08-01"),
    getJson("/qianchuan-data-sheets?date=2026-06-30"),
    getJson("/schedules?date=2026-06-30"),
    getJson("/live-data-sheets?date=2026-06-30"),
  ]);

  const dayOneLiveSheets = liveDayOne.data.sheets.filter(isWaterPumpCompleted);
  const dayOneEntries = scheduleDayOne.data.filter((entry) => entry.roomId === 2);
  const missingDayQianSheets = qianMissingDay.data.sheets.filter(
    (sheet) => sheet.roomName === "水泵直播间"
  );
  const missingDayEntries = scheduleMissingDay.data.filter(
    (entry) => entry.roomId === 2 && entry.accountName === "小号"
  );
  const missingDayLiveByScheduleId = new Map(
    liveMissingDay.data.sheets
      .filter(isWaterPumpCompleted)
      .map((sheet) => [sheet.scheduleEntryId, sheet.status])
  );

  const continuationSheets = dayOneLiveSheets.filter(
    (sheet) => sheet.accountName === "小号" && sheet.startMinute >= 480 && sheet.endMinute <= 960
  );
  const reopenSheets = dayOneLiveSheets.filter(
    (sheet) => sheet.accountName === "大号" && [960, 1200].includes(sheet.startMinute)
  );

  if (continuationSheets.length !== 4 || continuationSheets.some((sheet, index) => (
    index > 0 && sheet.predecessorSheetId !== continuationSheets[index - 1].id
  ))) {
    throw new Error("未找到预期的连续接播历史样本");
  }
  if (reopenSheets.length !== 2 || reopenSheets[0].endMinute >= reopenSheets[1].startMinute) {
    throw new Error("未找到预期的同日停播后重开历史样本");
  }
  if (
    missingDayEntries.length !== 2
    || missingDayQianSheets.some((sheet) => missingDayEntries.some((entry) => entry.id === sheet.scheduleEntryId))
  ) {
    throw new Error("未找到预期的千川缺失来源历史样本");
  }
  const pairedLiveStatuses = missingDayEntries.map((entry) => missingDayLiveByScheduleId.get(entry.id));
  if (pairedLiveStatuses.some((status) => status !== "completed")) {
    throw new Error("千川缺失来源样本缺少对应已完成直播单");
  }

  const samples = [
    anonymizeSample({
      sampleId: "W3-HIST-01",
      source: "live",
      sheets: continuationSheets,
      entries: uniqueById(dayOneEntries),
      expectedCoverage: { included: 4, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 },
    }),
    anonymizeSample({
      sampleId: "W3-HIST-02",
      source: "live",
      sheets: reopenSheets,
      entries: uniqueById(dayOneEntries),
      expectedCoverage: { included: 2, pending: 0, needs_review: 0, missing_source: 0, identity_unresolved: 0 },
    }),
    anonymizeMissingSourceSample({ entries: uniqueById(missingDayEntries), pairedLiveStatuses }),
  ];

  const payload = {
    schemaVersion: 1,
    provenance: {
      type: "read_only_historical_capture",
      sourceSystem: "live-workbench",
      deidentification: "主播、账号、直播间、数据单与排班 ID 均已替换；保留真实日期、时段连续性、状态和 finalMetrics 数值。",
    },
    samples,
  };
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  await writeFile(OUTPUT_PATH, serialized, "utf8");
  console.log(JSON.stringify({
    outputPath: OUTPUT_PATH,
    samples: samples.map((sample) => ({ sampleId: sample.sampleId, rows: sample.sourceSheets.length })),
    sha256: createHash("sha256").update(serialized).digest("hex"),
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
