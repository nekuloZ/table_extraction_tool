(function initDataProcessing(root, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
    return;
  }

  root.DataProcessing = api;
})(
  typeof globalThis !== "undefined" ? globalThis : this,
  function createDataProcessing() {
    const RESULT_FIELDS = [
      "曝光次数",
      "累计观看人数",
      "成交件数",
      "成交人数",
      "商品点击-成交率(人数)",
      "退款金额",
      "直播间成交金额",
      "千川消耗",
    ];

    function scaleWanToBase(numberText) {
      const [integerPart, fractionPart = ""] = numberText.split(".");
      const digits = integerPart + fractionPart;
      const offset = 4 - fractionPart.length;
      let scaled;

      if (offset >= 0) {
        scaled = digits + "0".repeat(offset);
      } else {
        const padded = digits.padStart(-offset + 1, "0");
        const decimalIndex = padded.length + offset;
        scaled =
          padded.slice(0, decimalIndex) + "." + padded.slice(decimalIndex);
      }

      return (
        scaled
          .replace(/^0+(?=\d)/, "")
          .replace(/(\.\d*?)0+$/, "$1")
          .replace(/\.$/, "") || "0"
      );
    }

    function formatValue(key, raw) {
      if (!raw) return "";
      const value = String(raw).trim();

      if (value.includes("%")) {
        const match = value
          .replace(/,/g, "")
          .match(/([0-9]+(?:\.[0-9]+)?)/);
        return match ? match[1] + "%" : value;
      }

      // 该字段的截图单位是独立业务口径，暂时保留旧行为。
      if (key === "直播间成交金额") {
        const normalized = value
          .replace(/^¥/, "")
          .replace(/,/g, "")
          .replace(/\s/g, "")
          .replace(/万/g, "");
        const match = normalized.match(/([0-9]+(?:\.[0-9]+)?)/);
        return match ? match[1] : normalized;
      }

      const clean = value.replace(/[,\s]/g, "").replace(/^¥/, "");
      const wanMatch = clean.match(/^([0-9]+(?:\.[0-9]+)?)万$/i);
      if (wanMatch) return scaleWanToBase(wanMatch[1]);

      if (/^[0-9.]+$/.test(clean)) return clean;

      const numberMatch = value
        .replace(/,/g, "")
        .match(/([0-9]+(?:\.[0-9]+)?)/);
      return numberMatch ? numberMatch[1] : value;
    }

    return {
      RESULT_FIELDS,
      formatValue,
      scaleWanToBase,
    };
  }
);
