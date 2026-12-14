import * as React from "react";

// 拍收據：壓成小張 JPEG（最長邊 1000px），存成文字放在 attachment_url
async function compress(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = bad;
      i.src = url;
    });
    const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.6);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const isPhoto = (v) => typeof v === "string" && v.startsWith("data:image/");

export function PhotoView({ src, onClose }) {
  if (!src) return null;
  return (
    <div role="dialog" aria-label="收據" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-3" onClick={onClose}>
      <img src={src} alt="收據" className="max-h-full max-w-full rounded-lg" />
      <button type="button" className="absolute right-3 top-3 h-11 w-11 rounded-full bg-white/90 text-xl font-bold" aria-label="關閉">
        ×
      </button>
    </div>
  );
}

export function PhotoAttach({ value, onChange, label = "收據照片（選填）" }) {
  const ref = React.useRef(null);
  const [busy, setBusy] = React.useState(false);
  const [big, setBig] = React.useState(false);
  const has = isPhoto(value);
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[0.95rem] font-bold">{label}</div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          try {
            onChange(await compress(f));
          } catch {
            alert("照片讀不到，請再拍一次。");
          } finally {
            setBusy(false);
          }
        }}
      />
      {has ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setBig(true)} className="overflow-hidden rounded-xl border border-line">
            <img src={value} alt="收據" className="h-20 w-20 object-cover" />
          </button>
          <div className="flex flex-col gap-1 text-sm font-bold">
            <button type="button" className="text-left underline" onClick={() => ref.current?.click()}>
              重拍
            </button>
            <button type="button" className="text-left text-muted underline" onClick={() => onChange(null)}>
              拿掉照片
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => ref.current?.click()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-line font-bold text-muted active:bg-sunk"
        >
          📷 {busy ? "處理中…" : "拍收據／選照片"}
        </button>
      )}
      {big && <PhotoView src={value} onClose={() => setBig(false)} />}
    </div>
  );
}
