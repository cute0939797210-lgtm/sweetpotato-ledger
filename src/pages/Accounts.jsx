import * as React from "react";
import {
  Badge,
  Btn,
  Card,
  Empty,
  Field,
  List,
  Money,
  MoneyInput,
  Page,
  QueryView,
  Row,
  Section,
  Sheet,
  SubTabs,
  cx,
  parseMoney,
  useFeedback,
  useSaver,
} from "../components/ui.jsx";
import { addDays, addMonths, money, monthEnd, monthLabel, monthStart, shortDate, today_ } from "../lib/format.js";
import { ACCOUNT_KIND_LABELS, isOwe, isWagePayer } from "../lib/models.js";
import { navigate } from "../lib/router.js";
import { useQuery, useStore } from "../lib/store.jsx";
import { db, eq, gte, isNull, lte } from "../lib/supabase.js";
import { Rh1Component } from "./Reports.jsx";
import { RECONCILE_EVERY, daysSince, lastReconciled, reconcileTargets } from "../lib/reconcile.js";

export function Accounts({ route }) {
  let t = route.parts[1];
  if (t === "advances") {
    return (
      <Page title="代墊・預付租金" backTo="/accounts/owed" wide>
        <Rh1Component />
      </Page>
    );
  }
  if (t && t !== "owed" && t !== "check") {
    return <AccountLedger id={t} month={route.query.get("m") || monthStart(today_())} />;
  }
  return <AccountsHome view={t ?? ""} />;
}

// 對帳：每個帳戶上次對帳是哪天，加上停車加油逐筆對帳
function ReconcileHub() {
  let s = useStore();
  let today = today_();
  let items = reconcileTargets(s).map((a) => {
    let last = lastReconciled(a);
    let g = daysSince(last, today);
    let every = RECONCILE_EVERY[a.kind] ?? 30;
    return { a, last, g, late: g === null || g >= every, every };
  });
  return (
    <>
      <Section title="帳戶對帳">
        <List>
          {items.map(({ a, last, g, late, every }) => (
            <Row
              key={a.id}
              onClick={() => navigate(`/accounts/${a.id}`)}
              label=<span className="text-[1.05rem] font-bold">{a.kind === "cash" ? `${a.name}點現金` : `${a.name}對存摺`}</span>
              sub={
                <span className={cx(late && "font-bold text-caution")}>
                  {last ? `上次 ${shortDate(last)}（${g} 天前）` : "還沒對過"}・每 {every} 天對一次
                </span>
              }
              value={late ? <span className="rounded-full bg-caution-soft px-2.5 py-1 text-sm font-bold text-caution">該對了</span> : <span className="font-bold text-leaf">✓</span>}
            />
          ))}
        </List>
      </Section>
      <Section title="逐筆對帳">
        <List>
          <Row
            onClick={() => navigate("/reconcile?cat=PARKING")}
            label=<span className="text-[1.05rem] font-bold">停車費</span>
            sub="跟悠遊卡、信用卡帳單一筆一筆打勾"
          />
          <Row
            onClick={() => navigate("/reconcile?cat=FUEL")}
            label=<span className="text-[1.05rem] font-bold">加油費</span>
            sub="跟加油卡、信用卡帳單核對"
          />
        </List>
      </Section>
      <p className="px-1 text-sm text-muted">對帳時輸入存摺或點出來的實際金額，對不上會自動列出可能漏記的地方。</p>
    </>
  );
}

export const ACCOUNT_TABS = (view) => [
  { href: "#/accounts", label: "帳戶", active: view === "" },
  { href: "#/accounts/owed", label: "代墊・欠款", active: view === "owed" },
  { href: "#/accounts/check", label: "對帳", active: view === "check" },
];

