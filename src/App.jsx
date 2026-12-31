import * as React from "react";
import { today_ } from "./lib/format.js";
import * as ReactDOM from "react-dom/client";
import { OfflineBar } from "./components/OfflineBar.jsx";
import { FeedbackProvider, cx } from "./components/ui.jsx";
import { useRoute } from "./lib/router.js";
import { StoreProvider, useStore } from "./lib/store.jsx";
import { auth, getConfig } from "./lib/supabase.js";
import { Accounts } from "./pages/Accounts.jsx";
import { Daily } from "./pages/Daily.jsx";
import { Entry, Transactions } from "./pages/Entry.jsx";
import { Home } from "./pages/Home.jsx";
import { LoginForm, SetupForm } from "./pages/Login.jsx";
import { Personal } from "./pages/Personal.jsx";
import { PortionCost } from "./pages/PortionCost.jsx";
import { Purchases } from "./pages/Purchases.jsx";
import { Reconcile } from "./pages/Reconcile.jsx";
import { Reports } from "./pages/Reports.jsx";
import { Settings } from "./pages/Settings.jsx";
import { StallMonth } from "./pages/StallMonth.jsx";
import { WarehouseRent } from "./pages/WarehouseRent.jsx";
import { YearEnd } from "./pages/YearEnd.jsx";

const NAV_ITEMS = [
  {
    href: "#/",
    key: "",
    label: "首頁",
    icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  },
  {
    href: "#/daily",
    key: "daily",
    label: "記帳",
    icon: "M5 3h11l3 3v15H5zM8 9h8M8 13h8M8 17h5",
  },
  {
    href: "#/purchases",
    key: "purchases",
    label: "進貨",
    icon: "M3 7h18l-2 12H5zM8 7V5a4 4 0 0 1 8 0v2",
  },
  {
    href: "#/accounts",
    key: "accounts",
    label: "帳戶",
    icon: "M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18",
  },
  {
    href: "#/reports",
    key: "reports",
    label: "報表",
    icon: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  },
  {
    href: "#/personal",
    key: "personal",
    desktopOnly: true,
    label: "個人",
    icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  },
  {
    href: "#/more",
    key: "more",
    mobileOnly: true,
    label: "更多",
    icon: "M5 12h.01M12 12h.01M19 12h.01M4 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0zM11 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0zM18 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0z",
  },
  {
    href: "#/settings",
    key: "settings",
    desktopOnly: true,
    label: "設定",
    icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  },
];

// 「更多」：依用途分組，同一個功能只出現一次
const MORE_GROUPS = [
  {
    title: "帳務",
    links: [
      { href: "#/purchases/suppliers", icon: "🤝", label: "供應商帳款", hint: "跟阿基、三峽對帳結清" },
      { href: "#/purchases/stock", icon: "📦", label: "庫存・盤點", hint: "倉庫剩幾包、盤點" },
      { href: "#/reconcile", icon: "🅿️", label: "停車・加油對帳", hint: "跟悠遊卡、信用卡帳單逐筆核對" },
      { href: "#/personal", icon: "👤", label: "個人", hint: "家庭收入、生活開銷、薪水" },
    ],
  },
  {
    title: "分析",
    links: [
      { href: "#/reports/year?v=overview", icon: "📈", label: "年度成績", hint: "全年淨利、最賺的市場、成本率、營收分析" },
      { href: "#/stall-month", icon: "🧾", label: "每月攤位收支明細表", hint: "各攤位賺多少，下載 Excel 或存 PDF" },
      { href: "#/portion-cost", icon: "🧮", label: "每份成本・漲價試算", hint: "漲價後每份要賣多少" },
    ],
  },
  {
    title: "規劃與設定",
    links: [
      { href: "#/settings/markets", icon: "📅", label: "攤位月曆・生日", hint: "出攤、租金、國定假日" },
      { href: "#/settings", icon: "⚙️", label: "設定", hint: "分類、市場、備份、外觀、大字" },
    ],
  },
];

