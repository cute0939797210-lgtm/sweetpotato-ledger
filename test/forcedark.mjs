import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { install } from './mock.mjs';
const b = await chromium.launch({ args: ['--enable-features=WebContentsForceDark'] }); const ctx = await b.newContext({ viewport: { width: 390, height: 760 }, colorScheme: 'dark' }); const log = []; await install(ctx, log);
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:8091/'); await p.fill('input[type=email]', 'a@b.c'); await p.fill('input[type=password]', 'pw'); await p.click('button[type=submit]'); await p.waitForTimeout(2500);
for (const t of ['potato','fresh','milk','night']) {
  await p.evaluate((t)=>localStorage.setItem('app_theme',t), t);
  await p.goto('http://127.0.0.1:8091/?'+t+'#/'); await p.waitForTimeout(2000);
  await p.screenshot({ path: `/home/claude/sp/test/fd_${t}.png` });
}
await b.close();
