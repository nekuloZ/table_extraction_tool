import { Layout } from "@/components/Layout";
import ComparisonApp from "@/comparison/App";

export function ComparisonView() {
  return (
    <Layout>
      <div className="h-[calc(100vh-7rem)] md:h-[calc(100vh-3.5rem)] overflow-auto -mx-2 px-2 md:-mx-0 md:px-0">
        <ComparisonApp />
      </div>
    </Layout>
  );
}
