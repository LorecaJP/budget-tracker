// 税金の計算（CLAUDE.md §12「画面の設計の決定版」税金）。純粋関数だけ（テスト：tax.test.ts）。金額は円。
//   年末調整＝毎月引かれた所得税 − 1年分の所得税。明細がある月は明細の額、無い月は収入の見込み（低め／いつも通り／高め）から出す。
//   税の決まりは年で変わる：RULES に年ごとに足す（無い年は、それより前で一番新しい年の決まりを使う）。
import { monthKey } from './allocation'

export type Scenario = 0 | 1 | 2          // 低め / いつも通り / 高め
export type TaxKind = 'base' | 'jan' | 'mar' | 'jul' | 'sep' | 'total' | 'insurance'
export interface TaxInput { year: number; kind: TaxKind; low: number | null; normal: number | null; high: number | null; actual: number | null; none: boolean }
// ある人の、ひと月の明細の合計
export interface PayMonth { month: string; salary: number; bonus: number; commute: number | null; si: number; tax: number; resident: number }
export interface TaxData { yuuki: PayMonth[]; emi: PayMonth[]; inputs: TaxInput[] }

interface YearRule { basic: (income: number) => number; salaryDeduction: (gross: number) => number }
// 660万円までは、4,000円ごとの表で決まる（年収を4,000円の倍数に切り下げてから計算）
const sal2026 = (g: number) => { const a = g > 2_200_000 && g < 6_600_000 ? Math.floor(g / 4000) * 4000 : g; return g - a + (a <= 2_200_000 ? 740_000 : a <= 3_600_000 ? a * 0.3 + 80_000 : a <= 6_600_000 ? a * 0.2 + 440_000 : a <= 8_500_000 ? a * 0.1 + 1_100_000 : 1_950_000) }
const RULES: Record<number, YearRule> = {
  // 2026・2027年：基礎控除 62万円＋特例42万円（合計所得489万円以下）
  2026: { basic: i => (i <= 4_890_000 ? 1_040_000 : i <= 6_550_000 ? 670_000 : 620_000), salaryDeduction: sal2026 },
  // 2028年から：特例が終わる予定。決まったら直す
  2028: { basic: () => 620_000, salaryDeduction: sal2026 },
}
export function ruleOf(year: number): YearRule {
  const ys = Object.keys(RULES).map(Number).sort((a, b) => a - b)
  return RULES[ys.filter(y => y <= year).pop() ?? ys[0]]
}
const SPOUSE = 380_000, SPOUSE_RES = 330_000, BASIC_RES = 430_000, RECON = 1.021   // 復興特別所得税
const BANDS: [number, number, number][] = [[1_950_000, .05, 0], [3_300_000, .1, 97_500], [6_950_000, .2, 427_500], [9_000_000, .23, 636_000], [18_000_000, .33, 1_536_000], [Infinity, .4, 2_796_000]]
export function incomeTax(x: number): { tax: number; rate: number } {
  const [, rate, d] = BANDS.find(b => x <= b[0])!
  return { tax: Math.max(0, x * rate - d), rate }
}
// 毎月引かれる所得税：その月の額が1年続くとみなす
export function withheld(year: number, monthly: number, si: number, spouse: number): number {
  return incomeTax(Math.max(0, (monthly - si) * 12 - ruleOf(year).salaryDeduction(monthly * 12) - 620_000 - spouse)).tax / 12 * RECON
}

export const COMMISSION: Record<number, TaxKind> = { 1: 'jan', 7: 'jul' }
export const BONUS: Record<number, TaxKind> = { 3: 'mar', 9: 'sep' }
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2) }
const payOf = (d: TaxData, month: string) => d.yuuki.find(p => p.month === month)
const commuteOf = (d: TaxData, p: PayMonth) => p.commute ?? d.yuuki.filter(x => x.commute != null).sort((a, b) => (a.month < b.month ? 1 : -1))[0]?.commute ?? 0
export const taxablePay = (d: TaxData, p: PayMonth) => Math.max(0, p.salary - commuteOf(d, p))
const inputOf = (d: TaxData, year: number, kind: TaxKind) => d.inputs.find(i => i.year === year && i.kind === kind)

