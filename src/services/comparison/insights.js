function calculateAverage(groups, metricKey) {
  const values = groups
    .map((g) => g.metrics[metricKey]?.value)
    .filter((v) => Number.isFinite(v));
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function detectAnomalies(groups, schemaMap) {
  const facts = [];

  for (const metricKey of Object.keys(schemaMap)) {
    const schema = schemaMap[metricKey];
    const sorted = [...groups]
      .map((g, index) => ({
        group: g,
        value: g.metrics[metricKey]?.value,
        index,
      }))
      .filter((item) => Number.isFinite(item.value))
      .sort((left, right) => right.value - left.value);

    if (sorted.length > 0) {
      facts.push({
        type: "rank",
        metric: metricKey,
        metricLabel: schema.label,
        group: sorted[0].group.label,
        groupType: sorted[0].group.type,
        rank: 1,
        value: sorted[0].value,
      });
    }

    if (sorted.length > 1) {
      facts.push({
        type: "rank",
        metric: metricKey,
        metricLabel: schema.label,
        group: sorted[sorted.length - 1].group.label,
        groupType: sorted[sorted.length - 1].group.type,
        rank: sorted.length,
        value: sorted[sorted.length - 1].value,
      });
    }

    const average = calculateAverage(groups, metricKey);
    if (average === null || sorted.length < 2) continue;

    for (const item of sorted) {
      const deviation = average === 0
        ? (item.value > 0 ? Infinity : 0)
        : (item.value - average) / average;

      if (Math.abs(deviation) >= 0.3) {
        facts.push({
          type: "anomaly",
          metric: metricKey,
          metricLabel: schema.label,
          group: item.group.label,
          groupType: item.group.type,
          value: item.value,
          benchmark: average,
          deviation: `${deviation >= 0 ? "+" : ""}${Math.round(deviation * 100)}%`,
          direction: deviation >= 0
            ? "significantlyAboveAverage"
            : "significantlyBelowAverage",
        });
      } else if (Math.abs(deviation) >= 0.1) {
        facts.push({
          type: "deviation",
          metric: metricKey,
          metricLabel: schema.label,
          group: item.group.label,
          groupType: item.group.type,
          value: item.value,
          benchmark: average,
          deviation: `${deviation >= 0 ? "+" : ""}${Math.round(deviation * 100)}%`,
          direction: deviation >= 0 ? "aboveAverage" : "belowAverage",
        });
      }
    }
  }

  return facts;
}

function generateQuestions(groups, facts, audience) {
  const questions = [];

  if (audience === "boss") {
    const topLiveRevenue = facts.find(
      (f) => f.type === "rank" && f.metric === "liveRevenue" && f.rank === 1
    );
    if (topLiveRevenue) {
      const group = groups.find((g) => g.label === topLiveRevenue.group);
      const roi = group?.metrics?.paymentRoi?.value;
      questions.push(
        `${topLiveRevenue.group} GMV 最高（¥${topLiveRevenue.value}），支付 ROI 为 ${roi ?? "未知"}，可重点关注其效率。`
      );
    }
  }

  if (audience === "operator") {
    const anomalies = facts.filter((f) => f.type === "anomaly");
    for (const a of anomalies) {
      questions.push(
        `${a.group} 的 ${a.metricLabel} 为 ${a.value}，比组内均值 ${Math.round(a.benchmark * 100) / 100} 偏离 ${a.deviation}，建议核实。`
      );
    }
    if (anomalies.length === 0) {
      questions.push("当前分组内没有显著异常指标，可关注排名变化趋势。");
    }
  }

  if (audience === "host") {
    // Host perspective requires hostName param to be meaningful
    questions.push("请结合具体主播名查看个人在组内的排名和关键指标差异。");
  }

  return questions;
}

module.exports = {
  detectAnomalies,
  generateQuestions,
};