function AccountsHome({ view }) {
  let e = useStore();
  let t = useQuery(async () => {
    let [o, ...c] = await Promise.all([
      db.select("v_account_balances", {
        order: "sort_order",
      }),
      db.select("v_advance_balances"),
      db.select("v_rent_prepaid"),
    ]);
    return Object.assign(o, {
      adv: c[0],
      rent: c[1],
    });
  }, []);
  let [a, setA] = React.useState(null);
  let [__h, __sh] = React.useState(true);
  let { run, saving } = useSaver();
  async function i() {
    let opening_balance = parseMoney(a?.amt ?? "")?.amount ?? 0;
    if (!a || !a.name.trim() || opening_balance <= 0) {
      return;
    }
    if (
      await run(async () => {
        await db.insert("accounts", {
          code: `OWE_${Date.now().toString(36).toUpperCase()}`,
          name: a.name.trim(),
          kind: "other",
          is_business: false,
          opening_balance,
          opening_date: today_(),
          sort_order: 80,
          notes: `${today_()} \u6B20 ${money(opening_balance)}${
            a.note.trim() ? `\uFF1A${a.note.trim()}` : ""
          }\u3002\u9084\u9322\u6642\u8A18\u300C\u8F49\u5E33\uFF1A${a.name.trim()} \u2192 \u91D1\u5EAB\u300D`,
        });
        await e.reload();
      }, "已記下")
    ) {
      setA(null);
      t.reload();
    }
  }
  return (
    <Page
      title="帳戶"
      actions=<Btn kind="primary" href="#/entry?type=transfer">
        轉帳
      </Btn>
    >
      <SubTabs tabs={ACCOUNT_TABS(view)} />
      {view === "check" ? (
        <ReconcileHub />
      ) : (
      <QueryView
        q={t}
        loadingText="載入帳戶中…"
        empty={(o) => {
          if (o.length === 0) {
            return <Empty text="還沒有帳戶" />;
          }
          return null;
        }}
      >
        {(o) => {
          let c = o.filter((d) => d.is_business && d.is_active && !isOwe(e.acct(d.account_id)?.code));
          let b = o.filter(
            (d) => d.is_active && isOwe(e.acct(d.account_id)?.code) && Math.abs(Number(d.balance)) > 0.5
          );
          let m = c.reduce((acc, item) => acc + Number(item.balance), 0);
          return (
            <>
              {view === "" && (
              <>
              <Card className="mb-4">
                <div className="flex items-center justify-between">
                  <div className="text-muted">生意帳戶合計</div>
                  <button
                    type="button"
                    aria-label={__h ? "顯示金額" : "隱藏金額"}
                    aria-pressed={!__h}
                    className="-my-2 -mr-2 flex h-11 w-11 items-center justify-center rounded-full text-muted active:bg-sunk"
                    onClick={() => __sh(!__h)}
                  >
                    <svg
                      width={24}
                      height={24}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden
                    >
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                      <circle cx={12} cy={12} r={3} />
                      {__h ? <line x1={3} y1={3} x2={21} y2={21} /> : null}
                    </svg>
                  </button>
                </div>
                <div className={cx("tnum text-4xl font-bold", !__h && m < 0 && "text-warn")}>
                  {__h ? "$ ******" : money(m)}
                </div>
              </Card>
              <Section title="生意帳戶（點進去看明細）">
                <List>
                  {c.map((d) => (
                    <Row
                      key={d.account_id}
                      onClick={() => navigate(`/accounts/${d.account_id}`)}
                      label=<span className="text-[1.05rem] font-bold">{d.name}</span>
                      sub={(() => {
                        let a = e.acct(d.account_id);
                        let last = lastReconciled(a);
                        let g = daysSince(last, today_());
                        let late = g === null || g >= (RECONCILE_EVERY[a?.kind] ?? 30);
                        let what = a?.kind === "cash" ? "點現金" : "對帳";
                        return (
                          <span className={cx(late && "font-bold text-caution")}>
                            {last ? `上次${what} ${shortDate(last)}${late ? "・該對了" : " ✓"}` : `${ACCOUNT_KIND_LABELS[d.kind]}・還沒${what}過`}
                          </span>
                        );
                      })()}
                      value={
                        __h ? (
                          <span className="tnum text-lg font-bold text-muted">******</span>
                        ) : (
                          <Money
                            value={Number(d.balance)}
                            tone={d.balance < 0 ? "auto" : "plain"}
                            className="text-lg font-bold"
                          />
                        )
                      }
                    />
                  ))}
                </List>
              </Section>
              <a href="#/personal" className="press mb-4 flex min-h-14 items-center gap-3 rounded-2xl bg-card px-4">
                <span className="flex-1">
                  <span className="block font-bold">個人帳</span>
                  <span className="block text-sm text-muted">Minnie、偉龍的家庭收入、生活開銷</span>
                </span>
                <span className="text-muted" aria-hidden>
                  ›
                </span>
              </a>
              <p className="px-1 text-sm text-muted">
                餘額 = 期初 ＋ 收入 ＋ 轉入 − 支出 − 轉出 − 付款。期初餘額在「設定 → 帳戶」修改。
              </p>
              </>
              )}
              {view === "owed" && (
              <>
              <Section
                title="代墊（生意欠誰）"
                aside=<a className="text-sm font-bold text-flesh-ink" href="#/entry?type=payment&kind=advance_repay">
                  還代墊
                </a>
              >
                {o.adv.filter((d) => Number(d.advanced) - Number(d.repaid) > 0 && !isWagePayer(e.payer(d.payer_id)))
                  .length === 0 ? (
                  <Empty text="目前沒有代墊" />
                ) : (
                  <List>
                    {o.adv
                      .filter((d) => Number(d.advanced) - Number(d.repaid) > 0 && !isWagePayer(e.payer(d.payer_id)))
                      .map((d) => (
                        <Row
                          key={d.payer_id}
                          onClick={() => navigate("/accounts/advances")}
                          label=<span className="text-[1.05rem] font-bold">{d.name}</span>
                          sub={`\u4EE3\u588A ${money(d.advanced)}\u30FB\u5DF2\u9084 ${money(d.repaid)}`}
                          value=<Money value={Number(d.advanced) - Number(d.repaid)} className="text-lg font-bold" />
                        />
                      ))}
                  </List>
                )}
              </Section>
              <Section
                title="別人欠我"
                aside=<button
                  type="button"
                  className="min-h-10 text-sm font-bold text-flesh-ink"
                  onClick={() =>
                    setA({
                      name: "",
                      amt: "",
                      note: "",
                    })
                  }
                >
                  ＋新增
                </button>
              >
                {b.length === 0 ? (
                  <Empty text="目前沒有人欠錢" />
                ) : (
                  <List>
                    {b.map((d) => (
                      <div
                        key={d.account_id}
                        className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0"
                      >
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          onClick={() => navigate(`/accounts/${d.account_id}`)}
                        >
                          <span className="block text-[1.05rem] font-bold">{d.name}</span>
                          <span className="block text-sm text-muted line-clamp-2">
                            {
                              e.acct(d.account_id)?.notes?.split(`
`)[0]
                            }
                          </span>
                        </button>
                        <Money value={Number(d.balance)} className="text-lg font-bold" />
                        <Btn
                          href={`#/entry?type=transfer&from=${d.account_id}&to=${e.cashAccountId ?? ""}&amt=${Number(
                            d.balance
                          )}&desc=${encodeURIComponent(`${d.name} \u9084\u9322`)}`}
                        >
                          還錢了
                        </Btn>
                      </div>
                    ))}
                  </List>
                )}
              </Section>
              <Section
                title="預付租金（還剩）"
                aside=<a className="text-sm font-bold text-flesh-ink" href="#/entry?type=payment&kind=rent_prepay">
                  記預付租金
                </a>
              >
                {o.rent.filter(
                  (d) => d.payment_method === "transfer" && Math.abs(Number(d.prepaid) - Number(d.used)) > 0.5
                ).length === 0 ? (
                  <Empty text="目前沒有預付租金" />
                ) : (
                  <List>
                    {o.rent
                      .filter(
                        (d) => d.payment_method === "transfer" && Math.abs(Number(d.prepaid) - Number(d.used)) > 0.5
                      )
                      .map((d) => (
                        <Row
                          key={d.market_id}
                          onClick={() => navigate("/accounts/advances")}
                          label=<span className="text-[1.05rem] font-bold">{d.name}</span>
                          sub={d.paid_until ? `\u4ED8\u5230 ${shortDate(d.paid_until)}` : undefined}
                          value=<Money
                            value={Number(d.prepaid) - Number(d.used)}
                            tone="auto"
                            className="text-lg font-bold"
                          />
                        />
                      ))}
                  </List>
                )}
              </Section>
              </>
              )}
            </>
          );
        }}
      </QueryView>
      )}
      <Sheet open={a !== null} onClose={() => setA(null)} title="新增：別人欠我">
        {a && (
          <>
            <Field label="誰欠的">
              <input
                className="field"
                value={a.name}
                placeholder="例如：爸爸（代收轉租費）"
                onChange={(o) =>
                  setA({
                    ...a,
                    name: o.target.value,
                  })
                }
              />
            </Field>
            <Field label="欠多少">
              <MoneyInput
                value={a.amt}
                onChange={(amt) =>
                  setA({
                    ...a,
                    amt,
                  })
                }
              />
            </Field>
            <Field label="原因（選填）">
              <input
                className="field"
                value={a.note}
                placeholder="例如：10/7 濱江轉租費爸爸先收"
                onChange={(o) =>
                  setA({
                    ...a,
                    note: o.target.value,
                  })
                }
              />
            </Field>
            <p className="mb-3 text-sm text-muted">
              還錢時按「還錢了」，會記成「轉帳：{a.name || "○○"} → 金庫」，欠的金額就會歸零。
            </p>
            <Btn
              kind="primary"
              big
              className="w-full"
              disabled={saving || !a.name.trim() || !parseMoney(a.amt)?.amount}
              onClick={i}
            >
              {saving ? "儲存中…" : "記下"}
            </Btn>
          </>
        )}
      </Sheet>
    </Page>
  );
}

