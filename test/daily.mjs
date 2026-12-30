import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const log = []; await install(ctx, log);
const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2500);
const d = process.argv[2] || '2026-11-22';
await p.goto('http://127.0.0.1:8091/#/daily?d='+d); await p.waitForTimeout(2500);
await p.screenshot({ path: '/home/claude/sp/test/daily_'+(process.argv[3]||'a')+'.png', fullPage: true });
console.log(errs, log.filter(l=>/POST|PATCH/.test(l)).slice(0,5)); await b.close();
