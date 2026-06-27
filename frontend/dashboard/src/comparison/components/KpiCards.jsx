import { Card, Metric, Text } from "@tremor/react";

export default function KpiCards({ items }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {items.map((item, index) => (
        <Card
          key={`${item.label}-${index}`}
          className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm"
          decoration="top"
          decorationColor="orange"
        >
          <Text className="text-[11px] md:text-xs font-medium text-ed-muted">{item.label}</Text>
          <Metric className="mt-1 font-mono text-lg md:text-xl text-ed-ink">{item.value}</Metric>
          {item.sub ? (
            <Text className="mt-1 text-[11px] md:text-xs text-ed-muted">{item.sub}</Text>
          ) : null}
        </Card>
      ))}
    </div>
  );
}
