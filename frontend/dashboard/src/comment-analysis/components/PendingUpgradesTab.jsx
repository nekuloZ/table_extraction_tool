import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, Edit3, Trash2 } from "lucide-react";
import { api } from "@/api";

const COMMENT_LINE_RE = /^-\s*\[(\d{2}:\d{2}:\d{2})\]\s*(.+?)：(.*)$/;

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

function parseLogText(pastedText) {
  const text = String(pastedText || "").trim();
  const match = text.match(COMMENT_LINE_RE);
  if (!match) {
    return { question: text, source: "-" };
  }
  const [, time, user, question] = match;
  return {
    question: question.trim(),
    source: `${time} · ${user.trim()}`,
  };
}

function downloadMarkdown(filename, logs) {
  const lines = [
    "# 待升级话术",
    "",
    ...logs.map((log, index) => `${index + 1}. ${log.question}`),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function PendingUpgradesTab({ initialLogs = [], onLogsChange, onJumpToLibraryEdit }) {
  const [logs, setLogs] = useState(initialLogs);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);

  async function loadLogs() {
    setLoading(true);
    setError("");
    try {
      const result = await api.get("/api/quick-replies/no-match-log");
      const nextLogs = result.data || [];
      setLogs(nextLogs);
      onLogsChange?.(nextLogs);
    } catch (err) {
      setError(err.message || "加载待升级话术失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialLogs.length === 0 && logs.length === 0) {
      loadLogs();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setLogs(initialLogs);
  }, [initialLogs]);

  const parsedLogs = useMemo(
    () =>
      logs
        .map((log) => ({
          ...log,
          ...parseLogText(log.pastedText),
        }))
        .sort((a, b) => {
          // 答错样本置顶
          if (a.type === "wrong_match" && b.type !== "wrong_match") return -1;
          if (a.type !== "wrong_match" && b.type === "wrong_match") return 1;
          return new Date(b.createdAt) - new Date(a.createdAt);
        }),
    [logs]
  );

  const allSelected = logs.length > 0 && selectedIds.size === logs.length;

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(logs.map((log) => log.id)));
    }
  }

  function toggleSelect(id) {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  }

  async function handleDelete(id) {
    const ok = window.confirm("确定删除这条待升级话术？");
    if (!ok) return;
    try {
      await api.delete(`/api/quick-replies/no-match-log/${id}`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await loadLogs();
      setFeedback({ message: "已删除", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "删除失败", mode: "error" });
    }
  }

  async function handleDeleteSelected() {
    if (selectedIds.size === 0) return;
    const ok = window.confirm(`确定删除选中的 ${selectedIds.size} 条待升级话术？`);
    if (!ok) return;
    let failed = 0;
    for (const id of selectedIds) {
      try {
        await api.delete(`/api/quick-replies/no-match-log/${id}`);
      } catch {
        failed++;
      }
    }
    setSelectedIds(new Set());
    await loadLogs();
    setFeedback({
      message: `删除完成${failed > 0 ? `，失败 ${failed} 条` : ""}`,
      mode: failed > 0 ? "error" : "success",
    });
  }

  function handleExportAi() {
    const selected = parsedLogs.filter((log) => selectedIds.has(log.id));
    if (selected.length === 0) {
      setFeedback({ message: "请先选择要导出的提问", mode: "error" });
      return;
    }
    downloadMarkdown(`pending-upgrades-${formatDate()}.md`, selected);
    setFeedback({ message: "已导出 Markdown", mode: "success" });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-ed-border bg-ed-surface p-4 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 border-b border-ed-border-soft pb-3 md:flex-row md:items-center md:justify-between">
          <label className="flex items-center gap-2 text-sm text-ed-ink-soft">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-ed-border"
            />
            全选
            <span className="text-ed-muted">已选 {selectedIds.size} / {logs.length} 条</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDeleteSelected}
              disabled={selectedIds.size === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink transition hover:bg-ed-surface-soft disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              删除选中
            </button>
            <button
              type="button"
              onClick={handleExportAi}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
            >
              <Download className="h-4 w-4" />
              导出给 AI 升级
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2.5 text-sm text-ed-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>{error}</div>
          </div>
        )}

        {feedback && (
          <div
            role={feedback.mode === "error" ? "alert" : "status"}
            className={`mb-3 rounded-lg border px-3 py-2.5 text-sm ${
              feedback.mode === "error"
                ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
                : "border-ed-success/35 bg-ed-success-soft text-ed-success"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-sm text-ed-muted">加载中…</div>
        ) : logs.length === 0 ? (
          <div className="py-8 text-center text-sm text-ed-muted">暂无待升级话术</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-ed-border text-left">
                  <th className="w-10 py-2.5 pr-2">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-ed-border"
                    />
                  </th>
                  <th className="w-24 py-2.5 pr-4 text-xs font-semibold text-ed-muted">类型</th>
                  <th className="py-2.5 pr-4 text-xs font-semibold text-ed-muted">观众提问</th>
                  <th className="w-44 py-2.5 pr-4 text-xs font-semibold text-ed-muted">来源</th>
                  <th className="w-36 py-2.5 pr-4 text-xs font-semibold text-ed-muted">加入时间</th>
                  <th className="w-32 py-2.5 text-xs font-semibold text-ed-muted">操作</th>
                </tr>
              </thead>
              <tbody>
                {parsedLogs.map((log) => (
                  <tr key={log.id} className={`border-b border-ed-border-soft ${log.type === "wrong_match" ? "bg-ed-danger-soft/30" : ""}`}>
                    <td className="py-3 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(log.id)}
                        onChange={() => toggleSelect(log.id)}
                        className="h-4 w-4 rounded border-ed-border"
                      />
                    </td>
                    <td className="py-3 pr-4">
                      {log.type === "wrong_match" ? (
                        <span className="inline-flex items-center rounded-full bg-ed-danger-soft px-2 py-0.5 text-xs font-medium text-ed-danger">
                          答错
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
                          无匹配
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-ed-ink">
                      <div>{log.question}</div>
                      {log.type === "wrong_match" && (
                        <div className="mt-1 space-y-0.5 text-xs text-ed-muted">
                          {log.matchedKeyword && <div>命中关键词：{log.matchedKeyword}</div>}
                          {log.sentReply && <div className="truncate" title={log.sentReply}>发出回复：{log.sentReply}</div>}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs text-ed-muted">{log.source}</td>
                    <td className="py-3 pr-4 text-xs text-ed-muted">{formatDateTime(log.createdAt)}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-1">
                        {log.type === "wrong_match" && log.entryId && (
                          <button
                            type="button"
                            onClick={() => onJumpToLibraryEdit?.(log.entryId)}
                            className="inline-flex items-center gap-1 rounded-md border border-ed-primary/30 bg-ed-surface px-2 py-1 text-xs font-medium text-ed-primary hover:bg-ed-primary-soft"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            去修改
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(log.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-ed-danger/30 bg-ed-surface px-2 py-1 text-xs font-medium text-ed-danger hover:bg-ed-danger-soft"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-ed-muted">
          导出格式为 Markdown，包含所有选中提问，可直接发给 AI 批量生成回复。
        </p>
      </div>
    </div>
  );
}
