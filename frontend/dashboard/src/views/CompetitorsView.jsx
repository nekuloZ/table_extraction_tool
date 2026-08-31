import { useCallback, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { CompetitorAnalysisWorkspace } from "../competitors/analysis/CompetitorAnalysisWorkspace";
import { CompetitorCollectionManagement } from "../competitors/collection/CompetitorCollectionManagement";

const COMPETITOR_TABS = [
  { key: "analysis", label: "同行分析", panelId: "competitor-analysis-panel" },
  { key: "collection", label: "同行采集管理", panelId: "competitor-collection-panel" },
];

export function CompetitorsView() {
  const [activeTab, setActiveTab] = useState("analysis");
  const tabRefs = useRef(new Map());
  const activateTab = useCallback((tabKey) => setActiveTab(tabKey), []);
  const openCollection = useCallback(() => activateTab("collection"), [activateTab]);
  const isAnalysis = activeTab === "analysis";
  const layoutWidthClass = isAnalysis ? "max-w-[1680px]" : "max-w-7xl";
  const handleTabKeyDown = useCallback((event, tabKey) => {
    const currentIndex = COMPETITOR_TABS.findIndex((tab) => tab.key === tabKey);
    if (currentIndex < 0) return;
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % COMPETITOR_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + COMPETITOR_TABS.length) % COMPETITOR_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = COMPETITOR_TABS.length - 1;
    else return;

    event.preventDefault();
    const nextTab = COMPETITOR_TABS[nextIndex];
    activateTab(nextTab.key);
    tabRefs.current.get(nextTab.key)?.focus();
  }, [activateTab]);

  return (
    <Layout>
      <div className={`mx-auto flex ${layoutWidthClass} w-full flex-col gap-4 md:gap-5`}>
        <header className="border-b border-ed-border">
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="flex items-baseline gap-2">
              <strong className="font-serif text-lg text-ed-ink">Live Workbench</strong>
              <span className="text-xs text-ed-muted">竞品洞察 / 数据工作台</span>
            </div>
            <span className="text-xs text-ed-muted">同行数据工作面</span>
          </div>
          <nav className="-mb-px flex items-center gap-5" role="tablist" aria-label="同行模块工作面">
            {COMPETITOR_TABS.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  ref={(element) => {
                    if (element) tabRefs.current.set(tab.key, element);
                    else tabRefs.current.delete(tab.key);
                  }}
                  type="button"
                  role="tab"
                  id={`competitor-${tab.key}-tab`}
                  aria-selected={isActive}
                  aria-controls={tab.panelId}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => activateTab(tab.key)}
                  onKeyDown={(event) => handleTabKeyDown(event, tab.key)}
                  className={isActive ? "h-11 border-b-2 border-ed-primary px-0 text-sm font-semibold text-ed-ink sm:h-10" : "h-11 border-b-2 border-transparent px-0 text-sm font-semibold text-ed-muted hover:text-ed-ink sm:h-10"}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </header>

        <section id="competitor-analysis-panel" role="tabpanel" aria-labelledby="competitor-analysis-tab" hidden={!isAnalysis}>
          <CompetitorAnalysisWorkspace onOpenCollection={openCollection} />
        </section>
        <section id="competitor-collection-panel" role="tabpanel" aria-labelledby="competitor-collection-tab" hidden={isAnalysis}>
          <CompetitorCollectionManagement />
        </section>
      </div>
    </Layout>
  );
}