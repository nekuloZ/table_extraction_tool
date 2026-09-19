(function initSheetSubmissionPresentation(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.SheetSubmissionPresentation = api;
})(typeof globalThis === "object" ? globalThis : self, function createSheetSubmissionPresentation() {
  // Presentation only: never infer adoption/confirmation from upload success.
  const labels = {
    waiting_end: ["等待本段结束", ""],
    scheduled: ["等待自动上传", ""],
    due_now: ["即将上传", "warn"],
    retrying: ["自动重试中", "warn"],
    preparing_snapshot: ["正在准备快照", "warn"],
    waiting_snapshot: ["等待页面数据", "warn"],
    submitting: ["正在上传", "warn"],
    pending: ["已接收，待处理", "warn"],
    submitted: ["上传成功", "good"],
    protected: ["已确认，未覆盖", "good"],
    recovered_manually: ["已手动恢复", "good"],
    attention: ["需要人工处理", "bad"],
    failed: ["上传失败", "bad"],
    unready: ["页面尚未就绪", "bad"],
    unbound: ["尚未绑定", "bad"],
    idle: ["暂无待上传数据单", ""],
  };
  function present(status = "") {
    const key = String(status || "idle");
    return Object.prototype.hasOwnProperty.call(labels, key)
      ? [...labels[key]] : ["状态未知，请刷新", "warn"];
  }
  return { present };
});
