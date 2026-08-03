function actualSegmentError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeActualSegmentRange(input = {}) {
  const startMinute = Number(input.startMinute);
  const endMinute = Number(input.endMinute);
  if (
    !Number.isInteger(startMinute) ||
    !Number.isInteger(endMinute) ||
    startMinute < 0 ||
    startMinute >= 1440 ||
    endMinute <= startMinute ||
    endMinute > 2880
  ) {
    throw actualSegmentError("实际直播时段无效");
  }
  return { startMinute, endMinute };
}

function segmentsOverlap(left, right) {
  return (
    Number(left.start_minute ?? left.startMinute) <
      Number(right.end_minute ?? right.endMinute) &&
    Number(right.start_minute ?? right.startMinute) <
      Number(left.end_minute ?? left.endMinute)
  );
}

function assertActualSegmentDoesNotOverlap(range, existingSegments = []) {
  if (existingSegments.some((segment) => segmentsOverlap(segment, range))) {
    throw actualSegmentError("实际直播时段不能与同一排班的已有数据单重叠", 409);
  }
}

module.exports = {
  actualSegmentError,
  assertActualSegmentDoesNotOverlap,
  normalizeActualSegmentRange,
  segmentsOverlap,
};
