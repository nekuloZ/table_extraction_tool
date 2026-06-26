import { Layout } from "@/components/Layout";

export function LiveDataView() {
  return (
    <Layout>
      <div className="max-w-7xl mx-auto">
        <header className="mb-6">
          <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
            直播模块 · 每日数据单
          </p>
          <h1 className="text-2xl font-bold text-ed-ink mt-1">直播数据</h1>
          <p className="text-sm text-ed-ink-soft mt-1">
            按排班顺序补齐每一场直播数据。
          </p>
        </header>
        <div className="rounded-xl border border-ed-border bg-ed-surface p-12 text-center text-ed-muted">
          直播数据单 React 化改造中…
        </div>
      </div>
    </Layout>
  );
}
