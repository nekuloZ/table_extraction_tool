import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { Button, Card } from "@tremor/react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RefreshCcw,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { QianchuanModuleTabs } from "@/components/QianchuanModuleTabs";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";

const QIANCHUAN_HOME_URL = "https://qianchuan.jinritemai.com/";
const EMPTY_FORM = {
  planName: "",
  roomName: "",
  accountName: "",
  qianchuanAccountName: "",
  planUrl: "",
};

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function hasAdvertiserContext(value) {
  try {
    return Boolean(new URL(value).searchParams.get("aavid"));
  } catch {
    return false;
  }
}

function StatusMessage({ tone, children }) {
  const error = tone === "error";
  const Icon = error ? AlertTriangle : CheckCircle2;
  return (
    <div
      role={error ? "alert" : "status"}
      className={[
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        error
          ? "border-ed-danger/30 bg-ed-danger-soft text-ed-danger"
          : "border-ed-success/30 bg-ed-success-soft text-ed-success",
      ].join(" ")}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

function PlanDialog({ open, rooms, plan, onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const initialForm = plan
      ? {
          planName: plan.planName,
          roomName: plan.roomName,
          accountName: plan.accountName,
          qianchuanAccountName: plan.qianchuanAccountName || "",
          planUrl: plan.canonicalUrl,
        }
      : { ...EMPTY_FORM, roomName: rooms[0]?.name || "" };
    setForm(initialForm);
    setError("");
  }, [open, plan, rooms]);

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = plan
        ? await api.patch(`/api/qianchuan-plans/${plan.id}`, form)
        : await api.post("/api/qianchuan-plans", form);
      onSaved(result.data, Boolean(plan));
      onClose();
    } catch (submitError) {
      setError(submitError.message || (plan ? "更新计划失败" : "添加计划失败"));
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "mt-1 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2.5 text-sm text-ed-ink outline-none placeholder:text-ed-muted focus:border-ed-primary focus:ring-1 focus:ring-ed-primary";

  return (
    <Transition show={open} as={Fragment}>
      <Dialog onClose={saving ? () => {} : onClose} className="relative z-50">
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
        </Transition.Child>
        <div className="fixed inset-0 overflow-y-auto p-4 sm:flex sm:items-center sm:justify-center">
          <Transition.Child
            as={Fragment}
            enter="ease-out duration-200"
            enterFrom="opacity-0 translate-y-2 sm:scale-95"
            enterTo="opacity-100 translate-y-0 sm:scale-100"
            leave="ease-in duration-150"
            leaveFrom="opacity-100 translate-y-0 sm:scale-100"
            leaveTo="opacity-0 translate-y-2 sm:scale-95"
          >
            <Dialog.Panel className="mx-auto w-full max-w-xl rounded-lg border border-ed-border bg-ed-surface p-5 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Dialog.Title className="text-base font-bold text-ed-ink">
                    {plan ? "修正计划链接" : "添加千川计划"}
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-xs text-ed-muted">
                    {plan ? "重新粘贴包含 aavid 与 adId 的详情页链接" : "登记计划详情页链接"}
                  </Dialog.Description>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={submit} className="mt-5 space-y-4">
                <label className="block text-sm font-medium text-ed-ink">
                  计划名称
                  <input
                    autoFocus
                    required
                    value={form.planName}
                    onChange={update("planName")}
                    className={inputClass}
                    placeholder="例如：护肤精华套装通投拉满"
                  />
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-ed-ink">
                    直播间
                    <input
                      required
                      list="qianchuan-plan-rooms"
                      value={form.roomName}
                      onChange={update("roomName")}
                      className={inputClass}
                    />
                    <datalist id="qianchuan-plan-rooms">
                      {rooms.map((room) => (
                        <option key={room.slotIndex || room.name} value={room.name} />
                      ))}
                    </datalist>
                  </label>
                  <label className="block text-sm font-medium text-ed-ink">
                    直播账号
                    <input
                      required
                      list="qianchuan-plan-live-accounts"
                      value={form.accountName}
                      onChange={update("accountName")}
                      className={inputClass}
                      placeholder="大号 / 小号 / 小小号"
                    />
                    <datalist id="qianchuan-plan-live-accounts">
                      <option value="大号" />
                      <option value="小号" />
                      <option value="小小号" />
                    </datalist>
                  </label>
                </div>

                <label className="block text-sm font-medium text-ed-ink">
                  千川账号 <span className="font-normal text-ed-muted">（选填）</span>
                  <input
                    value={form.qianchuanAccountName}
                    onChange={update("qianchuanAccountName")}
                    className={inputClass}
                    placeholder="千川后台显示的账号名称"
                  />
                </label>

                <label className="block text-sm font-medium text-ed-ink">
                  计划详情页链接
                  <input
                    required
                    type="url"
                    value={form.planUrl}
                    onChange={update("planUrl")}
                    className={inputClass}
                    placeholder="https://qianchuan.jinritemai.com/uni-prom/detail?aavid=...&adId=..."
                  />
                </label>

                {error ? <StatusMessage tone="error">{error}</StatusMessage> : null}

                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
                    取消
                  </Button>
                  <Button type="submit" icon={plan ? Pencil : Plus} loading={saving}>
                    {plan ? "保存链接" : "添加计划"}
                  </Button>
                </div>
              </form>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}

export function QianchuanPlansView() {
  const [plans, setPlans] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadPlans = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api.get("/api/qianchuan-plans");
      setPlans(result.data || []);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "计划列表加载失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
    api
      .get("/api/schedules/rooms")
      .then((result) => setRooms(result.data || []))
      .catch(() => setRooms([]));
  }, [loadPlans]);

  const refreshFromRealtime = useCallback(
    () => loadPlans({ silent: true }),
    [loadPlans]
  );
  useRealtimeRefresh({
    topics: ["qianchuan-plans"],
    refresh: refreshFromRealtime,
  });

  const roomCount = useMemo(
    () => new Set(plans.map((plan) => plan.roomName).filter(Boolean)).size,
    [plans]
  );

  const saved = (plan, updated) => {
    setPlans((current) => [plan, ...current.filter((item) => item.id !== plan.id)]);
    setNotice(`已${updated ? "更新" : "添加"}「${plan.planName}」`);
    setError("");
  };

  const openDialog = (plan = null) => {
    setEditingPlan(plan);
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingPlan(null);
  };

  const remove = async (plan) => {
    const confirmed = window.confirm(
      `仅移除工作台里的「${plan.planName}」登记，不会删除千川后台计划。确定继续？`
    );
    if (!confirmed) return;
    setDeletingId(plan.id);
    setNotice("");
    try {
      await api.delete(`/api/qianchuan-plans/${plan.id}`);
      setPlans((current) => current.filter((item) => item.id !== plan.id));
      setNotice(`已移除「${plan.planName}」`);
      setError("");
    } catch (deleteError) {
      setError(deleteError.message || "移除计划失败");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5" aria-busy={loading || refreshing}>
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-ed-muted">
              直播模块 · 巨量数据
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              巨量数据
            </h1>
            <p className="mt-1 text-sm text-ed-ink-soft">
              直播间投放计划与千川账号归属
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={QIANCHUAN_HOME_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-10 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink no-underline shadow-sm hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              打开巨量千川
            </a>
            <Button icon={Plus} onClick={() => openDialog()}>
              添加计划
            </Button>
          </div>
        </header>

        <QianchuanModuleTabs />

        {error ? <StatusMessage tone="error">{error}</StatusMessage> : null}
        {notice ? <StatusMessage tone="success">{notice}</StatusMessage> : null}

        <Card className="overflow-hidden rounded-lg border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="flex min-h-14 items-center justify-between gap-3 border-b border-ed-border px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-ed-ink">已登记计划</h2>
              <p className="mt-0.5 text-xs text-ed-muted">
                {plans.length} 条计划 · {roomCount} 个直播间
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadPlans({ silent: true })}
              disabled={loading || refreshing}
              className="flex h-9 w-9 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
              aria-label="刷新计划列表"
              title="刷新计划列表"
            >
              <RefreshCcw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-[860px] w-full border-collapse text-sm">
              <thead className="bg-ed-surface-soft text-left text-xs font-semibold text-ed-muted">
                <tr>
                  <th className="px-4 py-3">计划名称</th>
                  <th className="px-4 py-3">直播间</th>
                  <th className="px-4 py-3">直播账号</th>
                  <th className="px-4 py-3">千川账号</th>
                  <th className="px-4 py-3">计划 ID</th>
                  <th className="px-4 py-3">更新时间</th>
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ed-border">
                {loading ? (
                  <tr>
                    <td colSpan="7" className="h-40 px-4 text-center text-ed-muted">
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        正在加载计划
                      </span>
                    </td>
                  </tr>
                ) : plans.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="h-40 px-4 text-center">
                      <p className="font-semibold text-ed-ink">暂无已登记计划</p>
                    </td>
                  </tr>
                ) : (
                  plans.map((plan) => (
                    <tr key={plan.id} className="hover:bg-ed-surface-soft/70">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={plan.canonicalUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="inline-flex items-center gap-1.5 font-semibold text-ed-primary no-underline hover:underline"
                          >
                            {plan.planName}
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                          {!hasAdvertiserContext(plan.canonicalUrl) ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-ed-warning-soft px-2 py-0.5 text-xs font-medium text-ed-warning">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              需修正链接
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-ed-ink">{plan.roomName}</td>
                      <td className="px-4 py-3 text-ed-ink">{plan.accountName}</td>
                      <td className="px-4 py-3 text-ed-ink-soft">
                        {plan.qianchuanAccountName || "-"}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ed-ink-soft">{plan.adId}</td>
                      <td className="px-4 py-3 text-ed-muted">{formatDateTime(plan.updatedAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openDialog(plan)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
                            aria-label={`修正${plan.planName}链接`}
                            title="修正链接"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(plan)}
                            disabled={deletingId === plan.id}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ed-muted hover:bg-ed-danger-soft hover:text-ed-danger disabled:opacity-50"
                            aria-label={`移除${plan.planName}`}
                            title="移除登记"
                          >
                            {deletingId === plan.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <PlanDialog
        open={dialogOpen}
        rooms={rooms}
        plan={editingPlan}
        onClose={closeDialog}
        onSaved={saved}
      />
    </Layout>
  );
}
