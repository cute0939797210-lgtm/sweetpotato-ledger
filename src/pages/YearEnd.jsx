import * as React from "react";
import { ColumnChart } from "../components/charts.jsx";
import { Btn, Card, Empty, Page, QueryView, cx, useFeedback } from "../components/ui.jsx";
import { BACKUP_KEY } from "../lib/backup.js";
import { money, num, shortDate, today_, weekday } from "../lib/format.js";
import { isOwe } from "../lib/models.js";
import { daysSince, lastReconciled, reconcileTargets } from "../lib/reconcile.js";
import { eo, Wr } from "../lib/report.js";
import { navigate } from "../lib/router.js";
import { LAST_COUNT_KEY, settingOf } from "../lib/settings.js";
import { useQuery, useStore } from "../lib/store.jsx";
import { db, eq, gte, isNull, lte } from "../lib/supabase.js";
import { download_, writeXlsx } from "../lib/xlsx.js";

const sum = (l, f) => l.reduce((a, x) => a + Number(f(x) ?? 0), 0);
const MONTH = (m) => `${Number(m.slice(5, 7))} 月`;

// 預設：1 月看去年，其他月份看今年
export function defaultYear(today = today_()) {
  let y = Number(today.slice(0, 4));
  return String(today.slice(5, 7) === "01" ? y - 1 : y);
}

export function YearEnd({ route }) {
  let year = route.query.get("y") || defaultYear();
  return (
    <Page title={`跨年檢查：${Number(year) + 1} 開帳前`} backTo="/more">
      <a href={`#/reports/year?y=${year}&v=overview`} className="press mb-4 flex items-center gap-3 rounded-2xl bg-card p-4">
        <span className="text-2xl" aria-hidden>
          📈
        </span>
        <span className="flex-1">
          <span className="block font-bold">看 {year} 年度成績</span>
          <span className="block text-sm text-muted">全年淨利、最賺的市場、每月走勢，在「報表 → 年報」</span>
        </span>
        <span className="text-muted" aria-hidden>
          ›
        </span>
      </a>
      <YearChecklist year={year} bare />
    </Page>
  );
}

// 年報總覽上方：跨年那段時間提醒去做檢查
export function YearCheckBanner({ year }) {
  let t = today_();
  let md = t.slice(5);
  let season = (year === t.slice(0, 4) && md >= "12-20") || (year === String(Number(t.slice(0, 4)) - 1) && md <= "01-31");
  if (!season) return null;
  return (
    <a href={`#/year-end?y=${year}`} className="press mb-4 flex items-center gap-3 rounded-2xl bg-flesh-soft p-4 text-flesh-ink">
      <span className="text-2xl" aria-hidden>
        📋
      </span>
      <span className="flex-1">
        <span className="block font-bold">跨年檢查：{Number(year) + 1} 開帳前</span>
        <span className="block text-sm">盤點、貨款、代墊、對帳、備份，一項一項打勾</span>
      </span>
      <span aria-hidden>›</span>
    </a>
  );
}

