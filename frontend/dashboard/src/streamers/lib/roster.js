import { isSchedulableStreamer } from "../../lib/streamers.js";
import {
  normalizeStreamerStatus,
  streamerStatusLabel,
} from "../../lib/streamer-status.js";

export function streamerId(streamer) {
  return String(streamer.id);
}

export function isHiredStreamer(streamer) {
  return isSchedulableStreamer(streamer);
}

export function isArchivedStreamer(streamer) {
  return !isHiredStreamer(streamer);
}

export function rosterStateLabel(streamer) {
  return isHiredStreamer(streamer) ? "已录用" : "已归档";
}

export function streamerStage(streamer) {
  return normalizeStreamerStatus(streamer?.cooperationStatus);
}

export function attentionReasons(streamer, products = []) {
  const reasons = [];
  const stage = streamerStage(streamer);
  const hired = isHiredStreamer(streamer);

  if (hired && stage === "trialing") {
    reasons.push("试播待处理");
  }
  if (!streamerProductIds(streamer).length) {
    reasons.push("归属品待配置");
  } else if (streamerProductIds(streamer).some(id => !products.some(product => Number(product.id) === id))) {
    reasons.push("归属品待核对");
  }

  return reasons;
}

export function streamerProductIds(streamer) {
  return [...new Set((Array.isArray(streamer?.productIds) ? streamer.productIds : [])
    .filter(id => typeof id === "number" || (typeof id === "string" && /^\d+$/.test(id)))
    .map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
}

export function productNames(streamer, products = []) {
  return streamerProductIds(streamer).map(id =>
    products.find(product => Number(product.id) === id)?.name || `品 #${id}（待核对）`);
}

export function productSummary(streamer, products = []) {
  return productNames(streamer, products).join("、") || "未分品";
}

export function streamerSearchText(streamer, products = []) {
  return [
    streamer.name,
    streamerStatusLabel(streamer.cooperationStatus),
    rosterStateLabel(streamer),
    streamer.notes,
    ...productNames(streamer, products),
  ]
    .join(" ")
    .toLowerCase();
}

export function buildStreamerRosterStats(streamers, products = []) {
  const items = streamers || [];
  const hiredCount = items.filter(isHiredStreamer).length;
  const trialCount = items.filter(
    (streamer) => isHiredStreamer(streamer) && streamerStage(streamer) === "trialing"
  ).length;

  return {
    hiredCount,
    attentionCount: items.filter((streamer) => attentionReasons(streamer, products).length > 0)
      .length,
    trialCount,
    formalCount: items.filter(
      (streamer) =>
        isHiredStreamer(streamer) &&
        ["full_time", "part_time"].includes(streamerStage(streamer))
    ).length,
    archivedCount: items.filter(isArchivedStreamer).length,
  };
}

export function hasStreamerRosterFilters({
  productFilter = "",
  query = "",
  rosterFilter = "hired",
  stageFilter = "",
} = {}) {
  return Boolean(
    productFilter || String(query).trim() || rosterFilter !== "hired" || stageFilter
  );
}

export function filterAndSortStreamers(
  streamers,
  { productFilter = "", rosterFilter = "hired", stageFilter = "", query = "", products = [] } = {}
) {
  const keyword = String(query || "").trim().toLowerCase();

  return [...(streamers || [])]
    .filter((streamer) => !productFilter || streamerProductIds(streamer).some(id => String(id) === String(productFilter)))
    .filter((streamer) => {
      if (rosterFilter === "all") return true;
      if (rosterFilter === "attention") {
        return attentionReasons(streamer, products).length > 0;
      }
      return rosterFilter === "hired"
        ? isHiredStreamer(streamer)
        : isArchivedStreamer(streamer);
    })
    .filter((streamer) => !stageFilter || streamerStage(streamer) === stageFilter)
    .filter((streamer) => !keyword || streamerSearchText(streamer, products).includes(keyword))
    .sort(
      (left, right) =>
        Number(isHiredStreamer(right)) - Number(isHiredStreamer(left)) ||
        String(left.cooperationStatus || "").localeCompare(
          String(right.cooperationStatus || "")
        ) ||
        left.name.localeCompare(right.name, "zh-CN")
    );
}
