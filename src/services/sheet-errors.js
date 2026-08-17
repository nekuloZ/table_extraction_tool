function sheetError(message, options = {}) {
  const normalized = typeof options === "number" ? { status: options } : options;
  const {
    status = 400,
    code = "SHEET_INVALID_REQUEST",
    details,
  } = normalized || {};
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.details = details;
  error.expose = true;
  return error;
}

function sheetRevisionConflict(details) {
  return sheetError("此数据单已被其他人更新，请先同步后再保存", {
    status: 409,
    code: "SHEET_REVISION_CONFLICT",
    details,
  });
}

function requiredExpectedRevision(value) {
  const revision = Number(value);
  if (!Number.isInteger(revision) || revision <= 0) {
    throw sheetRevisionConflict({ reason: "expected_revision_required" });
  }
  return revision;
}

module.exports = {
  requiredExpectedRevision,
  sheetError,
  sheetRevisionConflict,
};
