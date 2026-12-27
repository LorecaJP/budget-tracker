// 扶養（えみ）の計算（CLAUDE.md §12「画面の設計の決定版」扶養）。純粋関数だけ（テスト：fuyou.test.ts）。
//   セル（PayCell）: 支給月ひとつ。給料は翌月末に入るので、支給月 m ＝ 前の月のシフト。
//   額は 明細 ＞ 手入力 ＞ シフトからの見込み の順。交通費は除く（上限の判定に使う額）。
import { monthKey, parseKey, shiftKey } from './allocation'

export const COMMUTE_PER_DAY = 360          // 交通費（1日）
export const WEEK_HOURS = 20                // 週20時間以上で社会保険に入る（2026年10月から）
export interface FuyouCfg { wage: number; cap: number; monthHours: number }
export interface ShiftLite { id?: string; work_date: string; start_min: number; end_min: number; break_min?: number | null }
export interface FuyouData {
  pays: { date: string; gross: number }[]                                             // 明細の総支給（交通費こみ）
  details: { pay_date: string; commute: number | null; work_minutes: number | null }[]
  overrides: { work_month: string; amount: number }[]
  shifts: ShiftLite[]
}
export interface PayCell {
  payKey: string; workKey: string
  state: 'paid' | 'manual' | 'shift' | 'none'
  amount: number; commute: number; hours: number; days: number
  open: boolean                             // これから働いて増やせる月（シフトの月がまだ終わっていない）
}
export const breakFor = (min: number) => (min > 360 ? 90 : 0)   // 6時間を超えたら休憩90分
export const hoursOf = (s: Pick<ShiftLite, 'start_min' | 'end_min' | 'break_min'>) => Math.max(0, s.end_min - s.start_min - (s.break_min ?? breakFor(s.end_min - s.start_min))) / 60
const r2 = (n: number) => Math.round(n * 100) / 100
export const monthHours = (shifts: ShiftLite[], workKey: string) => r2(shifts.filter(s => s.work_date.startsWith(workKey)).reduce((t, s) => t + hoursOf(s), 0))
// 月末が休みで翌月の初めに入ったものは、前の月の支給とする
export function payKeyOf(date: string): string {
  const k = date.slice(0, 7)
  return Number(date.slice(8, 10)) <= 5 ? shiftKey(k, -1) : k
}

export function cellOf(d: FuyouData, payKey: string, cfg: FuyouCfg, today: string): PayCell {
  const workKey = shiftKey(payKey, -1)
  const shifts = d.shifts.filter(s => s.work_date.startsWith(workKey))
  const sh = monthHours(d.shifts, workKey), days = new Set(shifts.map(s => s.work_date)).size
  const gross = d.pays.filter(p => payKeyOf(p.date) === payKey).reduce((s, p) => s + p.gross, 0)
  if (gross > 0) {
    const det = d.details.filter(x => payKeyOf(x.pay_date) === payKey)
    const commute = det.reduce((s, x) => s + (x.commute ?? 0), 0), min = det.reduce((s, x) => s + (x.work_minutes ?? 0), 0)
    return { payKey, workKey, state: 'paid', amount: gross - commute, commute, hours: min ? r2(min / 60) : sh || r2((gross - commute) / cfg.wage), days: commute ? Math.round(commute / COMMUTE_PER_DAY) : days, open: false }
  }
  const open = workKey >= today.slice(0, 7)
  const o = d.overrides.find(x => x.work_month === workKey)?.amount ?? 0
  const amount = o || Math.round(sh * cfg.wage), hours = o ? r2(o / cfg.wage) : sh
  const dd = days || (hours ? Math.round(hours / 6) : 0)
  return { payKey, workKey, state: o ? 'manual' : sh ? 'shift' : 'none', amount, commute: dd * COMMUTE_PER_DAY, hours, days: dd, open }
}
export const cellsOf = (d: FuyouData, year: number, cfg: FuyouCfg, today: string) =>
  Array.from({ length: 12 }, (_, i) => cellOf(d, monthKey(year, i + 1), cfg, today))

export interface FuyouSummary {
  total: number; ratio: number; level: 0 | 1 | 2 | 3       // 0=緑 1=黄 2=赤 3=超えた
  yearYen: number; yearHours: number; monthYen: number; monthHours: number
}
// あと働ける量：上限までの残りと、1か月の上限（82時間）の空きの、少ない方
export function summarize(cells: PayCell[], cfg: FuyouCfg): FuyouSummary {
  const total = cells.reduce((s, c) => s + c.amount, 0), ratio = cfg.cap ? total / cfg.cap : 0
  const rem = Math.max(0, cfg.cap - total)
  const room = cells.filter(c => c.open).map(c => Math.max(0, cfg.monthHours - c.hours))
  const yearYen = Math.min(rem, Math.floor(room.reduce((a, b) => a + b, 0) * cfg.wage))
  // 月あたり：まだ何も入れていない月で割る。無ければ、まだ入れられる月で割る
  const n = cells.filter(c => c.open && c.state === 'none').length || room.filter(h => h > 0).length || 1
  const monthYen = Math.min(cfg.monthHours * cfg.wage, Math.floor(yearYen / n))
  return {
    total, ratio, level: total > cfg.cap ? 3 : ratio >= 0.96 ? 2 : ratio >= 0.8 ? 1 : 0,
    yearYen, yearHours: Math.floor(yearYen / cfg.wage), monthYen, monthHours: Math.floor(monthYen / cfg.wage),
  }
}

// ---------- シフトのカレンダー（月曜始まり。前後の月の日も出す） ----------
export interface CalDay { date: string; day: number; inMonth: boolean; weekend: boolean; shift: ShiftLite | null }
export interface CalWeek { days: CalDay[]; hours: number }
export function calendar(shifts: ShiftLite[], workKey: string): CalWeek[] {
  const { y, m } = parseKey(workKey)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, last = new Date(y, m, 0).getDate()
  const out: CalWeek[] = []
  for (let w = 1 - lead; w <= last; w += 7) {
    const days = Array.from({ length: 7 }, (_, i): CalDay => {
      const t = new Date(y, m - 1, w + i)
      const date = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
      return { date, day: t.getDate(), inMonth: w + i >= 1 && w + i <= last, weekend: i > 4, shift: shifts.find(s => s.work_date === date) ?? null }
    })
    out.push({ days, hours: r2(days.reduce((s, d) => s + (d.shift ? hoursOf(d.shift) : 0), 0)) })
  }
  return out
}
// 今までに使った時間帯（多い順）
export function patterns(shifts: ShiftLite[]): { start: number; end: number; hours: number }[] {
  const n = new Map<string, number>()
  for (const s of shifts) { const k = `${s.start_min}-${s.end_min}`; n.set(k, (n.get(k) ?? 0) + 1) }
  if (!n.size) { n.set('780-1230', 0); n.set('570-1020', 0) }
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => { const [start, end] = k.split('-').map(Number); return { start, end, hours: hoursOf({ start_min: start, end_min: end }) } })
}
