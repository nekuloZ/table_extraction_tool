import { useEffect, useState } from "react";
import { api } from "@/api";
import { StatusBanner } from "@/components/StatusBanner";
import { CompetitorTaskDrawer } from "@/competitors/CompetitorTaskDrawer";
import DataTable from "@/comparison/components/DataTable";
import { sheetSyncPreviewRows } from "../sheetSyncPreviewModel";

const columns = [
  { key: "date", label: "日期", width: 112 }, { key: "account", label: "工作台账号", width: 160 },
  { key: "time", label: "计划时间", width: 175 }, { key: "host", label: "主播", width: 110 },
  { key: "region", label: "写入分区", width: 160 }, { key: "status", label: "检查结果", width: 260, truncate: false },
  { key: "target", label: "目标工作簿 / 工作表 ID", width: 350, truncate: false },
];
export function ScheduleSheetSyncDrawer({ scope, onClose }) {
  const [state, setState] = useState({ loading: true, error: "", items: [] });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    let current = true;
    const timeout = setTimeout(() => controller.abort(), 30000);
    setState({ loading: true, error: "", items: [] });
    api.post("/api/schedule-sheet-sync/preview", { scheduleIds: scope.entries.map(entry => Number(entry.id)) }, { signal: controller.signal })
      .then(response => {
        if (!response?.data?.previewOnly || !Array.isArray(response.data.items)) throw new Error("预览响应无效，请重试");
        if (current) setState({ loading: false, error: "", items: response.data.items });
      }).catch(error => {
        if (current) setState({ loading: false, error: controller.signal.aborted ? "预览请求超时，请重试" : error.message, items: [] });
      }).finally(() => clearTimeout(timeout));
    return () => { current = false; clearTimeout(timeout); controller.abort(); };
  }, [scope, refresh]);
  const rows = sheetSyncPreviewRows(state.items, scope?.entries || []);
  return <CompetitorTaskDrawer open={Boolean(scope)} onClose={onClose} wide panelId="schedule-sheet-sync-drawer"
    title="同步飞书 · 只读预览" description="仅检查工作台配置和排班内容，不会向飞书写入数据。">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold text-ed-ink">{scope?.label}</h3><p className="mt-1 text-xs text-ed-muted">{scope?.entries.length || 0} 个班次 · 打开时的范围，重新打开可更新选择</p></div>
      <button type="button" disabled={state.loading} onClick={() => setRefresh(n => n + 1)}
        className="min-h-11 rounded-lg border border-ed-border bg-ed-surface px-4 text-sm text-ed-ink disabled:opacity-50">重新检查</button>
    </div>
    <StatusBanner tone="info" className="mb-4">只预填日期、账号、计划时间和主播。上一场是否下播、下播人数和截图保持原样。飞书权限与目标单元格尚未核验。</StatusBanner>
    {state.loading ? <p role="status" className="py-10 text-center text-sm text-ed-muted">正在读取排班与目标配置…</p> : state.error ?
      <StatusBanner tone="error">{state.error}。没有生成可用预览，也没有写入飞书。</StatusBanner> :
      <DataTable columns={columns} rows={rows} tableId="schedule-sheet-sync-preview" getRowKey={row => row.id} enableColumnSettings={false} emptyText="当前范围没有排班，无需同步" />}
    <p className="mt-4 border-t border-ed-border pt-3 text-xs leading-6 text-ed-muted">当前阶段不提供“确认同步”。完成目标配置、写权限与回读保护验收后再开放写入。</p>
  </CompetitorTaskDrawer>;
}