// 郵局／銀行利息：記成「利息收入」（非營業收入，不混進擺攤淨利）
export const INTEREST_CODE = "INTEREST_INCOME";
async function ensureInterestCategory(s) {
  let c = s.catByCode(INTEREST_CODE) ?? s.categories.find((x) => x.kind === "income" && x.name === "利息收入");
  if (c) {
    if (!c.is_active) await db.update("categories", { is_active: true }, [eq("id", c.id)]);
    return c.id;
  }
  let base = { name: "利息收入", kind: "income", tier: 0, report_group: "利息收入", sort_order: 20 };
  let rows;
  try {
    rows = await db.insert("categories", { ...base, code: INTEREST_CODE });
  } catch (e) {
    rows = await db.insert("categories", base); // 有些資料庫不讓一般分類設代碼
  }
  let id = (Array.isArray(rows) ? rows[0] : rows)?.id;
  if (!id) {
    let [r] = await db.select("categories", { where: [eq("name", "利息收入"), eq("kind", "income")], limit: 1 });
    id = r?.id;
  }
  if (!id) throw new Error("建立「利息收入」分類失敗");
  return id;
}

function InterestSheet({ open, onClose, account, presetAmount, onSaved }) {
  let s = useStore();
  let { saving, run } = useSaver();
  let year = today_().slice(0, 4);
  let [date, setDate] = React.useState(today_());
  let [amt, setAmt] = React.useState("");
  let [note, setNote] = React.useState("");
  let [err, setErr] = React.useState("");
  React.useEffect(() => {
    if (open) {
      setDate(today_());
      setAmt(presetAmount ? String(presetAmount) : "");
      setNote("");
      setErr("");
    }
  }, [open, presetAmount]);
  let cat = s.catByCode(INTEREST_CODE) ?? s.categories.find((x) => x.kind === "income" && x.name === "利息收入");
  let hist = useQuery(async () => {
    if (!open || !cat || !account) return [];
    return db.select("transactions", {
      where: [isNull("deleted_at"), eq("account_id", account.id), eq("category_id", cat.id), gte("txn_date", `${Number(year) - 1}-01-01`)],
      order: "txn_date.desc",
    });
  }, [open, cat?.id, account?.id]);
  let rows = hist.data ?? [];
  let thisYear = rows.filter((r) => r.txn_date.startsWith(year));
  let lastYear = rows.filter((r) => r.txn_date.startsWith(String(Number(year) - 1)));
  let sum = (l) => l.reduce((a, r) => a + Number(r.amount), 0);
  async function save() {
    let m = parseMoney(amt);
    if (!m || !(m.amount > 0)) {
      setErr("請輸入利息金額");
      return;
    }
    if (
      await run(async () => {
        let catId = await ensureInterestCategory(s);
        await db.insert("transactions", {
          txn_date: date,
          type: "income",
          amount: m.amount,
          formula: m.formula,
          category_id: catId,
          account_id: account.id,
          description: `${account.name}利息`,
          note: note || null,
        });
        await s.reload();
      }, `已記下利息 ${money(m.amount)}`)
    ) {
      onClose();
      onSaved?.();
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={`💰 記${account?.name ?? ""}利息`}>
      <p className="mb-4 rounded-xl bg-sunk p-3 text-sm">
        看存摺上「利息」那一行的金額填進來。郵局活儲一年配息兩次（大約 6 月、12 月的 20 號左右）。
        利息會加進{account?.name}餘額，報表列在「其他收入」，不會混進擺攤的營業淨利。
      </p>
      <Field label="入帳日期">
        <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="利息金額" error={err}>
        <MoneyInput value={amt} onChange={(v) => { setAmt(v); setErr(""); }} autoFocus />
      </Field>
      <Field label="備註（可以空白）">
        <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：上半年利息" />
      </Field>
      <Btn kind="primary" big className="w-full" onClick={save} disabled={saving}>
        記下利息
      </Btn>
      {rows.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="font-bold">{year} 年已記利息</span>
            <span className="tnum font-bold text-leaf">{money(sum(thisYear))}</span>
          </div>
          {lastYear.length > 0 && (
            <div className="mb-2 flex items-baseline justify-between text-sm text-muted">
              <span>{Number(year) - 1} 年合計</span>
              <span className="tnum">{money(sum(lastYear))}</span>
            </div>
          )}
          <ul className="divide-y divide-line rounded-xl bg-sunk px-3 text-sm">
            {rows.slice(0, 6).map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <a className="flex-1" href={`#/entry/${r.id}`}>
                  {r.txn_date.replaceAll("-", "/")}
                  {r.note ? `・${r.note}` : ""}
                </a>
                <span className="tnum">{money(Number(r.amount))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}

// 對帳對不上：從上次對帳到現在的明細裡，找可能的原因
function DiffHints({ account, diff }) {
  let s = useStore();
  let lastR = lastReconciled(account);
  let since = lastR ?? addDays(today_(), -60);
  let q = useQuery(
    () =>
      db.select("v_account_ledger", {
        where: [eq("account_id", account.id), gte("txn_date", since)],
        order: "txn_date.asc",
        limit: 2000,
      }),
    [account.id, since]
  );
  let rows = q.data ?? [];
  let abs = Math.abs(diff);
  let near = (a, b) => Math.abs(a - b) < 0.5;
  let hints = [];
  let label = (r) => `${shortDate(r.txn_date)} ${r.label || r.note || ""} ${money(Math.abs(Number(r.delta)))}`;
  for (let r of rows) {
    let d = Number(r.delta);
    if (near(Math.abs(d), abs)) {
      // 存摺多（diff>0）→ 系統多扣了一筆；存摺少 → 系統多加了一筆
      if ((diff > 0 && d < 0) || (diff < 0 && d > 0)) hints.push({ link: true, id: r.txn_id, text: `${label(r)}：可能記了兩次，或其實沒有${d < 0 ? "扣款" : "入帳"}` });
    } else if (near(Math.abs(d) * 2, abs) && ((diff > 0 && d < 0) || (diff < 0 && d > 0))) {
      hints.push({ link: true, id: r.txn_id, text: `${label(r)}：方向可能記反了（${d < 0 ? "存入記成支出" : "支出記成存入"}）` });
    }
  }
  // 同一天同金額記兩筆
  let seen = new Map();
  for (let r of rows) {
    let k = `${r.txn_date}|${r.delta}`;
    if (seen.has(k) && !hints.some((h) => h.id === r.txn_id)) hints.push({ link: true, id: r.txn_id, text: `${label(r)}：同一天有兩筆一樣的金額，確認是不是重複` });
    seen.set(k, r);
  }
  // 固定支出還沒記
  if (diff < 0) {
    for (let rc of s.recurring ?? []) {
      if (rc.account_id !== account.id || !rc.is_active) continue;
      let amt = Number(rc.amount) + Number(rc.fee ?? 0);
      if (near(amt, abs) || near(Number(rc.amount), abs)) hints.push({ id: `rc${rc.id}`, text: `可能還沒記：${rc.name} ${money(amt)}` });
    }
    if (abs <= 30) hints.push({ id: "fee", text: `差 ${money(abs)}，常見是轉帳／跨行手續費沒記，可以按上面「支出／手續費」補記` });
  } else if (abs <= 30 && account.kind !== "cash") {
    hints.push({ id: "int", text: `差 ${money(abs)}，金額不大，可能是利息` });
  }
  return (
    <div className="mt-3 rounded-xl bg-sunk p-3 text-sm">
      <div className="mb-1 font-bold">可能的原因（{lastR ? `從 ${shortDate(since)} 上次對帳之後找` : `還沒對過帳，找最近 60 天`}）</div>
      {q.loading ? (
        <p className="text-muted">找找看…</p>
      ) : hints.length ? (
        <ul className="space-y-1">
          {hints.slice(0, 6).map((h) => (
            <li key={h.id}>
              {h.link ? <a className="underline" href={`#/entry/${h.id}`}>・{h.text}</a> : "・" + h.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">找不到剛好 {money(abs)} 的那一筆，可能是好幾筆加起來。可以對照存摺，從 {shortDate(since)} 往後一筆一筆看下面的明細。</p>
      )}
    </div>
  );
}

function AccountLedger({ id, month }) {
  let a = useStore();
  let n = a.acct(id);
  let a_cashAccountId = a.cashAccountId;
  let s = useQuery(async () => {
    let [bal] = await db.select("v_account_balances", {
      where: [eq("account_id", id)],
    });
    let p = await db.select("v_account_ledger", {
      where: [eq("account_id", id), gte("txn_date", month), lte("txn_date", monthEnd(month))],
      order: "txn_date.asc,created_at.asc,txn_id.asc",
      limit: 2000,
    });
    let g = p.length ? Number(p[0].balance) - Number(p[0].delta) : 0;
    let f = (j) => {
      if (Number(j.delta) > 0) {
        return 0;
      }
      return 1;
    };
    let k = p
      .map((j, $) => ({
        r: j,
        i: $,
      }))
      .sort((j, $) => j.r.txn_date.localeCompare($.r.txn_date) || f(j.r) - f($.r) || j.i - $.i)
      .map((j) => j.r);
    let M = g;
    let T = k.map((j) => {
      M += Number(j.delta);
      return {
        ...j,
        balance: Math.round(M * 100) / 100,
      };
    });
    return {
      bal,
      rows: T,
    };
  }, [id, month]);
  let [i, setI] = React.useState("");
  let [c, setC] = React.useState(new Set());
  let [interest, setInterest] = React.useState(null);
  let { confirm } = useFeedback();
  let { run } = useSaver();
  let r = n?.kind === "cash";
  async function y(u, amount) {
    if (!n) {
      return;
    }
    let g = amount - u;
    if (
      !(await confirm(
        `\u628A\u300C${n.name}\u300D\u5F9E\u7CFB\u7D71\u7684 ${money(u)} \u8ABF\u6574\u6210\u5BE6\u969B\u7684 ${money(
          amount
        )}\uFF1F
\uFF08\u5DEE ${g > 0 ? "+" : "−"}${money(
          Math.abs(g)
        )}\uFF0C\u4E0D\u7B97\u6536\u5165\u4E5F\u4E0D\u7B97\u652F\u51FA\uFF0C\u53EA\u662F\u8B93\u5E33\u8DDF\u5BE6\u969B\u4E00\u6A23\uFF09

\u8ACB\u5148\u78BA\u8A8D\u4ECA\u5929\u7684\u6536\u5165\u3001\u652F\u51FA\u90FD\u5DF2\u7D93\u8A18\u597D\u4E86\u3002`,
        {
          danger: false,
          okText: "調整",
        }
      ))
    ) {
      return;
    }
    let f = `${today_()} ${r ? "盤點" : "對存摺"}\uFF1A\u7CFB\u7D71 ${money(u)} \u2192 \u5BE6\u969B ${money(
      amount
    )}\uFF08${g > 0 ? "+" : "−"}${money(Math.abs(g))}\uFF09`;
    if (
      await run(async () => {
        await db.update(
          "accounts",
          {
            opening_balance: Number(n.opening_balance) + g,
            notes: [n.notes, f].filter(Boolean).join(`
`),
          },
          [eq("id", n.id)]
        );
        await a.reload();
      }, "已調整成實際金額")
    ) {
      setI("");
      s.reload();
    }
  }
  async function h(u) {
    if (!n) {
      return;
    }
    let p = `${today_()} ${r ? "盤點" : "對存摺"}\uFF1A\u4E00\u81F4 ${money(u)}`;
    if (
      await run(
        async () => {
          await db.update(
            "accounts",
            {
              notes: [n.notes, p].filter(Boolean).join(`
`),
            },
            [eq("id", n.id)]
          );
          await a.reload();
        },
        r ? "已記下：盤點正確" : "已記下：存摺對過了"
      )
    ) {
      setI("");
    }
  }
  let v = (u) => navigate(`/accounts/${id}?m=${u}`);
  let _ = id === a_cashAccountId ? a.acctByCode("POST")?.id : a_cashAccountId;
  return (
    <Page title={n?.name ?? "帳戶明細"} backTo="/accounts">
      <QueryView q={s} loadingText="載入明細中…">
        {(u) => {
          let p = u.rows.filter((T) => T.delta > 0).reduce((acc, item) => acc + Number(item.delta), 0);
          let g = u.rows.filter((T) => T.delta < 0).reduce((acc, item) => acc - Number(item.delta), 0);
          let f = Number(u.bal?.balance ?? 0);
          let k = parseMoney(i);
          let M = k && i.trim() ? k.amount - f : null;
          return (
            <>
              <Card className="mb-4">
                <div className="text-muted">目前餘額</div>
                <div className={cx("tnum text-4xl font-bold", f < 0 && "text-warn")}>{money(f)}</div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {n?.kind === "cash" ? (
                    <>
                      <Btn href={`#/entry?type=transfer&from=${id}&to=${a.acctByCode("POST")?.id ?? ""}`}>存到郵局</Btn>
                      <Btn href={`#/entry?type=transfer&from=${a.acctByCode("POST")?.id ?? ""}&to=${id}`}>
                        從郵局領回
                      </Btn>
                    </>
                  ) : (
                    <>
                      <Btn href={`#/entry?type=transfer&from=${_ ?? ""}&to=${id}`}>存入</Btn>
                      <Btn href={`#/entry?type=transfer&from=${id}&to=${_ ?? ""}`}>提領</Btn>
                    </>
                  )}
                  <Btn href={`#/entry?type=payment&from=${id}`}>付款／匯款</Btn>
                  <Btn href={`#/entry?type=expense&from=${id}`}>支出／手續費</Btn>
                  {n?.kind !== "cash" && (
                    <Btn className="col-span-2" onClick={() => setInterest({ amount: null })}>
                      💰 記利息收入
                    </Btn>
                  )}
                </div>
              </Card>
              <Card className="mb-4">
                <div className="mb-2 flex items-baseline justify-between">
                  <span className="font-bold">{r ? "點現金（盤點）" : "對存摺"}</span>
                  {(() => {
                    let last = lastReconciled(n);
                    let g = daysSince(last, today_());
                    return (
                      <span className={cx("text-sm", g === null || g >= (r ? 14 : 30) ? "font-bold text-caution" : "text-muted")}>
                        {last ? `上次 ${shortDate(last)}（${g} 天前）` : "還沒對過"}
                      </span>
                    );
                  })()}
                </div>
                <div className="flex items-center gap-2">
                  <MoneyInput
                    compact
                    className="flex-1"
                    value={i}
                    onChange={setI}
                    placeholder={r ? "輸入實際點到的現金" : "輸入存摺上的餘額"}
                  />
                </div>
                {M !== null && (
                  <p className={cx("mt-2 font-bold", Math.abs(M) < 0.5 ? "text-leaf" : "text-warn")}>
                    {Math.abs(M) < 0.5
                      ? "✓ 跟系統一樣，對帳正確"
                      : `${r ? "實際現金" : "存摺"}\u6BD4\u7CFB\u7D71${M > 0 ? "多" : "少"} ${money(
                          Math.abs(M)
                        )}\uFF0C\u53EF\u80FD\u6709\u6F0F\u8A18\u6216\u591A\u8A18\uFF0C\u53EF\u4EE5\u5148\u6AA2\u67E5\u4E0B\u9762\u7684\u660E\u7D30`}
                  </p>
                )}
                {M !== null && k && Math.abs(M) >= 0.5 && n && <DiffHints account={n} diff={M} />}
                {M !== null && Math.abs(M) < 0.5 && (
                  <Btn kind="primary" className="mt-3 w-full" onClick={() => h(f)}>
                    記下：今天{r ? "盤點" : "對存摺"}正確
                  </Btn>
                )}
                {M !== null && k && M >= 0.5 && !r && (
                  <Btn kind="primary" className="mt-3 w-full" onClick={() => setInterest({ amount: Math.round(M * 100) / 100 })}>
                    多出的 {money(M)} 是利息 → 記成利息收入
                  </Btn>
                )}
                {M !== null && k && Math.abs(M) >= 0.5 && (
                  <Btn className="mt-3 w-full" onClick={() => y(f, k.amount)}>
                    把系統調整成 {money(k.amount)}
                  </Btn>
                )}
                {n?.notes && <p className="mt-2 whitespace-pre-line text-xs text-muted">{n.notes}</p>}
              </Card>
              <div className="mb-3 flex items-center justify-between">
                <button
                  className="h-11 w-11 rounded-full text-2xl active:bg-sunk"
                  aria-label="上個月"
                  onClick={() => v(addMonths(month, -1))}
                >
                  ‹
                </button>
                <span className="text-lg font-bold">{monthLabel(month)}</span>
                <button
                  className="h-11 w-11 rounded-full text-2xl active:bg-sunk"
                  aria-label="下個月"
                  onClick={() => v(addMonths(month, 1))}
                >
                  ›
                </button>
              </div>
              <div className="tnum mb-2 flex justify-between px-1 text-sm text-muted">
                <span>
                  存入 <b className="text-leaf">{money(p)}</b>
                </span>
                <span>
                  支出 <b className="text-skin">{money(g)}</b>
                </span>
                <span>{u.rows.length} 筆</span>
              </div>
              {u.rows.length === 0 ? (
                <Empty text="這個月沒有進出" />
              ) : (
                (() => {
                  let T = [...new Set(u.rows.map((U) => U.txn_date))];
                  let j = T.every((U) => c.has(U));
                  let $ = (U) => U.type === "income" && U.label.includes("現金收入");
                  let G = (U) => U.type === "payment" && U.label === "進貨付款" && Number(U.delta) < 0;
                  let ie = (U) => {
                    if (U.type === "payment" && U.label === "進貨付款") {
                      return "地瓜進貨付款";
                    }
                    return U.label;
                  };
                  return (
                    <>
                      <div className="mb-2 flex justify-end gap-2">
                        <Btn onClick={() => setC(j ? new Set() : new Set(T))}>{j ? "全部收合" : "全部展開"}</Btn>
                      </div>
                      <div className="overflow-hidden rounded-2xl bg-card">
                        <table className="tnum w-full text-[0.92rem]">
                          <thead className="text-left text-xs text-muted">
                            <tr className="border-b border-line">
                              <th className="py-2 pl-3 font-bold">日期</th>
                              <th className="font-bold">摘要</th>
                              <th className="text-right font-bold">金額</th>
                              <th className="pl-3 pr-3 text-right font-bold">餘額</th>
                            </tr>
                          </thead>
                          <tbody>
                            {T.map((U) => {
                              let W = u.rows.filter((E) => E.txn_date === U);
                              let K = W.filter((E) => Number(E.delta) > 0);
                              let L = W.filter((E) => Number(E.delta) < 0);
                              let V = K.reduce((acc, item) => acc + Number(item.delta), 0);
                              let we = -L.reduce((acc, item) => acc + Number(item.delta), 0);
                              let Ue = c.has(U);
                              let ft = () =>
                                setC((E) => {
                                  let ue = new Set(E);
                                  if (ue.has(U)) {
                                    ue.delete(U);
                                  } else {
                                    ue.add(U);
                                  }
                                  return ue;
                                });
                              let UaComponent = (E, ue) => (
                                <tr
                                  key={E.txn_id + ue}
                                  className={cx(
                                    "cursor-pointer border-b border-line align-top active:brightness-95",
                                    $(E) && "bg-weekend"
                                  )}
                                  onClick={() => navigate(`/entry/${E.txn_id}`)}
                                >
                                  <td className="py-2.5 pl-6 pr-2" />
                                  <td className="py-2.5 pr-2">
                                    {G(E) && (
                                      <span className="mr-1.5 inline-block rounded-full bg-flesh-soft px-2 py-0.5 text-xs font-bold text-flesh-ink">
                                        🍠 地瓜進貨
                                      </span>
                                    )}
                                    <span className="line-clamp-2 break-all">{ie(E)}</span>
                                  </td>
                                  <td
                                    className={cx(
                                      "whitespace-nowrap py-2.5 text-right font-bold",
                                      E.delta > 0 ? "text-leaf" : "text-skin"
                                    )}
                                  >
                                    {E.delta > 0 ? "+" : "−"}
                                    {money(Math.abs(E.delta))}
                                  </td>
                                  <td className="whitespace-nowrap py-2.5 pl-3 pr-3 text-right text-muted">
                                    {money(E.balance)}
                                  </td>
                                </tr>
                              );
                              let StComponent = (E, ue, oe) => (
                                <tr className="border-b border-line bg-sunk/30">
                                  <td />
                                  <td className={cx("py-1.5 pr-2 text-sm font-bold", oe)}>{E}</td>
                                  <td className={cx("whitespace-nowrap py-1.5 text-right text-sm font-bold", oe)}>
                                    {E === "收入" ? "+" : "−"}
                                    {money(ue)}
                                  </td>
                                  <td />
                                </tr>
                              );
                              return (
                                <React.Fragment key={U}>
                                  <tr
                                    className="cursor-pointer border-b border-line bg-sunk/60 align-top active:bg-sunk"
                                    aria-expanded={Ue}
                                    onClick={ft}
                                  >
                                    <td className="whitespace-nowrap py-2.5 pl-3 pr-2 font-bold">
                                      <span
                                        className={cx(
                                          "mr-1 inline-block text-muted transition-transform",
                                          Ue && "rotate-90"
                                        )}
                                      >
                                        ›
                                      </span>
                                      {shortDate(U)}
                                    </td>
                                    <td className="py-2.5 pr-2">
                                      {K.length > 0 && (
                                        <div>
                                          收入<span className="ml-1 text-xs text-muted">{K.length} 筆</span>
                                        </div>
                                      )}
                                      {L.length > 0 && (
                                        <div>
                                          支出<span className="ml-1 text-xs text-muted">{L.length} 筆</span>
                                        </div>
                                      )}
                                    </td>
                                    <td className="whitespace-nowrap py-2.5 text-right font-bold">
                                      {K.length > 0 && <div className="text-leaf">+{money(V)}</div>}
                                      {L.length > 0 && <div className="text-skin">−{money(we)}</div>}
                                    </td>
                                    <td className="whitespace-nowrap py-2.5 pl-3 pr-3 text-right font-bold">
                                      {money(W[W.length - 1].balance)}
                                    </td>
                                  </tr>
                                  {Ue && (
                                    <>
                                      {K.length > 0 && L.length > 0 && StComponent("收入", V, "text-leaf")}
                                      {K.map(UaComponent)}
                                      {L.length > 0 && K.length > 0 && StComponent("支出", we, "text-skin")}
                                      {L.map(UaComponent)}
                                    </>
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()
              )}
              <p className="mt-3 px-1 text-sm text-muted">
                點日期可以展開／收合那天的明細；點任何一筆可以修改。粉紅色底是現金收入，綠色金額是存入，紅色是支出（含手續費）。
              </p>
            </>
          );
        }}
      </QueryView>
      <InterestSheet
        open={interest !== null}
        onClose={() => setInterest(null)}
        account={n}
        presetAmount={interest?.amount}
        onSaved={() => {
          setI("");
          s.reload();
        }}
      />
    </Page>
  );
}
