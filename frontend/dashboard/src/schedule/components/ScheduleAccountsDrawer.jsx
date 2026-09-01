import { useMemo, useState } from "react";
import { CompetitorTaskDrawer } from "@/competitors/CompetitorTaskDrawer";

function RoomNames({ account }) {
  if (!account.roomNames?.length) {
    return <span className="text-xs text-ed-muted">尚未关联直播间</span>;
  }
  return (
    <span className="text-xs text-ed-muted">
      {account.roomNames.join("、")}
    </span>
  );
}

export function ScheduleAccountsDrawer({
  open,
  accounts = [],
  loading,
  saving,
  error,
  onClose,
  onCreate,
  onConfirm,
  onRename,
  onMerge,
}) {
  const [newAccountName, setNewAccountName] = useState("");
  const [mergeTargets, setMergeTargets] = useState({});
  const [editingAccountId, setEditingAccountId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const candidates = useMemo(
    () => accounts.filter((account) => account.status === "candidate"),
    [accounts]
  );
  const confirmed = useMemo(
    () => accounts.filter((account) => account.status === "confirmed"),
    [accounts]
  );

  const submitNewAccount = async (event) => {
    event.preventDefault();
    const saved = await onCreate(newAccountName.trim());
    if (saved) setNewAccountName("");
  };

  const startRename = (account) => {
    setEditingAccountId(account.id);
    setRenameDraft(account.displayName);
  };

  const cancelRename = () => {
    if (saving) return;
    setEditingAccountId(null);
    setRenameDraft("");
  };

  const submitRename = async (event, account) => {
    event.preventDefault();
    const displayName = renameDraft.trim();
    if (!displayName || displayName === account.displayName) {
      cancelRename();
      return;
    }
    const saved = await onRename(account.id, displayName);
    if (saved) {
      setEditingAccountId(null);
      setRenameDraft("");
    }
  };

  return (
    <CompetitorTaskDrawer
      open={open}
      onClose={onClose}
      title="账号管理"
      description="先确认旧配置迁入的候选账号；同名账号是否共用由你手动决定，系统不会自动合并。"
      panelId="schedule-accounts-drawer"
    >
      <form className="flex gap-2" onSubmit={submitNewAccount}>
        <label className="min-w-0 flex-1 text-sm font-medium text-ed-ink">
          新建已确认账号
          <input
            value={newAccountName}
            onChange={(event) => setNewAccountName(event.target.value)}
            placeholder="例如：小小号"
            className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>
        <button
          type="submit"
          disabled={saving || !newAccountName.trim()}
          className="mt-7 h-10 rounded-md bg-ed-primary px-4 text-sm font-semibold text-ed-surface disabled:opacity-50"
        >
          新增
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
          {error}
        </p>
      )}

      <section className="mt-6">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-ed-ink">待确认 / 阻止切流</h3>
          <span className="text-xs text-ed-muted">{candidates.length} 个</span>
        </div>
        <p className="mt-1 text-xs leading-5 text-ed-muted">
          这些账号来自旧房间配置。确认独立账号不会改写历史排班或数据单；合并只迁移房间可用账号关联。
        </p>
        <div className="mt-3 divide-y divide-ed-border rounded-md border border-ed-border">
          {loading ? (
            <p className="px-3 py-4 text-sm text-ed-muted">正在读取账号…</p>
          ) : candidates.length === 0 ? (
            <p className="px-3 py-4 text-sm text-ed-muted">没有待确认账号。</p>
          ) : candidates.map((account) => (
            <div key={account.id} className="space-y-2 px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ed-ink">{account.displayName}</p>
                  <RoomNames account={account} />
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onConfirm(account.id)}
                  className="rounded-md border border-ed-border px-3 py-1.5 text-xs font-semibold text-ed-ink hover:border-ed-primary hover:text-ed-primary disabled:opacity-50"
                >
                  确认独立账号
                </button>
              </div>
              {confirmed.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <select
                    value={mergeTargets[account.id] || ""}
                    onChange={(event) => setMergeTargets((current) => ({
                      ...current,
                      [account.id]: event.target.value,
                    }))}
                    aria-label={`选择 ${account.displayName} 的合并目标`}
                    className="min-w-48 rounded-md border border-ed-border bg-ed-surface px-2 py-1.5 text-xs text-ed-ink outline-none focus:border-ed-primary"
                  >
                    <option value="">选择已确认账号合并</option>
                    {confirmed.map((target) => (
                      <option key={target.id} value={target.id}>{target.displayName}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={saving || !mergeTargets[account.id]}
                    onClick={() => onMerge(account.id, Number(mergeTargets[account.id]))}
                    className="rounded-md border border-ed-border px-3 py-1.5 text-xs font-semibold text-ed-ink hover:border-ed-primary hover:text-ed-primary disabled:opacity-50"
                  >
                    合并为所选账号
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="mt-6">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-ed-ink">已确认账号</h3>
          <span className="text-xs text-ed-muted">{confirmed.length} 个</span>
        </div>
        <p className="mt-1 text-xs leading-5 text-ed-muted">
          改名只更新账号展示名称和后续可选项，不改写历史排班或数据单，也不会自动合并同名账号。
        </p>
        <div className="mt-3 divide-y divide-ed-border rounded-md border border-ed-border">
          {confirmed.length === 0 ? (
            <p className="px-3 py-4 text-sm text-ed-muted">确认账号后会显示在这里。</p>
          ) : confirmed.map((account) => (
            <div key={account.id} className="px-3 py-3">
              {editingAccountId === account.id ? (
                <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => submitRename(event, account)}>
                  <label className="min-w-48 flex-1 text-xs font-medium text-ed-muted">
                    账号名称
                    <input
                      autoFocus
                      value={renameDraft}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      maxLength={30}
                      aria-label={`修改 ${account.displayName} 的账号名称`}
                      className="mt-1 w-full rounded-md border border-ed-border bg-ed-surface px-2 py-1.5 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={saving || !renameDraft.trim()}
                    className="rounded-md bg-ed-primary px-3 py-1.5 text-xs font-semibold text-ed-surface disabled:opacity-50"
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={cancelRename}
                    className="rounded-md border border-ed-border px-3 py-1.5 text-xs font-semibold text-ed-ink hover:border-ed-primary hover:text-ed-primary disabled:opacity-50"
                  >
                    取消
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ed-ink">{account.displayName}</p>
                    <RoomNames account={account} />
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => startRename(account)}
                    aria-label={`修改 ${account.displayName} 的账号名称`}
                    className="rounded-md border border-ed-border px-3 py-1.5 text-xs font-semibold text-ed-ink hover:border-ed-primary hover:text-ed-primary disabled:opacity-50"
                  >
                    编辑
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </CompetitorTaskDrawer>
  );
}
