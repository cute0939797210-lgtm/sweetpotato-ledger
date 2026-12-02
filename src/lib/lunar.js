// 農曆日期（台灣用的是東經 120 度、UTC+8 的朔日）
// 朔日用 Meeus《Astronomical Algorithms》第 49 章算（誤差約數秒）；
// 月份編號（含閏月）借用瀏覽器內建的中國曆，取「這個農曆月的月中」那天來看，避開邊界誤差。
const rad = Math.PI / 180;
function newMoonJDE(k) {
  const T = k / 1236.85;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = (2.5534 + 29.1053567 * k - 0.0000014 * T * T - 0.00000011 * T ** 3) * rad;
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T ** 3 - 0.000000058 * T ** 4) * rad;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T ** 3 + 0.000000011 * T ** 4) * rad;
  const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T ** 3) * rad;
  jde +=
    -0.4072 * Math.sin(Mp) + 0.17241 * E * Math.sin(M) + 0.01608 * Math.sin(2 * Mp) + 0.01039 * Math.sin(2 * F) +
    0.00739 * E * Math.sin(Mp - M) - 0.00514 * E * Math.sin(Mp + M) + 0.00208 * E * E * Math.sin(2 * M) -
    0.00111 * Math.sin(Mp - 2 * F) - 0.00057 * Math.sin(Mp + 2 * F) + 0.00056 * E * Math.sin(2 * Mp + M) -
    0.00042 * Math.sin(3 * Mp) + 0.00042 * E * Math.sin(M + 2 * F) + 0.00038 * E * Math.sin(M - 2 * F) -
    0.00024 * E * Math.sin(2 * Mp - M) - 0.00017 * Math.sin(Om) - 0.00007 * Math.sin(Mp + 2 * M) +
    0.00004 * Math.sin(2 * Mp - 2 * F) + 0.00004 * Math.sin(3 * M) + 0.00003 * Math.sin(Mp + M - 2 * F) +
    0.00003 * Math.sin(2 * Mp + 2 * F) - 0.00003 * Math.sin(Mp + M + 2 * F) + 0.00003 * Math.sin(Mp - M + 2 * F) -
    0.00002 * Math.sin(Mp - M - 2 * F) - 0.00002 * Math.sin(3 * Mp + M) + 0.00002 * Math.sin(4 * Mp);
  const A = [
    [299.77, 0.107408, -0.009173], [251.88, 0.016321], [251.83, 26.651886], [349.42, 36.412478], [84.66, 18.206239],
    [141.74, 53.303771], [207.14, 2.453732], [154.84, 7.30686], [34.52, 27.261239], [207.19, 0.121824],
    [291.34, 1.844379], [161.72, 24.198154], [239.56, 25.513099], [331.55, 3.592518],
  ];
  const C = [0.000325, 0.000165, 0.000164, 0.000126, 0.00011, 0.000062, 0.00006, 0.000056, 0.000047, 0.000042, 0.00004, 0.000037, 0.000035, 0.000023];
  A.forEach((a, i) => { jde += C[i] * Math.sin((a[0] + a[1] * k + (a[2] ?? 0) * T * T) * rad); });
  return jde;
}
// JDE（力學時）→ 台灣日期字串；ΔT 約 70 秒
const jdeToTaipeiDate = (jde) => new Date((jde - 2440587.5) * 86400000 - 70000 + 8 * 3600000).toISOString().slice(0, 10);
const dayNum = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
const addDays = (d, n) => new Date((dayNum(d) + n) * 86400000).toISOString().slice(0, 10);
let icu;
try {
  icu = new Intl.DateTimeFormat("zh-TW-u-ca-chinese", { timeZone: "UTC", month: "numeric", day: "numeric" });
} catch {
  icu = null;
}
const cache = new Map();
// 回傳 { month: 1–12, leap: bool, day: 1–30, monthDays: 29|30 }
export function lunarDate(d) {
  if (cache.has(d)) return cache.get(d);
  const jd = dayNum(d) + 2440587.5;
  let k = Math.floor((jd - 2451550.09766) / 29.530588861) + 1;
  let start;
  for (;;) {
    start = jdeToTaipeiDate(newMoonJDE(k));
    if (start <= d) break;
    k--;
  }
  let next = jdeToTaipeiDate(newMoonJDE(k + 1));
  while (next <= d) { k++; start = next; next = jdeToTaipeiDate(newMoonJDE(k + 1)); }
  let r = null;
  if (icu) {
    const m = icu.formatToParts(new Date(addDays(start, 14) + "T00:00:00Z")).find((p) => p.type === "month")?.value ?? "";
    r = { month: Number(m.replace(/\D/g, "")), leap: m.includes("閏"), day: dayNum(d) - dayNum(start) + 1, monthDays: dayNum(next) - dayNum(start) };
  }
  cache.set(d, r);
  return r;
}
export const LUNAR_MONTHS = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "臘"];
const DAY_NAMES = ["初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十", "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];
export const lunarLabel = (m, d) => `${LUNAR_MONTHS[m - 1]}月${DAY_NAMES[d - 1]}`;
