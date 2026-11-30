// Runs the three demo workflows on the PRODUCTION build (no mocks, no Firebase, no on-device model).
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 1000 });
const errs = []; const external = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('request', (r) => { const u = r.url(); if (!u.startsWith('http://localhost')) external.push(u); });
await p.goto('http://localhost:4173/#/', { waitUntil: 'networkidle0' });
for (const d of ['demo-chart', 'demo-private', 'demo-hard']) {
  const before = await p.evaluate(() => Number(document.body.dataset.runs ?? 0));
  await p.click(`[data-demo="${d}"]`);
  await p.waitForFunction((x) => Number(document.body.dataset.runs ?? 0) > x, { timeout: 120000 }, before);
  const r = await p.evaluate(() => ({
    routes: [...document.querySelectorAll('.claim .route')].map((x) => x.textContent.trim()),
    verdict: document.querySelector('.verdict-badge')?.textContent.trim(),
    sent: document.querySelector('.side.sent .cap')?.textContent.trim(),
    reason: document.querySelector('.claim .router-reason, .claim [data-reason]')?.textContent.trim().slice(0, 160) ?? null,
    review: !!document.querySelector('#report .notice [data-review]'),
  }));
  console.log(d, JSON.stringify(r));
  await p.screenshot({ path: `scratch/v7-${d}.png`, fullPage: false });
}
console.log('page errors:', errs.length ? errs : 'none');
console.log('requests to other hosts:', external.length ? [...new Set(external.map((u) => new URL(u).host))] : 'none');
await b.close();