// ふだんの月の給料（歩合の月を除いた、直近12回の真ん中。交通費は除く）
export function usualBase(d: TaxData): number {
  return median(d.yuuki.filter(p => p.salary > 0 && !COMMISSION[Number(p.month.slice(5))]).sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, 12).map(p => taxablePay(d, p)))
}
// 入れていない時の見込み：低め・いつも通り・高め。歩合の低めは0円、ほかは前の実際の額
export function defaults(d: TaxData, year: number, kind: TaxKind): [number, number, number] {
  const base = usualBase(d)
  if (kind === 'base') return [base, base, base]
  const m = kind === 'jan' ? 1 : kind === 'jul' ? 7 : 0
  if (m) {
    const p = d.yuuki.filter(p => p.salary > 0 && Number(p.month.slice(5)) === m && p.month < monthKey(year, m)).sort((a, b) => (a.month < b.month ? 1 : -1))[0]
    const v = p ? Math.max(0, taxablePay(d, p) - base) : 0
    return [0, v, v]
  }
  const b = d.yuuki.filter(p => p.bonus > 0 && p.month < monthKey(year, kind === 'mar' ? 3 : 9)).sort((a, b) => (a.month < b.month ? 1 : -1))[0]?.bonus ?? 0
  return [b, b, b]
}
export function valuesOf(d: TaxData, year: number, kind: TaxKind): [number, number, number] {
  const i = inputOf(d, year, kind), z = defaults(d, year, kind)
  return [i?.low ?? z[0], i?.normal ?? z[1], i?.high ?? z[2]]
}
// 画面に出す額：明細か手入力の実際があれば sure
export function amountOf(d: TaxData, year: number, kind: TaxKind, sc: Scenario): { amount: number; sure: boolean; none: boolean } {
  const i = inputOf(d, year, kind)
  const m = { jan: 1, jul: 7, mar: 3, sep: 9 }[kind as string] ?? 0
  const p = m ? payOf(d, monthKey(year, m)) : undefined
  if (p && BONUS[m] && p.bonus > 0) return { amount: p.bonus, sure: true, none: false }
  if (p && COMMISSION[m] && p.salary > 0) return { amount: Math.max(0, taxablePay(d, p) - valuesOf(d, year, 'base')[1]), sure: true, none: false }
  if (i?.actual != null) return { amount: i.actual, sure: true, none: false }
  if (i?.none) return { amount: 0, sure: true, none: true }
  return { amount: valuesOf(d, year, kind)[sc], sure: false, none: false }
}

