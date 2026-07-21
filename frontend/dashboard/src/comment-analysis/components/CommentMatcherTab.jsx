import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Lightbulb,
  Play,
  RotateCcw,
} from "lucide-react";
import {
  createMatcher,
  runQuickReplyRegression,
} from "@/comment-analysis/commentMatcher";
import { copyText } from "@/comment-analysis/lib/copyText";
import { api } from "@/api";

const CORPUS_LINE_RE = /^-\s*\[\d{2}:\d{2}:\d{2}\]/m;
const BASELINE_COVERAGE = 0.942;

function isCorpusInput(text) {
  return CORPUS_LINE_RE.test(String(text || ""));
}

function coverageTone(coverage) {
  if (coverage >= BASELINE_COVERAGE) return "success";
  if (coverage >= BASELINE_COVERAGE - 0.03) return "warning";
  return "danger";
}

export function CommentMatcherTab({ entries, prefill, onPreFill }) {
  const [text, setText] = useState("");
  const [singleResult, setSingleResult] = useState(null);
  const [regressionResult, setRegressionResult] = useState(null);
  const [miniRegression, setMiniRegression] = useState(null);
  const [copied, setCopied] = useState(false);
  const [autoCopy, setAutoCopy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const textareaRef = useRef(null);
  const copyTimerRef = useRef(null);

  const matcher = useMemo(() => createMatcher(entries), [entries]);
  const corpusMode = isCorpusInput(text);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!prefill?.text) return;
    setText(prefill.text);
    setSingleResult(null);
    setRegressionResult(null);
    setMiniRegression(null);
    setError("");
    window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }, 0);
  }, [prefill?.ts]);

  useEffect(() => {
    const trimmed = text.trim();
    if (!trimmed) {
      setSingleResult(null);
      setRegressionResult(null);
      setMiniRegression(null);
      setError("");
      return;
    }

    if (isCorpusInput(trimmed)) {
      setSingleResult(null);
      setMiniRegression(null);
      return;
    }

    const next = matcher.classify(trimmed);
    const all = matcher.allMatches(trimmed);
    setSingleResult({ ...next, all });
    setRegressionResult(null);

    if (autoCopy && next.hit && !next.isManual) {
      copyText(next.hit.replyText).then((ok) => {
        if (ok) {
          setCopied(true);
          clearTimeout(copyTimerRef.current);
          copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
        }
      });
    }

    if (!next.hit && !next.isManual) {
      api.post("/api/quick-replies/no-match-log", { pastedText: trimmed }).catch(() => {});
    }
  }, [text, entries, autoCopy, matcher]);

  useEffect(() => {
    return () => clearTimeout(copyTimerRef.current);
  }, []);

  async function handleCopy(replyText) {
    const ok = await copyText(replyText);
    if (ok) {
      setCopied(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        textareaRef.current?.focus();
        textareaRef.current?.select();
      }, 1500);
    }
  }

  function handleClear() {
    setText("");
    setSingleResult(null);
    setRegressionResult(null);
    setMiniRegression(null);
    setError("");
    textareaRef.current?.focus();
  }

  function handleRun() {
    const trimmed = text.trim();
    setError("");
    setRegressionResult(null);
    setMiniRegression(null);

    if (!trimmed) {
      setError("请先粘贴评论");
      return;
    }

    if (isCorpusInput(trimmed)) {
      setRunning(true);
      setSingleResult(null);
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
      return;
    }

    const next = matcher.classify(trimmed);
    const all = matcher.allMatches(trimmed);
    setSingleResult({ ...next, all });
    if (next.hit && !next.isManual && autoCopy) {
      handleCopy(next.hit.replyText);
    }
  }

  function handleMiniRegression() {
    const trimmed = text.trim();
    if (!trimmed || isCorpusInput(trimmed)) return;
    const sample = `- [00:00:00] 用户：${trimmed}`;
    const report = runQuickReplyRegression(sample, entries);
    setMiniRegression(report);
  }

  function handlePreFillFromNoMatch(value) {
    setText(value);
    setSingleResult(null);
    setRegressionResult(null);
    setMiniRegression(null);
    setError("");
    textareaRef.current?.focus();
  }

  const replyHits = singleResult?.all?.filter((h) => h.entry.kind === "reply") || [];
  const bestReply = singleResult?.isManual ? null : singleResult?.hit;
  const manualHit = singleResult?.isManual ? singleResult.hit : null;
  const alternatives = replyHits.filter((h) => h.entry.id !== bestReply?.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <label className="block flex-1">
          <span className="sr-only">观众评论</span>
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={
              corpusMode
                ? "粘贴单场评论 Markdown，格式：- [HH:MM:SS] 昵称：内容"
                : "从百应复制观众评论，粘贴到这里（也支持粘贴整场语料）"
            }
            className="min-h-[140px] w-full rounded-lg border border-ed-border bg-ed-surface p-4 text-sm leading-relaxed text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>
        <div className="flex shrink-0 flex-col gap-2 md:w-48">
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-ed-border bg-ed-surface p-3 text-sm text-ed-ink-soft transition hover:bg-ed-surface-soft">
            <input
              type="checkbox"
              checked={autoCopy}
              onChange={(event) => setAutoCopy(event.target.checked)}
              className="h-4 w-4 rounded border-ed-border"
            />
            自动复制最佳话术
          </label>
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
            {running ? "运行中" : corpusMode ? "运行匹配" : "分析评论"}
          </button>
          <button
            type="button"
            onClick={handleClear}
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

      {singleResult && (
        <div
          role="status"
          aria-live={manualHit ? "assertive" : "polite"}
          className="rounded-lg border border-ed-border bg-ed-surface p-4 shadow-sm"
        >
          {manualHit ? (
            <div className="flex items-start gap-3 rounded-lg border border-ed-danger/30 bg-ed-danger-soft p-4">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-ed-danger" />
              <div className="flex-1">
                <strong className="block text-ed-danger">转人工处理</strong>
                <p className="mt-1 text-sm text-ed-ink-soft">
                  {manualHit.replyText || "这条评论命中禁发区，请交由人工回复。"}
                </p>
                <p className="mt-2 text-xs text-ed-muted">原始评论：{text.trim()}</p>
              </div>
            </div>
          ) : bestReply ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <p className="text-xs font-medium text-ed-muted">
                    命中分类：{bestReply.category}
                    {singleResult.matchedKeyword ? ` · 关键词「${singleResult.matchedKeyword}」` : ""}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed text-ed-ink">
                    {bestReply.replyText}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(bestReply.replyText)}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      复制话术
                    </>
                  )}
                </button>
              </div>

              {alternatives.length > 0 && (
                <details className="group">
                  <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-ed-ink-soft hover:text-ed-ink">
                    <Lightbulb className="h-4 w-4" />
                    还有 {alternatives.length} 条可能匹配
                  </summary>
                  <ul className="mt-2 space-y-2 border-t border-ed-border pt-2">
                    {alternatives.map((h) => (
                      <li key={h.entry.id} className="flex items-start gap-2 text-sm">
                        <span className="shrink-0 text-ed-muted">{h.entry.category}</span>
                        <span className="text-ed-ink-soft">{h.entry.replyText}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="flex items-center gap-3 border-t border-ed-border pt-3">
                <button
                  type="button"
                  onClick={handleMiniRegression}
                  className="text-sm font-medium text-ed-primary hover:underline"
                >
                  测试这条回复的覆盖度
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-ed-ink-soft">没匹配到话术，已自动记录到无匹配日志。</p>
              <p className="text-xs text-ed-muted">原始评论：{text.trim()}</p>
              <button
                type="button"
                onClick={() => handlePreFillFromNoMatch(text.trim())}
                className="text-sm font-medium text-ed-primary hover:underline"
              >
                补一条
              </button>
            </div>
          )}
        </div>
      )}

      {miniRegression && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
            coverageTone(miniRegression.coverage) === "success"
              ? "border-ed-success/35 bg-ed-success-soft text-ed-success"
              : coverageTone(miniRegression.coverage) === "warning"
                ? "border-ed-warning/35 bg-ed-warning-soft text-ed-warning"
                : "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
          }`}
        >
          <div className="flex items-center gap-2">
            {coverageTone(miniRegression.coverage) === "success" ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <AlertTriangle className="h-5 w-5" />
            )}
            <span className="font-mono text-lg font-semibold tabular-nums">
              {(miniRegression.coverage * 100).toFixed(1)}%
            </span>
            <span className="text-sm">单条覆盖测试</span>
          </div>
          <div className="text-sm">
            提问 {miniRegression.total} 条 · 覆盖 {miniRegression.covered} · 无匹配{" "}
            {miniRegression.noMatch} · 撞车 {miniRegression.collisions} · 禁发区 {miniRegression.manual}
          </div>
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
              onPreFill={handlePreFillFromNoMatch}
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
            <ListCard
              title="全部匹配"
              tone="info"
              items={regressionResult.details.filter((d) => d.hitCategory && !d.isManual)}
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
              {renderExtra ? <div className="mt-1">{renderExtra(item)}</div> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
