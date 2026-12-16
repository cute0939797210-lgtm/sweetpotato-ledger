import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
import * as F from './fixtures.mjs';
const extra = ['/more', '/purchases/suppliers', '/purchases/supplier/' + F.suppliers[2].id, '/purchases/swap', '/reports/year?y=2026', '/settings/markets', '/personal', '/reconcile', '/entry?type=payment&kind=supplier'];
const src = (await import('fs')).readFileSync(new URL('./compare.mjs', import.meta.url), 'utf8');
const routes = [...new Set([...eval(src.match(/const routes = (\[[^\]]*\])/)[1]), ...extra])];
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const log = []; await install(ctx, log);
const p = await ctx.newPage(); await p.clock.install({ time: new Date('2026-12-16T15:00:00+08:00') });
let cur = ''; const errs = [];
p.on('pageerror', (e) => errs.push(cur + ' PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/open-meteo|Failed to load resource|net::/.test(m.text())) errs.push(cur + ' console ' + m.text().slice(0, 160)); });
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2000);
for (const r of routes) {
  cur = r; await p.goto('http://127.0.0.1:8091/#' + r); await p.waitForTimeout(1300);
  const t = await p.evaluate(() => document.body.innerText);
  if (/出錯了|發生錯誤|Error|undefined|NaN/.test(t)) errs.push(r + ' TEXT ' + (t.match(/.{0,40}(出錯了|發生錯誤|Error|undefined|NaN).{0,40}/)?.[0] ?? ''));
}
console.log(routes.length, 'routes'); console.log(errs.join('\n') || 'no errors'); console.log(log.filter((l) => l.startsWith('MISSING')).slice(0, 10));
await b.close();
