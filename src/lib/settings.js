import { db, eq } from "./supabase.js";

// app_settings 的通用存法（換手機也在）
export async function saveSetting(key, value) {
  const rows = await db.select("app_settings", { where: [eq("key", key)], limit: 1 });
  if (rows[0]) await db.update("app_settings", { value, deleted_at: null }, [["id", `eq.${rows[0].id}`]]);
  else await db.insert("app_settings", { key, value });
}

export const settingOf = (store, key, fallback) => {
  const v = store.settings?.[key];
  return v === undefined || v === null ? fallback : v;
};

// 各供應商預設每包運費 { supplierId: 60 }
export const FREIGHT_KEY = "supplier_freight_per_pack";
// 常用進貨 [{ id, label, supplier_id, lines: [{ item_id, quantity }] }]
export const PRESETS_KEY = "purchase_presets";
// 幾天提醒盤點一次
export const COUNT_DAYS_KEY = "stock_count_every_days";
// 最近一次盤點的日期（跟系統一樣、沒有盤差也會記）
export const LAST_COUNT_KEY = "stock_last_count_date";
