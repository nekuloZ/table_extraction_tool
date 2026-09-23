// One unresolved request per module scope and verified employee, in this browser tab only.
// The storage adapter is sessionStorage in the page; never persist credentials.
export function createRequestStore(storage, employeeId, scope = "create") {
  if (!["create", "lifecycle"].includes(scope)) throw new Error("主播请求备份范围无效。");
  const label = scope === "create" ? "创建" : "生命周期";
  if (typeof employeeId !== "string" || !/^[1-9]\d*$/.test(employeeId)) throw new Error("无法核对原员工。");
  // Default key and v1 envelope intentionally unchanged for existing creation backups.
  const key = "workbench:streamer-" + scope + ":v1:" + employeeId;
  const failure = () => new Error(label + "请求备份无法读写或已损坏，请保留当前页面并核对浏览器存储；不能另建请求。此提示不代表原请求未提交。");
  const read = () => {
    try {
      const raw = storage.getItem(key);
      if (raw === null) return null;
      const value = JSON.parse(raw);
      if (value?.version !== 1 || value.employeeId !== employeeId || !value.body ||
          !Object.hasOwn(value, "receipt")) throw failure();
      return value;
    } catch { throw failure(); }
  };
  const write = value => {
    try {
      const raw = JSON.stringify(value);
      storage.setItem(key, raw);
      if (storage.getItem(key) !== raw) throw failure();
    } catch { throw failure(); }
  };
  const requireRequest = requestId => {
    const current = read();
    if (!current || current.body.requestId !== requestId) throw new Error("原" + label + "请求备份已变化，请重新进入主播管理核对，不能覆盖。");
    return current;
  };
  return {
    read,
    begin(body) {
      const current = read();
      if (current && JSON.stringify(current.body) !== JSON.stringify(body))
        throw new Error("已有未核清" + label + "请求，请重新进入主播管理核对。");
      const value = current || { version: 1, employeeId, body, receipt: null };
      if (!current) write(value);
      return value;
    },
    saveReceipt(requestId, receipt) { write({ ...requireRequest(requestId), receipt }); },
    clear(requestId) {
      if (!read()) return;
      requireRequest(requestId);
      try {
        storage.removeItem(key);
        if (storage.getItem(key) !== null) throw failure();
      } catch { throw failure(); }
    },
  };
}
