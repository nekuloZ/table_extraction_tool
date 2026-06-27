const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://159.75.92.235:27890/qianchuan-data?date=2026-06-27', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const card = page.locator('button:has-text("16:30-19:00")');
  await card.click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/tmp/qianchuan-id8.png', fullPage: false });
  await browser.close();
  console.log('screenshot saved to /tmp/qianchuan-id8.png');
})();
