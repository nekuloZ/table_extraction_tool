import { Layout } from "@/components/Layout";

export function StreamersView() {
  return (
    <Layout>
      <div className="max-w-3xl mx-auto">
        <header className="mb-6">
          <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
            直播模块 · 人员字典
          </p>
          <h1 className="text-2xl font-bold text-ed-ink mt-1">主播管理</h1>
          <p className="text-sm text-ed-ink-soft mt-1">
            排班与导入统一使用已启用的主播，避免同名和错字。
          </p>
        </header>
        <div className="rounded-xl border border-ed-border bg-ed-surface p-12 text-center text-ed-muted">
          主播管理 React 化改造中…
        </div>
      </div>
    </Layout>
  );
}
