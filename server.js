const express = require("express");
// Load .env explicitly from project root for reliable loading in Windows/VSCode terminals
try {
  const dotenv = require('dotenv');
  const p = require('path').resolve(__dirname, '.env');
  dotenv.config({ path: p });
  console.log('.env loaded from', p);
} catch (e) { /* dotenv not installed; ignore */ }
const bodyParser = require("body-parser");
const fs = require("fs");
const path = require("path");

// Tencent Cloud SDK v4
const tencentcloud = require("tencentcloud-sdk-nodejs");
// ExtractDocMulti is part of the 'tiia' / 'ocr' family in some SDKs; use 'ocr' client from tencentcloud-sdk-nodejs
const OcrClient = tencentcloud.ocr.v20181119.Client;

const app = express();
// Accept large JSON payloads (base64 images)
app.use(express.json({ limit: "30mb" }));

// Simple CORS middleware so browser-based front-end (served from this server)
// can call the /ocr/base64 endpoint without cross-origin issues.
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// Serve static files so you can open http://localhost:3000/code.html directly
const staticRoot = path.resolve(__dirname);
app.use(express.static(staticRoot));

// If user visits `/`, serve the UI page directly (avoid "Cannot GET /" when no index.html)
app.get('/', (req, res) => {
  res.sendFile(path.join(staticRoot, 'code.html'));
});

const SECRET_ID = process.env.TENCENT_SECRET_ID || "";
const SECRET_KEY = process.env.TENCENT_SECRET_KEY || "";
const REGION = process.env.TENCENT_REGION || "ap-guangzhou";

console.log('SECRET_ID length:', SECRET_ID ? SECRET_ID.length : 0);
console.log('SECRET_KEY length:', SECRET_KEY ? SECRET_KEY.length : 0);

if (!SECRET_ID || !SECRET_KEY) {
  console.warn(
    "TENCENT_SECRET_ID or TENCENT_SECRET_KEY not set. Set environment variables before running."
  );
}

const clientConfig = {
  credential: {
    secretId: SECRET_ID,
    secretKey: SECRET_KEY,
  },
  region: REGION,
  profile: {
    httpProfile: {
      endpoint: "ocr.tencentcloudapi.com",
    },
  },
};

const client = new OcrClient(clientConfig);

// POST /ocr/base64
// body: { imageBase64: string, pdfPageNumber?: number }
app.post("/ocr/base64", async (req, res) => {
  try {
    const { imageBase64, pdfPageNumber } = req.body || {};
    if (!imageBase64)
      return res.status(400).json({ error: "imageBase64 required" });

    // Tencent ExtractDocMulti expects Base64 and some params
    // Normalize base64 (remove data: prefix if present)
    const b64 = imageBase64.replace(/^data:.*;base64,/, "");

    // Build params in a more compatible way (no DocumentType)
    // Use ImageBase64 for images. For PDFs include common PDF keys so different OCR methods can accept them.
    const params = { ImageBase64: b64 };
    if (pdfPageNumber && Number.isInteger(pdfPageNumber) && pdfPageNumber > 0) {
      params.PdfPageNumber = pdfPageNumber;
      params.Page = pdfPageNumber;
      params.PageNumber = pdfPageNumber;
      params.IsPdf = 1;
    }

    // Call ExtractDocMulti. SDK versions differ: some expose the method directly,
    // others provide a generic `request` method. Try both and return a helpful error if neither exists.
    let response;
    if (typeof client.ExtractDocMulti === "function") {
      response = await client.ExtractDocMulti(params);
    } else if (typeof client.request === "function") {
      // some SDK builds implement a generic request(methodName, params) helper
      response = await client.request("ExtractDocMulti", params);
    } else {
      throw new Error(
        "ExtractDocMulti method not found on Tencent SDK client. Please ensure you installed a recent tencentcloud-sdk-nodejs that contains ExtractDocMulti, or adjust the client/service to the correct product."
      );
    }

    // Normalize response for front-end: include Response.WordList if available
    const R = response.Response || response;
    // Attempt to build WordList from recognized text
    let words = [];
    try {
      // many Tencent responses include TextDetections or similar
      if (R.TextDetections && Array.isArray(R.TextDetections)) {
        words = R.TextDetections.map((t) => ({
          DetectedText: t.DetectedText || t.Text || "",
        }));
      }
    } catch (e) {
      // ignore
    }

    res.json({
      Response: {
        ProviderRaw: response,
        WordList: words,
        Tables: R.Tables || [],
      },
    });
  } catch (err) {
    console.error(err);
    const msg = err && err.message ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// POST /fetch-url
// body: { url: string }
// Server will fetch the URL and return { data: 'data:<mime>;base64,...' }
const fetch = require('node-fetch');
app.post('/fetch-url', async (req, res) => {
  try {
    const { url } = req.body || {};
    if (!url) return res.status(400).json({ error: 'url required' });
    // Basic validation
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'invalid url' });

    const forwardHeaders = (req.body && req.body.headers) || {};
    const r = await fetch(url, { headers: forwardHeaders });
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      return res.status(502).json({ error: `fetch failed ${r.status} ${r.statusText}`, status: r.status, statusText: r.statusText, body: text });
    }
    const buf = await r.buffer();
    const ct = r.headers.get('content-type') || 'application/octet-stream';
    const b64 = buf.toString('base64');
    res.json({ data: `data:${ct};base64,${b64}` });
  } catch (e) {
    console.error('fetch-url error', e && e.message ? e.message : e);
    res.status(500).json({ error: e && e.message ? e.message : String(e) });
  }
});

const port = process.env.PORT || 3000;
// health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Export for Vercel serverless function
module.exports = app;

// Only listen when running locally (not in Vercel)
if (require.main === module) {
  app.listen(port, () =>
    console.log(`OCR proxy server listening on http://localhost:${port}`)
  );
}
