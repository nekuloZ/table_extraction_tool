// Only for NEW schedule eligibility. Historical facts must remain readable.
// Input is the canonical room/streamer read model, not names or old roomIds.
function positiveId(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^[0-9]+$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function evaluateStreamerProductEligibility({ room, streamer } = {}) {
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

module.exports = { evaluateStreamerProductEligibility };