function More() {
  let t = today_();
  let md = t.slice(5);
  let yy = md >= "12-20" ? t.slice(0, 4) : md <= "01-31" ? String(Number(t.slice(0, 4)) - 1) : null;
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4">
      <h1 className="mb-4 text-[1.6rem] font-bold">更多</h1>
      {yy && (
        <a href={`#/year-end?y=${yy}`} className="press mb-5 flex items-center gap-3 rounded-2xl bg-flesh-soft p-4 text-flesh-ink">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-flesh text-xl text-on-flesh" aria-hidden>
            📋
          </span>
          <span className="flex-1">
            <span className="block font-bold">跨年檢查：{Number(yy) + 1} 開帳前</span>
            <span className="block text-sm">盤點、貨款、代墊、對帳、備份</span>
          </span>
          <span aria-hidden>›</span>
        </a>
      )}
      {MORE_GROUPS.map((g) => (
        <section key={g.title} className="mb-5">
          <h2 className="mb-2 px-1 text-sm font-bold text-muted">{g.title}</h2>
          <div className="overflow-hidden rounded-2xl bg-card">
            {g.links.map((x) => (
              <a key={x.href} href={x.href} className="flex min-h-16 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0 active:bg-sunk">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sunk text-xl" aria-hidden>
                  {x.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{x.label}</span>
                  <span className="block truncate text-sm text-muted">{x.hint}</span>
                </span>
                <span className="text-muted" aria-hidden>
                  ›
                </span>
              </a>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function BottomNav({ active }) {
  return (
    <nav
      aria-label="主選單"
      className="safe-bottom fixed inset-x-0 bottom-0 z-40 print:hidden border-t border-line bg-card/95 backdrop-blur md:inset-y-0 md:left-0 md:right-auto md:w-56 md:border-r md:border-t-0 md:pt-6"
    >
      <div className="hidden px-6 pb-6 text-xl font-extrabold tracking-tight md:block">🍠 地瓜營運</div>
      <ul className="mx-auto flex max-w-lg md:max-w-none md:flex-col md:gap-1 md:px-3">
        {NAV_ITEMS.map((t) => {
          // 手機：個人、設定收進「更多」
          let a = t.key === active || (t.key === "more" && ["more", "personal", "settings"].includes(active));
          return (
            <li key={t.key} className={cx("flex-1", t.desktopOnly && "hidden md:block", t.mobileOnly && "md:hidden")}>
              <a
                href={t.href}
                aria-current={a ? "page" : undefined}
                className={cx(
                  "group flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-bold md:min-h-12 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-base",
                  a ? "text-flesh-ink md:bg-flesh-soft" : "text-muted"
                )}
              >
                <span
                  className={cx(
                    "flex h-8 w-14 items-center justify-center rounded-full transition-colors md:h-auto md:w-auto md:bg-transparent",
                    a ? "bg-flesh-soft" : "group-active:bg-sunk"
                  )}
                >
                <svg
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={a ? 2.4 : 1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d={t.icon} />
                </svg>
                </span>
                {t.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Shell() {
  let route = useRoute();
  let t = useStore();
  let [a, n] = route.parts;
  let l;
  if (t.loading && t.categories.length === 0) {
    l = <div className="flex min-h-[60vh] items-center justify-center text-muted">載入營運資料中…</div>;
  } else if (t.error && t.categories.length === 0) {
    l = (
      <div className="mx-auto max-w-md p-6">
        <div role="alert" className="rounded-2xl bg-warn-soft p-5 text-warn">
          <p className="mb-3 font-bold">{t.error}</p>
          <button
            className="font-bold underline"
            onClick={() => {
              t.reload();
            }}
          >
            重新載入
          </button>
          <span className="mx-2">·</span>
          <a className="font-bold underline" href="#/settings/connection">
            檢查連線設定
          </a>
        </div>
      </div>
    );
  } else {
    switch (a) {
      case "more":
        l = <More />;
        break;
      case "daily":
        l = <Daily route={route} />;
        break;
      case "entry":
        l = <Entry route={route} />;
        break;
      case "transactions":
        l = <Transactions route={route} />;
        break;
      case "purchases":
        l = <Purchases route={route} />;
        break;
      case "reports":
        l = <Reports route={route} />;
        break;
      case "accounts":
        l = <Accounts route={route} />;
        break;
      case "settings":
        l = <Settings route={route} />;
        break;
      case "personal":
        l = <Personal route={route} />;
        break;
      case "warehouse-rent":
        l = <WarehouseRent route={route} />;
        break;
      case "reconcile":
        l = <Reconcile route={route} />;
        break;
      case "stall-month":
        l = <StallMonth route={route} />;
        break;
      case "year-end":
        l = <YearEnd route={route} />;
        break;
      case "portion-cost":
        l = <PortionCost />;
        break;
      default:
        l = <Home />;
    }
  }
  let active =
    a === "entry" && route.query.get("book") === "personal"
      ? "personal"
      : a === "entry" || a === "transactions"
      ? "daily"
      : a === "reconcile"
      ? "accounts"
      : a === "stall-month" || a === "portion-cost"
      ? "reports"
      : a === "year-end" || a === "warehouse-rent"
      ? "more"
      : a ?? "";
  return (
    <div className="min-h-dvh md:pl-56 print:pl-0">
      <OfflineBar />
      <main key={route.path + (n ?? "")}>{l}</main>
      <BottomNav active={active} />
    </div>
  );
}

function App() {
  let [e, setE] = React.useState(auth.session);
  let [a, setA] = React.useState(!!getConfig());
  React.useEffect(() => auth.onChange(setE), []);
  return (
    <FeedbackProvider>
      {a ? (
        e ? (
          <StoreProvider>
            <Shell />
          </StoreProvider>
        ) : (
          <SetupForm onReset={() => setA(false)} />
        )
      ) : (
        <LoginForm onDone={() => setA(true)} />
      )}
    </FeedbackProvider>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ("serviceWorker" in navigator && location.protocol === "https:") {
  let e = !!navigator.serviceWorker.controller;
  let t = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (e && !t) {
      t = true;
      location.reload();
    }
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js", {
        updateViaCache: "none",
      })
      .then((a) => {
        let n = () => {
          if (document.visibilityState === "visible") {
            a.update().catch(() => {});
          }
        };
        document.addEventListener("visibilitychange", n);
        setInterval(n, 1800 * 1000);
      })
      .catch(() => {});
  });
}
