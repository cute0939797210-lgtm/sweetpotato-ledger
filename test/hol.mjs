import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); await install(ctx, []);
const p = await ctx.newPage(); await p.clock.install({ time: new Date('2026-12-02T15:00:00+08:00') }); const errs=[]; p.on('pageerror', e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2000);
await p.goto('http://127.0.0.1:8091/#/settings/markets'); await p.waitForTimeout(1500);
for (let k=0;k<2;k++){ await p.click('[aria-label="下個月"]'); await p.waitForTimeout(400);} 
await p.screenshot({ path: '/home/claude/sp/test/hol.png', clip: {x:0,y:0,width:390,height:700} });
console.log(errs);
await b.close();
