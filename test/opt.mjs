import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
import * as F from './fixtures.mjs';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const log=[]; await install(ctx, log);
const p = await ctx.newPage(); await p.clock.install({ time: new Date('2026-12-14T15:00:00+08:00') }); const errs=[]; p.on('pageerror', e=>errs.push(e.message)); p.on('console', m=>{ if(m.type()==='error') errs.push('console: '+m.text().slice(0,200)); });
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2500);
const shots = [['home','#/'],['stock','#/purchases/stock?count=1'],['sup','#/purchases/supplier/'+F.suppliers[2].id],['year','#/reports/year?y=2026'],['new','#/purchases/new']];
for (const [n,u] of shots){ await p.goto('http://127.0.0.1:8091/'+u); await p.waitForTimeout(2000); await p.screenshot({ path: `/home/claude/sp/test/opt_${n}.png`, fullPage: true }); }
console.log(errs.slice(0,10));
await b.close();
