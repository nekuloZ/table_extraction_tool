import { Layout } from "@/components/Layout";

export function ComparisonView() {
  return (
    <Layout>
      <div className="max-w-7xl mx-auto">
        <header className="mb-6">
          <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
            直播模块 · 多视角分析
          </p>
          <h1 className="text-2xl font-bold text-ed-ink mt-1">数据对比</h1>
          <p className="text-sm text-ed-ink-soft mt-1">
            按角色分析直播数据，支持老板、运营、主播三种视角。
          </p>
        </header>
        <div className="rounded-xl border border-ed-border bg-ed-surface p-12 text-center text-ed-muted">
          数据对比视图将从现有 comparison 微应用迁移至此。
        </div>
      </div>
    </Layout>
  );
}
