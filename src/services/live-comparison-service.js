
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

let puppeteer;
try {
  puppeteer = require("puppeteer-core");
} catch {
  puppeteer = null;
}

function findChromeExecutable() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  if (process.platform === "win32") {
    const candidates = [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
      path.join(process.env.LOCALAPPDATA || "", "Chromium", "Application", "chrome.exe"),
    ];
    return candidates.find((candidate) => fs.existsSync(candidate)) || null;
  }
  const unixCandidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome-stable",
  ];
  return unixCandidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function comparisonError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function toQueryValue(value) {
  if (value === null || value === undefined) return "";
  return String(value);
}

function createLiveComparisonService({
  port,
  publicDir,
  larkIdentity = process.env.LARK_IDENTITY || "bot",
} = {}) {
  const baseUrl = `http://127.0.0.1:${port || 27890}`;
  const outputDir = path.resolve(publicDir || "public", "comparison-generated");
  fs.mkdirSync(outputDir, { recursive: true });

  function buildRenderUrl(template, params) {
    const url = new URL(`${baseUrl}/live-comparison`);
    url.searchParams.set("share", "true");
    url.searchParams.set("template", template);
    for (const [key, value] of Object.entries(params || {})) {
      url.searchParams.set(key, toQueryValue(value));
    }
    return url.toString();
  }

  async function renderImage({ template, params }) {
    if (!puppeteer) {
      throw comparisonError("截图服务未就绪：puppeteer-core 未安装", 503);
    }

    const executablePath = findChromeExecutable();
    if (!executablePath) {
      throw comparisonError(
        "未找到 Chrome 可执行文件，请设置 PUPPETEER_EXECUTABLE_PATH",
        503
      );
    }

    const browser = await puppeteer.launch({
      headless: true,
      executablePath,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
      const url = buildRenderUrl(template, params);
      await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 });

      // 等待四个诊断模块渲染完成；部分模块是 HTML，部分模块是 SVG 图表。
      await page.waitForSelector("#funnelChartContainer .conversion-path", { timeout: 15000 });
      await page.waitForSelector("#radarChartContainer .ability-matrix", { timeout: 15000 });
      await page.waitForSelector("#scatterChartContainer svg", { timeout: 15000 });
      await page.waitForSelector("#deviationChartContainer svg", { timeout: 15000 });

      const element = await page.$("main.comparison-page");
      if (!element) {
        throw comparisonError("未找到可截图的页面元素", 500);
      }

      const hash = crypto
        .createHash("sha256")
        .update(`${template}:${JSON.stringify(params)}:${Date.now()}`)
        .digest("hex")
        .slice(0, 16);
      const filename = `comparison-${hash}.png`;
      const filePath = path.join(outputDir, filename);

      await element.screenshot({
        path: filePath,
        type: "png",
        omitBackground: false,
      });

      return {
        filename,
        filePath,
        imageUrl: `/comparison-generated/${filename}`,
      };
    } finally {
      await browser.close();
    }
  }

  async function sendFeishu({ chatId, imagePath, caption }) {
    if (!chatId) {
      throw comparisonError("缺少飞书 chat_id", 400);
    }
    if (!fs.existsSync(imagePath)) {
      throw comparisonError("截图文件不存在", 500);
    }

    const appId = process.env.LARK_APP_ID;
    const appSecret = process.env.LARK_APP_SECRET;
    if (!appId || !appSecret) {
      throw comparisonError(
        "未配置 LARK_APP_ID / LARK_APP_SECRET，无法发送飞书消息",
        502
      );
    }

    const tokenRes = await fetch(
      "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      }
    );
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || tokenData.code !== 0) {
      throw comparisonError(
        `获取飞书 tenant_access_token 失败：${tokenData.msg || tokenRes.statusText}`,
        502
      );
    }
    const tenantAccessToken = tokenData.tenant_access_token;

    const imageForm = new FormData();
    const imageBlob = new Blob([fs.readFileSync(imagePath)], {
      type: "image/png",
    });
    imageForm.append("image", imageBlob, path.basename(imagePath));
    imageForm.append("image_type", "message");
    const uploadRes = await fetch("https://open.feishu.cn/open-apis/im/v1/images", {
      method: "POST",
      headers: { Authorization: `Bearer ${tenantAccessToken}` },
      body: imageForm,
    });
    const uploadData = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || uploadData.code !== 0) {
      throw comparisonError(
        `上传飞书图片失败：${uploadData.msg || uploadRes.statusText}`,
        502
      );
    }
    const imageKey = uploadData.data?.image_key;
    if (!imageKey) {
      throw comparisonError("飞书图片上传未返回 image_key", 502);
    }

    const sendRes = await fetch(
      "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tenantAccessToken}`,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          receive_id: chatId,
          msg_type: "image",
          content: JSON.stringify({ image_key: imageKey }),
        }),
      }
    );
    const sendData = await sendRes.json().catch(() => ({}));
    if (!sendRes.ok || sendData.code !== 0) {
      throw comparisonError(
        `飞书消息发送失败：${sendData.msg || sendRes.statusText}`,
        502
      );
    }

    return {
      ok: true,
      messageId: sendData.data?.message_id || null,
    };
  }

  return {
    async share({ template, params, target }) {
      const image = await renderImage({ template, params });
      const result = { imageUrl: image.imageUrl, imagePath: image.filePath };

      if (target?.type === "feishu") {
        const caption = `${params.date || ""} ${params.roomName || ""} 直播数据日报`;
        const feishu = await sendFeishu({
          chatId: target.chatId,
          imagePath: image.filePath,
          caption,
        });
        result.target = { type: "feishu", chatId: target.chatId };
        result.messageId = feishu.messageId;
      }

      return result;
    },
  };
}

module.exports = {
  createLiveComparisonService,
};
