import { useMemo, useState } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import DataTable from "@/comparison/components/DataTable";
import { QuickReplyEditDrawer } from "./QuickReplyEditDrawer";
import { api } from "@/api";

function truncate(text, max = 60) {
  if (!text || text.length <= max) return text;
  return text.slice(0, max) + "…";
}

export function QuickReplyLibraryTab({ entries, onEntriesChange }) {
  const [editingEntry, setEditingEntry] = useState(null);
  const [drawerWarnings, setDrawerWarnings] = useState([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(false);

  async function loadEntries() {
    setLoading(true);
    try {
      const result = await api.get("/api/quick-replies");
      onEntriesChange(result.data || []);
    } catch (err) {
      setFeedback({ message: err.message || "读取话术库失败", mode: "error" });
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(input) {
    setSaving(true);
    setFeedback(null);
    setDrawerWarnings([]);
    try {
      const result = editingEntry?.id
        ? await api.put(`/api/quick-replies/${editingEntry.id}`, input)
        : await api.post("/api/quick-replies", input);
      const data = result.data || {};
      const warnings = data.warnings || [];
      setDrawerWarnings(warnings);
      if (warnings.length === 0) {
        setEditingEntry(null);
      }
      await loadEntries();
      setFeedback({
        message: editingEntry?.id ? "话术已更新" : "话术已新增",
        mode: "success",
      });
    } catch (err) {
      const data = err.data || {};
      if (data.fields) {
        const fieldText = Object.entries(data.fields)
          .map(([k, v]) => `${k}: ${v}`)
          .join("；");
        setFeedback({ message: `校验失败：${fieldText}`, mode: "error" });
      } else {
        setFeedback({ message: err.message || "保存失败", mode: "error" });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(entry) {
    const preview = truncate(entry.replyText, 20);
    const ok = window.confirm(`确定删除「${entry.category}」话术？\n${preview}`);
    if (!ok) return;
    try {
      await api.delete(`/api/quick-replies/${entry.id}`);
      await loadEntries();
      setFeedback({ message: "话术已删除", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "删除失败", mode: "error" });
    }
  }

  const rows = useMemo(
    () =>
      entries.map((entry) => ({
        ...entry,
        key: entry.id,
      })),
    [entries]
  );

  const columns = useMemo(
    () => [
      {
        key: "priority",
        label: "优先级",
        width: 80,
        align: "right",
      },
      {
        key: "category",
        label: "分类",
        width: 120,
      },
      {
        key: "keywords",
        label: "关键词",
        width: 260,
        truncate: false,
        format: (value) => (
          <div className="flex flex-wrap gap-1">
            {(value || []).slice(0, 8).map((keyword) => (
              <span
                key={keyword}
                className="inline-flex items-center rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs text-ed-ink-soft"
              >
                {keyword}
              </span>
            ))}
            {(value || []).length > 8 ? (
              <span className="text-xs text-ed-muted">+{value.length - 8}</span>
            ) : null}
          </div>
        ),
      },
      {
        key: "replyText",
        label: "话术",
        width: 360,
        format: (value) => (
          <span className="truncate" title={value}>
            {truncate(value, 60)}
          </span>
        ),
      },
      {
        key: "enabled",
        label: "状态",
        width: 100,
        format: (value) =>
          value ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-ed-success-soft px-2 py-0.5 text-xs font-medium text-ed-success">
              已启用
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
              已禁用
            </span>
          ),
      },
      {
        key: "actions",
        label: "操作",
        width: 140,
        sortable: false,
        format: (_value, row) => (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDrawerWarnings([]);
                setEditingEntry(row);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2 py-1 text-xs font-medium text-ed-ink hover:bg-ed-surface-soft"
            >
              编辑
            </button>
            <button
              type="button"
              onClick={() => handleDelete(row)}
              className="inline-flex items-center gap-1 rounded-md border border-ed-danger/30 bg-ed-surface px-2 py-1 text-xs font-medium text-ed-danger hover:bg-ed-danger-soft"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
            </button>
          </div>
        ),
      },
    ],
    []
  );

  const enabledCount = entries.filter((e) => e.enabled).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="rounded-lg border border-ed-border bg-ed-surface p-3 text-sm md:p-4">
          <span className="text-ed-muted">库概览：</span>
          <span className="font-medium text-ed-ink">{entries.length}</span>
          <span className="text-ed-muted"> 条，已启用 </span>
          <span className="font-medium text-ed-success">{enabledCount}</span>
          <span className="text-ed-muted"> 条</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadEntries}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawerWarnings([]);
              setEditingEntry({ kind: "reply", enabled: true, keywords: [], priority: "" });
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            新增话术
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.mode === "error" ? "alert" : "status"}
          className={`rounded-lg border px-3 py-2.5 text-sm ${
            feedback.mode === "error"
              ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
              : "border-ed-success/35 bg-ed-success-soft text-ed-success"
          }`}
        >
          {feedback.message}
        </div>
      )}

      <DataTable
        tableId="quick-replies-library"
        columns={columns}
        rows={rows}
        emptyText="话术库为空，请先新增话术"
        maxHeight="min(60vh, 540px)"
      />

      {editingEntry && (
        <QuickReplyEditDrawer
          entry={editingEntry}
          warnings={drawerWarnings}
          onClose={() => setEditingEntry(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
