import { useState } from "react";
import { AlertTriangle, CheckCircle2, Play, RotateCcw } from "lucide-react";
import { runQuickReplyRegression } from "@/quick-replies/quickReplyMatcher";

const BASELINE_COVERAGE = 0.942;

export function QuickReplyTestBenchTab({ entries, onPreFill }) {
  const [corpus, setCorpus] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  function handleRun() {
    setError("");
    setResult(null);
    if (!corpus.trim()) {
      setError("请先粘贴语料");
      return;
    }
    setRunning(true);
    window.setTimeout(() => {
      try {
        const report = runQuickReplyRegression(corpus, entries);
        if (report.total === 0) {
          setError("没有识别到提问。语料格式示例：\n- [12:00:00] 昵称：评论内容");
        } else {
          setResult(report);
        }
      } catch (err) {
        setError(err.message || "运行失败");
      } finally {
        setRunning(false);
      }
    }, 0);
  }

  function coverageTone(coverage) {
    if (coverage >= BASELINE_COVERAGE) return "success";
    if (coverage >= BASELINE_COVERAGE - 0.03) return "warning";
    return "danger";
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <textarea
          value={corpus}
          onChange={(event) => setCorpus(event.target.value)}
          placeholder="粘贴单场评论 Markdown，格式：- [HH:MM:SS] 昵称：内容"
          className="min-h-[180px] flex-1 rounded-lg border border-ed-border bg-ed-surface p-4 text-sm leading-relaxed text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        />
        <div className="flex shrink-0 flex-col gap-2 md:w-40">
          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            aria-busy={running}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90 disabled:opacity-60"
          >
            {running ? (
              <RotateCcw className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {running ? "运行中" : "运行回归"}
          </button>
          <button
            type="button"
            onClick={() => {
              setCorpus("");
              setResult(null);
              setError("");
            }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-4 text-sm font-medium text-ed-ink transition hover:bg-ed-surface-soft"
          >
            清空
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

      {result && (
        <div className="space-y-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
              coverageTone(result.coverage) === "success"
                ? "border-ed-success/35 bg-ed-success-soft text-ed-success"
                : coverageTone(result.coverage) === "warning"
                  ? "border-ed-warning/35 bg-ed-warning-soft text-ed-warning"
                  : "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
            }`}
          >
            <div className="flex items-center gap-2">
              {coverageTone(result.coverage) === "success" ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
              <span className="font-mono text-lg font-semibold tabular-nums">
                {(result.coverage * 100).toFixed(1)}%
              </span>
              <span className="text-sm">
                覆盖率
                {result.coverage >= BASELINE_COVERAGE
                  ? "，高于基线 "
                  : "，低于基线 "}
                {Math.abs((result.coverage - BASELINE_COVERAGE) * 100).toFixed(1)}%
              </span>
            </div>
            <div className="text-sm">
              提问 {result.total} 条 · 覆盖 {result.covered} · 无匹配 {result.noMatch} · 撞车{" "}
              {result.collisions} · 禁发区 {result.manual}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <ListCard
              title="无匹配"
              tone={result.noMatchList.length ? "warning" : "success"}
              items={result.noMatchList}
              empty="没有无匹配提问"
              onPreFill={onPreFill}
            />
            <ListCard
              title="撞车"
              tone={result.collisionList.length ? "warning" : "success"}
              items={result.collisionList}
              empty="没有撞车"
              renderExtra={(item) => (
                <span className="text-xs text-ed-muted">
                  best={item.hitCategory}，{item.allCategories.join("+")}
                </span>
              )}
            />
            <ListCard
              title="禁发区"
              tone={result.manualList.length ? "warning" : "success"}
              items={result.manualList}
              empty="没有命中禁发区"
              renderExtra={(item) => (
                <span className="text-xs text-ed-muted">{item.hitCategory}</span>
              )}
            />
            <ListCard
              title="全部匹配"
              tone="info"
              items={result.details.filter((d) => d.hitCategory && !d.isManual)}
              empty="没有可自动回复的提问"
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

function ListCard({ title, tone, items, empty, renderExtra, onPreFill }) {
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
                {onPreFill && title === "无匹配" ? (
                  <button
                    type="button"
                    onClick={() => onPreFill(item.text)}
                    className="shrink-0 text-xs text-ed-primary hover:underline"
                  >
                    补一条
                  </button>
                ) : null}
              </div>
              {renderExtra ? (
                <div className="mt-1">{renderExtra(item)}</div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