export function YearSummary({ year }) {
  let s = useStore();
  let { toast } = useFeedback();
  let from = `${year}-01-01`,
    to = `${year}-12-31`;
  let q = useQuery(async () => {
    let [months, days, cats] = await Promise.all([
      db.select("v_monthly_summary", { where: [gte("month", from), lte("month", to)], order: "month" }),
      db.select("v_daily_summary", { where: [gte("day", from), lte("day", to)], order: "day" }),
      db.select("v_monthly_category", { where: [gte("month", from), lte("month", to)] }),
    ]);
    return { months, days, cats };
  }, [year]);
  async function exportXlsx() {
    try {
      toast("產生 Excel 中…", "info");
      let cats = await db.select("v_monthly_category", { where: [gte("month", from), lte("month", to)] });
      let daily = await Wr(from, to, s.categories, s.items, (c) => s.market(c)?.name ?? "");
      download_(await writeXlsx([eo(year, cats, s.categories), daily]), `地瓜營運_${year}_年度結算.xlsx`);
      toast("已下載 Excel", "ok");
    } catch {
      toast("匯出失敗，請再試一次。", "error");
    }
  }
  return (
    <QueryView
      q={q}
      loadingText="計算全年成績中…"
      empty={(d) => (d.months.length === 0 && d.days.length === 0 ? <Empty text={`${year} 年還沒有資料`} /> : null)}
    >
      {({ months, days, cats }) => {
        let income = sum(months, (m) => m.income);
        let opExp = sum(months, (m) => m.op_expense);
        let op = income - opExp;
        let fixed = sum(months, (m) => m.fixed_expense);
        let other = sum(cats.filter((c) => c.kind === "income" && Number(c.tier) === 0), (c) => c.amount);
        let interest = sum(
          cats.filter((c) => c.kind === "income" && Number(c.tier) === 0 && /利息/.test(c.report_group ?? c.category ?? "")),
          (c) => c.amount
        );
        let open = days.filter((d) => d.status === "open" && d.market_id);
        let rest = sum(months, (m) => m.rest_days);
        let packs = sum(open, (d) => d.cooked_qty);
        let potato = sum(open, (d) => d.sweet_potato_cost);
        let profit = (d) => Number(d.income) - Number(d.op_expense);
        // 市場：平均每天淨利
        let byMkt = new Map();
        open.forEach((d) => byMkt.set(d.market_name ?? "", [...(byMkt.get(d.market_name ?? "") ?? []), d]));
        let mkts = [...byMkt.entries()]
          .map(([name, l]) => ({ name, n: l.length, avg: sum(l, profit) / l.length, total: sum(l, profit) }))
          .filter((m) => m.n >= 3)
          .sort((a, b) => b.avg - a.avg);
        let bestMonth = [...months].sort((a, b) => Number(b.op_profit) - Number(a.op_profit))[0];
        let bestDay = [...open].sort((a, b) => profit(b) - profit(a))[0];
        let topSales = [...open].sort((a, b) => Number(b.income) - Number(a.income))[0];
        let highlights = [
          mkts[0] && { icon: "🏆", label: "最賺的市場", value: mkts[0].name, sub: `平均每天賺 ${money(mkts[0].avg)}（${mkts[0].n} 天）` },
          bestMonth && Number(bestMonth.op_profit) > 0 && { icon: "📅", label: "最好的月份", value: MONTH(bestMonth.month), sub: `營業淨利 ${money(bestMonth.op_profit)}` },
          bestDay && {
            icon: "⭐",
            label: "賺最多的一天",
            value: `${shortDate(bestDay.day)}（${weekday(bestDay.day)}）`,
            sub: `${bestDay.market_name ?? ""}・淨賺 ${money(profit(bestDay))}`,
            href: `#/daily?d=${bestDay.day}`,
          },
          topSales &&
            topSales !== bestDay && {
              icon: "🔥",
              label: "營收最高的一天",
              value: `${shortDate(topSales.day)}（${weekday(topSales.day)}）`,
              sub: `${topSales.market_name ?? ""}・賣了 ${money(topSales.income)}`,
              href: `#/daily?d=${topSales.day}`,
            },
          income > 0 && potato > 0 && { icon: "🍠", label: "地瓜成本率", value: `${((potato / income) * 100).toFixed(1)}%`, sub: `地瓜成本 ${money(potato)} ÷ 營收 ${money(income)}` },
        ].filter(Boolean);
        return (
          <>
            <section className="hero mb-4 rounded-[1.75rem] p-5 shadow-[0_10px_30px_-12px_rgb(74_29_51/0.55)]">
              <div className="text-muted">{year} 年營業淨利</div>
              <div className={cx("figure mt-1 text-[3rem] leading-none", op < 0 ? "text-warn" : "hero-figure")}>{money(op)}</div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <Stat label="營收" value={money(income)} />
                <Stat label="出攤" value={`${open.length} 天`} />
                <Stat label="烤了" value={`${num(packs)} 包`} />
              </div>
              <div className="mt-3 space-y-1 border-t border-white/15 pt-3 text-sm">
                <Line label="營業支出" value={`−${money(opExp)}`} />
                {fixed > 0 && <Line label="生財器具與固定支出" value={`−${money(fixed)}`} />}
                {fixed > 0 && <Line label="扣除後結餘" value={money(op - fixed)} strong />}
                {other > 0 && <Line label={interest > 0 && interest === other ? "利息收入（另計）" : "其他收入（另計）"} value={`+${money(other)}`} />}
                {open.length > 0 && <Line label="平均每天營收" value={money(income / open.length)} />}
                {rest > 0 && <Line label="休息" value={`${rest} 天`} />}
              </div>
            </section>

            {highlights.length > 0 && (
              <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {highlights.map((h) => (
                  <a key={h.label} href={h.href} className={cx("press flex items-center gap-3 rounded-2xl bg-card p-4", !h.href && "pointer-events-none")}>
                    <span className="text-3xl" aria-hidden>
                      {h.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-muted">{h.label}</span>
                      <span className="block truncate text-lg font-bold">{h.value}</span>
                      <span className="block text-sm text-muted">{h.sub}</span>
                    </span>
                  </a>
                ))}
              </div>
            )}

            {months.length > 0 && (
              <Card className="mb-4">
                <div className="mb-2 font-bold">每月營業淨利</div>
                <ColumnChart
                  label={`${year} 每月營業淨利`}
                  data={Array.from({ length: 12 }, (_, i) => {
                    let k = `${year}-${String(i + 1).padStart(2, "0")}-01`;
                    let m = months.find((x) => x.month === k);
                    return { key: k, label: String(i + 1), value: m ? Number(m.op_profit) : 0 };
                  })}
                />
              </Card>
            )}

            {mkts.length > 1 && (
              <Card className="mb-4">
                <div className="mb-2 font-bold">各市場成績（出攤 3 天以上）</div>
                <ul className="divide-y divide-line">
                  {mkts.map((m, i) => (
                    <li key={m.name} className="flex items-center gap-3 py-2">
                      <span className="w-6 text-center font-bold text-muted">{i + 1}</span>
                      <span className="flex-1">
                        <span className="block font-bold">{m.name}</span>
                        <span className="block text-sm text-muted">
                          {m.n} 天・全年 {money(m.total)}
                        </span>
                      </span>
                      <span className={cx("tnum font-bold", m.avg < 0 && "text-warn")}>{money(m.avg)}/天</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <Btn kind="primary" className="mb-6 w-full" onClick={exportXlsx}>
              匯出 {year} 年度 Excel
            </Btn>
          </>
        );
      }}
    </QueryView>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl bg-white/10 px-1 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className="tnum truncate font-bold">{value}</div>
    </div>
  );
}
function Line({ label, value, strong }) {
  return (
    <div className={cx("flex justify-between", strong && "font-bold")}>
      <span className="text-muted">{label}</span>
      <span className="tnum">{value}</span>
    </div>
  );
}

// ---------- 跨年檢查 ----------
export function YearChecklist({ year, bare }) {
  let s = useStore();
  let today = today_();
  let thisYear = today.slice(0, 4);
  // 只有今年（或剛過完的去年 1 月）才顯示
  let show = year === thisYear || (year === String(Number(thisYear) - 1) && today.slice(5, 7) === "01");
  let q = useQuery(async () => {
    if (!show) return null;
    let [orders, adv, rent, bals, counts] = await Promise.all([
      db.select("v_purchase_order_status").catch(() => []),
      db.select("v_advance_balances").catch(() => []),
      db.select("v_rent_prepaid").catch(() => []),
      db.select("v_account_balances").catch(() => []),
      db.select("inventory_adjustments", { where: [isNull("deleted_at"), eq("reason", "count")], order: "adj_date.desc", limit: 1 }).catch(() => []),
    ]);
    let post = s.acctByCode("POST");
    let icat = s.catByCode("INTEREST_INCOME") ?? s.categories.find((c) => c.kind === "income" && c.name === "利息收入");
    let interest =
      post && icat
        ? await db
            .select("transactions", {
              where: [isNull("deleted_at"), eq("account_id", post.id), eq("category_id", icat.id), gte("txn_date", `${year}-12-01`), lte("txn_date", `${year}-12-31`)],
            })
            .catch(() => [])
        : [];
    return { orders, adv, rent, bals, counts, interest };
  }, [year, show]);
  if (!show) return null;
  return (
    <section className="mb-6">
      {!bare && <h2 className="mb-1 text-xl font-bold">跨年檢查：{Number(year) + 1} 開帳前</h2>}
      <p className="mb-3 text-sm text-muted">都打勾，新的一年就從乾淨的帳開始。點任何一項可以直接去處理。</p>
      <QueryView q={q} loadingText="檢查中…">
        {(d) => {
          let items = [];
          // 1. 盤點
          let lastCount = [d.counts[0]?.adj_date, settingOf(s, LAST_COUNT_KEY, null)].filter(Boolean).sort().at(-1);
          let cGap = daysSince(lastCount, today);
          items.push({
            ok: cGap !== null && cGap <= 7,
            title: "年底盤點倉庫",
            detail: lastCount ? `上次盤點 ${shortDate(lastCount)}（${cGap} 天前）` : "還沒盤點過",
            todo: "數一下倉庫各剩幾包，年底庫存才準",
            href: "#/purchases/stock?count=1",
          });
          // 2. 供應商
          let open = d.orders.filter((o) => o.status !== "paid" && Math.abs(Number(o.remaining)) >= 0.5);
          let bySup = new Map();
          open.forEach((o) => bySup.set(o.supplier_id, (bySup.get(o.supplier_id) ?? 0) + Number(o.remaining)));
          let supText = [...bySup.entries()]
            .map(([id, v]) => `${s.supplier(id)?.name ?? "供應商"}${v >= 0 ? `：我們欠 ${money(v)}` : `：對方欠 ${money(-v)}`}`)
            .join("、");
          items.push({
            ok: open.length === 0,
            title: "供應商帳款結清",
            detail: open.length ? `${open.length} 張單還沒結清（${supText}）` : "全部結清 ✓",
            todo: "跨年也可以先不結，但建議對一下帳",
            href: "#/purchases/suppliers",
          });
          // 3. 代墊
          let advOpen = d.adv.filter((a) => Number(a.advanced) - Number(a.repaid) > 0.5);
          items.push({
            ok: advOpen.length === 0,
            title: "代墊款還清",
            detail: advOpen.length ? advOpen.map((a) => `${a.name} ${money(Number(a.advanced) - Number(a.repaid))}`).join("、") : "沒有沒還的代墊 ✓",
            href: "#/accounts/advances",
          });
          // 4. 別人欠我
          let owe = d.bals.filter((b) => isOwe(s.acct(b.account_id)?.code) && Math.abs(Number(b.balance)) >= 0.5);
          if (owe.length) {
            items.push({
              ok: false,
              soft: true,
              title: "別人欠我的錢",
              detail: owe.map((b) => `${b.name} ${money(b.balance)}`).join("、"),
              todo: "會帶到明年，確認金額對就好",
              href: "#/accounts",
            });
          }
          // 5. 預付租金（跨年延用是正常的）
          let pre = d.rent.filter((r) => r.payment_method === "transfer" && Number(r.prepaid) - Number(r.used) > 0.5);
          if (pre.length) {
            items.push({
              ok: true,
              info: true,
              title: "預付租金會帶到明年",
              detail: pre.map((r) => `${r.name} 還剩 ${money(Number(r.prepaid) - Number(r.used))}`).join("、"),
              href: "#/accounts",
            });
          }
          // 6. 對帳
          for (let a of reconcileTargets(s)) {
            let last = lastReconciled(a);
            let isCash = a.kind === "cash";
            items.push({
              ok: !!last && last >= `${year}-12-01`,
              title: isCash ? `${a.name}點現金` : `${a.name}對存摺`,
              detail: last ? `上次 ${shortDate(last)}（${daysSince(last, today)} 天前）` : "還沒對過",
              todo: isCash ? "實際點一次現金，跟系統對一下" : "刷存摺，把餘額輸入「對存摺」",
              href: `#/accounts/${a.id}`,
            });
          }
          // 7. 郵局利息
          let post = s.acctByCode("POST");
          if (post) {
            let got = sum(d.interest, (t) => t.amount);
            items.push({
              ok: d.interest.length > 0,
              title: "12 月郵局利息",
              detail: d.interest.length ? `已記 ${money(got)} ✓` : "還沒記（大約 12/21 入帳）",
              href: `#/accounts/${post.id}`,
            });
          }
          // 8. 備份
          let bk = settingOf(s, BACKUP_KEY, null);
          let bkDay = typeof bk === "string" ? new Date(bk).toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" }) : null;
          let bGap = daysSince(bkDay, today);
          items.push({
            ok: bGap !== null && bGap <= 3,
            title: "年底完整備份",
            detail: bkDay ? `上次備份 ${shortDate(bkDay)}（${bGap} 天前）` : "還沒備份過",
            todo: "全部對好後下載一份，留著當年度存檔",
            href: "#/settings/backup",
          });
          let done = items.filter((x) => x.ok).length;
          return (
            <>
              <div className="mb-3 flex items-center gap-3">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-sunk">
                  <div className="h-full rounded-full bg-leaf" style={{ width: `${(done / items.length) * 100}%` }} />
                </div>
                <span className="tnum text-sm font-bold">
                  {done}/{items.length}
                </span>
              </div>
              <ul className="overflow-hidden rounded-2xl bg-card">
                {items.map((x) => (
                  <li key={x.title} className="border-b border-line last:border-b-0">
                    <a href={x.href} className="flex items-start gap-3 px-4 py-3 active:bg-sunk">
                      <span
                        aria-hidden
                        className={cx(
                          "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold",
                          x.ok ? "bg-leaf text-white" : x.soft ? "bg-sunk text-muted" : "border-2 border-flesh text-flesh-ink"
                        )}
                      >
                        {x.ok ? (x.info ? "i" : "✓") : x.soft ? "•" : ""}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold">{x.title}</span>
                        <span className="block text-sm text-muted">{x.detail}</span>
                        {!x.ok && x.todo && <span className="block text-sm">{x.todo}</span>}
                      </span>
                      <span className="mt-1 text-muted" aria-hidden>
                        ›
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </QueryView>
    </section>
  );
}
