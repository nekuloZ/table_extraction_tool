// Only for NEW schedule eligibility. Historical facts must remain readable.
// Input is the canonical room/streamer read model, not names or old roomIds.
function positiveId(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^[0-9]+$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function evaluateStreamerProductEligibility({ room, streamer } = {}) {
  const denied = (reasonCode) => ({ eligible: false, reasonCode });
  if (!room || !positiveId(room.slotIndex)) return denied("ROOM_NOT_FOUND");
  const productId = positiveId(room.productId);
  if (!productId) return denied("ROOM_PRODUCT_MISSING");
  if (!streamer || !positiveId(streamer.id)) return denied("STREAMER_NOT_FOUND");
  if (streamer.isActive === false || streamer.cooperationStatus === "trial_abandoned") {
    return denied("STREAMER_ARCHIVED");
  }
  if (streamer.isActive !== true) return denied("STREAMER_STATE_UNKNOWN");
  if (streamer.productIds == null || (Array.isArray(streamer.productIds) && !streamer.productIds.length)) {
    return denied("STREAMER_PRODUCT_MISSING");
  }
  if (!Array.isArray(streamer.productIds)) return denied("STREAMER_PRODUCT_INVALID");
  const products = streamer.productIds.map(positiveId);
  if (products.some((id) => id === null)) return denied("STREAMER_PRODUCT_INVALID");
  if (!products.includes(productId)) return denied("STREAMER_PRODUCT_MISMATCH");
  return { eligible: true, reasonCode: null };
}




export function filterScheduleStreamers(streamers, room) {
  return (streamers || []).filter(streamer =>
    evaluateStreamerProductEligibility({room, streamer}).eligible);
}

export function scheduleSelectionState({form, initial, rooms, streamers}) {
  const room = rooms.find(candidate => candidate.name === form.roomName);
  const candidates = filterScheduleStreamers(streamers, room);
  const streamer = streamers.find(candidate => Number(candidate.id) === Number(form.streamerId));
  const qualification = evaluateStreamerProductEligibility({room, streamer});
  const unchanged = Boolean(form.id && initial && Number(form.id) === Number(initial.id) &&
    Number(form.streamerId) > 0 && Number(form.streamerId) === Number(initial.streamerId) &&
    Number(room?.slotIndex) === Number(initial.roomId) &&
    form.scheduleDate === initial.scheduleDate &&
    Number(form.startMinute) === Number(initial.startMinute) &&
    Number(form.endMinute) === Number(initial.endMinute));
  const messages = {
    ROOM_NOT_FOUND: "请选择有效直播间",
    ROOM_PRODUCT_MISSING: "当前直播间未配置品，暂不可新排班",
    STREAMER_NOT_FOUND: "请选择一位同品主播",
    STREAMER_ARCHIVED: "该主播已归档，请选择同品的在用主播",
    STREAMER_STATE_UNKNOWN: "主播录用状态待核对，请刷新档案",
    STREAMER_PRODUCT_MISSING: "该主播尚未分品，请先核对主播档案",
    STREAMER_PRODUCT_INVALID: "主播的品配置无效，请先核对档案",
    STREAMER_PRODUCT_MISMATCH: "主播与直播间的品不匹配，请重新选择",
  };
  return {
    room, candidates, qualification, unchanged,
    error: qualification.eligible || unchanged ? "" : messages[qualification.reasonCode],
    retainedLabel: form.streamerId && !candidates.some(item => Number(item.id) === Number(form.streamerId))
      ? form.hostNameSnapshot || form.hostNames?.join("、") || "原排班主播" : "",
  };
}
