import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }); const log = []; await install(ctx, log);
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2500);
await p.screenshot({ path: '/home/claude/sp/test/s_dark.png' });
await p.goto('http://127.0.0.1:8091/#/daily?d=2026-11-22'); await p.waitForTimeout(2200);
await p.screenshot({ path: '/home/claude/sp/test/s_darkdaily.png' });
await b.close();
