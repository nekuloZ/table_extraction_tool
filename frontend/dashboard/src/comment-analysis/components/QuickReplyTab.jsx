import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Flag,
  Lightbulb,
  Play,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { createMatcher, runQuickReplyRegression } from "@/comment-analysis/commentMatcher";
import { copyText } from "@/comment-analysis/lib/copyText";
import { api } from "@/api";

const BASELINE_COVERAGE = 0.942;
const WRONG_MATCH_UNDO_MS = 3000;

function coverageTone(coverage) {
  if (coverage >= BASELINE_COVERAGE) return "success";
  if (coverage >= BASELINE_COVERAGE - 0.03) return "warning";
  return "danger";
}

export function QuickReplyTab({ entries, onNoMatchLogged }) {
  const [text, setText] = useState("");
  const [singleResult, setSingleResult] = useState(null);
  const [miniRegression, setMiniRegression] = useState(null);
  const [copied, setCopied] = useState(false);
  const [autoCopy, setAutoCopy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [wrongMatch, setWrongMatch] = useState(null);
  const [noMatchLog, setNoMatchLog] = useState({ status: "idle", text: "", error: "" });
  const textareaRef = useRef(null);
  const copyTimerRef = useRef(null);
  const undoTimerRef = useRef(null);
  const lastNoMatchLoggedRef = useRef("");

  const matcher = useMemo(() => createMatcher(entries), [entries]);

  const logNoMatch = useCallback(async (pastedText) => {
    lastNoMatchLoggedRef.current = pastedText;
    setNoMatchLog({ status: "pending", text: pastedText, error: "" });
    try {
      await api.post("/api/quick-replies/no-match-log", { pastedText });
      if (lastNoMatchLoggedRef.current !== pastedText) return;
      setNoMatchLog({ status: "logged", text: pastedText, error: "" });
      onNoMatchLogged?.();
    } catch (err) {
      if (lastNoMatchLoggedRef.current !== pastedText) return;
      lastNoMatchLoggedRef.current = "";
      setNoMatchLog({
        status: "failed",
        text: pastedText,
        error: err.message || "无匹配日志记录失败",
      });
    }
  }, [onNoMatchLogged]);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = text.trim();
    if (!trimmed) {
      setSingleResult(null);
      setMiniRegression(null);
      setError("");
      setWrongMatch(null);
      setNoMatchLog({ status: "idle", text: "", error: "" });
      return;
    }

    const next = matcher.classify(trimmed);
    const all = matcher.allMatches(trimmed);
    setSingleResult({ ...next, all });
    setMiniRegression(null);
    setError("");
    setWrongMatch(null);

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
      if (lastNoMatchLoggedRef.current !== trimmed) {
        logNoMatch(trimmed);
      }
    } else {
      lastNoMatchLoggedRef.current = "";
      setNoMatchLog({ status: "idle", text: "", error: "" });
    }
  }, [text, entries, autoCopy, matcher, logNoMatch]);

  useEffect(() => {
    return () => {
      clearTimeout(copyTimerRef.current);
      clearTimeout(undoTimerRef.current);
    };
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
    setMiniRegression(null);
    setError("");
    textareaRef.current?.focus();
  }

  function handleRun() {
    const trimmed = text.trim();
    setError("");
    if (!trimmed) {
      setError("请先粘贴评论");
      return;
    }
    setRunning(true);
    window.setTimeout(() => {
      const next = matcher.classify(trimmed);
      const all = matcher.allMatches(trimmed);
      setSingleResult({ ...next, all });
      if (next.hit && !next.isManual && autoCopy) {
        handleCopy(next.hit.replyText);
      }
      setRunning(false);
    }, 0);
  }

  function handleMiniRegression() {
    const trimmed = text.trim();
    if (!trimmed) return;
    const sample = `- [00:00:00] 用户：${trimmed}`;
    const report = runQuickReplyRegression(sample, entries);
    setMiniRegression(report);
  }

  function handleRetryNoMatchLog() {
    const trimmed = text.trim();
    if (!trimmed || noMatchLog.status === "pending") return;
    logNoMatch(trimmed);
  }

  async function handleMarkWrong() {
    const trimmed = text.trim();
    if (!trimmed || !bestReply) return;

    try {
      const result = await api.post("/api/quick-replies/no-match-log", {
        pastedText: trimmed,
        type: "wrong_match",
        entryId: bestReply.id,
        matchedKeyword: singleResult?.matchedKeyword || null,
        sentReply: bestReply.replyText,
      });
      const log = result.data || {};
      setWrongMatch({ id: log.id, entryId: bestReply.id });
      onNoMatchLogged?.();

      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => {
        setWrongMatch(null);
      }, WRONG_MATCH_UNDO_MS);
    } catch (err) {
      setError(err.message || "标记答错失败");
    }
  }

  async function handleUndoWrong() {
    if (!wrongMatch?.id) return;
    clearTimeout(undoTimerRef.current);
    try {
      await api.delete(`/api/quick-replies/no-match-log/${wrongMatch.id}`);
      setWrongMatch(null);
      onNoMatchLogged?.();
    } catch (err) {
      setError(err.message || "撤销失败");
    }
  }

  const replyHits = singleResult?.all?.filter((h) => h.entry.kind === "reply") || [];
  const bestReply = singleResult?.isManual ? null : singleResult?.hit;
  const manualHit = singleResult?.isManual ? singleResult.hit : null;
  const alternatives = replyHits.filter((h) => h.entry.id !== bestReply?.id);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-ed-border bg-ed-surface p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-ed-ink">粘贴单条观众评论</h3>
        </div>
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="从百应复制观众评论，粘贴到这里"
          className="min-h-[90px] w-full rounded-lg border border-ed-border bg-ed-surface p-3 text-sm leading-relaxed text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-ed-ink-soft">
            <input
              type="checkbox"
              checked={autoCopy}
              onChange={(event) => setAutoCopy(event.target.checked)}
              className="h-4 w-4 rounded border-ed-border"
            />
            自动复制最佳话术
          </label>
          <div className="flex flex-wrap gap-2">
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
              {running ? "运行中" : "分析评论"}
            </button>
          </div>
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
                <div className="flex shrink-0 flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(bestReply.replyText)}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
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
                  {wrongMatch ? (
                    <button
                      type="button"
                      onClick={handleUndoWrong}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-warning/40 bg-ed-warning-soft px-4 text-sm font-semibold text-ed-warning transition hover:opacity-90"
                    >
                      <Undo2 className="h-4 w-4" />
                      撤销标记
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleMarkWrong}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-danger/30 bg-ed-surface px-4 text-sm font-semibold text-ed-danger shadow-sm transition hover:bg-ed-danger-soft"
                    >
                      <Flag className="h-4 w-4" />
                      标记答错
                    </button>
                  )}
                </div>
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
                {wrongMatch && (
                  <span className="text-xs text-ed-warning">
                    已标记为答错，{WRONG_MATCH_UNDO_MS / 1000} 秒内可撤销
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-ed-ink-soft">
                {noMatchLog.status === "pending"
                  ? "没匹配到话术，正在记录到无匹配日志。"
                  : noMatchLog.status === "logged"
                    ? "没匹配到话术，已自动记录到无匹配日志。"
                    : "没匹配到话术，暂未记录到无匹配日志。"}
              </p>
              {noMatchLog.status === "failed" && noMatchLog.text === text.trim() && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-ed-danger">{noMatchLog.error}</span>
                  <button
                    type="button"
                    onClick={handleRetryNoMatchLog}
                    className="font-medium text-ed-primary hover:underline"
                  >
                    重试记录
                  </button>
                </div>
              )}
              <p className="text-xs text-ed-muted">原始评论：{text.trim()}</p>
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
    </div>
  );
}
