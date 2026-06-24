const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { imageSize } = require("image-size");

const { createTencentOcr } = require("../src/ocr/tencent");
const { extractSnapshot } = require("../src/domain/extract-snapshot");

async function main() {
  const config = {
    secretId: process.env.TENCENT_SECRET_ID,
    secretKey: process.env.TENCENT_SECRET_KEY,
    region: process.env.TENCENT_REGION || "ap-guangzhou",
  };

  if (!config.secretId || !config.secretKey) {
    console.error("请先配置 .env 中的 TENCENT_SECRET_ID 和 TENCENT_SECRET_KEY");
    process.exit(1);
  }

  const imagePath = process.argv[2] || path.join(__dirname, "..", "debug-screenshot.png");
  if (!fs.existsSync(imagePath)) {
    console.error("图片不存在:", imagePath);
    process.exit(1);
  }

  const buffer = fs.readFileSync(imagePath);
  const size = imageSize(buffer);
  console.log("图片尺寸:", size.width, "x", size.height);

  const ocr = createTencentOcr(config);
  console.log("正在调用腾讯云 GeneralAccurateOCR...");
  const result = await ocr.recognize(buffer);

  console.log("\n=== OCR 原始返回已保存到 debug-ocr-raw.json ===");
  fs.writeFileSync(
    path.join(__dirname, "..", "debug-ocr-raw.json"),
    JSON.stringify(result.raw, null, 2)
  );

  console.log("\n=== 所有识别到的文字 ===");
  for (const d of result.detections) {
    const box = d.Polygon;
    const left = Math.min(...box.map((p) => p.X));
    const top = Math.min(...box.map((p) => p.Y));
    console.log(`[${left},${top}] "${d.DetectedText}" (置信度 ${d.Confidence})`);
  }

  console.log("\n=== 结构化解析结果 ===");
  const extracted = extractSnapshot({
    detections: result.detections,
    width: size.width,
    height: size.height,
  });

  console.log("指标:");
  for (const [key, metric] of Object.entries(extracted.metrics)) {
    console.log(`  ${key}: ${metric.raw} -> ${metric.value}`);
  }

  if (!extracted.metrics.qianchuanSpend) {
    console.log("\n!!! 未识别到千川消耗");
    console.log("可能原因:");
    console.log("1. OCR 没有返回 '千川消耗' 这段文字");
    console.log("2. OCR 返回了但文字被附加了其他字符（如设置图标）");
    console.log("3. 值 '¥1,702.56' 和 label 的相对位置超出 findValue 限制");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
