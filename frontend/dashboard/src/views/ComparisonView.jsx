import { Layout } from "@/components/Layout";
import ComparisonApp from "@/comparison/App";

export function ComparisonView() {
  return (
    <Layout>
      <div
        data-comparison-scroll-container
        className="min-w-0"
      >
        <ComparisonApp />
      </div>
    </Layout>
  );
}
