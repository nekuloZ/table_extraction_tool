import { useRef } from "react";
import { Layout } from "@/components/Layout";
import ComparisonApp from "@/comparison/App";

export function ComparisonView() {
  const scrollContainerRef = useRef(null);

  return (
    <Layout>
      <div
        ref={scrollContainerRef}
        data-comparison-scroll-container
        className="h-[calc(100vh-7rem)] overflow-auto -mx-2 px-2 md:h-[calc(100vh-3.5rem)] md:-mx-0 md:px-0"
      >
        <ComparisonApp scrollContainerRef={scrollContainerRef} />
      </div>
    </Layout>
  );
}
