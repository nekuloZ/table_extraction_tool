import { Layout } from "@/components/Layout";
import ComparisonApp from "@/comparison/App";

export function ComparisonView() {
  return (
    <Layout>
      <div className="h-[calc(100vh-3rem)] overflow-auto">
        <ComparisonApp />
      </div>
    </Layout>
  );
}
