import { birthdaysOf, birthdaysOn } from "./birthdays.js";
import { addDays, money, num, shortDate, today_, weekday } from "./format.js";
import { TW_HOLIDAYS } from "./holidays.js";
import { isWagePayer } from "./models.js";
import { RECONCILE_EVERY, daysSince, lastReconciled, reconcileTargets } from "./reconcile.js";
import { COUNT_DAYS_KEY, LAST_COUNT_KEY, settingOf } from "./settings.js";
import { db, eq, gte, inList, isNull } from "./supabase.js";

// 帳務自動檢查：回傳 [{ key, text, href, tone: "warn" | "flesh" | "info" }]
// key 用來「這個不用提醒了」（存在這支手機）
const DISMISS_KEY = "dismissed_checks";
export const dismissedChecks = () => {
  try {
    return JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]");
  } catch {
    return [];
  }
};
export const dismissCheck = (key) => {
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify([...dismissedChecks(), key].slice(-200)));
  } catch {}
};

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const wd = (d) => `${shortDate(d)}（${weekday(d)}）`;

export async function runChecks(store) {
  const today = today_();
  const out = [];
  const since14 = addDays(today, -14);
  const since120 = addDays(today, -120);
  const [inv, status, lastCount, txns, orders, advTx, advBal] = await Promise.all([
    db.select("v_inventory").catch(() => []),
    db.select("v_purchase_order_status").catch(() => []),
    db.select("inventory_adjustments", { where: [isNull("deleted_at"), eq("reason", "count")], order: "adj_date.desc", limit: 1 }).catch(() => []),
    db.select("transactions", { where: [isNull("deleted_at"), gte("txn_date", since14)], order: "txn_date" }).catch(() => []),
    db.select("purchase_orders", { where: [isNull("deleted_at"), gte("order_date", addDays(today, -60))], order: "order_date,created_at" }).catch(() => []),
    db.select("transactions", { where: [isNull("deleted_at"), eq("is_advance", true), gte("txn_date", since120)], order: "txn_date.desc,created_at.desc" }).catch(() => []),
    db.select("v_advance_balances").catch(() => []),
  ]);

  // 1. 庫存變負數
  for (const r of inv) {
    if (Number(r.on_hand) < -0.01) {
      out.push({ key: `neg:${r.item_id}:${r.on_hand}`, text: `${r.name}庫存變成 ${num(r.on_hand)} 包，可能少記了進貨或盤點`, href: "#/purchases/stock", tone: "warn" });
    }
  }

  // 2. 盤點提醒
  const every = Number(settingOf(store, COUNT_DAYS_KEY, 7)) || 7;
  const a1 = lastCount[0]?.adj_date ?? null;
  const a2 = settingOf(store, LAST_COUNT_KEY, null);
  const last = [a1, a2].filter(Boolean).sort().at(-1) ?? null;
  const gap = last ? daysBetween(last, today) : null;
  if (gap === null || gap >= every) {
    out.push({
      key: `count:${today}`,
      text: gap === null ? "還沒盤點過，建議數一次倉庫各剩幾包" : `已經 ${gap} 天沒盤點（上次 ${shortDate(last)}），數一下倉庫各剩幾包`,
      href: "#/purchases/stock?count=1",
      tone: "flesh",
    });
  }

  // 3. 超過 30 天還沒結清的進貨單
  const old = {};
  for (const s of status) {
    if (s.status !== "paid" && daysBetween(s.order_date, today) > 30) {
      (old[s.supplier_id] ??= []).push(s);
    }
  }
  for (const [sid, list] of Object.entries(old)) {
    const name = store.supplier(sid)?.name ?? "";
    out.push({
      key: `old:${sid}:${list.length}`,
      text: `${name}有 ${list.length} 張單超過 30 天沒結清（最早 ${shortDate(list[0].order_date)}）`,
      href: `#/purchases/supplier/${sid}`,
      tone: "flesh",
    });
  }

  // 4. 代墊超過 30 天沒還
  for (const b of advBal) {
    const bal = Number(b.advanced) - Number(b.repaid);
    if (bal < 0.5 || isWagePayer(store.payer(b.payer_id))) continue;
    let left = bal;
    let oldest = null;
    for (const x of advTx.filter((x) => x.payer_id === b.payer_id)) {
      if (left < 0.5) break;
      left -= Number(x.amount);
      oldest = x.txn_date;
    }
    if (oldest && daysBetween(oldest, today) > 30) {
      out.push({ key: `adv:${b.payer_id}:${bal}`, text: `${b.name}的代墊 ${money(bal)} 有的已經超過 30 天沒還（${shortDate(oldest)}）`, href: "#/accounts/advances", tone: "flesh" });
    }
  }

  // 5. 可能重複記帳（14 天內，同一天、同類型、同金額、同分類、同說明）
  const seen = new Map();
  for (const x of txns) {
    if (x.source === "daily" || x.fee_parent_id || x.type === "payment") continue;
    const k = [x.txn_date, x.type, Number(x.amount), x.category_id, x.account_id, x.payer_id, x.description ?? ""].join("|");
    if (seen.has(k)) {
      const cat = store.cat(x.category_id)?.name ?? (x.type === "transfer" ? "轉帳" : "");
      out.push({ key: `dup:${x.id}`, text: `${shortDate(x.txn_date)} ${cat} ${money(x.amount)} 記了兩次？`, href: `#/entry/${x.id}`, tone: "warn" });
    } else seen.set(k, x);
  }
  const seenPo = new Map();
  const totals = Object.fromEntries(status.map((s) => [s.purchase_order_id, Number(s.total)]));
  for (const o of orders) {
    const k = [o.order_date, o.supplier_id, totals[o.id]].join("|");
    if (totals[o.id] && seenPo.has(k) && daysBetween(o.order_date, today) <= 14) {
      out.push({ key: `duppo:${o.id}`, text: `${shortDate(o.order_date)} ${store.supplier(o.supplier_id)?.name ?? ""}進貨 ${money(totals[o.id])} 記了兩張？`, href: `#/purchases/order/${o.id}`, tone: "warn" });
    } else seenPo.set(k, o);
  }

  // 6. 單價跟上一次差很多（14 天內的進貨）
  const recent = orders.filter((o) => o.order_date >= since14);
  if (recent.length) {
    const ids = orders.map((o) => o.id);
    const lines = await db.select("purchase_lines", { where: [isNull("deleted_at"), inList("purchase_order_id", ids)] }).catch(() => null);
    if (lines) {
      const byOrder = Object.fromEntries(orders.map((o, i) => [o.id, { ...o, i }]));
      const prev = {};
      const sorted = lines
        .filter((l) => Number(l.quantity) > 0 && byOrder[l.purchase_order_id] && store.item(l.item_id)?.track_inventory)
        .sort((a, b) => byOrder[a.purchase_order_id].i - byOrder[b.purchase_order_id].i);
      for (const l of sorted) {
        const o = byOrder[l.purchase_order_id];
        const k = `${o.supplier_id}|${l.item_id}`;
        const p = prev[k];
        const cur = Number(l.unit_price);
        if (p && o.order_date >= since14 && p.price > 0 && Math.abs(cur - p.price) / p.price >= 0.1) {
          const it = store.item(l.item_id);
          out.push({
            key: `price:${l.id}:${cur}`,
            text: `${shortDate(o.order_date)} ${store.supplier(o.supplier_id)?.name ?? ""} ${it?.short_name ?? it?.name ?? ""}單價 ${money(cur)}，上次（${shortDate(p.date)}）是 ${money(p.price)}，確認一下`,
            href: `#/purchases/order/${o.id}`,
            tone: "warn",
          });
        }
        prev[k] = { price: cur, date: o.order_date };
      }
    }
  }

  // 7. 生日（7 天內）、國定假日（10 天內）
  const bdays = birthdaysOf(store);
  for (let i = 0; i <= 7 && bdays.length; i++) {
    const d = addDays(today, i);
    for (const b of birthdaysOn(bdays, d)) {
      out.push({ key: `bd:${b.id}:${d}`, text: i === 0 ? `🎂 今天是${b.name}生日` : `🎂 ${wd(d)}是${b.name}生日（${i} 天後）`, href: "#/settings/markets", tone: "info" });
    }
  }
  for (let i = 0; i <= 10; i++) {
    const d = addDays(today, i);
    if (TW_HOLIDAYS[d]) {
      out.push({ key: `hol:${d}`, text: `🎌 ${wd(d)} ${TW_HOLIDAYS[d]}${i === 0 ? "（今天）" : `（${i} 天後）`}，記得排攤位`, href: "#/settings/markets", tone: "info" });
      break;
    }
  }

  // 年底結算：12/20 ～ 1/15
  const md = today.slice(5);
  if (md >= "12-20" || md <= "01-15") {
    const y = md >= "12-20" ? today.slice(0, 4) : String(Number(today.slice(0, 4)) - 1);
    out.unshift({ key: `yearend:${y}`, text: `📋 ${y} 跨年檢查：開帳前對一下帳，順便看全年成績`, href: `#/year-end?y=${y}`, tone: "info" });
  }

  // 帳戶對帳：郵局 30 天、金庫現金 14 天
  // 月底（25 號後）首頁已經有「月底對帳」清單，不重複提醒
  for (const a of Number(today.slice(8, 10)) >= 25 ? [] : reconcileTargets(store)) {
    const last = lastReconciled(a);
    const every = RECONCILE_EVERY[a.kind] ?? 30;
    const gap = daysSince(last, today);
    if (gap === null || gap >= every) {
      const what = a.kind === "cash" ? "點現金" : "對存摺";
      out.push({
        key: `recon:${a.id}:${today.slice(0, 7)}`,
        text: gap === null ? `${a.name}還沒${what}過，對一次確認帳沒漏` : `${a.name}已經 ${gap} 天沒${what}（上次 ${shortDate(last)}）`,
        href: `#/accounts/${a.id}`,
        tone: "flesh",
      });
    }
  }

  // 郵局利息：6 月、12 月 21 號以後還沒記，提醒一下
  const mm = today.slice(5, 7);
  const post = store.acctByCode?.("POST");
  if (post && (mm === "06" || mm === "12") && Number(today.slice(8, 10)) >= 21) {
    const icat = store.catByCode?.("INTEREST_INCOME") ?? store.categories?.find((c) => c.kind === "income" && c.name === "利息收入");
    const got = icat && txns.some((t) => t.category_id === icat.id && t.account_id === post.id && t.txn_date >= `${today.slice(0, 8)}01`);
    if (!got) {
      out.push({ key: `int:${today.slice(0, 7)}`, text: `💰 ${post.name}${mm === "06" ? "上半年" : "下半年"}的利息入帳了嗎？刷一下存摺記起來`, href: `#/accounts/${post.id}`, tone: "info" });
    }
  }

  const dismissed = new Set(dismissedChecks());
  return out.filter((x) => !dismissed.has(x.key));
}
