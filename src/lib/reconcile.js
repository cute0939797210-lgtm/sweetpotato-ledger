// 帳戶對帳紀錄：從帳戶備註裡找「YYYY-MM-DD 對存摺／盤點」那幾行
export function lastReconciled(account) {
  let notes = account?.notes ?? "";
  let dates = [...notes.matchAll(/(\d{4}-\d{2}-\d{2}) (?:對存摺|盤點)/g)].map((m) => m[1]);
  return dates.sort().at(-1) ?? null;
}

export const daysSince = (d, today) => (d ? Math.round((Date.parse(today) - Date.parse(d)) / 86400000) : null);

// 要提醒對帳的帳戶：郵局 + 金庫現金
export const RECONCILE_EVERY = { cash: 14, post: 30, bank: 30 };
export function reconcileTargets(store) {
  let list = [];
  let cash = store.acct?.(store.cashAccountId);
  if (cash) list.push(cash);
  let post = store.acctByCode?.("POST");
  if (post && post.id !== cash?.id) list.push(post);
  return list.filter((a) => a.is_active !== false);
}
