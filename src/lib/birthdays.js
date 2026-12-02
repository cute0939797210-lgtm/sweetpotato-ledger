import { db, eq } from "./supabase.js";
import { lunarDate } from "./lunar.js";

// 家人生日，每年自動出現在月曆上。存在 app_settings（換手機也看得到）
// 每筆：{ id, name, cal: "solar" 國曆 | "lunar" 農曆, m, d }
export const BIRTHDAY_KEY = "family_birthdays";

export const birthdaysOf = (store) => (Array.isArray(store.settings?.[BIRTHDAY_KEY]) ? store.settings[BIRTHDAY_KEY] : []);

const isLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function birthdaysOn(list, date) {
  if (!list.length) return [];
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10));
  let lunar;
  return list.filter((b) => {
    if (b.cal === "lunar") {
      lunar ??= lunarDate(date);
      if (!lunar || lunar.leap || lunar.month !== b.m) return false;
      // 農曆三十生日，遇到小月（只有 29 天）就在廿九過
      return lunar.day === b.d || (b.d === 30 && lunar.monthDays === 29 && lunar.day === 29);
    }
    if (b.m === 2 && b.d === 29 && !isLeapYear(y)) return m === 2 && d === 28;
    return b.m === m && b.d === d;
  });
}

export async function saveBirthdays(list) {
  const rows = await db.select("app_settings", { where: [eq("key", BIRTHDAY_KEY)], limit: 1 });
  if (rows[0]) await db.update("app_settings", { value: list, deleted_at: null }, [["id", `eq.${rows[0].id}`]]);
  else await db.insert("app_settings", { key: BIRTHDAY_KEY, value: list });
}
