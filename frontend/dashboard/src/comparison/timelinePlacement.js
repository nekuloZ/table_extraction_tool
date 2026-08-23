export const CHAIN_MAP_AXIS = Object.freeze({ startMinute: 6 * 60, endMinute: 26 * 60 });

export function buildTimelinePlacement({
  startMinute,
  endMinute,
  timeEvidenceStatus,
  axis = CHAIN_MAP_AXIS,
} = {}) {
  if (timeEvidenceStatus !== "verified") {
    return {
      kind: "status",
      status: timeEvidenceStatus === "pending" ? "pending" : "unavailable",
      label: timeEvidenceStatus === "pending" ? "实际时段待核验" : "实际时段不可用",
    };
  }
  const start = Number(startMinute);
  const end = Number(endMinute);
  const axisStart = Number(axis?.startMinute);
  const axisEnd = Number(axis?.endMinute);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { kind: "status", status: "invalid", label: "实际时段无效" };
  }
  if (!Number.isFinite(axisStart) || !Number.isFinite(axisEnd) || axisEnd <= axisStart) {
    return { kind: "status", status: "invalid_axis", label: "时间轴不可用" };
  }
  if (start < axisStart || end > axisEnd) {
    return { kind: "status", status: "out_of_range", label: "超出展示范围" };
  }
  const duration = axisEnd - axisStart;
  return {
    kind: "proportional",
    left: ((start - axisStart) / duration) * 100,
    width: ((end - start) / duration) * 100,
  };
}
