import * as React from "react";
import { PhotoAttach, PhotoView, isPhoto } from "../components/PhotoAttach.jsx";
import { COUNT_DAYS_KEY, FREIGHT_KEY, LAST_COUNT_KEY, PRESETS_KEY, saveSetting, settingOf } from "../lib/settings.js";
import {
  Badge,
  Btn,
  Card,
  cx,
  Empty,
  ErrorBox,
  Field,
  List,
  Loading,
  Money,
  MoneyInput,
  Page,
  QueryView,
  Row,
  Section,
  Segmented,
  Sheet,
  Toggle,
  parseMoney,
  useFeedback,
  useRemove,
  useSaver,
} from "../components/ui.jsx";
import { addMonths, money, monthEnd, monthLabel, monthStart, num, shortDate, today_ } from "../lib/format.js";
import { ADJ_REASON_LABELS } from "../lib/models.js";
import { goBack, navigate } from "../lib/router.js";
import { useQuery, useStore } from "../lib/store.jsx";
import { db, eq, gte, inList, isNull, lte } from "../lib/supabase.js";
import { AccountSelect } from "./Entry.jsx";
import { StockLedger } from "./StockLedger.jsx";

const PURCHASE_TABS = [
  {
    value: "orders",
    label: "進貨單",
  },
  {
    value: "suppliers",
    label: "供應商帳款",
  },
  {
    value: "stock",
    label: "庫存",
  },
];

export function Purchases({ route }) {
  let t = route.parts[1];
  if (t === "new") {
    return <PurchaseEdit id={null} />;
  }
  if (t === "swap") {
    return <SwapForm route={route} />;
  }
  if (t === "order" && route.parts[2]) {
    return <PurchaseEdit id={route.parts[2]} />;
  }
  if (t === "supplier" && route.parts[2]) {
    return <SupplierDetail id={route.parts[2]} />;
  }
  let a = t === "suppliers" ? "suppliers" : t === "stock" ? "stock" : "orders";
  return (
    <Page
      title="進貨"
      actions={
        <div className="flex gap-2">
          <Btn href="#/purchases/swap">🔁 轉出／調貨</Btn>
          <Btn kind="primary" href="#/purchases/new">＋進貨</Btn>
        </div>
      }
    >
      <Segmented
        className="mb-4"
        value={a}
        options={PURCHASE_TABS}
        onChange={(n) => navigate(n === "orders" ? "/purchases" : `/purchases/${n}`)}
      />
      {a === "orders" && (
        <a
          href="#/portion-cost"
          className="mb-4 flex min-h-12 items-center gap-3 rounded-2xl bg-flesh-soft px-4 font-bold text-flesh-ink active:opacity-80"
        >
          <span aria-hidden>🧮</span>
          <span className="flex-1">每份成本試算（漲價影響多少）</span>
          <span aria-hidden>›</span>
        </a>
      )}
      {a === "orders" && <PresetChips />}
      {a === "orders" && <P1Component month={route.query.get("m") || monthStart(today_())} />}
      {a === "suppliers" && <SupplierBalances />}
      {a === "stock" && <A2Component />}
    </Page>
  );
}

function P1Component({ month }) {
  let t = useStore();
  let a = useQuery(async () => {
    let n = await db.select("purchase_orders", {
      where: [isNull("deleted_at"), gte("order_date", month), lte("order_date", monthEnd(month))],
      order: "order_date.desc,created_at.desc",
    });
    let l = n.map((o) => o.id);
    let [s, i] = l.length
      ? await Promise.all([
          db.select("purchase_lines", {
            where: [isNull("deleted_at"), inList("purchase_order_id", l)],
          }),
          db.select("v_purchase_order_status", {
            where: [inList("purchase_order_id", l)],
          }),
        ])
      : [[], []];
    return {
      orders: n,
      lines: s,
      status: i,
    };
  }, [month]);
  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <button
          className="h-11 w-11 rounded-full text-2xl active:bg-sunk"
          aria-label="上個月"
          onClick={() => navigate(`/purchases?m=${addMonths(month, -1)}`)}
        >
          ‹
        </button>
        <span className="text-lg font-bold">{monthLabel(month)}</span>
        <button
          className="h-11 w-11 rounded-full text-2xl active:bg-sunk"
          aria-label="下個月"
          onClick={() => navigate(`/purchases?m=${addMonths(month, 1)}`)}
        >
          ›
        </button>
      </div>
      <QueryView
        q={a}
        loadingText="載入進貨資料中…"
        empty={(n) => {
          if (n.orders.length === 0) {
            return <Empty text="這個月沒有進貨" action=<Btn href="#/purchases/new">＋新增進貨</Btn> />;
          }
          return null;
        }}
      >
        {(n) => {
          let l = n.status.reduce((acc, item) => acc + Number(item.total), 0);
          return (
            <>
              <p className="mb-2 px-1 text-sm text-muted">
                共 {n.orders.length} 張・合計 {money(l)}
              </p>
              <List>
                {n.orders.map((s) => {
                  let i = n.lines.filter((c) => c.purchase_order_id === s.id);
                  let o = n.status.find((c) => c.purchase_order_id === s.id);
                  return (
                    <Row
                      key={s.id}
                      onClick={() => navigate(`/purchases/order/${s.id}`)}
                      label=<span className="flex items-center gap-2">
                        <span className="tnum text-muted">{shortDate(s.order_date)}</span>{" "}
                        {t.supplier(s.supplier_id)?.name}
                        {o && o.status !== "paid" && (
                          <Badge tone={o.status === "unpaid" || o.status === "receivable" ? "warn" : "flesh"}>
                            {o.status === "unpaid" ? "未付" : o.status === "receivable" ? "對方未付" : "部分付"}
                          </Badge>
                        )}
                      </span>
                      sub={i
                        .map(
                          (c) =>
                            `${t.item(c.item_id)?.short_name ?? t.item(c.item_id)?.name} ${num(c.quantity)}\xD7${money(
                              c.unit_price
                            )}`
                        )
                        .join("、")}
                      value=<Money value={Number(o?.total ?? 0)} className="font-bold" />
                    />
                  );
                })}
              </List>
            </>
          );
        }}
      </QueryView>
    </>
  );
}

function PurchaseEdit({ id }) {
  let t = useQuery(async () => {
    if (!id) {
      return null;
    }
    let [a] = await db.select("purchase_orders", {
      where: [eq("id", id)],
    });
    let n = await db.select("purchase_lines", {
      where: [eq("purchase_order_id", id), isNull("deleted_at")],
      order: "created_at",
    });
    if (a) {
      return {
        o: a,
        lines: n,
      };
    }
    return null;
  }, [id]);
  if (id && t.loading) {
    return (
      <Page title="進貨單" backTo="/purchases">
        <Loading />
      </Page>
    );
  }
  if (t.error) {
    return (
      <Page title="進貨單" backTo="/purchases">
        <ErrorBox text={t.error} onRetry={t.reload} />
      </Page>
    );
  }
  return <PurchaseForm existing={t.data ?? null} />;
}

function PresetChips() {
  let t = useStore();
  let presets = settingOf(t, PRESETS_KEY, []);
  if (!presets.length) return null;
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-sm font-bold text-muted">⭐ 常用進貨</div>
      <div className="flex flex-wrap gap-2">
        {presets.map((pr) => (
          <a key={pr.id} href={`#/purchases/new?preset=${pr.id}`} className="inline-flex min-h-10 items-center rounded-full border border-line bg-surface px-3.5 font-bold active:bg-sunk">
            ＋{pr.label}
          </a>
        ))}
      </div>
    </div>
  );
}

