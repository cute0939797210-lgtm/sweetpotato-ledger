import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const log=[]; await install(ctx, log);
const p = await ctx.newPage(); await p.clock.install({ time: new Date('2026-12-14T15:00:00+08:00') }); const errs=[]; p.on('pageerror', e=>errs.push(e.message)); p.on('console', m=>{ if(m.type()==='error' && !/open-meteo|Failed to load resource/.test(m.text())) errs.push('console: '+m.text().slice(0,200)); });
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2500);
const shots = [['home','#/'],['more','#/more'],['daily','#/daily'],['year','#/reports/year?y=2026'],['portion','#/portion-cost']];
for (const [n,u] of shots){ await p.goto('http://127.0.0.1:8091/'+u); await p.waitForTimeout(2200); await p.screenshot({ path: `/home/claude/sp/test/o2_${n}.png`, fullPage: n!=='home' && n!=='daily' }); }
// offline write
await p.goto('http://127.0.0.1:8091/#/entry?type=expense'); await p.waitForTimeout(1500);
await ctx.setOffline(true);
const abortT = (r) => r.request().method() === 'POST' ? r.abort('internetdisconnected') : r.fallback();
await ctx.route('**/rest/v1/transactions**', abortT);
await p.locator('select').first().selectOption({ index: 1 }).catch(()=>{});
await p.locator('input[inputmode="decimal"]').first().fill('123');
await p.click('button:has-text("儲存")'); await p.waitForTimeout(1500);
await p.screenshot({ path: '/home/claude/sp/test/o2_offline.png' });
console.log('outbox', await p.evaluate(() => localStorage.getItem('sp:outbox')?.slice(0, 300)));
await ctx.setOffline(false);
await ctx.unroute('**/rest/v1/transactions**', abortT);
console.log('alert', await p.locator('[role=alert]').allTextContents());
await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(2500);
console.log('after', await p.evaluate(() => localStorage.getItem('sp:outbox')), log.filter(l => l.startsWith('POST transactions')).slice(-1));
console.log(errs.slice(0,10));
await b.close();
