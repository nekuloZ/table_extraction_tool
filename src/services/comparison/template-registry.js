const TEMPLATE_CONFIG = {
  daily: {
    groupBy: "hostName",
    sortBy: "liveRevenue",
    showTotalCard: true,
    dateMode: "range",
  },
  hostRace: {
    groupBy: "hostName",
    sortBy: "paymentRoi",
    showTotalCard: false,
    dateMode: "range",
  },
  accountRace: {
    groupBy: "accountName",
    sortBy: "paymentRoi",
    showTotalCard: false,
    dateMode: "range",
  },
  weekOverWeek: {
    groupBy: "weekLabel",
    sortBy: "startMinute",
    showTotalCard: false,
    dateMode: "weekOverWeek",
  },
  qianchuanOperator: {
    groupBy: "hostName",
    sortBy: "qianchuanPaymentRoi",
    showTotalCard: true,
    dateMode: "range",
  },
  qianchuanOperatorSlot: {
    groupBy: "hostTimeSlot",
    sortBy: "qianchuanPaymentRoi",
    showTotalCard: true,
    dateMode: "range",
  },
};

const AUDIENCES = new Set(["boss", "operator", "host"]);
const QIANCHUAN_TEMPLATES = new Set([
  "qianchuanOperator",
  "qianchuanOperatorSlot",
]);

function isQianchuanTemplate(template) {
  return QIANCHUAN_TEMPLATES.has(template);
}

module.exports = {
  AUDIENCES,
  TEMPLATE_CONFIG,
  isQianchuanTemplate,
};
