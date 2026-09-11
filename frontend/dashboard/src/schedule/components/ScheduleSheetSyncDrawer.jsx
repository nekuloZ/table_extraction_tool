import { useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { StatusBanner } from "@/components/StatusBanner";
import { CompetitorTaskDrawer } from "@/competitors/CompetitorTaskDrawer";
import DataTable from "@/comparison/components/DataTable";
import { sheetSyncPreviewRows, sheetSyncDayItems } from "../sheetSyncPreviewModel";

const columns = [
  { key: "date", label: "日期", width: 112 }, { key: "account", label: "工作台账号", width: 160 },
  { key: "time", label: "计划时间", width: 175 }, { key: "host", label: "主播", width: 110 },
  { key: "region", label: "写入分区", width: 160 }, { key: "status", label: "检查结果", width: 260, truncate: false },
  { key: "target", label: "目标工作簿 / 工作表 ID", width: 350, truncate: false },
];
export function ScheduleSheetSyncDrawer({ scope, onClose }) {
  const [state, setState] = useState({ loading: true, error: "", items: [] });
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState("");
  const sendingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setResult(""); }, [scope]);
  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    let current = true;
    const timeout = setTimeout(() => controller.abort(), 30000);
    setState({ loading: true, error: "", items: [] });
    setSelected("");
    api.post("/api/schedule-sheet-sync/preview", { scheduleIds: scope.entries.map(entry => Number(entry.id)) }, { signal: controller.signal })
      .then(response => {
        if (!response?.data?.previewOnly || !Array.isArray(response.data.items)) throw new Error("预览响应无效，请重试");
        if (current) setState({ loading: false, error: "", items: response.data.items, writesEnabled: response.data.writesEnabled === true });
      }).catch(error => {
        if (current) setState({ loading: false, error: controller.signal.aborted ? "预览请求超时，请重试" : error.message, items: [] });
      }).finally(() => clearTimeout(timeout));
    return () => { current = false; clearTimeout(timeout); controller.abort(); };
  }, [scope, refresh]);
  const rows = sheetSyncPreviewRows(state.items, scope?.entries || []);
  const dates = [...new Set(rows.map(row => row.date).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
  const chosen = sheetSyncDayItems(state.items, selected);
  async function send() {
    if (sendingRef.current || !chosen.length || !state.writesEnabled) return;
    sendingRef.current = true; setSending(true); setResult("");
    let completed = 0;
    try {
      for (const item of chosen) {
      if (!mounted.current) return;
      setResult(`${selected}：正在同步 ${completed + 1}/${chosen.length} 条…`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90000);
      let response;
      try {
      response = await api.post("/api/schedule-sheet-sync/execute", {
        scheduleId: item.scheduleId, operationId: item.operationId, expectedHash: item.fingerprint, confirm: true,
      }, { signal: controller.signal, headers: { "X-Schedule-Sync-Confirm": "1" } });
      } finally { clearTimeout(timeout); }
      if (!mounted.current) return;
      const outcome = response?.data;
      if (outcome?.state !== "succeeded") {
        setResult(`${selected}：已完成 ${completed}/${chosen.length} 条。排班 #${item.scheduleId} ${outcome?.state === "not_written" ? "未写入" : "结果待核查"}，已停止后续同步，请重新检查。`);
        return;
      }
      completed++;
      }
      setResult(`${selected}：${completed} 条排班已同步，回读通过。`);
    } catch {
      if (mounted.current) setResult(`${selected}：已完成 ${completed}/${chosen.length} 条，当前结果未确认，后续已停止。请重新检查，勿重复提交。`);
    } finally {
      sendingRef.current = false;
      if (mounted.current) { setSending(false); setSelected(""); setRefresh(n => n + 1); }
    }
  }
  return <CompetitorTaskDrawer open={Boolean(scope)} onClose={() => { if (!sendingRef.current) onClose(); }} wide panelId="schedule-sheet-sync-drawer"
    title="同步飞书" description="选择一天，确认同步当前直播间当天未播排班；预览本身不写表。">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold text-ed-ink">{scope?.label}</h3><p className="mt-1 text-xs text-ed-muted">{scope?.entries.length || 0} 个班次 · 打开时的范围，重新打开可更新选择</p></div>
      <button type="button" disabled={state.loading || sending} onClick={() => setRefresh(n => n + 1)}
        className="min-h-11 rounded-lg border border-ed-border bg-ed-surface px-4 text-sm text-ed-ink disabled:opacity-50">重新检查</button>
    </div>
    <StatusBanner tone="info" className="mb-4">只预填日期、账号、计划时间和主播。上一场是否下播、下播人数和截图保持原样。飞书权限与目标单元格尚未核验。</StatusBanner>
    {state.loading ? <p role="status" className="py-10 text-center text-sm text-ed-muted">正在读取排班与目标配置…</p> : state.error ?
      <StatusBanner tone="error">{state.error}。没有生成可用预览，也没有写入飞书。</StatusBanner> :
      <DataTable columns={columns} rows={selected ? rows.filter(row => row.date === selected) : rows} tableId="schedule-sheet-sync-preview" getRowKey={row => row.id} enableColumnSettings={false} emptyText="当前范围没有排班，无需同步" />}
    <div className="mt-4 space-y-3 border-t border-ed-border pt-4">
      {result && <p role="status" className="text-sm text-ed-ink">{result}</p>}
      {!state.loading && !state.writesEnabled && <p className="text-sm text-ed-muted">服务器写入开关尚未开放，当前仅可预览。</p>}
      <label className="block text-sm font-semibold text-ed-ink" htmlFor="sheet-sync-selection">选择同步日期</label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <select id="sheet-sync-selection" value={selected} disabled={sending || state.loading || !state.writesEnabled}
          onChange={event => setSelected(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink">
          <option value="">请选择一天</option>
          {dates.map(date => <option key={date} value={date}>{date} · {sheetSyncDayItems(state.items, date).length} 条可同步</option>)}
        </select>
        <button type="button" disabled={!chosen.length || sending || state.loading || !state.writesEnabled} onClick={send}
          className="min-h-11 shrink-0 rounded-lg bg-ed-primary px-5 text-sm font-semibold text-white disabled:opacity-50">{sending ? "写入并回读中…" : `确认同步当天${selected ? `（${chosen.length}条）` : ""}`}</button>
      </div>
      {selected && <p className="text-xs leading-6 text-ed-muted">仅同步当前直播间 {selected} 的 {chosen.length} 条未播排班，按开播时间顺序写入上表所示分区。有记录的行不覆盖，截图列保持原样。</p>}
      <p className="text-xs text-ed-muted">逐条执行，已播或已同步的排班不写；结果未知时保留服务端记录，不自动重试。</p>
    </div>
  </CompetitorTaskDrawer>;
}
