import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw, Trash2, Upload, Download } from "lucide-react";
import DataTable from "@/comparison/components/DataTable";
import { ReplyEditDrawer } from "./ReplyEditDrawer";
import { api } from "@/api";

function truncate(text, max = 60) {
  if (!text || text.length <= max) return text;
  return text.slice(0, max) + "…";
}

function formatDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function parseMarkdownEntries(markdown) {
  const entries = [];
  const lines = String(markdown || "").split(/\r?\n/);
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const categoryMatch = line.match(/^##\s*(.+)$/);
    if (categoryMatch) {
      if (current?.category && current?.replyText) {
        entries.push(current);
      }
      current = { kind: "reply", category: categoryMatch[1].trim(), keywords: [], replyText: "", priority: 0, enabled: true };
      continue;
    }

    if (!current) continue;

    const keywordMatch = line.match(/^关键词[：:]\s*(.+)$/);
    if (keywordMatch) {
      current.keywords = keywordMatch[1]
        .split(/[,，、\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }

    const replyMatch = line.match(/^回复[：:]\s*(.+)$/);
    if (replyMatch) {
      current.replyText = replyMatch[1].trim();
      continue;
    }

    const priorityMatch = line.match(/^优先级[：:]\s*(\d+)$/);
    if (priorityMatch) {
      current.priority = Number(priorityMatch[1]);
      continue;
    }
  }

  if (current?.category && current?.replyText) {
    entries.push(current);
  }

  return entries;
}

export function ReplyLibraryTab({ entries, onEntriesChange, editingEntryId, onEditingEntryHandled }) {
  const [editingEntry, setEditingEntry] = useState(null);
  const [drawerWarnings, setDrawerWarnings] = useState([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (editingEntryId == null) return;
    const entry = entries.find((e) => Number(e.id) === Number(editingEntryId));
    if (entry) {
      setEditingEntry(entry);
      setDrawerWarnings([]);
    }
    onEditingEntryHandled?.();
  }, [editingEntryId, entries, onEditingEntryHandled]);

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

  function handleExport() {
    const data = entries.map((entry) => ({
      kind: entry.kind,
      category: entry.category,
      keywords: entry.keywords,
      replyText: entry.replyText,
      priority: entry.priority,
      enabled: entry.enabled,
    }));
    downloadJson(`quick-replies-export-${formatDate()}.json`, data);
  }

  async function handleImport(file) {
    if (!file) return;
    setImporting(true);
    setFeedback(null);
    try {
      const content = await file.text();
      let imported;
      if (file.name.endsWith(".json")) {
        imported = JSON.parse(content);
        if (!Array.isArray(imported)) throw new Error("JSON 应为条目数组");
      } else {
        imported = parseMarkdownEntries(content);
      }

      let created = 0;
      let failed = 0;
      for (const item of imported) {
        try {
          await api.post("/api/quick-replies", {
            kind: item.kind || "reply",
            category: item.category,
            keywords: item.keywords || [],
            replyText: item.replyText,
            priority: typeof item.priority === "number" ? item.priority : 0,
            enabled: item.enabled !== false,
          });
          created++;
        } catch {
          failed++;
        }
      }

      await loadEntries();
      setFeedback({
        message: `导入完成：成功 ${created} 条${failed > 0 ? `，失败 ${failed} 条` : ""}`,
        mode: failed > 0 ? "error" : "success",
      });
    } catch (err) {
      setFeedback({ message: err.message || "导入失败", mode: "error" });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (file) handleImport(file);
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
            onClick={handleExport}
            disabled={importing}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            导出全部
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            导入 JSON / Markdown
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.md,.txt"
            onChange={handleFileChange}
            className="hidden"
          />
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
        tableId="comment-analysis-library"
        columns={columns}
        rows={rows}
        emptyText="话术库为空，请先新增话术"
        maxHeight="min(60vh, 540px)"
      />

      {editingEntry && (
        <ReplyEditDrawer
          entry={editingEntry}
          warnings={drawerWarnings}
          onClose={() => setEditingEntry(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
