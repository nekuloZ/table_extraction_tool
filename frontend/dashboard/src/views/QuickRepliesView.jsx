import { useEffect, useState } from "react";
import { MessageSquareText, Library, FlaskConical } from "lucide-react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { QuickReplyMatcherTab } from "@/quick-replies/components/QuickReplyMatcherTab";
import { QuickReplyLibraryTab } from "@/quick-replies/components/QuickReplyLibraryTab";
import { QuickReplyTestBenchTab } from "@/quick-replies/components/QuickReplyTestBenchTab";

const TABS = [
  { id: "matcher", label: "匹配器", icon: MessageSquareText },
  { id: "library", label: "话术库", icon: Library },
  { id: "testbench", label: "测试台", icon: FlaskConical },
];

export function QuickRepliesView() {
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

  function handlePreFill(text) {
    setPrefill({ text, ts: Date.now() });
    setActiveTab("matcher");
  }

  return (
    <Layout>
      <div className="flex min-h-[calc(100vh-7rem)] flex-col md:min-h-[calc(100vh-3.5rem)]">
        <header className="mb-4">
          <p className="text-xs font-semibold text-ed-muted">直播模块 · 快捷回复</p>
          <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">快捷回复</h1>
          <p className="mt-1 text-sm text-ed-ink-soft">
            管理自动回复话术、实时匹配观众提问、运行语料回归测试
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

        <div role="tablist" aria-label="快捷回复模块" className="mb-4 flex gap-1 border-b border-ed-border">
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
                <QuickReplyMatcherTab entries={entries} prefill={prefill} />
              </div>
              <div className={activeTab === "library" ? "" : "hidden"}>
                <QuickReplyLibraryTab entries={entries} onEntriesChange={handleEntriesChange} />
              </div>
              <div className={activeTab === "testbench" ? "" : "hidden"}>
                <QuickReplyTestBenchTab entries={entries} onPreFill={handlePreFill} />
              </div>
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
