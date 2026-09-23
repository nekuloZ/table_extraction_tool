export function roomSettingsDraft(room) {
  if (!Number.isSafeInteger(room?.slotIndex) || room.slotIndex < 1 ||
      !Number.isSafeInteger(room.revision) || room.revision < 1) {
    throw new Error("直播间标识或版本缺失，请刷新页面后重试。");
  }
  return {
    roomId: room.slotIndex,
    expectedRevision: room.revision,
    name: room.name || "",
    productId: room.productId == null ? "" : String(room.productId),
    accountIds: Array.isArray(room.accountIds) ? room.accountIds.map(Number) : [],
  };
}

export function roomProductOptions(value) {
  const items = Array.isArray(value) ? value.map(item => ({
    ...item,
    id: typeof item?.id === "number" || (typeof item?.id === "string" && /^[0-9]+$/.test(item.id))
      ? Number(item.id) : NaN,
  })) : null;
  if (!items || items.some(item => !Number.isSafeInteger(item.id) ||
      item.id < 1 || typeof item.name !== "string" || !item.name.trim()) ||
      new Set(items.map(item => item.id)).size !== items.length) {
    throw new Error("品字典响应无效，请重试；未将读取失败当作未配置品。");
  }
  return items.filter(item => item.isActive !== false);
}

export function roomSettingsPayload({ baseline, name, productId, accountIds, products }) {
  if (!baseline) throw new Error("请重新打开直播间设置。");
  if (!name.trim()) throw new Error("请填写直播间名称。");
  const id = productId === "" ? null : Number(productId);
  if (id !== null && (!Number.isSafeInteger(id) || id < 1 || !products.some(item => item.id === id))) {
    throw new Error("当前品不在可用字典中，请重新选择；不会自动清空原品。");
  }
  return {name: name.trim(), productId: id, accountIds: [...accountIds],
    expectedRevision: baseline.expectedRevision};
}
