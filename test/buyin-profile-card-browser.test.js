const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
test('real supplied profile card: pair name and avatar, exclude unrelated titles and LV badge', async () => {
  const executablePath = process.env.PROFILE_TEST_BROWSER || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(fs.existsSync);
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => request.abort());
    const html = fs.readFileSync(path.join(__dirname, 'fixtures/buyin-profile-card.html'), 'utf8');
    await page.setContent('<h1>其他信息达人抖音主页</h1><div class="info-card"><h2 class="title">其他信息达人抖音主页</h2><img src="https://example.com/lv.png"></div>' + html);
    for (const file of ['competitor-profile-url.js', 'buyin-profile-page-adapter.js']) {
      await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, '../extensions/qianchuan-material-capture', file), 'utf8') });
    }
    const read = () => page.evaluate(() => {
      try {
        return { data: BuyinProfilePageAdapter.create({ document,
          location: { href: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=fixture' },
          normalizeInlineText: v => String(v || '').trim(),
          collectBuyinProfileAvatar: () => 'https://example.com/lv.png',
        }).readProfileMetadata('fixture', true) };
      } catch (e) { return { error: e.code }; }
    });
    const result = await read();
    assert.equal(result.data?.name, '华强北超级吹风机工厂');
    assert.match(result.data.avatar, /aweme-avatar\/tos-cn-avt/);
    assert.doesNotMatch(result.data.avatar, /lv\.png|piu\.byteimg/);
    const { createCompetitorRepository } = require('../src/db/repositories/competitor-repository');
    let written;
    await createCompetitorRepository({}).updateConfirmedProfileMetadata({
      profileUid: 'verified-profile', expectedRevision: 0, ...result.data,
    }, { query: async (sql, values) => {
      assert.match(sql, /UPDATE competitor_profiles/);
      written = values;
      return { rows: [{ uid: 'verified-profile', name: values[2], avatar: values[3] }] };
    } });
    assert.equal(written[2], result.data.name);
    assert.equal(written[3], result.data.avatar, 'extracted avatar reaches metadata SQL unchanged');
    await page.evaluate(() => document.body.append(document.querySelector('.auxo-dorami-info-card-wrapper').cloneNode(true)));
    assert.equal((await read()).error, 'PROFILE_METADATA_NOT_READY', 'ambiguous cards must not choose first');
    await page.evaluate(() => document.querySelector('.auxo-dorami-info-card-wrapper').remove());
    await page.evaluate(() => document.querySelector('.auxo-dorami-info-card-avatar img').remove());
    assert.equal((await read()).error, 'PROFILE_METADATA_NOT_READY', 'missing avatar must not fall back to LV');
  } finally { await browser.close(); }
});
