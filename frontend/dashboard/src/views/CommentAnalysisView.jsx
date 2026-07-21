import { useEffect, useState } from "react";
import { MessageSquareText, Library, Upload } from "lucide-react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { CommentMatcherTab } from "@/comment-analysis/components/CommentMatcherTab";
import { ReplyLibraryTab } from "@/comment-analysis/components/ReplyLibraryTab";

const TABS = [
  { id: "matcher", label: "评论匹配", icon: MessageSquareText },
  { id: "library", label: "话术库", icon: Library },
];

const SAMPLE_CORPUS = `- [17:41:12] Etehxyishgdu：我的粮田巨离河道有260米长，送不到田里啦主播？
- [17:41:12] 向往未来：哦
- [17:41:12] 星星相印：微信可以支付不？
- [17:42:49] 泰山橙：充好电发过来吧
- [17:42:49] 周氏喜棚水冷空调出租：2号能接多少米水管
- [17:42:49] 泰山橙：管子好对接吧
- [17:44:16] 老农民：买过了很不错
- [17:44:40] 向往未来：4号垂直扬程多高
- [17:44:44] 澤語良曲：扬程多少米？
- [17:45:00] 泰山橙：没水了机子会自动停吧`;

export function CommentAnalysisView() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("matcher");
  const [prefill, setPrefill] = useState({ text: "", ts: 0 });

  async function loadEntries() {
    setLoading(true);
    setError("");
    try {
      const result = await api.get("/api/quick-replies");
      setEntries(result.data || []);
    } catch (err) {
      setError(err.message || "加载话术库失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEntries();
  }, []);

  function handleEntriesChange(nextEntries) {
    setEntries(nextEntries);
  }

  function handleLoadSample() {
    setPrefill({ text: SAMPLE_CORPUS, ts: Date.now() });
    setActiveTab("matcher");
  }

  const showOnboarding = !loading && entries.length === 0;

  return (
    <Layout>
      <div className="flex min-h-[calc(100vh-7rem)] flex-col md:min-h-[calc(100vh-3.5rem)]">
        <header className="mb-4">
          <p className="text-xs font-semibold text-ed-muted">分析模块 · 评论分析</p>
          <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">评论分析</h1>
          <p className="mt-1 text-sm text-ed-ink-soft">
            导入直播评论，识别高频问题，快速获取并验证回复口径
          </p>
        </header>

        {error && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ed-danger/35 bg-ed-danger-soft px-4 py-3 text-sm text-ed-danger"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={loadEntries}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-danger/35 bg-ed-surface px-2.5 font-semibold hover:bg-ed-surface-soft"
            >
              重试
            </button>
          </div>
        )}

        {showOnboarding && (
          <div className="mb-4 rounded-lg border border-ed-border bg-ed-surface p-4 shadow-sm md:p-5">
            <h2 className="text-base font-bold text-ed-ink">开始使用评论分析</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ed-primary/10 text-ed-primary">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-ed-ink">导入或粘贴评论</p>
                  <p className="text-xs text-ed-ink-soft">支持单条评论或整场语料</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ed-primary/10 text-ed-primary">
                  <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-ed-ink">查看匹配与推荐回复</p>
                  <p className="text-xs text-ed-ink-soft">自动识别问题并给出最佳话术</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ed-primary/10 text-ed-primary">
                  <Library className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-ed-ink">编辑话术并验证覆盖</p>
                  <p className="text-xs text-ed-ink-soft">补充高频问题，运行覆盖测试</p>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-4 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft"
              >
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                查看示例
              </button>
            </div>
          </div>
        )}

        <div role="tablist" aria-label="评论分析模块" className="mb-4 flex gap-1 border-b border-ed-border">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus focus-visible:ring-offset-2 focus-visible:ring-offset-ed-background ${
                  active
                    ? "border-ed-primary text-ed-primary"
                    : "border-transparent text-ed-ink-soft hover:text-ed-ink"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1">
          {loading ? (
            <div className="flex min-h-[320px] items-center justify-center text-ed-muted">
              正在加载话术库…
            </div>
          ) : (
            <>
              <div className={activeTab === "matcher" ? "" : "hidden"}>
                <CommentMatcherTab entries={entries} prefill={prefill} />
              </div>
              <div className={activeTab === "library" ? "" : "hidden"}>
                <ReplyLibraryTab entries={entries} onEntriesChange={handleEntriesChange} />
              </div>
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
