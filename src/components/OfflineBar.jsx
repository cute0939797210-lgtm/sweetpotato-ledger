import * as React from "react";
import { flushOutbox, offline } from "../lib/supabase.js";
import { useStore } from "../lib/store.jsx";
import { useFeedback } from "./ui.jsx";

// 沒網路時：記的帳先存在手機，有網路自動上傳
export function OfflineBar() {
  const t = useStore();
  const { toast, confirm } = useFeedback();
  const [list, setList] = React.useState(() => offline.list());
  const [online, setOnline] = React.useState(() => navigator.onLine !== false);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const off = offline.onChange(setList);
    const flush = async () => {
      if (!offline.list().some((j) => !j.failed)) return;
      const n = await flushOutbox().catch(() => 0);
      if (n > 0) {
        toast(`已上傳 ${n} 筆離線記的帳`);
        t.reload?.();
      }
    };
    const up = () => {
      setOnline(true);
      flush();
    };
    const down = () => setOnline(false);
    const queued = () => toast("沒有網路，這筆先存在手機，有網路會自動上傳");
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    window.addEventListener("sp:queued", queued);
    const timer = setInterval(flush, 30000);
    flush();
    return () => {
      off();
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.removeEventListener("sp:queued", queued);
      clearInterval(timer);
    };
  }, []);
  const pending = list.filter((j) => !j.failed);
  const failed = list.filter((j) => j.failed);
  if (online && !list.length) return null;
  return (
    <div className="sticky top-0 z-30 print:hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`flex w-full items-center gap-2 px-4 py-2 text-left text-sm font-bold ${failed.length ? "bg-warn-soft text-warn" : "bg-flesh-soft text-flesh-ink"}`}
      >
        <span aria-hidden>{online ? (failed.length ? "⚠️" : "⏳") : "📴"}</span>
        <span className="flex-1">
          {!online && "沒有網路，看到的是上次的資料。"}
          {pending.length > 0 && `${pending.length} 筆先存在手機，${online ? "上傳中…" : "有網路會自動上傳"}`}
          {failed.length > 0 && ` ${failed.length} 筆上傳失敗，按這裡看`}
        </span>
      </button>
      {open && list.length > 0 && (
        <div className="max-h-72 overflow-auto border-b border-line bg-card px-4 py-2 text-sm">
          {list.map((j) => (
            <div key={j.id} className="flex items-center gap-2 border-b border-line py-1.5 last:border-0">
              <span className="flex-1">
                {new Date(j.at).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}・{j.path.split("?")[0].replace("rpc/", "")}
                {j.failed && <span className="block text-warn">{j.failed}</span>}
              </span>
              {j.failed && (
                <button
                  type="button"
                  className="font-bold underline"
                  onClick={async () => {
                    if (await confirm("放棄這筆沒上傳成功的資料？")) offline.save(offline.list().filter((x) => x.id !== j.id));
                  }}
                >
                  放棄
                </button>
              )}
              {j.failed && (
                <button
                  type="button"
                  className="font-bold underline"
                  onClick={() => {
                    offline.save(offline.list().map((x) => (x.id === j.id ? { ...x, failed: undefined } : x)));
                    flushOutbox().then(() => t.reload?.());
                  }}
                >
                  重試
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
