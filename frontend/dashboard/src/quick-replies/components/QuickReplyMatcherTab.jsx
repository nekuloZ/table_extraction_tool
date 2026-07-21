import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Lightbulb } from "lucide-react";
import { createMatcher } from "@/quick-replies/quickReplyMatcher";
import { copyText } from "@/quick-replies/lib/copyText";
import { api } from "@/api";

export function QuickReplyMatcherTab({ entries, prefill }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [autoCopy, setAutoCopy] = useState(false);
  const textareaRef = useRef(null);
  const copyButtonRef = useRef(null);
  const copyTimerRef = useRef(null);

  const matcher = createMatcher(entries);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!prefill?.text) return;
    setText(prefill.text);
    window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }, 0);
  }, [prefill?.ts]);

  useEffect(() => {
    const trimmed = text.trim();
    if (!trimmed) {
      setResult(null);
      return;
    }
    const next = matcher.classify(trimmed);
    const all = matcher.allMatches(trimmed);
    setResult({ ...next, all });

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
  }, [text, entries, autoCopy]);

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

  const replyHits = result?.all?.filter((h) => h.entry.kind === "reply") || [];
  const bestReply = result?.isManual ? null : result?.hit;
  const manualHit = result?.isManual ? result.hit : null;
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
            placeholder="从百应复制观众评论，粘贴到这里"
            className="min-h-[120px] w-full rounded-lg border border-ed-border bg-ed-surface p-4 text-sm leading-relaxed text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>
        <div className="shrink-0 md:w-48">
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-ed-border bg-ed-surface p-3 text-sm text-ed-ink-soft transition hover:bg-ed-surface-soft">
            <input
              type="checkbox"
              checked={autoCopy}
              onChange={(event) => setAutoCopy(event.target.checked)}
              className="h-4 w-4 rounded border-ed-border"
            />
            自动复制最佳话术
          </label>
        </div>
      </div>

      {result && (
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
                    {result.matchedKeyword ? ` · 关键词「${result.matchedKeyword}」` : ""}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed text-ed-ink">
                    {bestReply.replyText}
                  </p>
                </div>
                <button
                  ref={copyButtonRef}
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
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-ed-ink-soft">没匹配到话术，已自动记录到无匹配日志。</p>
              <p className="text-xs text-ed-muted">原始评论：{text.trim()}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
