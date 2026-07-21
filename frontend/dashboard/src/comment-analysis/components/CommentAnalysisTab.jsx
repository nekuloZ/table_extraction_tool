import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Play,
  RotateCcw,
} from "lucide-react";
import { runQuickReplyRegression } from "@/comment-analysis/commentMatcher";
import { api } from "@/api";

const BASELINE_COVERAGE = 0.942;
const PLACEHOLDER = `# 直播评论采集
- 来源：百应直播中控台
- 开始时间：2026-07-20 17:38:15
- 评论数：166

- [17:41:12] Etehxyishgdu：我的粮田离河道有260米长，送不到田里啦主播？
- [17:42:49] 泰山橙：充好电发过来吧`;

function coverageTone(coverage) {
  if (coverage >= BASELINE_COVERAGE) return "success";
  if (coverage >= BASELINE_COVERAGE - 0.03) return "warning";
  return "danger";
}

export function CommentAnalysisTab({ entries, onNoMatchLogged, prefill }) {
  const [text, setText] = useState("");
  const [regressionResult, setRegressionResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    if (!prefill?.text) return;
    setText(prefill.text);
    setRegressionResult(null);
    setError("");
    setFeedback(null);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }, [prefill?.ts]);

  function handleFile(file) {
    if (!file) return;
    if (!file.name.endsWith(".md") && !file.name.endsWith(".txt")) {
      setError("仅支持 .md / .txt 文件");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setText(String(event.target.result || ""));
      setRegressionResult(null);
      setError("");
      setFeedback(null);
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    };
    reader.onerror = () => setError("读取文件失败");
    reader.readAsText(file);
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer?.files?.[0];
    handleFile(file);
  }

  function handleDragOver(event) {
    event.preventDefault();
    setDragOver(true);
  }

  function handleDragLeave() {
    setDragOver(false);
  }

  function handleSelectFile(event) {
    const file = event.target.files?.[0];
    handleFile(file);
    event.target.value = "";
  }

  function handleClear() {
    setText("");
    setRegressionResult(null);
    setError("");
    setFeedback(null);
    textareaRef.current?.focus();
  }

  function handleRun() {
    const trimmed = text.trim();
    setError("");
    setRegressionResult(null);
    setFeedback(null);

    if (!trimmed) {
      setError("请先粘贴或导入评论语料");
      return;
    }

    setRunning(true);
    window.setTimeout(() => {
      try {
        const report = runQuickReplyRegression(trimmed, entries);
        if (report.total === 0) {
          setError("没有识别到提问。语料格式示例：\n- [12:00:00] 昵称：评论内容");
        } else {
          setRegressionResult(report);
        }
      } catch (err) {
        setError(err.message || "运行失败");
      } finally {
        setRunning(false);
      }
    }, 0);
  }

  const logNoMatch = useCallback(async (commentText) => {
    try {
      await api.post("/api/quick-replies/no-match-log", { pastedText: commentText });
      setFeedback({ message: "已加入待升级话术库", mode: "success" });
      onNoMatchLogged?.();
    } catch (err) {
      setFeedback({ message: err.message || "加入失败", mode: "error" });
    }
  }, [onNoMatchLogged]);

  const coveredItems =
    regressionResult?.details.filter((d) => d.hitCategory && !d.isManual) || [];

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-ed-border bg-ed-surface p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-bold text-ed-ink">导入评论语料（Markdown / TXT）</h3>
        <div
          onClick={() => fileInputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`cursor-pointer rounded-lg border-2 border-dashed px-6 py-5 text-center transition ${
            dragOver
              ? "border-ed-accent bg-ed-accent-soft"
              : "border-ed-border bg-ed-surface-soft hover:border-ed-accent hover:bg-ed-accent-soft"
          }`}
        >
          <FileUp className="mx-auto h-5 w-5 text-ed-accent" aria-hidden="true" />
          <p className="mt-2 text-sm text-ed-ink-soft">
            拖拽 .md / .txt 文件到此处，或 <strong className="text-ed-accent">点击选择文件</strong>
          </p>
          <p className="mt-1 text-xs text-ed-muted">支持评论插件导出的 Markdown 或纯文本格式</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.txt"
            onChange={handleSelectFile}
            className="hidden"
          />
        </div>

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={PLACEHOLDER}
          className="mt-3 min-h-[160px] w-full rounded-lg border border-ed-border bg-ed-surface p-3 text-sm leading-relaxed text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        />
        <p className="mt-2 text-xs text-ed-muted">
          也支持直接粘贴百应中控台复制的评论文本，或单条评论。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink transition hover:bg-ed-surface-soft"
          >
            清空
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            aria-busy={running}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90 disabled:opacity-60"
          >
            {running ? (
              <RotateCcw className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {running ? "运行中" : "运行匹配"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-3 py-2.5 text-sm text-ed-danger"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="whitespace-pre-wrap">{error}</div>
        </div>
      )}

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

      {regressionResult && (
        <div className="space-y-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
              coverageTone(regressionResult.coverage) === "success"
                ? "border-ed-success/35 bg-ed-success-soft text-ed-success"
                : coverageTone(regressionResult.coverage) === "warning"
                  ? "border-ed-warning/35 bg-ed-warning-soft text-ed-warning"
                  : "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
            }`}
          >
            <div className="flex items-center gap-2">
              {coverageTone(regressionResult.coverage) === "success" ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
              <span className="font-mono text-lg font-semibold tabular-nums">
                {(regressionResult.coverage * 100).toFixed(1)}%
              </span>
              <span className="text-sm">
                覆盖率
                {regressionResult.coverage >= BASELINE_COVERAGE
                  ? "，高于基线 "
                  : "，低于基线 "}
                {Math.abs((regressionResult.coverage - BASELINE_COVERAGE) * 100).toFixed(1)}%
              </span>
            </div>
            <div className="text-sm">
              提问 {regressionResult.total} 条 · 覆盖 {regressionResult.covered} · 无匹配{" "}
              {regressionResult.noMatch} · 撞车 {regressionResult.collisions} · 禁发区{" "}
              {regressionResult.manual}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <ListCard
              title="无匹配"
              tone={regressionResult.noMatchList.length ? "warning" : "success"}
              items={regressionResult.noMatchList}
              empty="没有无匹配提问"
              onAddToPending={logNoMatch}
            />
            <ListCard
              title="已覆盖"
              tone={coveredItems.length ? "success" : "info"}
              items={coveredItems}
              empty="没有已覆盖提问"
              renderExtra={(item) => (
                <span className="text-xs text-ed-muted">命中：{item.hitCategory}</span>
              )}
            />
            <ListCard
              title="撞车"
              tone={regressionResult.collisionList.length ? "warning" : "success"}
              items={regressionResult.collisionList}
              empty="没有撞车"
              renderExtra={(item) => (
                <span className="text-xs text-ed-muted">
                  best={item.hitCategory}，{item.allCategories.join("+")}
                </span>
              )}
            />
            <ListCard
              title="禁发区"
              tone={regressionResult.manualList.length ? "warning" : "success"}
              items={regressionResult.manualList}
              empty="没有命中禁发区"
              renderExtra={(item) => (
                <span className="text-xs text-ed-muted">{item.hitCategory}</span>
              )}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ListCard({ title, tone, items, empty, renderExtra, onAddToPending }) {
  const borderClass =
    tone === "success"
      ? "border-ed-success/30 bg-ed-success-soft/50"
      : tone === "warning"
        ? "border-ed-warning/30 bg-ed-warning-soft/50"
        : "border-ed-info/30 bg-ed-info-soft/50";
  const icon =
    tone === "success" ? (
      <CheckCircle2 className="h-4 w-4 text-ed-success" />
    ) : tone === "warning" ? (
      <AlertTriangle className="h-4 w-4 text-ed-warning" />
    ) : (
      <AlertTriangle className="h-4 w-4 text-ed-info" />
    );

  return (
    <div className={`rounded-lg border ${borderClass} p-3`}>
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ed-ink">
        {icon}
        {title} ({items.length})
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-ed-muted">{empty}</p>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto pr-1 text-sm">
          {items.map((item, index) => (
            <li key={index} className="rounded-md border border-ed-border bg-ed-surface p-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-ed-ink">{item.text}</p>
              </div>
              <div className="mt-1 text-xs text-ed-muted">
                {item.time ? item.time : null}
                {item.time && item.user ? " · " : null}
                {item.user ? item.user : null}
              </div>
              {renderExtra ? <div className="mt-1">{renderExtra(item)}</div> : null}
              {onAddToPending && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => onAddToPending(item.text)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-ed-primary px-2 text-xs font-semibold text-ed-surface transition hover:opacity-90"
                  >
                    补一条 ➜ 加入待升级话术库
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