function PurchaseForm({ existing }) {
  let t = useStore();
  let { saving, run } = useSaver();
  let { confirm } = useFeedback();
  let s = t.items.filter((U) => U.is_active || existing?.lines.some((W) => W.item_id === U.id));
  let i = (itemId = s[0]?.id ?? "") => ({
    itemId,
    quantity: "",
    unitPrice: String(Number(t.item(itemId)?.default_price ?? 0)),
    auto: true, // 單價還沒手動改過 → 會自動帶這個供應商上次的價格
    note: "",
  });
  let presets = settingOf(t, PRESETS_KEY, []);
  let presetId = !existing ? new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("preset") : null;
  let preset0 = presets.find((x) => x.id === presetId);
  let [o, setO] = React.useState(existing?.o.order_date ?? today_());
  let [b, setB] = React.useState(existing?.o.supplier_id ?? preset0?.supplier_id ?? t.suppliers[0]?.id ?? "");
  let [d, setD] = React.useState(!!existing?.o.paid_account_id);
  let [y, setY] = React.useState(existing?.o.paid_account_id ?? t.acctByCode("POST")?.id ?? t.cashAccountId ?? "");
  let [v, setV] = React.useState(existing?.o.paid_fee ? String(Number(existing.o.paid_fee)) : "");
  let [u, setU] = React.useState(existing?.o.note ?? "");
  let [photo, setPhoto] = React.useState(existing?.o.attachment_url ?? null);
  let [g, setG] = React.useState(
    existing
      ? existing.lines.map((U) => ({
          itemId: U.item_id,
          quantity: String(Number(U.quantity)),
          unitPrice: String(Number(U.unit_price)),
          extraCost: U.extra_cost != null ? Number(U.extra_cost) : null,
          note: U.note ?? "",
        }))
      : preset0
      ? preset0.lines.map((l) => ({ ...i(l.item_id), quantity: String(l.quantity) }))
      : s.filter((U) => U.track_inventory).map((U) => i(U.id))
  );
  let [k, setK] = React.useState(null);
  // 另外付的運費（不算進供應商帳款）：存檔時平均攤到每一包的成本
  let [fr, setFr] = React.useState(() => {
    let tot = (existing?.lines ?? []).reduce((x, U) => x + (Number(U.extra_cost) || 0) * Math.max(0, Number(U.quantity)), 0);
    return tot > 0 ? String(Math.round(tot)) : "";
  });
  let [frManual, setFrManual] = React.useState(!!existing);
  let perPackDefault = Number(settingOf(t, FREIGHT_KEY, {})[b] ?? 0);
  // 這個供應商每個品項上次的單價
  let lastQ = useQuery(async () => {
    if (!b) return {};
    let os = await db.select("purchase_orders", {
      where: [isNull("deleted_at"), eq("supplier_id", b)],
      order: "order_date.desc,created_at.desc",
      limit: 30,
    });
    os = os.filter((x) => x.id !== existing?.o.id);
    if (!os.length) return {};
    let ls = await db.select("purchase_lines", { where: [isNull("deleted_at"), inList("purchase_order_id", os.map((x) => x.id))] });
    let map = {};
    for (let x of os) {
      for (let l of ls.filter((l) => l.purchase_order_id === x.id && Number(l.quantity) > 0)) {
        if (!map[l.item_id]) map[l.item_id] = { price: Number(l.unit_price), date: x.order_date };
      }
    }
    return map;
  }, [b]);
  let lastPrice = lastQ.data ?? {};
  // 新進貨單：單價自動帶「這個供應商上次的價格」（沒手動改過的才帶）
  React.useEffect(() => {
    if (existing || !lastQ.data) return;
    setG((L) => L.map((l) => (l.auto && lastQ.data[l.itemId] ? { ...l, unitPrice: String(lastQ.data[l.itemId].price) } : l)));
  }, [lastQ.data]);
  let packQtyNow = g.filter((V) => Number(V.quantity) > 0 && t.item(V.itemId)?.track_inventory).reduce((x, V) => x + Number(V.quantity), 0);
  let frEff = !frManual && perPackDefault > 0 ? (packQtyNow > 0 ? String(Math.round(perPackDefault * packQtyNow * 100) / 100) : "") : fr;
  let applyPreset = (pr) => {
    setB(pr.supplier_id);
    setG(pr.lines.map((l) => ({ ...i(l.item_id), quantity: String(l.quantity) })));
  };
  let savePreset = async () => {
    let lines = g.filter((V) => Number(V.quantity)).map((V) => ({ item_id: V.itemId, quantity: Number(V.quantity) }));
    if (!b || !lines.length) {
      setK("先選供應商、填好包數，再存成常用。");
      return;
    }
    let auto = `${t.supplier(b)?.name ?? ""} ${lines.map((l) => `${t.item(l.item_id)?.short_name ?? t.item(l.item_id)?.name ?? ""} ${num(l.quantity)} 包`).join("、")}`;
    let label = window.prompt("常用進貨的名字", auto);
    if (!label) return;
    if (await run(() => saveSetting(PRESETS_KEY, [...presets, { id: Date.now().toString(36), label: label.trim(), supplier_id: b, lines }]), "已存成常用")) t.reload?.();
  };
  let removePreset = async (pr) => {
    if (!(await confirm(`刪掉常用進貨「${pr.label}」？`))) return;
    if (await run(() => saveSetting(PRESETS_KEY, presets.filter((x) => x.id !== pr.id)), "已刪除")) t.reload?.();
  };
  let T = (U, W) =>
    setG((K) =>
      K.map((L, V) => {
        if (V === U) {
          return {
            ...L,
            ...W,
          };
        }
        return L;
      })
    );
  let j = (U) => Math.round((Number(U.quantity) || 0) * (parseMoney(U.unitPrice)?.amount ?? 0) * 100) / 100;
  let $ = g.reduce((acc, item) => acc + j(item), 0);
  async function G() {
    let U = g.filter((V) => Number(V.quantity));
    if (!o || !b) {
      setK("請選擇日期和供應商。");
      return;
    }
    if (U.length === 0) {
      setK("至少要填一個品項的數量。");
      return;
    }
    if (U.some((V) => !V.itemId || parseMoney(V.unitPrice) === null || (parseMoney(V.unitPrice)?.amount ?? 0) < 0)) {
      setK("單價看不懂或是負數，請檢查。");
      return;
    }
    let paid_fee = d && v.trim() ? parseMoney(v)?.amount ?? null : 0;
    if (paid_fee === null || paid_fee < 0) {
      setK("手續費看不懂，請檢查。");
      return;
    }
    let frAmt = String(frEff ?? "").trim() ? parseMoney(String(frEff))?.amount ?? null : 0;
    if (frAmt === null || frAmt < 0) {
      setK("運費看不懂，請檢查。");
      return;
    }
    let packQty = U.filter((V) => Number(V.quantity) > 0 && t.item(V.itemId)?.track_inventory).reduce((x, V) => x + Number(V.quantity), 0);
    let perPack = frAmt > 0 && packQty > 0 ? Math.round((frAmt / packQty) * 100) / 100 : null;
    setK(null);
    let K = {
      id: existing?.o.id ?? null,
      order_date: o,
      supplier_id: b,
      // 合計是負的（轉出、對方要付我們）不能用「已經付清」，要到供應商頁「收款結清」收進帳戶
      paid_account_id: d && $ >= 0 ? y : null,
      paid_fee,
      note: u || null,
      lines: U.map((V) => ({
        item_id: V.itemId,
        quantity: Number(V.quantity),
        unit_price: parseMoney(V.unitPrice).amount,
        extra_cost: perPack != null && Number(V.quantity) > 0 && t.item(V.itemId)?.track_inventory ? perPack : null,
        note: V.note || null,
      })),
    };
    if (
      await run(async () => {
        let newId = await db.rpc("save_purchase", {
          p: K,
        });
        let oid = existing?.o.id ?? (typeof newId === "string" ? newId : null);
        if (oid && (photo ?? null) !== (existing?.o.attachment_url ?? null)) {
          await db.update("purchase_orders", { attachment_url: photo ?? null }, [eq("id", oid)]);
        }
        return true;
      })
    ) {
      goBack("/purchases");
    }
  }
  async function ie() {
    if (!existing || !(await confirm("確定要刪除這張進貨單嗎？"))) {
      return;
    }
    if (await run(() => db.softDelete("purchase_orders", existing.o.id), "已刪除")) {
      goBack("/purchases");
    }
  }
  return (
    <Page title={existing ? "編輯進貨單" : "新增進貨"} backTo="/purchases">
      {!existing && (
        <a href="#/purchases/swap" className="mb-3 flex min-h-12 items-center gap-3 rounded-2xl bg-sunk px-4 font-bold active:opacity-80">
          <span aria-hidden>🔁</span><span className="flex-1">轉給阿基／調貨／換大小</span><span aria-hidden>›</span>
        </a>
      )}
      {!existing && presets.length > 0 && (
        <div className="mb-3">
          <div className="mb-1.5 text-sm font-bold text-muted">⭐ 常用進貨（按一下帶入）</div>
          <div className="flex flex-wrap gap-2">
            {presets.map((pr) => (
              <span key={pr.id} className="inline-flex items-center overflow-hidden rounded-full border border-line bg-surface">
                <button type="button" className="min-h-10 px-3.5 font-bold active:bg-sunk" onClick={() => applyPreset(pr)}>
                  {pr.label}
                </button>
                <button type="button" aria-label={`刪掉 ${pr.label}`} className="min-h-10 border-l border-line px-2.5 text-muted" onClick={() => removePreset(pr)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="日期">
            <input type="date" className="field" value={o} onChange={(U) => setO(U.target.value)} />
          </Field>
          <Field label="供應商">
            <select className="field" value={b} onChange={(U) => setB(U.target.value)}>
              {t.suppliers
                .filter((U) => U.is_active || U.id === b)
                .map((U) => (
                  <option key={U.id} value={U.id}>
                    {U.name}
                  </option>
                ))}
            </select>
          </Field>
        </div>
      </Card>
      <Section title="品項" aside=<span className="text-sm text-muted">按「＋／−」切換進來或出去</span>>
        <Card>
          {g.map((U, W) => (
            <div key={W} className="mb-3 border-b border-line pb-3 last:mb-0 last:border-b-0 last:pb-0">
              <div className="mb-2 flex gap-2">
                <select
                  className="field flex-1"
                  aria-label="品項"
                  value={U.itemId}
                  onChange={(K) => {
                    let value = K.target.value;
                    T(W, {
                      itemId: value,
                      unitPrice: String(lastPrice[value]?.price ?? Number(t.item(value)?.default_price ?? 0)),
                      auto: true,
                    });
                  }}
                >
                  {s.map((K) => (
                    <option key={K.id} value={K.id}>
                      {K.name}
                    </option>
                  ))}
                </select>
                <button
                  className="h-12 w-12 shrink-0 rounded-xl text-xl text-muted active:bg-sunk"
                  aria-label="移除這個品項"
                  onClick={() => setG((K) => K.filter((L, V) => V !== W))}
                >
                  ×
                </button>
              </div>
              <div className="grid grid-cols-[1.2fr_1.2fr_0.9fr] items-center gap-2">
                <div className="flex min-w-0 gap-1">
                  {/* 手機數字鍵盤打不出負號：用按鈕切換正負 */}
                  <button
                    type="button"
                    aria-label={String(U.quantity).trim().startsWith("-") ? "改成進來（正數）" : "改成出去（負數）"}
                    className={cx("h-12 w-10 shrink-0 rounded-xl border-[1.5px] text-xl font-bold", String(U.quantity).trim().startsWith("-") ? "border-skin bg-skin-soft text-skin" : "border-line text-leaf")}
                    onClick={() => {
                      const q = String(U.quantity).trim();
                      T(W, { quantity: q.startsWith("-") ? q.slice(1) : "-" + q });
                    }}
                  >
                    {String(U.quantity).trim().startsWith("-") ? "−" : "＋"}
                  </button>
                  <input
                    className="field tnum min-w-0 text-center text-lg font-bold"
                    inputMode="decimal"
                    aria-label="數量"
                    placeholder="數量"
                    value={String(U.quantity).replace(/^-/, "")}
                    onChange={(K) => {
                      const neg = String(U.quantity).trim().startsWith("-");
                      const v = K.target.value.replace(/^-/, "");
                      T(W, { quantity: neg ? "-" + v : v });
                    }}
                  />
                </div>
                <MoneyInput
                  compact
                  value={U.unitPrice}
                  onChange={(unitPrice) =>
                    T(W, {
                      unitPrice,
                      auto: false,
                    })
                  }
                />
                <span className="tnum text-right font-bold">
                  <Money value={j(U)} />
                </span>
              </div>
              {(() => {
                let lp = lastPrice[U.itemId];
                let cur = parseMoney(U.unitPrice)?.amount;
                if (!lp || !Number(U.quantity) || Number(U.quantity) < 0 || cur == null || Math.abs(lp.price - cur) < 0.005) return null;
                return (
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-warn-soft px-2 py-1 text-sm">
                    <span className="text-warn">
                      上次（{shortDate(lp.date)}）是 <b>{money(lp.price)}</b>，這次填 {money(cur)}
                    </span>
                    <button type="button" className="shrink-0 font-bold underline" onClick={() => T(W, { unitPrice: String(lp.price) })}>
                      用上次的
                    </button>
                  </div>
                );
              })()}
              <input
                className="field mt-2 min-h-10 text-sm"
                placeholder="備註（例如：補 1 包、自己洗）"
                value={U.note}
                onChange={(K) =>
                  T(W, {
                    note: K.target.value,
                  })
                }
              />
            </div>
          ))}
          <Btn kind="ghost" onClick={() => setG((U) => [...U, i()])}>
            ＋加一個品項
          </Btn>
        </Card>
      </Section>
      <Card className="mb-4">
        <div className="mb-4 flex items-baseline justify-between">
          <span className="font-bold">總額（自動計算）</span>
          <span className="tnum text-3xl font-bold">{money($)}</span>
        </div>
        <Field
          label="另外付的運費（選填）"
          hint={(() => {
            let amt = parseMoney(String(frEff ?? ""))?.amount ?? 0;
            let q = g.filter((V) => Number(V.quantity) > 0 && t.item(V.itemId)?.track_inventory).reduce((x, V) => x + Number(V.quantity), 0);
            return amt > 0 && q > 0
              ? `${num(q)} 包，每包多 ${money(Math.round((amt / q) * 100) / 100)} 成本。不算進這張單的貨款；付運費時用「記帳 → 付款 → 其他付款／結清」記，不要記成支出（不然成本會算兩次）`
              : perPackDefault > 0
              ? `這個供應商預設每包運費 ${money(perPackDefault)}，填好包數會自動算`
              : "運費分開付時填這裡（例如 $3,000），會平均攤進每包地瓜的成本，不算進這張單的貨款";
          })()}
        >
          <MoneyInput
            compact
            value={frEff}
            placeholder="0"
            onChange={(v) => {
              setFr(v);
              setFrManual(true);
            }}
          />
        </Field>
        {$ < 0 ? (
          <div className="mb-4 rounded-xl bg-sunk p-3 text-sm">
            {existing?.o.paid_account_id ? (
              <b className="mb-1 block text-warn">
                這張之前勾了「已經付清」（{t.acct(existing.o.paid_account_id)?.name ?? ""}），但這是對方要付我們的錢，錢不會進帳戶。按「儲存進貨」會把它改回「還沒收」。
              </b>
            ) : null}
            這張合計是負的，是<b>{t.supplier(b)?.name ?? "對方"}要付我們</b>的錢。收到錢時，到
            <a className="mx-1 font-bold text-flesh-ink underline" href={`#/purchases/supplier/${b}`}>
              供應商帳款
            </a>
            按這筆的「收款結清」或「🤝 對帳結清」，選錢收進哪個帳戶（例如郵局）。
          </div>
        ) : (
          <Toggle
            checked={d}
            onChange={setD}
            label="已經付清"
            hint={d ? "會自動記一筆付款" : "會記在供應商帳款，之後再付"}
          />
        )}
        {d && $ >= 0 && (
          <Field label="從哪個帳戶付">
            <AccountSelect value={y} onChange={setY} />
          </Field>
        )}
        {d && $ >= 0 && (
          <Field label="手續費（選填）" hint="例如郵局轉帳 12 元；會從同一個帳戶另外扣一筆手續費（不算進生意支出）">
            <MoneyInput compact value={v} placeholder="0" onChange={setV} />
          </Field>
        )}
        <Field label="備註（選填）">
          <input className="field" value={u} onChange={(U) => setU(U.target.value)} />
        </Field>
        <PhotoAttach value={photo} onChange={setPhoto} label="進貨單／收據照片（選填）" />
      </Card>
      {k && (
        <p role="alert" className="mb-3 font-bold text-warn">
          {k}
        </p>
      )}
      <div className="flex gap-3">
        {existing && (
          <Btn kind="danger" big onClick={ie}>
            刪除
          </Btn>
        )}
        <Btn kind="primary" big className="flex-1" onClick={G} disabled={saving}>
          {saving ? "儲存中…" : "儲存進貨"}
        </Btn>
      </div>
      {!existing && (
        <button type="button" className="mt-3 w-full text-center text-sm font-bold text-muted underline" onClick={savePreset}>
          ⭐ 把這張的供應商和包數存成「常用進貨」
        </button>
      )}
    </Page>
  );
}

// 轉出／調貨／大小調換（主要是跟阿基）
//   都存成一張「進貨單」（供應商 = 對方），不用打負數：
//   * 轉出：我們先跟三峽進貨、先付錢，再把幾包轉給對方 → 倉庫少、對方欠我們（含運費、手續費）
//   * 調貨：借給對方（倉庫少、對方欠我們）或跟對方借（倉庫多、我們欠對方），可加運費
//   * 大小調換：換出去幾包、換回來幾包，同一個單價；包數一樣就不用付錢
//   運費用「不算庫存、算地瓜成本」的品項記；手續費用「不算庫存、不算損益」的品項記
export const SWAP_NOTE = "大小調換";
export const OUT_NOTE = "轉出";
export const LEND_NOTE = "調貨";
// 運費：一律算在進貨單的「另外付的運費」（攤進每包成本），這裡只記誰要還誰，不算損益
const FEE_ITEMS = { freight: "運費（已算進每包成本）", fee: "手續費" };
async function feeItemId(store, key) {
  const name = FEE_ITEMS[key];
  const found = store.items.find((x) => x.name === name && !x.track_inventory);
  if (found) return found.id;
  // 都只影響供應商帳款，不算損益（運費的成本在進貨單「另外付的運費」攤進每包）
  const rows = await db.insert("items", { name, short_name: key === "freight" ? "運費" : name, unit: "筆", default_price: 0, track_inventory: false, is_active: false, sort_order: 90, expense_category_id: null });
  if (Array.isArray(rows) && rows[0]?.id) return rows[0].id;
  const again = await db.select("items", { where: [eq("name", name), isNull("deleted_at")], limit: 1 });
  return again[0]?.id;
}
const MODES = [
  { value: "out", label: "轉出" },
  { value: "lend", label: "調貨" },
  { value: "swap", label: "大小調換" },
];
function SwapForm({ route }) {
  let t = useStore();
  let { saving, run } = useSaver();
  const items = t.items.filter((x) => x.is_active && x.track_inventory);
  const akee = t.suppliers.find((x) => x.is_active && x.name.includes("阿基"));
  const [mode, setMode] = React.useState(route?.query?.get("mode") || "out");
  let [date, setDate] = React.useState(today_());
  let [sup, setSup] = React.useState(akee?.id ?? t.suppliers.find((x) => x.is_active)?.id ?? "");
  // 轉出、調貨：品項、包數、單價
  const newRow = () => ({ item: items.find((x) => x.short_name === "小")?.id ?? items[0]?.id ?? "", qty: "", price: "" });
  const [rows, setRows] = React.useState([newRow()]);
  const [dir, setDir] = React.useState("give"); // 調貨：give 借給對方、take 跟對方借
  const [freight, setFreight] = React.useState("");
  const [freightBy, setFreightBy] = React.useState("them"); // them：對方代墊（我們要還）；us：我們付的（對方要還）
  const [fee, setFee] = React.useState("");
  // 大小調換
  const newPair = () => ({ outItem: items[0]?.id ?? "", outQty: "", inItem: items[1]?.id ?? items[0]?.id ?? "", inQty: "" });
  let [pairs, setPairs] = React.useState([newPair()]);
  let [price, setPrice] = React.useState("");
  let [note, setNote] = React.useState("");
  let [err, setErr] = React.useState(null);
  const setPair = (i, patch) => setPairs((ps) => ps.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const setRow = (i, patch) => setRows((rs) => rs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  // 單價預設：那種地瓜最近一次的進貨價
  const lastPrice = (id) => db.rpc("last_purchase_price", { p_item: id }).then((v) => (Number(v) > 0 ? String(Number(v)) : "")).catch(() => "");
  React.useEffect(() => {
    rows.forEach((r, i) => { if (r.item && r.price === "") lastPrice(r.item).then((v) => v && setRow(i, { price: v })); });
  }, [rows.map((r) => r.item + (r.price === "" ? "?" : "")).join()]);
  React.useEffect(() => {
    const id = pairs[0]?.outItem;
    if (!id || price !== "") return;
    lastPrice(id).then((v) => v && setPrice((p) => (p === "" ? v : p)));
  }, [pairs[0]?.outItem]);
  const short = (id) => t.item(id)?.short_name ?? t.item(id)?.name ?? "";
  const supName = t.supplier(sup)?.name ?? "對方";
  const amt = (v) => parseMoney(v)?.amount ?? 0;
  // 轉出／調貨的金額
  const goods = rows.reduce((a, r) => a + (Number(r.qty) || 0) * amt(r.price), 0);
  const owesUs = mode === "out" || dir === "give";
  const goodsSign = owesUs ? -1 : 1; // 倉庫少、對方欠我們 → 負數；倉庫多、我們欠對方 → 正數
  const freightSign = freightBy === "them" ? 1 : -1;
  const net = Math.round((goodsSign * goods + freightSign * amt(freight) - (mode === "out" ? amt(fee) : 0)) * 100) / 100;
  const total = Math.abs(net);
  // 大小調換的金額
  const unit = amt(price);
  const outTotal = pairs.reduce((a, x) => a + (Number(x.outQty) || 0), 0);
  const inTotal = pairs.reduce((a, x) => a + (Number(x.inQty) || 0), 0);
  const diff = Math.round((inTotal - outTotal) * unit);

  async function saveRows() {
    const ok = rows.filter((r) => Number(r.qty) > 0);
    if (!date || !sup) return setErr("請選擇日期和對象。");
    if (ok.length === 0) return setErr("請填包數（大於 0）。");
    if (rows.some((r) => r.qty !== "" && !(Number(r.qty) > 0))) return setErr("包數請填大於 0 的數字。");
    if (ok.some((r) => parseMoney(r.price) === null || amt(r.price) < 0)) return setErr("單價看不懂，請檢查。");
    if (parseMoney(freight || "0") === null || parseMoney(fee || "0") === null) return setErr("運費或手續費看不懂，請檢查。");
    setErr(null);
    const sign = goodsSign;
    const what = mode === "out" ? `轉給${supName}` : dir === "give" ? `借給${supName}` : `跟${supName}借`;
    const ok2 = await run(async () => {
      const lines = ok.map((r) => ({ item_id: r.item, quantity: sign * Number(r.qty), unit_price: amt(r.price), note: what }));
      if (amt(freight) > 0) lines.push({ item_id: await feeItemId(t, "freight"), quantity: freightSign, unit_price: amt(freight), note: freightBy === "them" ? `${supName}代墊運費` : `我們付的運費，${supName}要還` });
      if (mode === "out" && amt(fee) > 0) lines.push({ item_id: await feeItemId(t, "fee"), quantity: -1, unit_price: amt(fee), note: `${what}（手續費）` });
      const desc = ok.map((r) => `${short(r.item)} ${r.qty} 包`).join("、") + (amt(freight) > 0 ? (freightBy === "them" ? `；${supName}代墊運費 ${money(amt(freight))}` : `；運費 ${money(amt(freight))} 由${supName}出`) : "") + (mode === "out" && amt(fee) > 0 ? `；手續費 ${money(amt(fee))}` : "");
      const head = mode === "out" ? `${OUT_NOTE}：給${supName} ` : `${LEND_NOTE}：${dir === "give" ? `借給${supName}` : `跟${supName}借`} `;
      const p = { id: null, order_date: date, supplier_id: sup, paid_account_id: null, paid_fee: 0, note: [head + desc, note.trim()].filter(Boolean).join("；"), lines };
      await db.rpc("save_purchase", { p });
      t.reload?.();
    }, mode === "out" ? "已記錄轉出" : "已記錄調貨");
    if (ok2) goBack("/purchases");
  }
  async function saveSwap() {
    const ok = pairs.filter((x) => Number(x.outQty) > 0 || Number(x.inQty) > 0);
    if (!date || !sup) return setErr("請選擇日期和供應商。");
    if (ok.length === 0) return setErr("請填換出去和換回來的包數。");
    if (ok.some((x) => Number(x.outQty) < 0 || Number(x.inQty) < 0)) return setErr("包數不要填負數。");
    if (ok.some((x) => Number(x.outQty) > 0 && Number(x.inQty) > 0 && x.outItem === x.inItem)) return setErr("換出去和換回來是同一種，請檢查。");
    if (parseMoney(price) === null || unit < 0) return setErr("每包價格看不懂，請檢查。");
    setErr(null);
    const lines = ok.flatMap((x) => [
      ...(Number(x.outQty) > 0 ? [{ item_id: x.outItem, quantity: -Number(x.outQty), unit_price: unit, note: `換給${supName}` }] : []),
      ...(Number(x.inQty) > 0 ? [{ item_id: x.inItem, quantity: Number(x.inQty), unit_price: unit, note: `從${supName}換回來` }] : []),
    ]);
    const desc = ok.map((x) => `${short(x.outItem)} ${x.outQty || 0} 包 → ${short(x.inItem)} ${x.inQty || 0} 包`).join("、");
    const p = { id: null, order_date: date, supplier_id: sup, paid_account_id: null, paid_fee: 0, note: [`${SWAP_NOTE}：${desc}`, note.trim()].filter(Boolean).join("；"), lines };
    if (await run(() => db.rpc("save_purchase", { p }), "已記錄大小調換")) goBack("/purchases");
  }
  const sel = (value, onChange, label) => (
    <select className="field min-w-0" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
  const qty = (value, onChange, label) => (
    <input className="field tnum min-w-0 text-center text-lg font-bold" inputMode="decimal" aria-label={label} placeholder="包數" value={value} onChange={(e) => onChange(e.target.value)} />
  );
  const dirBtn = (v, label, sub) => (
    <button type="button" aria-pressed={dir === v} onClick={() => setDir(v)}
      className={cx("min-h-14 rounded-xl border-[2.5px] px-3 py-2 text-left", dir === v ? "border-flesh bg-flesh-soft" : "border-line bg-card")}>
      <div className="font-bold">{label}</div><div className="text-xs text-muted">{sub}</div>
    </button>
  );
  return (
    <Page title="轉出／調貨" backTo="/purchases">
      <Segmented className="mb-3" value={mode} options={MODES} onChange={(v) => { setMode(v); setErr(null); }} />
      <p className="mb-3 px-1 text-sm text-muted">
        {mode === "out" ? "我們先進貨、先付錢，再把幾包轉給對方：倉庫會少，對方欠我們（地瓜錢＋運費＋手續費）。"
          : mode === "lend" ? "跟對方互相借地瓜：借給對方 → 倉庫少、對方欠我們；跟對方借 → 倉庫多、我們欠對方。"
          : "換出去幾包、換回來幾包（例如大換中），用同一個單價；包數一樣就不用付錢。"}
      </p>
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="日期"><input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={mode === "out" ? "轉給誰" : "跟誰"}>
            <select className="field" value={sup} onChange={(e) => setSup(e.target.value)}>
              {t.suppliers.filter((x) => x.is_active || x.id === sup).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
        </div>
        {mode === "lend" && (
          <div className="mt-1 grid grid-cols-2 gap-2">
            {dirBtn("give", `借給${supName}`, "倉庫少、對方欠我們")}
            {dirBtn("take", `跟${supName}借`, "倉庫多、我們欠對方")}
          </div>
        )}
      </Card>
      {mode !== "swap" ? (
        <>
          <Section title="地瓜">
            <Card>
              {rows.map((r, i) => (
                <div key={i} className="mb-3 border-b border-line pb-3 last:mb-0 last:border-b-0 last:pb-0">
                  <div className="mb-2 grid grid-cols-[1fr_6rem] gap-2">{sel(r.item, (v) => setRow(i, { item: v, price: "" }), "地瓜種類")}{qty(r.qty, (v) => setRow(i, { qty: v }), "包數")}</div>
                  <div className="grid grid-cols-[1fr_auto] items-center gap-3">
                    <MoneyInput compact value={r.price} placeholder="每包單價" onChange={(v) => setRow(i, { price: v })} />
                    <span className="tnum font-bold">{money((Number(r.qty) || 0) * amt(r.price))}</span>
                  </div>
                  {rows.length > 1 && <button className="mt-2 text-sm font-bold text-muted" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>移除</button>}
                </div>
              ))}
              <Btn kind="ghost" onClick={() => setRows((rs) => [...rs, newRow()])}>＋加一種</Btn>
            </Card>
          </Section>
          <Card className="mb-4">
            <div className={cx("grid gap-3", mode === "out" ? "grid-cols-2" : "grid-cols-1")}>
              <Field label="運費（選填）"><MoneyInput compact value={freight} placeholder="0" onChange={setFreight} /></Field>
              {mode === "out" && <Field label="手續費（選填）"><MoneyInput compact value={fee} placeholder="0" onChange={setFee} /></Field>}
            </div>
            {amt(freight) > 0 && (
              <Field label="運費是誰付的" hint={`${freightBy === "them" ? `${supName}先幫我們付，會從${supName}要付的錢扣掉` : `我們先付，${supName}要還我們`}。運費成本請在三峽那張進貨單的「另外付的運費」填，這裡只記誰要還誰`}>
                <Segmented
                  value={freightBy}
                  onChange={setFreightBy}
                  options={[
                    { value: "them", label: `${supName}代墊` },
                    { value: "us", label: "我們付的" },
                  ]}
                />
              </Field>
            )}
            <div className="rounded-xl bg-sunk p-3">
              <div className="tnum text-sm text-muted">
                地瓜 {money(goods)}
                {amt(freight) > 0 ? `${freightSign * goodsSign < 0 ? "－" : "＋"}運費 ${money(amt(freight))}` : ""}
                {mode === "out" && amt(fee) > 0 ? `＋手續費 ${money(amt(fee))}` : ""}
              </div>
              <div className={cx("tnum text-lg font-bold", net < 0 ? "text-leaf" : "text-warn")}>
                {net < 0 ? `${supName}欠我們 ${money(total)}` : `我們欠${supName} ${money(total)}`}
              </div>
              <div className="text-xs text-muted">記在「供應商帳款」，之後可以在{supName}的逐筆明細按「結清」。</div>
            </div>
            <Field label="備註（選填）" className="mb-0 mt-3"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </Card>
        </>
      ) : (
        <>
          <Section title="怎麼換">
            <Card>
              {pairs.map((x, i) => (
                <div key={i} className="mb-3 border-b border-line pb-3 last:mb-0 last:border-b-0 last:pb-0">
                  <div className="mb-1 text-sm font-bold text-skin">換出去（倉庫少）</div>
                  <div className="mb-3 grid grid-cols-[1fr_6rem] gap-2">{sel(x.outItem, (v) => setPair(i, { outItem: v }), "換出去的品項")}{qty(x.outQty, (v) => setPair(i, { outQty: v }), "換出去幾包")}</div>
                  <div className="mb-1 text-sm font-bold text-leaf">換回來（倉庫多）</div>
                  <div className="grid grid-cols-[1fr_6rem] gap-2">{sel(x.inItem, (v) => setPair(i, { inItem: v }), "換回來的品項")}{qty(x.inQty, (v) => setPair(i, { inQty: v }), "換回來幾包")}</div>
                  {pairs.length > 1 && <button className="mt-2 text-sm font-bold text-muted" onClick={() => setPairs((ps) => ps.filter((_, k) => k !== i))}>移除這組</button>}
                </div>
              ))}
              <Btn kind="ghost" onClick={() => setPairs((ps) => [...ps, newPair()])}>＋再換一組</Btn>
            </Card>
          </Section>
          <Card className="mb-4">
            <Field label="每包算多少錢" hint="預設是換出去那種最近一次的進貨價；兩邊用同一個價格">
              <MoneyInput compact value={price} onChange={setPrice} />
            </Field>
            <div className="rounded-xl bg-sunk p-3">
              <div className="tnum">給{supName} <b>{num(outTotal)}</b> 包、換回 <b>{num(inTotal)}</b> 包</div>
              <div className={diff === 0 ? "font-bold text-leaf" : "font-bold text-warn"}>
                {diff === 0 ? "包數一樣，不用付錢" : diff > 0 ? `多拿 ${num(inTotal - outTotal)} 包 → 欠${supName} ${money(diff)}（記在供應商帳款）` : `少拿 ${num(outTotal - inTotal)} 包 → ${supName}欠你 ${money(-diff)}（記在供應商帳款）`}
              </div>
            </div>
            <Field label="備註（選填）" className="mb-0 mt-3"><input className="field" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </Card>
        </>
      )}
      {err && <p role="alert" className="mb-3 font-bold text-warn">{err}</p>}
      <Btn kind="primary" big className="w-full" onClick={mode === "swap" ? saveSwap : saveRows} disabled={saving}>
        {saving ? "儲存中…" : mode === "out" ? "儲存轉出" : mode === "lend" ? "儲存調貨" : "儲存調換"}
      </Btn>
    </Page>
  );
}

function SupplierBalances() {
  let e = useQuery(
    () =>
      db.select("v_supplier_balances", {
        order: "name",
      }),
    []
  );
  return (
    <QueryView
      q={e}
      loadingText="載入供應商帳款中…"
      empty={(t) => {
        if (t.length === 0) {
          return <Empty text="還沒有供應商" />;
        }
        return null;
      }}
    >
      {(t) => (
        <>
          <List className="mb-4">
            {t.map((a) => {
              let n = Number(a.purchased) - Number(a.paid);
              return (
                <Row
                  key={a.supplier_id}
                  label={a.name}
                  sub={`\u9032\u8CA8 ${money(a.purchased)}\u30FB\u5DF2\u4ED8 ${money(a.paid)}`}
                  value={
                    n > 0.5 ? (
                      <span className="font-bold text-warn">欠 {money(n)}</span>
                    ) : n < -0.5 ? (
                      <span className="font-bold text-warn">對方欠我們 {money(-n)}</span>
                    ) : (
                      <Badge tone="leaf">已結清</Badge>
                    )
                  }
                  onClick={() => navigate(`/purchases/supplier/${a.supplier_id}`)}
                />
              );
            })}
          </List>
          <p className="px-1 text-sm text-muted">
            點供應商可以看逐筆明細（每張進貨單、每筆付款）。付款：首頁「＋支出」→ 上方選「付款」→ 付供應商。
          </p>
        </>
      )}
    </QueryView>
  );
}

function A2Component() {
  let e = useStore();
  let { run } = useSaver();
  let a = useRemove();
  let [n, setN] = React.useState(() => (window.location.hash.includes("count=1") ? "count" : null));
  let [s, setS] = React.useState(null);
  let o = useQuery(async () => {
    let [h, adj] = await Promise.all([
      db.select("v_inventory", {
        order: "sort_order",
      }),
      db.select("inventory_adjustments", {
        where: [isNull("deleted_at")],
        order: "adj_date.desc,created_at.desc",
        limit: 30,
      }),
    ]);
    return {
      inv: h,
      adj,
    };
  }, []);
  let c = String(e.settings.inventory_start_date ?? "");
  let [b, setB] = React.useState({
    date: today_(),
    values: {},
    itemId: "",
    qty: "",
    reason: "waste",
    note: "",
  });
  async function d() {
    let v = (o.data?.inv ?? []).filter((p) => b.values[p.item_id] !== undefined && b.values[p.item_id] !== "");
    let _ = await Promise.all(
      v.map((p) =>
        db
          .rpc("last_purchase_price", {
            p_item: p.item_id,
          })
          .catch(() => Number(e.item(p.item_id)?.default_price ?? 0))
      )
    );
    let u = v
      .map((p, g) => ({
        adj_date: b.date,
        item_id: p.item_id,
        quantity: Math.round((Number(b.values[p.item_id]) - Number(p.on_hand)) * 100) / 100,
        reason: "count",
        note: "盤點",
        unit_cost: Number(_[g]) || 0,
      }))
      .filter((p) => p.quantity !== 0);
    if (v.length === 0) {
      setN(null);
      return;
    }
    // 跟系統一樣也算盤點過（記下日期，首頁才不會一直提醒）
    let ok = await run(async () => {
      if (u.length) await db.insert("inventory_adjustments", u);
      await saveSetting(LAST_COUNT_KEY, b.date);
      return true;
    }, u.length ? "已更新庫存" : "盤點完成，跟系統一樣 ✓");
    if (ok) {
      setN(null);
      o.reload();
      e.reload?.();
    }
  }
  async function r() {
    let h = Number(b.qty);
    if (!b.itemId || !h) {
      return;
    }
    let quantity = s && b.reason === "count" ? h : b.reason === "bonus" ? Math.abs(h) : -Math.abs(h);
    let _ = {
      adj_date: b.date,
      item_id: b.itemId,
      quantity,
      reason: b.reason,
      note: b.note || null,
    };
    if (
      await run(() => {
        if (s) {
          return db.update("inventory_adjustments", _, [eq("id", s.id)]);
        }
        return db.insert("inventory_adjustments", _);
      })
    ) {
      setN(null);
      setS(null);
      o.reload();
    }
  }
  function y(h) {
    setS(h);
    setB({
      ...b,
      date: h.adj_date,
      itemId: h.item_id,
      qty: String(h.reason === "count" ? Number(h.quantity) : Math.abs(Number(h.quantity))),
      reason: h.reason,
      note: h.note ?? "",
    });
    setN("adjust");
  }
  return (
    <>
      <QueryView q={o} loadingText="載入庫存中…">
        {(h) => (
          <>
            <div className="mb-3 grid grid-cols-3 gap-2">
              {h.inv.map((v) => (
                <Card key={v.item_id} className="text-center">
                  <div className="font-bold">{v.short_name ?? v.name}</div>
                  <div className={`tnum text-3xl font-bold ${Number(v.on_hand) < 1 ? "text-warn" : ""}`}>
                    {num(v.on_hand)}
                  </div>
                  <div className="text-sm text-muted">{v.unit}</div>
                </Card>
              ))}
            </div>
            <p className="mb-4 px-1 text-sm text-muted">
              庫存 = {c ? `${c} \u8D77\u7684` : ""}進貨 − 每日實際烤 − 調出 ± 調整。地瓜成本依先進先出計算。
            </p>
            <div className="mb-6 flex gap-2">
              <Btn
                kind="primary"
                className="flex-1"
                onClick={() => {
                  setB({
                    ...b,
                    values: {},
                  });
                  setN("count");
                }}
              >
                盤點
              </Btn>
              <Btn
                className="flex-1"
                onClick={() => {
                  setS(null);
                  setB({
                    ...b,
                    itemId: h.inv[0]?.item_id ?? "",
                    qty: "",
                    reason: "waste",
                    note: "",
                  });
                  setN("adjust");
                }}
              >
                報廢／其他調整
              </Btn>
            </div>
            <StockLedger start={c} />
            <Section title="最近的調整">
              {h.adj.length === 0 ? (
                <Empty text="還沒有庫存調整" />
              ) : (
                <List>
                  {h.adj.map((v) => (
                    <Row
                      key={v.id}
                      onClick={() => y(v)}
                      label={`${shortDate(v.adj_date)}\u3000${e.item(v.item_id)?.name}`}
                      sub={`${ADJ_REASON_LABELS[v.reason]}${v.note ? `\u30FB${v.note}` : ""}`}
                      value=<span className={`tnum font-bold ${v.quantity < 0 ? "text-skin" : "text-leaf"}`}>
                        {v.quantity > 0 ? "+" : ""}
                        {num(v.quantity)}
                      </span>
                    />
                  ))}
                </List>
              )}
            </Section>
          </>
        )}
      </QueryView>
      <Sheet open={n === "count"} onClose={() => setN(null)} title="盤點：倉庫實際剩幾包">
        <Field label="日期">
          <input
            type="date"
            className="field"
            value={b.date}
            onChange={(h) =>
              setB({
                ...b,
                date: h.target.value,
              })
            }
          />
        </Field>
        <p className="mb-3 text-sm text-muted">填倉庫實際數到的包數，下面會馬上算出跟系統差多少。沒數的留空白就好。</p>
        {(o.data?.inv ?? []).map((h) => (
          <Field
            key={h.item_id}
            label={`${h.name}\uFF08\u7CFB\u7D71\uFF1A${num(h.on_hand)}\uFF09`}
            hint={(() => {
              let v = b.values[h.item_id];
              if (v === undefined || v === "" || isNaN(Number(v))) return undefined;
              let diff = Math.round((Number(v) - Number(h.on_hand)) * 100) / 100;
              if (diff === 0) return "✓ 跟系統一樣";
              let price = Number(e.item(h.item_id)?.default_price ?? 0);
              return `${diff > 0 ? "多" : "少"} ${num(Math.abs(diff))} 包${price ? `（約 ${money(Math.abs(diff) * price)}）` : ""}，存檔後會記一筆盤差`;
            })()}
          >
            <input
              className="field tnum text-lg"
              inputMode="decimal"
              placeholder="實際包數"
              value={b.values[h.item_id] ?? ""}
              onChange={(v) =>
                setB({
                  ...b,
                  values: {
                    ...b.values,
                    [h.item_id]: v.target.value,
                  },
                })
              }
            />
          </Field>
        ))}
        <Btn kind="primary" big className="w-full" onClick={d}>
          儲存盤點
        </Btn>
        <button
          type="button"
          className="mt-3 w-full text-center text-sm font-bold text-muted underline"
          onClick={async () => {
            let cur = Number(settingOf(e, COUNT_DAYS_KEY, 7)) || 7;
            let v = window.prompt("幾天提醒盤點一次？", String(cur));
            let days = Math.round(Number(v));
            if (!v || !(days >= 1)) return;
            if (await run(() => saveSetting(COUNT_DAYS_KEY, days), `改成每 ${days} 天提醒`)) e.reload?.();
          }}
        >
          ⏰ 每 {Number(settingOf(e, COUNT_DAYS_KEY, 7)) || 7} 天提醒盤點一次（按這裡修改）
        </button>
      </Sheet>
      <Sheet
        open={n === "adjust"}
        onClose={() => {
          setN(null);
          setS(null);
        }}
        title={s ? "修改庫存調整" : "庫存調整"}
      >
        <Field label="原因">
          <select
            className="field"
            value={b.reason}
            onChange={(h) =>
              setB({
                ...b,
                reason: h.target.value,
              })
            }
          >
            {(s?.reason === "count"
              ? ["count", "waste", "family", "bonus", "other"]
              : ["waste", "family", "bonus", "other"]
            ).map((h) => (
              <option key={h} value={h}>
                {ADJ_REASON_LABELS[h]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="品項">
          <select
            className="field"
            value={b.itemId}
            onChange={(h) =>
              setB({
                ...b,
                itemId: h.target.value,
              })
            }
          >
            {(o.data?.inv ?? []).map((h) => (
              <option key={h.item_id} value={h.item_id}>
                {h.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="包數"
          hint={
            b.reason === "count"
              ? "盤點差額：正數 = 增加，負數 = 減少"
              : b.reason === "bonus"
              ? "會增加庫存（成本 $0）"
              : "會減少庫存；報廢會算進地瓜成本"
          }
        >
          <input
            className="field tnum text-lg"
            inputMode="decimal"
            value={b.qty}
            onChange={(h) =>
              setB({
                ...b,
                qty: h.target.value,
              })
            }
          />
        </Field>
        <Field label="日期">
          <input
            type="date"
            className="field"
            value={b.date}
            onChange={(h) =>
              setB({
                ...b,
                date: h.target.value,
              })
            }
          />
        </Field>
        <Field label="備註（選填）">
          <input
            className="field"
            value={b.note}
            onChange={(h) =>
              setB({
                ...b,
                note: h.target.value,
              })
            }
          />
        </Field>
        <Btn kind="primary" big className="w-full" onClick={r}>
          儲存
        </Btn>
        {s && (
          <Btn
            kind="danger"
            className="mt-3 w-full"
            onClick={() =>
              a(
                `\u78BA\u5B9A\u8981\u522A\u9664\u9019\u7B46\u5EAB\u5B58\u8ABF\u6574\uFF08${
                  e.item(s.item_id)?.name
                } ${num(s.quantity)}\uFF09\u55CE\uFF1F`,
                () => db.softDelete("inventory_adjustments", s.id),
                () => {
                  setN(null);
                  setS(null);
                  o.reload();
                }
              )
            }
          >
            刪除這筆調整
          </Btn>
        )}
      </Sheet>
    </>
  );
}

function SettleSheet({ target, supplier, onClose, onDone }) {
  let t = useStore();
  let { saving, run } = useSaver();
  let refund = target ? target.remaining < 0 : false;
  let [f, setF] = React.useState({});
  React.useEffect(() => {
    if (target) {
      let first = t.accounts.find((x) => x.is_active && x.is_business && x.kind === "cash") ?? t.accounts.find((x) => x.is_active);
      setF({ date: today_(), amount: String(Math.abs(target.remaining)), accountId: first?.id ?? "" });
    }
  }, [target]);
  if (!target) return null;
  let amt = parseMoney(f.amount ?? "").amount;
  let save = async () => {
    if (!(amt > 0)) return;
    if (
      await run(
        () =>
          db.insert("transactions", {
            txn_date: f.date,
            type: "payment",
            amount: amt,
            account_id: f.accountId || null,
            payment_kind: refund ? "supplier_refund" : "supplier",
            supplier_id: supplier.id,
            purchase_order_id: target.id,
            source: "manual",
            description: `${refund ? "收回貨款" : "結清貨款"}：${supplier.name} ${shortDate(target.date)}`,
          }),
        refund ? "已記收款" : "已結清"
      )
    ) {
      onDone();
    }
  };
  return (
    <Sheet open onClose={onClose} title={refund ? `${supplier.name} 還我們錢` : `付清這筆給 ${supplier.name}`}>
      <p className="mb-3 text-sm text-muted">
        {shortDate(target.date)} {target.title}・這筆{refund ? "對方還欠" : "還沒付"} <b>{money(Math.abs(target.remaining))}</b>
      </p>
      <Field label="日期">
        <input type="date" className="field" value={f.date ?? ""} onChange={(e) => setF({ ...f, date: e.target.value })} />
      </Field>
      <Field label="金額" hint="只收／付一部分也可以，改小一點就好">
        <MoneyInput value={f.amount ?? ""} onChange={(v) => setF({ ...f, amount: v })} />
      </Field>
      <Field label={refund ? "錢收進哪個帳戶" : "從哪個帳戶付"}>
        <AccountSelect value={f.accountId ?? ""} onChange={(v) => setF({ ...f, accountId: v })} allowEmpty={refund ? "（沒有收到錢，例如互相抵掉）" : "（沒有動到帳戶，例如扣抵）"} />
      </Field>
      <Btn kind="primary" className="mt-2 w-full" disabled={saving || !(amt > 0)} onClick={save}>
        {refund ? `記下收到 ${money(amt)}` : `記下付了 ${money(amt)}`}
      </Btn>
    </Sheet>
  );
}

function FreightDefault({ supplier }) {
  let t = useStore();
  let { run } = useSaver();
  let map = settingOf(t, FREIGHT_KEY, {});
  let cur = Number(map[supplier.id] ?? 0);
  let edit = async () => {
    let v = window.prompt(`跟${supplier.name}進貨，每包預設另外付多少運費？（0 = 沒有）`, cur ? String(cur) : "");
    if (v == null) return;
    let n = Number(String(v).replace(/[^\d.]/g, "")) || 0;
    let next = { ...map };
    if (n > 0) next[supplier.id] = n;
    else delete next[supplier.id];
    if (await run(() => saveSetting(FREIGHT_KEY, next), "已更新預設運費")) t.reload?.();
  };
  return (
    <button type="button" onClick={edit} className="mt-3 flex w-full items-center justify-between rounded-xl bg-sunk px-3 py-2 text-left text-sm">
      <span>預設每包運費</span>
      <b className="tnum">{cur ? `${money(cur)} ✏️` : "沒有 ✏️"}</b>
    </button>
  );
}

// 對帳單文字（傳 LINE 給對方核對）
function statementText({ name, rows, picked, prices, adv, useAdv, advTx, net, t }) {
  let price = (l) => {
    let p = prices[l.id];
    return p == null ? Number(l.unit_price) : parseMoney(p)?.amount ?? Number(l.unit_price);
  };
  let lineText = (r) =>
    r.raw
      .map((l) => {
        let it = t.item(l.item_id);
        let q = Math.abs(Number(l.quantity));
        return `　${shortDate(r.date)} ${it?.short_name ?? it?.name ?? ""} ${num(q)}${it?.track_inventory === false ? "" : " 包"} × ${money(price(l))} = ${money(q * price(l))}`;
      })
      .join("\n");
  let sel = rows.filter((r) => picked.has(r.id));
  let owe = sel.filter((r) => r.owe > 0);
  let due = sel.filter((r) => r.owe < 0);
  let out = [`🍠 對帳單：${name}（${shortDate(today_())}）`];
  if (owe.length) {
    out.push("", `【我們欠${name}】`, ...owe.map(lineText), `　小計 ${money(owe.reduce((x, r) => x + r.owe, 0))}`);
  }
  if (useAdv && adv > 0.5) {
    let left = adv;
    let items = [];
    for (let x of advTx) {
      if (left < 0.5) break;
      let amt = Math.min(Number(x.amount), left);
      left -= amt;
      items.push(`　${shortDate(x.txn_date)} ${x.description || t.cat?.(x.category_id)?.name || t.categories.find((c) => c.id === x.category_id)?.name || "代墊"} ${money(amt)}`);
    }
    out.push("", `【${name}代墊】`, ...items.reverse(), `　小計 ${money(adv)}`);
  }
  if (due.length) {
    out.push("", `【${name}欠我們】`, ...due.map(lineText), `　小計 ${money(due.reduce((x, r) => x - r.owe, 0))}`);
  }
  out.push("", "━━━━━━━━", Math.abs(net) < 0.5 ? "剛好互抵，不用收付錢" : net < 0 ? `${name}要付我們 ${money(-net)}` : `我們要付${name} ${money(net)}`);
  return out.join("\n");
}

async function shareText(text, toast) {
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return;
    }
  } catch (e) {
    if (e?.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast?.("已複製對帳單，可以貼到 LINE");
  } catch {
    window.prompt("複製下面的對帳單：", text);
  }
}

function SettleAllSheet({ supplier, orders, adv, advTx = [], onClose, onDone }) {
  let t = useStore();
  let { toast } = useFeedback();
  let { saving, run } = useSaver();
  let [picked, setPicked] = React.useState(() => new Set(orders.map((o) => o.id)));
  let [useAdv, setUseAdv] = React.useState(adv > 0.5);
  let [prices, setPrices] = React.useState({});
  let [date, setDate] = React.useState(today_());
  let [acct, setAcct] = React.useState("");
  let rows = orders.map((o) => {
    let total = o.raw.reduce((x, l) => x + Number(l.amount), 0);
    let newTotal = o.raw.reduce((x, l) => {
      let p = prices[l.id];
      let price = p == null ? Number(l.unit_price) : parseMoney(p)?.amount ?? Number(l.unit_price);
      return x + Number(l.quantity) * price;
    }, 0);
    return { ...o, owe: Math.round((o.remaining + newTotal - total) * 100) / 100 };
  });
  let sel = rows.filter((r) => picked.has(r.id));
  let weOwe = sel.filter((r) => r.owe > 0).reduce((x, r) => x + r.owe, 0) + (useAdv ? adv : 0);
  let theyOwe = sel.filter((r) => r.owe < 0).reduce((x, r) => x - r.owe, 0);
  let net = Math.round((weOwe - theyOwe) * 100) / 100;
  let name = supplier.name || "對方";
  let changed = Object.entries(prices)
    .map(([line_id, v]) => ({ line_id, unit_price: parseMoney(v)?.amount }))
    .filter((x) => x.unit_price != null && sel.some((r) => r.raw.some((l) => l.id === x.line_id && Number(l.unit_price) !== x.unit_price)));
  let toggle = (id) => {
    let s2 = new Set(picked);
    s2.has(id) ? s2.delete(id) : s2.add(id);
    setPicked(s2);
  };
  let save = async () => {
    if (
      await run(
        () =>
          db.rpc("settle_supplier", {
            p: {
              supplier_id: supplier.id,
              date,
              account_id: Math.abs(net) >= 0.5 ? acct : null,
              include_advance: useAdv,
              order_ids: sel.map((r) => r.id),
              prices: changed,
            },
          }),
        "已對帳結清"
      )
    ) {
      onDone();
    }
  };
  let section = (title, list) =>
    list.length > 0 && (
      <>
        <div className="mb-1 mt-3 text-sm font-bold text-muted">{title}</div>
        {list.map((r) => (
          <div key={r.id} className={cx("mb-2 rounded-xl border border-line p-2.5", !picked.has(r.id) && "opacity-50")}>
            <label className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <input type="checkbox" className="h-5 w-5 accent-[var(--color-flesh)]" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                <b>{shortDate(r.date)}</b>
                <span className="text-sm text-muted">{r.title}</span>
              </span>
              <b className={cx("tnum", r.owe < 0 ? "text-leaf" : "text-warn")}>{money(Math.abs(r.owe))}</b>
            </label>
            {picked.has(r.id) &&
              r.raw
                .filter((l) => t.item(l.item_id)?.track_inventory !== false || Number(l.unit_price))
                .map((l) => (
                  <div key={l.id} className="mt-1.5 grid grid-cols-[1fr_6.5rem] items-center gap-2 pl-7 text-sm">
                    <span className="text-muted">
                      {t.item(l.item_id)?.short_name ?? t.item(l.item_id)?.name} {num(Math.abs(Number(l.quantity)))} 包 ×
                    </span>
                    <MoneyInput
                      compact
                      value={prices[l.id] ?? String(Number(l.unit_price))}
                      onChange={(v) => setPrices({ ...prices, [l.id]: v })}
                    />
                  </div>
                ))}
          </div>
        ))}
      </>
    );
  return (
    <Sheet open onClose={onClose} title={`跟${name}對帳結清`}>
      <p className="text-sm text-muted">勾選要一起結清的單。單價可以直接改（例如漲價忘了改），總數會馬上重算。</p>
      {section(`我們欠${name}`, rows.filter((r) => r.owe > 0))}
      {adv > 0.5 && (
        <label className={cx("mb-2 flex items-center justify-between rounded-xl border border-line p-2.5", !useAdv && "opacity-50")}>
          <span className="flex items-center gap-2">
            <input type="checkbox" className="h-5 w-5 accent-[var(--color-flesh)]" checked={useAdv} onChange={() => setUseAdv(!useAdv)} />
            <b>{name}代墊的錢</b>
          </span>
          <b className="tnum text-warn">{money(adv)}</b>
        </label>
      )}
      {section(`${name}欠我們`, rows.filter((r) => r.owe < 0))}
      <div className="tnum my-3 rounded-xl bg-sunk p-3 text-sm">
        <div className="flex justify-between">
          <span>我們欠{name}{useAdv && adv > 0.5 ? "（含代墊）" : ""}</span>
          <span>{money(weOwe)}</span>
        </div>
        <div className="flex justify-between">
          <span>{name}欠我們</span>
          <span>−{money(theyOwe)}</span>
        </div>
        <div className="mt-1.5 flex justify-between border-t border-line pt-1.5 text-lg font-bold">
          <span>{Math.abs(net) < 0.5 ? "剛好互抵" : net < 0 ? `${name}要付我們` : `我們要付${name}`}</span>
          <span className={net < 0 ? "text-leaf" : "text-warn"}>{money(Math.abs(net))}</span>
        </div>
      </div>
      <Btn
        className="mb-3 w-full"
        onClick={() => shareText(statementText({ name, rows, picked, prices, adv, useAdv, advTx, net, t }), toast)}
      >
        📤 傳對帳單給{name}核對
      </Btn>
      <Field label="日期">
        <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {Math.abs(net) >= 0.5 && (
        <Field label={net < 0 ? "錢收進哪個帳戶" : "從哪個帳戶付"}>
          <AccountSelect value={acct} onChange={setAcct} />
        </Field>
      )}
      <Btn
        kind="primary"
        className="mt-1 w-full"
        disabled={saving || (sel.length === 0 && !(useAdv && adv > 0.5)) || (Math.abs(net) >= 0.5 && !acct)}
        onClick={save}
      >
        {Math.abs(net) < 0.5 ? "確認互抵結清" : net < 0 ? `確認收到 ${money(-net)}` : `確認付了 ${money(net)}`}
      </Btn>
      <p className="mt-2 text-sm text-muted">
        存檔後勾選的每一筆都會變成「✓ 已結清」，互抵的部分不會動到帳戶，帳戶只記實際收／付的 {money(Math.abs(net))}。
        {changed.length > 0 && ` 改過的 ${changed.length} 個單價會一起存進進貨單。`}
      </p>
    </Sheet>
  );
}

function SupplierDetail({ id }) {
  let t = useStore();
  let a = t.supplier(id);
  let [settle, setSettle] = React.useState(null);
  let n = useQuery(async () => {
    let payerId = t.supplier(id)?.payer_id ?? null;
    let advTx = [];
    let [l, pays, st, adv] = await Promise.all([
      db.select("purchase_orders", {
        where: [isNull("deleted_at"), eq("supplier_id", id)],
        order: "order_date,created_at",
      }),
      db.select("transactions", {
        where: [isNull("deleted_at"), eq("supplier_id", id), eq("type", "payment")],
        order: "txn_date,created_at",
      }),
      db.select("v_purchase_order_status", {
        where: [eq("supplier_id", id)],
      }),
      payerId ? db.select("v_advance_balances", { where: [eq("payer_id", payerId)] }) : Promise.resolve([]),
      payerId
        ? db.select("transactions", { where: [isNull("deleted_at"), eq("payer_id", payerId), eq("is_advance", true)], order: "txn_date.desc,created_at.desc", limit: 30 })
        : Promise.resolve([]),
    ]).then((r) => {
      advTx = r[4];
      return r.slice(0, 4);
    });
    let i = l.length
      ? await db.select("purchase_lines", {
          where: [
            isNull("deleted_at"),
            inList(
              "purchase_order_id",
              l.map((o) => o.id)
            ),
          ],
        })
      : [];
    return {
      orders: l,
      pays,
      lines: i,
      st,
      adv: adv[0] ? Math.max(0, Math.round((Number(adv[0].advanced) - Number(adv[0].repaid)) * 100) / 100) : 0,
      advTx,
    };
  }, [id]);
  let [settleAll, setSettleAll] = React.useState(() => window.location.hash.includes("settle=1"));
  let [viewPhoto, setViewPhoto] = React.useState(null);
  let { run: runUndo } = useSaver();
  let { confirm: confirmUndo } = useFeedback();
  // 取消結清：把指定給這張單的付款／收款刪掉（帳戶的錢會跟著退回），這張單回到「還沒結清」
  let undoSettle = async (m) => {
    // 進貨單上勾「已經付清」自動產生的付款（source = purchase）要在進貨單裡關掉，不在這裡刪
    let linked = (n.data?.pays ?? []).filter((x) => x.purchase_order_id === m.id && x.source !== "purchase");
    if (!linked.length) return;
    let lines = linked
      .map((x) => `・${shortDate(x.txn_date)} ${x.payment_kind === "supplier_refund" ? "收" : "付"} ${money(x.amount)}（${x.account_id ? t.acct(x.account_id)?.name ?? "" : "抵扣"}）`)
      .join("\n");
    if (!(await confirmUndo(`取消 ${shortDate(m.date)} 這筆的結清？\n會刪掉下面這些收付款，帳戶金額會跟著改回去：\n${lines}\n\n刪掉後帳戶明細就不會再有這幾筆，要重新按「結清」或「對帳結清」。`))) return;
    if (await runUndo(() => Promise.all(linked.map((x) => db.softDelete("transactions", x.id))), "已取消結清")) {
      n.reload();
      t.reload?.();
    }
  };
  let [onlyOpen, setOnlyOpen] = React.useState(() => {
    try {
      return localStorage.getItem("supplier_only_open") === "1";
    } catch {
      return false;
    }
  });
  return (
    <Page title={`${a?.name ?? "供應商"} \u9010\u7B46\u660E\u7D30`} backTo="/purchases/suppliers">
      <QueryView q={n} loadingText="載入明細中…">
        {(l) => {
          let s = [
            ...l.orders.map((m) => {
              let d = l.lines
                .filter((y) => y.purchase_order_id === m.id)
                .sort((y, h) => (t.item(y.item_id)?.sort_order ?? 0) - (t.item(h.item_id)?.sort_order ?? 0));
              let r = d.reduce((acc, item) => acc + Number(item.amount), 0);
              let st = l.st.find((y) => y.purchase_order_id === m.id);
              let remaining = st ? Math.round((Number(st.total) - Number(st.paid)) * 100) / 100 : r;
              return {
                id: m.id,
                photo: m.attachment_url ?? null,
                raw: d,
                remaining,
                status: st?.status ?? (Math.abs(r) < 0.5 ? "paid" : r < 0 ? "receivable" : "unpaid"),
                created: m.created_at,
                kind: "order",
                amount: r,
                date: m.order_date,
                title: r < 0 ? (m.note?.startsWith("調貨") ? "調貨給阿基" : "轉出・對方要付") : "進貨",
                note: m.note,
                href: `/purchases/order/${m.id}`,
                lines: d.map((y) => {
                  let h = t.item(y.item_id)?.short_name ?? t.item(y.item_id)?.name ?? "";
                  let v = Number(y.quantity);
                  return `${h} ${v < 0 ? "−" : ""}${num(Math.abs(v))} \u5305${
                    Number(y.unit_price) ? ` @${money(y.unit_price)}` : "（免費補）"
                  }${y.note ? `\u30FB${y.note}` : ""}`;
                }),
              };
            }),
            ...l.pays.map((m) => ({
              date: m.txn_date,
              created: m.created_at,
              kind: "pay",
              amount: m.payment_kind === "supplier_refund" ? Number(m.amount) : -Number(m.amount),
              title: m.payment_kind === "supplier_refund" ? `收回貨款${m.account_id ? `（${t.acct(m.account_id)?.name ?? ""}）` : "（抵扣）"}` : `\u4ED8\u6B3E${m.account_id ? `\uFF08${t.acct(m.account_id)?.name ?? ""}\uFF09` : "（抵扣）"}`,
              lines: [],
              note: m.description || m.note,
              href: `/entry/${m.id}`,
            })),
          ].sort((m, d) => m.date.localeCompare(d.date) || m.created.localeCompare(d.created));
          let bal = 0;
          let o = s.map((m) => {
            bal = Math.round((bal + m.amount) * 100) / 100;
            return {
              ...m,
              bal,
            };
          });
          let c = s.filter((m) => m.kind === "order").reduce((acc, item) => acc + item.amount, 0);
          let b = -s.filter((m) => m.kind === "pay").reduce((acc, item) => acc + item.amount, 0);
          return (
            <>
              <Card className="mb-4">
                {(() => {
                  // 用每張單「還沒結清」的金額來看，比總進貨／總付款好懂
                  let open = o.filter((m) => m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5);
                  let weOwe = open.filter((m) => m.remaining > 0).reduce((x, m) => x + m.remaining, 0) + (l.adv > 0.5 ? l.adv : 0);
                  let theyOwe = open.filter((m) => m.remaining < 0).reduce((x, m) => x - m.remaining, 0);
                  let net = Math.round((weOwe - theyOwe) * 100) / 100;
                  return (
                    <>
                      <div className="text-sm text-muted">
                        {Math.abs(net) < 0.5 ? (open.length ? "兩邊剛好互抵" : "全部結清") : net < 0 ? `${a?.name ?? "對方"}要付我們` : `我們要付${a?.name ?? "對方"}`}
                      </div>
                      <div className={cx("figure text-[2.25rem] leading-tight", Math.abs(net) < 0.5 ? "text-leaf" : net < 0 ? "text-leaf" : "text-warn")}>
                        {Math.abs(net) < 0.5 && !open.length ? "✓ $0" : money(Math.abs(net))}
                      </div>
                      {(weOwe > 0.5 || theyOwe > 0.5) && (
                        <div className="tnum mt-1 flex flex-wrap gap-x-4 text-sm text-muted">
                          <span>
                            我們欠 <b className="text-ink">{money(weOwe)}</b>
                          </span>
                          <span>
                            {a?.name ?? "對方"}欠 <b className="text-ink">{money(theyOwe)}</b>
                          </span>
                          <span>還沒結清 {open.length} 筆</span>
                        </div>
                      )}
                      <div className="mt-1 text-xs text-muted">
                        累計進貨 {money(c)}・累計付款 {money(b)}
                      </div>
                    </>
                  );
                })()}
                {l.adv > 0.5 && (
                  <div className="mt-3 flex justify-between rounded-xl bg-sunk px-3 py-2 text-sm">
                    <span>{a?.name}先幫我們代墊（還沒還）</span>
                    <b className="tnum text-warn">{money(l.adv)}</b>
                  </div>
                )}
                <FreightDefault supplier={a ?? { id, name: "" }} />
                {(o.some((m) => m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5) || l.adv > 0.5) && (
                  <Btn kind="primary" className="mt-3 w-full" onClick={() => setSettleAll(true)}>
                    🤝 對帳結清
                  </Btn>
                )}
              </Card>
              {o.length > 0 && (
                <Segmented
                  className="mb-3"
                  value={onlyOpen ? "open" : "all"}
                  onChange={(v) => {
                    setOnlyOpen(v === "open");
                    try {
                      localStorage.setItem("supplier_only_open", v === "open" ? "1" : "");
                    } catch {}
                  }}
                  options={[
                    { value: "all", label: "全部明細" },
                    { value: "open", label: `只看沒結清（${o.filter((m) => m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5).length}）` },
                  ]}
                />
              )}
              {o.length === 0 ? (
                <Empty text="還沒有進貨或付款" />
              ) : onlyOpen && !o.some((m) => m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5) ? (
                <Empty text="全部都結清了 ✓" />
              ) : (
                <div className="overflow-hidden rounded-2xl bg-card">
                  {[...o].reverse().filter((m) => !onlyOpen || (m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5)).map((m, d) => (
                    <div
                      key={d}
                      role="button"
                      tabIndex={0}
                      onClick={() => m.href && navigate(m.href)}
                      className={`tnum block w-full cursor-pointer border-b border-line px-4 py-3 text-left last:border-b-0 active:bg-sunk ${
                        m.kind === "pay" ? "bg-leaf-soft/40" : ""
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span>
                          <span className="text-sm text-muted">{shortDate(m.date)}</span> <b>{m.title}</b>
                          {isPhoto(m.photo) && (
                            <button
                              type="button"
                              aria-label="看收據"
                              className="ml-1"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewPhoto(m.photo);
                              }}
                            >
                              📎
                            </button>
                          )}
                          {m.kind === "order" && m.status === "paid" && (
                            <span className="ml-1.5 align-middle">
                              <Badge tone="leaf">✓ 已結清</Badge>
                            </span>
                          )}
                          {m.kind === "order" && l.pays.some((x) => x.purchase_order_id === m.id && x.source !== "purchase") && (
                            <button
                              type="button"
                              className="ml-2 align-middle text-sm font-bold text-muted underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                undoSettle(m);
                              }}
                            >
                              ↩ 取消結清
                            </button>
                          )}
                        </span>
                        <span className={`font-bold ${m.amount < 0 ? "text-leaf" : ""}`}>
                          {m.amount < 0 ? "−" : "+"}
                          {money(Math.abs(m.amount))}
                        </span>
                      </div>
                      {m.lines.map((r, y) => (
                        <div key={y} className="text-sm text-muted">
                          {r}
                        </div>
                      ))}
                      {m.note && <div className="text-sm text-muted">{m.note}</div>}
                      {m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5 ? (
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-warn">
                            {m.remaining < 0 ? `${a?.name ?? "對方"}還欠我們 ${money(-m.remaining)}` : `這筆還沒付 ${money(m.remaining)}`}
                          </span>
                          <Btn
                            kind="primary"
                            className="shrink-0 !min-h-9 !px-4 !py-1 text-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSettle(m);
                            }}
                          >
                            {m.remaining < 0 ? "收款結清" : "付款結清"}
                          </Btn>
                        </div>
                      ) : (
                        <div className={`mt-0.5 text-right text-sm ${m.bal > 0.5 ? "text-warn" : "text-muted"}`}>
                          累計{m.bal < -0.5 ? `對方欠 ${money(-m.bal)}` : `欠 ${money(m.bal)}`}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-2 px-1 text-sm text-muted">
                最新的在最上面。+ 是進貨（欠款增加），− 是付款或轉出給對方（欠款減少）。要跟對方一次算清楚，按上面「對帳結清」；只結一筆，按那筆的「結清」。結錯了按「↩ 取消結清」重來。點任何一筆（包括付款、收款）都可以打開修改帳戶、金額或刪除。
              </p>
              <PhotoView src={viewPhoto} onClose={() => setViewPhoto(null)} />
              {settleAll && (
                <SettleAllSheet
                  supplier={a ?? { id, name: "" }}
                  orders={o.filter((m) => m.kind === "order" && m.status !== "paid" && Math.abs(m.remaining) >= 0.5)}
                  adv={l.adv}
                  advTx={l.advTx}
                  onClose={() => setSettleAll(false)}
                  onDone={() => {
                    setSettleAll(false);
                    n.reload();
                    t.reload?.();
                  }}
                />
              )}
              <SettleSheet target={settle} supplier={a ?? { id, name: "" }} onClose={() => setSettle(null)} onDone={() => { setSettle(null); n.reload(); }} />
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}