export interface TaxResult {
  gross: number; si: number; withheld: number; tax: number
  diff: number                  // ＋は戻る、−は払う
  furusato: number              // ふるさと納税の上限
  resident: number              // 次の年の6月からの住民税（毎月）
}
const r100 = (x: number) => Math.round(x / 100) * 100
const insRes = (ins: number) => Math.min(70_000, ins * .7)   // 住民税の生命保険料控除（所得税の4万円 → 2万8千円）
export function residentMonthly(year: number, gross: number, si: number, insurance: number): number {
  const base = gross - ruleOf(year).salaryDeduction(gross) - si - BASIC_RES - SPOUSE_RES - insRes(insurance)
  return Math.round(Math.max(0, base * .1 + 2500) / 1200) * 100
}
export function calc(d: TaxData, year: number, sc: Scenario): TaxResult {
  const base = valuesOf(d, year, 'base')[sc], ins = inputOf(d, year, 'insurance')?.actual ?? 0
  let gross = 0, si = 0, w = 0
  for (let m = 1; m <= 12; m++) {
    const p = payOf(d, monthKey(year, m))
    if (p) { si += p.si; w += p.tax; gross += p.bonus }
    if (p && p.salary > 0) gross += taxablePay(d, p)
    else {
      const c = COMMISSION[m] ? amountOf(d, year, COMMISSION[m], sc).amount : 0, s = base * .15 + c * .005
      gross += base + c; si += s; w += withheld(year, base + c, s, SPOUSE)
    }
    if (BONUS[m] && !(p && p.bonus > 0)) {
      const b = amountOf(d, year, BONUS[m], sc).amount
      gross += b; si += b * .147; w += b * .853 * .04084
    }
  }
  const R = ruleOf(year), income = gross - R.salaryDeduction(gross)
  const all = d.yuuki.filter(p => p.month.startsWith(`${year}-`) && p.salary > 0).length === 12   // 1年分の明細がそろった＝引かれた額は1円まで正しい
  const { tax, rate } = incomeTax(Math.max(0, Math.floor((income - si - R.basic(income) - SPOUSE - ins) / 1000) * 1000))
  const residentBase = Math.max(0, (income - si - BASIC_RES - SPOUSE_RES - insRes(ins)) * .1 - 2500)
  const total = inputOf(d, year, 'total')?.actual
  return {
    gross: Math.round(gross), si: r100(si), withheld: all ? w : r100(w), tax: Math.floor(tax * RECON / 100) * 100, diff: (all ? w : r100(w)) - Math.floor(tax * RECON / 100) * 100,
    furusato: Math.floor((residentBase * .2 / (.9 - rate * RECON) + (residentBase ? 2000 : 0)) / 1000) * 1000,
    resident: total ? residentMonthly(year, total, total * .115, ins) : residentMonthly(year, gross, si, ins),
  }
}
// えみの年末調整：年収が課税されない額なら、引かれた所得税がそのまま戻る。cells＝その年の支給月ごとの額（交通費を除く）
export function emiRefund(d: TaxData, year: number, cells: { payKey: string; amount: number; state: string }[]): number {
  const w = cells.reduce((s, c) => s + (c.state === 'paid' ? d.emi.find(p => p.month === c.payKey)?.tax ?? 0 : c.amount ? withheld(year, c.amount, 0, 0) : 0), 0)
  const R = ruleOf(year), g = cells.reduce((s, c) => s + c.amount, 0), income = g - R.salaryDeduction(g)
  return Math.max(0, r100(w - incomeTax(Math.max(0, income - R.basic(income))).tax * RECON))
}

// ---------- ほかのページへつなぐもの ----------
export interface TaxLinks {
  refunds: { month: string; amount: number }[]                                         // 12月度の臨時収入（低めの額）
  items: { taxKey: string; name: string; year: number; month: number; day: number; amount: number }[]   // 特別費に出すもの
  residentNow: { month: string; amount: number } | null                                // 一番新しい明細の住民税
  residentSteps: { from: string; amount: number }[]                                    // 6月から変わる額
}
export function linksOf(d: TaxData, today: string): TaxLinks {
  const Y = Number(today.slice(0, 4)), out: TaxLinks = { refunds: [], items: [], residentNow: null, residentSteps: [] }
  if (!d.yuuki.some(p => p.salary > 0) && !d.inputs.some(i => i.kind === 'base')) return out
  const last = d.yuuki.filter(p => p.resident > 0).sort((a, b) => (a.month < b.month ? 1 : -1))[0]
  if (last) out.residentNow = { month: last.month, amount: last.resident }
  for (const y of [Y - 1, Y]) if (y >= 2026 || inputOf(d, y, 'total')) out.residentSteps.push({ from: monthKey(y + 1, 6), amount: calc(d, y, 1).resident })
  for (const y of [Y, Y + 1]) {
    const c = calc(d, y, 0)
    // ふるさと納税は12月31日まで。20日を過ぎたら31日に出す
    if (c.furusato > 2000 && `${y}-12-31` >= today) out.items.push({ taxKey: `furusato-${y}`, name: 'ふるさと納税', year: y, month: 12, day: `${y}-12-20` >= today ? 20 : 31, amount: c.furusato })
    if (payOf(d, monthKey(y, 12))?.salary) continue                    // 12月の明細が入ったら、戻る額は手取りに入っている
    if (c.diff > 0) out.refunds.push({ month: monthKey(y, 12), amount: c.diff })
    else if (c.diff < 0) out.items.push({ taxKey: `nenmatsu-${y}`, name: '年末調整の不足', year: y, month: 12, day: 25, amount: -c.diff })
  }
  return out
}
