import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ScheduleAccountsDrawer } from "../../frontend/dashboard/src/schedule/components/ScheduleAccountsDrawer";
import { api } from "../../frontend/dashboard/src/api";
import "../../frontend/dashboard/src/styles.css";
function Gate() {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  async function refresh() {
    setLoading(true);
    try { setAccounts((await api.get("/api/schedules/accounts")).data); setError(""); }
    catch (e) { setError(e.message); } finally { setLoading(false); }
  }
  async function save(path, body, method) {
    setSaving(true);
    try { await api[method](path, body); await refresh(); return true; }
    catch (e) { setError(e.message); return false; } finally { setSaving(false); }
  }
  return <main className="p-6"><h1>账号管理 · 隔离验收样本</h1><button id="open-accounts" className="rounded border p-3" onClick={() => { setOpen(true); refresh(); }}>账号管理</button>
    <ScheduleAccountsDrawer open={open} accounts={accounts} loading={loading} saving={saving} error={error}
      onClose={() => setOpen(false)} onRetry={refresh}
      onCreate={displayName => save("/api/schedules/accounts", { displayName }, "post")}
      onRename={(id, displayName) => save(`/api/schedules/accounts/${id}`, { displayName }, "patch")} />
  </main>;
}
createRoot(document.getElementById("root")).render(<Gate />);
