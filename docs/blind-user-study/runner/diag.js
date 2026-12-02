'use strict';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const { chromium } = require('playwright-core');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '');
const CHROME = '/Users/tiger/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function info(page, label) {
  const f = await page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el ? el.tagName : null,
      id: el ? el.id : '',
      ds: el ? JSON.stringify(el.dataset) : '',
      hasPass: !!document.getElementById('pass'),
      viewHtml: (document.getElementById('viewport') || {}).innerHTML ? document.getElementById('viewport').innerHTML.slice(0, 120) : '',
    };
  });
  console.log(label, JSON.stringify(f));
  return f;
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  const pc = await ctx.newPage();
  pc.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  pc.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text()); });
  pc.on('framenavigated', (f) => console.log('NAVIGATED ->', f.url()));
  await pc.goto(`${BASE}/pc.html`);
  await sleep(1500);
  const btn = await pc.$('#audio-gate button');
  if (btn) { await btn.click(); await sleep(400); }
  await info(pc, 'after gate:');

  // tab to the Campus Mail bookmark
  for (let i = 0; i < 40; i++) {
    const f = await pc.evaluate(() => {
      const el = document.activeElement;
      return { tag: el && el.tagName, id: el && el.id, go: el && el.dataset ? el.dataset.go : '' };
    });
    if (f.go && f.go.includes('mail.campusmail.edu')) break;
    await pc.keyboard.press('Tab');
    await sleep(60);
  }
  await info(pc, 'at bookmark:');
  await pc.keyboard.press('Enter');
  await sleep(1200);
  await info(pc, 'after mail open:');

  for (let i = 0; i < 40; i++) {
    const f = await pc.evaluate(() => {
      const el = document.activeElement;
      return { tag: el && el.tagName, act: el && el.dataset ? (el.dataset.act || el.dataset.id || '') : '', text: el ? (el.textContent || '').slice(0, 60) : '' };
    });
    if (/^m\d+$/.test(f.act) && /statement/i.test(f.text)) break;
    await pc.keyboard.press('Tab');
    await sleep(60);
  }
  await info(pc, 'at mail item:');
  await pc.keyboard.press('Enter');
  await sleep(1200);
  await info(pc, 'after message open:');

  for (let i = 0; i < 40; i++) {
    const f = await pc.evaluate(() => {
      const el = document.activeElement;
      return { tag: el && el.tagName };
    });
    if (f.tag === 'A') break;
    await pc.keyboard.press('Tab');
    await sleep(60);
  }
  await info(pc, 'at link:');
  console.log('anchor html:', await pc.evaluate(() => {
    const el = document.activeElement;
    return { outer: el.outerHTML, base: document.baseURI, baseEl: !!document.querySelector('base'),
             url: location.href, listener: typeof el.onclick };
  }));
  await pc.keyboard.press('Enter');
  await sleep(1500);
  await info(pc, 'after follow link:');
  console.log('page.url() =', pc.url());

  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
