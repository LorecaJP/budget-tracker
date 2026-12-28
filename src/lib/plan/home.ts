// 新しいホーム（CLAUDE.md §12「画面の設計の決定版」）の計算。UI・DBから切り離した純粋関数だけを置く（テスト：home.test.ts）。
//   項目（HomeItem）: その月に払うもの1つ。毎月の項目（scheduled_payments）か、特別費（special_expenses）。
//   枠（Pot）       : 何で払うか＝給料・貯金・賞与・臨時収入。項目を枠に入れると、枠の残りが減る。
import {
  bigDate, bigPayKey, dueDateIn, keyDiff, monthKey, parseKey, periodOfDate, periodRange, ruleInMonth, shiftKey, up1000,
  type AccountLite, type BigPayment, type PlanInput, type PlanRule,
} from './allocation'
import { billed, billKey, billMonth, billDate, cardOf, cardPaid, extraIn, known, nextBillMonth, NO_CARDS, usageRange, type CardData, type CardId } from './cards'
import type { TaxLinks } from './tax'

export type Source = 'salary' | 'savings' | 'bonus' | 'extra'
export type Group = 'fixed' | 'variable' | 'special'
export const GROUPS: { id: Group; name: string }[] = [
  { id: 'fixed', name: '固定費' }, { id: 'variable', name: '変動費' }, { id: 'special', name: '特別費' },
]
export const SOURCES: { id: Source; name: string; color: string }[] = [
  { id: 'salary', name: '給料', color: '#2F8F46' }, { id: 'savings', name: '取り置き', color: '#1C7FC4' },
  { id: 'bonus', name: '賞与', color: '#D9730D' }, { id: 'extra', name: '臨時収入', color: '#C63C86' },
]
export const COLORS = ['#D9382E', '#D5641A', '#B07D0A', '#2F8F46', '#0E8A8A', '#1C7FC4', '#3D56C9', '#7A4BC2', '#B83F86', '#8A6248', '#5F6670', '#1D1D1F']
export const GRAY = '#8b8b92'
const BONUS_MONTHS = [3, 9]

export interface HomeItem {
  id: string                     // 'p:…'＝毎月の項目 / 'b:…'＝特別費 / 'v:…:年'＝くりかえしから出した先の年の分（まだDBに無い）
  kind: 'payment' | 'big'
  refId: string
  key: string                    // 払う月度
  card: CardId | null            // カードの請求
  via: { card: CardId; date: string } | null   // カードで払う特別費：どのカードで、いつ引き落とされるか（額はカードの請求の方で数える）
  virtualYear: number | null
  group: Group
  name: string
  amount: number
  approx: boolean                // カードで、明細がまだ無い月
  least: boolean                 // いま分かっている分だけの額（カード）
  saved: number                  // 払う時までに取ってある額（特別費。毎月の積立の、これからの分も入る）
  got: number                    // 今日までに貯まった額
  saving: boolean                // 毎月の積立の行（「ディズニー貯金」など。refId は積み立てる特別費）
  date: string | null            // 日にち未定は null
  dateLabel: string
  paid: boolean
  accountId: string | null
  payMethod: string
  source: Source | null
  icon: string
  color: number
  repeat: BigPayment['repeat'] | null
  order: number
}

// 枠の額の手入力（plan_pots）
export interface PotAmount { period_month: string; source: 'salary' | 'bonus' | 'extra'; amount: number }
export interface Savings { accountId: string; balance: number; date: string | null }
export interface HomeInput extends PlanInput {
  divisions: Record<string, string>      // category_id → 会計区分（固定費/変動費の見分け）
  pots: PotAmount[]
  savings: Savings | null
  cards?: CardData
  links?: TaxLinks | null                // 税金のページから（戻る額・住民税）
}

// ---------- アイコンの自動判定 ----------
const GUESS: [RegExp, string, number][] = [
  [/ジム/, 'gym', 10], [/家賃|駐車/, 'home', 9], [/電気/, 'bolt', 2], [/浄水/, 'glass', 4], [/水道/, 'drop', 5], [/ガス|火災/, 'fire', 0],
  [/任意保険|自動車保険/, 'car', 3], [/保険/, 'shield', 3], [/携帯|iPhone|スマホ/i, 'phone', 11], [/wi-?fi|ネット/i, 'wifi', 6],
  [/定期|交通|電車/, 'train', 4], [/JCB/i, 'card', 5], [/カード/, 'card', 0], [/えみおこづかい/, 'wallet', 8], [/おこづかい/, 'wallet', 7],
  [/ディズニー/, 'star', 8], [/貯金/, 'bank', 3], [/健康|病院|歯/, 'heart', 8], [/ふるさと/, 'gift', 1], [/税/, 'doc', 10], [/車検|車|タイヤ/, 'car', 6], [/PlayStation|Nintendo|ゲーム/i, 'game', 6],
  [/iCloud|クラウド/i, 'cloud', 5], [/YouTube|Hulu|Netflix|動画/i, 'tv', 0], [/Claude|ChatGPT/i, 'pc', 1], [/アシェット/, 'box', 7],
  [/Amazon/i, 'box', 1], [/Microsoft|パソコン/i, 'pc', 5], [/更新/, 'key', 2], [/旅/, 'plane', 5], [/誕生|プレゼント/, 'gift', 8],
  [/美容|髪/, 'cut', 8], [/日用品|買い物/, 'bag', 4], [/交際/, 'baby', 1], [/食/, 'food', 1],
]
export function guessIcon(name: string): { icon: string; color: number } {
  const g = GUESS.find(x => x[0].test(name))
  return g ? { icon: g[1], color: g[2] } : { icon: 'star', color: 10 }
}
const look = (name: string, icon?: string | null, color?: number | null) => {
  const g = guessIcon(name)
  return { icon: icon ?? g.icon, color: color ?? g.color }
}

// ---------- 特別費のくりかえし：まだDBに無い先の年の分を出す ----------
// 同じ名前の次の行がある年からは、その行に引き継ぐ。
export interface BigOccurrence { big: BigPayment; virtualYear: number | null }
export function occurrences(bigs: BigPayment[], untilYear: number): BigOccurrence[] {
  const out: BigOccurrence[] = []
  for (const b of bigs) {
    out.push({ big: b, virtualYear: null })
    const step = b.repeat === 'yearly' ? 1 : b.repeat === 'every2y' ? 2 : 0
    if (!step) continue
    const next = Math.min(Infinity, ...bigs.filter(x => x.name === b.name && x.year > b.year).map(x => x.year))
    for (let y = b.year + step; y <= untilYear && y < next; y += step) {
      out.push({ big: { ...b, year: y, actual_amount: null, saved_opening: 0 }, virtualYear: y })
    }
  }
  return out
}

// ---------- その月の項目 ----------
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`
function groupOf(r: PlanRule, div: Record<string, string>): Group {
  if (r.item_group) return r.item_group
  return (r.category_id && div[r.category_id] === 'variable') || cardOf(r) || /おこづかい|カード/.test(r.name) ? 'variable' : 'fixed'
}
// この月度から先は、毎月の支払いも最初は「まだ」（どの枠にも入れない）。それより前は、最初から給料（オーナーの決定）
const UNSORTED_FROM = '2027-01'
const ALWAYS_SALARY = /貯金|食費|日用品|交際費/   // ただし、この名前の毎月の支払いは、ずっと最初から給料（オーナーの決定）
function sourceOf(inp: PlanInput, key: string, kind: 'payment' | 'big', id: string): Source | null {
  const l = inp.lines.find(l => l.period_month === key && (kind === 'payment' ? l.payment_id === id : l.kind === 'big' && l.special_id === id))
  if (l?.source === 'none') return null
  return (l?.source === 'bonus' && !isBonusMonth(key) ? null : l?.source) ?? (kind === 'payment' && (key < UNSORTED_FROM || inp.rules.some(r => r.id === id && ALWAYS_SALARY.test(r.name))) ? 'salary' : null)
}

// ---------- 毎月の積立（特別費の「毎月の積立」に額を入れたもの） ----------
// 払う月度の前の月度まで、給料日に積み立てる。その月だけの額は plan_lines（積み立てる月度 × 特別費）の planned。
// 始まりは、作った次の月度。くりかえしの次の回は、前の回を払った次の月度から
interface SavePlan { big: BigPayment; virtualYear: number | null; start: string; pay: string; at: (key: string) => number; got: number; all: number }
export function savePlans(inp: HomeInput, untilYear: number): SavePlan[] {
  const { startDay, today } = inp, occ = occurrences(inp.bigs, untilYear), payOf = (b: BigPayment) => viaOf(inp, b)?.key ?? bigPayKey(b, startDay)
  return occ.filter(o => o.big.monthly_amount).map(({ big: b, virtualYear }) => {
    const pay = payOf(b), before = occ.filter(o => o.big.name === b.name && o.big.year < b.year).map(o => payOf(o.big)).sort().pop()
    const made = /^\d{4}-\d{2}-\d{2}/.test(b.created_at ?? '') ? shiftKey(periodOfDate(b.created_at!.slice(0, 10), startDay), 1) : shiftKey(pay, -11)
    const start = before ? shiftKey(before, 1) : made, ids = inp.bigs.filter(x => x.name === b.name).map(x => x.id)
    const at = (key: string) => inp.lines.find(l => l.period_month === key && l.kind === 'big' && ids.includes(l.special_id!) && l.planned != null)?.planned ?? b.monthly_amount!
    const sum = (ok: (k: string) => boolean) => { let n = b.saved_opening ?? 0; for (let k = start; k < pay; k = shiftKey(k, 1)) if (ok(k)) n += at(k); return n }
    return { big: b, virtualYear, start, pay, at, got: sum(k => payday(k, startDay) <= today), all: sum(() => true) }
  })
}
const payday = (key: string, startDay: number) => `${key}-${String(startDay).padStart(2, '0')}`

// ---------- カードで払う特別費 ----------
// 払い方でカードを選んだ特別費は、カードの請求に足して1回だけ数える。明細（請求額）が入った月は、その中に入っているので足さない。
const cardRule = (inp: HomeInput, card: CardId, key: string) => inp.rules.find(r => cardOf(r) === card && r.direction === 'out' && ruleInMonth(r, key, inp.startDay)) ?? null
function viaOf(inp: HomeInput, b: BigPayment): { card: CardId; month: string; key: string } | null {
  const card = cardPaid(b.pay_method)
  if (!card) return null
  const month = nextBillMonth(card, bigDate(b)), key = billKey(card, month, inp.startDay)
  return cardRule(inp, card, key) ? { card, month, key } : null   // 毎月の支払いにカードの行が無い月は、足す先が無いので特別費のまま数える
}
// その請求に足す特別費。「今日までに使った額」を入れた日までに払ったものは、もうその中に入っている
function bigsOn(inp: HomeInput, card: CardId, month: string): Charge[] {
  return occurrences(inp.bigs, parseKey(month).y).flatMap(({ big: b }) => {
    const v = viaOf(inp, b), date = bigDate(b), amount = b.actual_amount ?? b.budget_amount
    if (v?.card !== card || v.month !== month || !amount) return []
    return [{ name: b.name, date, amount }]
  })
}
// その請求に入ると分かっている支払い：カードで払う特別費とサブスク。「今日までに使った額」を入れた日までの分は、もうその中に入っている
export interface Charge { name: string; date: string; amount: number }
export function chargesOn(inp: HomeInput, card: CardId, month: string): Charge[] {
  const used = inp.cards?.months.find(x => x.card === card && x.month === month), r = usageRange(card, month)
  const subs = subsOf(inp).filter(s => cardPaid(s.pay_method) === card && s.amount).flatMap(s => subDates(s, r.start, r.end).map(date => ({ name: s.name, date, amount: s.amount })))
  return [...bigsOn(inp, card, month), ...subs].filter(c => !(used?.used != null && used.used_date && c.date <= used.used_date)).sort((a, b) => cmp(a.date, b.date))
}

// ---------- サブスク（毎月カードで払うもの） ----------
// scheduled_payments の行で、払い方がカードのもの。ホームの毎月の支払いには出さず、カードの請求に足して数える。
// start_month / end_month は、払う日の月（end_month の月からは払わない）
export const subsOf = (inp: HomeInput) => inp.rules.filter(r => r.direction === 'out' && r.active !== false && cardPaid(r.pay_method))
export function subDates(r: PlanRule, from: string, to: string): string[] {
  const out: string[] = [], first = r.due_date
  const clamp = (k: string, day: number) => { const p = parseKey(k); return `${k}-${String(Math.min(day, new Date(p.y, p.m, 0).getDate())).padStart(2, '0')}` }
  const ok = (d: string) => d >= from && d <= to && !(r.start_month && d.slice(0, 7) < r.start_month) && !(r.end_month && d.slice(0, 7) >= r.end_month)
  if (r.every_days && first) {   // 何日ごと：first から数える
    const day = 86_400_000, t0 = Date.parse(`${first}T00:00:00Z`), step = r.every_days * day
    for (let t = t0 + Math.max(0, Math.ceil((Date.parse(`${from}T00:00:00Z`) - t0) / step)) * step; ; t += step) {
      const d = new Date(t).toISOString().slice(0, 10)
      if (d > to) return out
      if (ok(d)) out.push(d)
    }
  }
  if (r.every_months && first) {   // 何か月ごと
    for (let k = first.slice(0, 7); k <= to.slice(0, 7); k = shiftKey(k, r.every_months)) { const d = clamp(k, Number(first.slice(8))); if (ok(d)) out.push(d) }
    return out
  }
  for (let k = from.slice(0, 7); k <= to.slice(0, 7); k = shiftKey(k, 1)) {
    const d = clamp(k, r.due_day ?? 1)
    if (ok(d)) out.push(d)
  }
  return out
}
// ホームに見せる、その月度に払うサブスク。額はカードの請求の方で数えるので、合計には入れない（homeItems には出ない）
export function subItems(inp: HomeInput, key: string): HomeItem[] {
  const { startDay, today } = inp, r = periodRange(key, startDay)
  return subsOf(inp).flatMap(s => subDates(s, r.start, r.end).map((date): HomeItem => {
    const card = cardPaid(s.pay_method)!
    return {
      id: `u:${s.id}:${date}`, kind: 'payment', refId: s.id, key, card: null, via: { card, date: billDate(card, billKey(card, nextBillMonth(card, date), startDay), startDay) }, virtualYear: null, group: 'variable', name: s.name,
      amount: s.amount, approx: false, least: false, saved: 0, got: 0, saving: false, date, dateLabel: md(date), paid: date < today, accountId: null, payMethod: s.pay_method ?? '', source: null, ...look(s.name, s.icon, s.icon_color), repeat: null, order: 0,
    }
  })).sort((a, b) => cmp(a.date!, b.date!) || cmp(a.name, b.name))
}
// 毎月にならした額と、周期の名前（毎月なら空）
export const perMonth = (r: PlanRule) => (r.every_days ? Math.round(r.amount * 365 / 12 / r.every_days) : Math.round(r.amount / (r.every_months ?? 1)))
export const cycleOf = (r: Pick<PlanRule, 'every_days' | 'every_months'>) => (r.every_days ? `${r.every_days}日ごと` : r.every_months ? `${r.every_months}か月ごと` : '')
export interface SubRow { id: string; cycle: string; per: number; monthly: boolean; name: string; amount: number; next: string; card: CardId; icon: string; color: number; year: number }   // year＝これから1年で払う額
// 今日から1年の分。毎年・2年ごとのものは、カードで払う特別費から出す（2回入れなくてよいように）
export function subList(inp: HomeInput): SubRow[] {
  const { today } = inp, y = Number(today.slice(0, 4)), last = `${y + 1}${today.slice(4)}`
  const to = `${last.slice(0, 8)}${String(Number(last.slice(8)) - 1).padStart(2, '0')}`   // ちょうど1年後の日は入れない
  const rows: SubRow[] = subsOf(inp).flatMap(r => {
    const d = subDates(r, today, to)
    return d.length ? [{ id: r.id, cycle: cycleOf(r), per: perMonth(r), monthly: true, name: r.name, amount: r.amount, next: d[0], card: cardPaid(r.pay_method)!, ...look(r.name, r.icon, r.icon_color), year: r.amount * d.length }] : []
  })
  const bigs = occurrences(inp.bigs, y + 3).map(o => o.big).filter(b => (b.repeat ?? 'once') !== 'once' && !b.monthly_amount && cardPaid(b.pay_method) && b.actual_amount == null && bigDate(b) >= today)
  for (const name of new Set(bigs.map(b => b.name))) {
    const b = bigs.filter(b => b.name === name).sort((a, b) => cmp(bigDate(a), bigDate(b)))[0], next = bigDate(b)
    rows.push({ id: b.id, cycle: '', per: 0, monthly: false, name, amount: b.budget_amount, next, card: cardPaid(b.pay_method)!, ...look(name, b.icon, b.icon_color), year: next <= to ? b.budget_amount : 0 })
  }
  return rows.sort((a, b) => cmp(a.next, b.next) || cmp(a.name, b.name))
}

// カードの、その月度の請求。決まった額（明細・手入力）が無ければ approx。
// least＝いま分かっている分だけの額（このあと増える）。approx で least でないのは、オーナーが自分で入れた目安
export interface CardView { card: CardId; month: string; date: string; amount: number | null; approx: boolean; least: boolean; rule: PlanRule | null }
export function cardView(inp: HomeInput, card: CardId, key: string): CardView {
  const d = inp.cards ?? { ...NO_CARDS, totals: (inp.cardTotals ?? []).map(t => ({ ...t, card: 'rakuten' as const })) }
  const month = billMonth(card, key, inp.startDay)
  const rule = cardRule(inp, card, key), fixed = sumOf(chargesOn(inp, card, month))
  const line = rule ? inp.lines.find(l => l.period_month === key && l.payment_id === rule.id) : undefined
  const sure = line?.actual ?? billed(d, card, month)
  const own = line?.planned ?? (rule?.amount ? rule.amount + extraIn(d, card, month) + fixed : null)   // 自分で入れた目安
  return { card, month, date: billDate(card, key, inp.startDay), amount: sure ?? own ?? ((known(d, card, month) ?? 0) + fixed || null), approx: sure == null, least: sure == null && own == null, rule }
}

// その月度に数えるもの。カードで払う特別費は、カードの請求の方に入っているので出さない
export const homeItems = (inp: HomeInput, key: string) => allItems(inp, key).filter(i => !i.via)
// 特別費のページ用：カードで払うものも出す
export const specialItems = (inp: HomeInput, key: string) => allItems(inp, key).filter(i => i.group === 'special')
function allItems(inp: HomeInput, key: string): HomeItem[] {
  const { startDay, today } = inp
  const items: HomeItem[] = []
  for (const r of inp.rules) {
    if (r.direction !== 'out' || cardPaid(r.pay_method) || !ruleInMonth(r, key, startDay)) continue   // サブスクはカードの請求の中
    const line = inp.lines.find(l => l.period_month === key && l.kind === 'payment' && l.payment_id === r.id)
    const c = cardOf(r), cv = c ? cardView(inp, c, key) : null, card = cv?.rule === r ? cv : null
    const date = r.due_day ? dueDateIn(key, r.due_day, startDay, 'out').date : r.due_date ?? null
    const day = r.due_day ?? (r.due_date ? Number(r.due_date.slice(8, 10)) : 99)
    items.push({
      id: `p:${r.id}`, kind: 'payment', refId: r.id, via: null, virtualYear: null, group: groupOf(r, inp.divisions), name: r.name,
      key, card: c, amount: card?.amount ?? line?.actual ?? line?.planned ?? r.amount, approx: card?.approx ?? false, least: card?.least ?? false,
      saved: 0, got: 0, saving: false, date, dateLabel: date ? md(date) : `${parseKey(key).m}月中`,
      paid: date != null && date < today, accountId: r.account_id, payMethod: r.pay_method ?? '',
      source: sourceOf(inp, key, 'payment', r.id), ...look(r.name, r.icon, r.icon_color), repeat: null,
      order: (r.sort_order ?? 0) * 100 + (day >= startDay ? day - startDay : day + 31 - startDay),
    })
  }
  const plans = savePlans(inp, parseKey(key).y + 2)
  for (const p of plans) if (p.start <= key && key < p.pay) {
    const date = payday(key, startDay), b = p.big, name = /貯金$/.test(b.name) ? b.name : `${b.name}貯金`
    const l = inp.lines.find(l => l.period_month === key && l.kind === 'big' && l.special_id === b.id)
    items.push({
      id: `s:${b.id}`, kind: 'big', refId: b.id, key, card: null, via: null, virtualYear: null, group: 'fixed', name, amount: p.at(key), approx: false, least: false,
      saved: 0, got: p.got, saving: true, date, dateLabel: md(date), paid: date < today, accountId: inp.accounts.find(a => a.role === 'savings')?.id ?? null, payMethod: '',
      source: l?.source ? (l.source === 'none' ? null : l.source) : 'salary', ...look(b.name, b.icon, b.icon_color), repeat: null, order: 1e6,
    })
  }
  const end = periodRange(key, startDay).end
  for (const { big: b, virtualYear } of occurrences(inp.bigs, parseKey(key).y + 1)) {
    if (bigPayKey(b, startDay) !== key || (b.tax_key && b.actual_amount === 0)) continue   // 税金の項目は 0 円にして消す
    const date = b.due_day ? bigDate(b) : null, v = viaOf(inp, b), full = b.actual_amount ?? b.budget_amount
    const plan = plans.find(p => p.big.id === b.id && p.virtualYear === virtualYear)
    items.push({
      id: virtualYear ? `v:${b.id}:${virtualYear}` : `b:${b.id}`, kind: 'big', refId: b.id, key, card: null, via: v && { card: v.card, date: billDate(v.card, v.key, startDay) }, virtualYear, group: 'special', name: b.name,
      amount: b.actual_amount ?? b.budget_amount, approx: false, least: false, saved: Math.min(plan?.all ?? b.saved_opening ?? 0, full), got: Math.min(plan?.got ?? b.saved_opening ?? 0, full), saving: false,
      date, dateLabel: date ? md(date) : `${b.planned_month}月中`, paid: b.actual_amount != null || (date ? date < today : end < today),
      accountId: b.account_id, payMethod: b.pay_method ?? '', source: virtualYear ? null : sourceOf(inp, key, 'big', b.id),
      ...look(b.name, b.icon, b.icon_color), repeat: b.repeat ?? 'once', order: 0,
    })
  }
  const gi = (g: Group) => GROUPS.findIndex(x => x.id === g)
  return items.sort((a, b) => gi(a.group) - gi(b.group)
    || (a.group === 'special' ? cmp(bigSort(a, key), bigSort(b, key)) : a.order - b.order) || cmp(a.name, b.name))
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const bigSort = (i: HomeItem, key: string) => i.date ?? periodRange(key, 1).start
export const sumOf = (l: { amount: number }[]) => l.reduce((s, i) => s + i.amount, 0)
export const needOf = (i: HomeItem) => Math.max(0, i.amount - i.saved)

// ---------- 枠（給料・貯金・賞与・臨時収入） ----------
export interface Pot {
  source: Source
  total: number | null           // 入る額（null＝まだ分からない・入れていない）
  estimated: boolean             // 明細も手入力も無く、前の額から出した見込み
  left: number | null
  potMonth: string               // 額を手で入れるときの月
  items: { key: string; item: HomeItem }[]
}
function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}
// 賞与の枠は、入る月（3月と9月）だけ。余りは住信SBIに移して「貯金」になるので、次の月へは繰り越さない（オーナーの決定）
export const isBonusMonth = (key: string) => BONUS_MONTHS.includes(parseKey(key).m)
// その月から先で、一番近い賞与の月
export function nextBonusMonth(key: string): string {
  let k = key
  while (!isBonusMonth(k)) k = shiftKey(k, 1)
  return k
}
export const sourcesIn = (key: string) => SOURCES.filter(s => s.id !== 'bonus' || isBonusMonth(key))
// 給料：明細があれば手取り。まだの人の分は、直近6回の手取りの真ん中（歩合で大きい月に引っぱられないため）
export function salaryParts(inp: HomeInput, key: string): { name: string; amount: number; estimated: boolean }[] {
  const acts = inp.incomeActuals.filter(a => /給料/.test(a.name))
  return [...new Set(acts.map(a => a.name))].flatMap((name): { name: string; amount: number; estimated: boolean }[] => {
    const mine = acts.filter(a => a.name === name), now = mine.filter(a => a.period_month === key)
    if (now.length) return [{ name, amount: sumOf(now), estimated: false }]
    const before = mine.filter(a => keyDiff(a.period_month, key) > 0).sort((a, b) => keyDiff(a.period_month, b.period_month)).slice(0, 6)
    return before.length ? [{ name, amount: median(before.map(a => a.amount)) - (/ゆうき/.test(name) ? residentRise(inp.links, key) : 0), estimated: true }] : []
  })
}
export function salaryOf(inp: HomeInput, key: string): { total: number | null; estimated: boolean } {
  const parts = salaryParts(inp, key)
  return { total: parts.length ? sumOf(parts) : null, estimated: parts.some(p => p.estimated) }
}
// 6月に変わる住民税のぶん：一番新しい明細の額からいくら増えるか（＋は手取りが減る）
export function residentRise(links: TaxLinks | null | undefined, key: string): number {
  const now = links?.residentNow
  if (!now) return 0
  const step = links.residentSteps.filter(s => s.from <= key && s.from > now.month).pop()
  return step ? step.amount - now.amount : 0
}
// 税金のページから出る項目（ふるさと納税・年末調整の不足）を特別費に混ぜる。行があればその行、金額が 0 の行は計算した額を使う
export function withTaxItems(bigs: BigPayment[], links: TaxLinks): BigPayment[] {
  const out = bigs.map(b => { const t = links.items.find(t => t.taxKey === b.tax_key); return t && !b.budget_amount ? { ...b, budget_amount: t.amount } : b })
  for (const t of links.items) if (!bigs.some(b => b.tax_key === t.taxKey)) out.push({
    id: `tax:${t.taxKey}`, tax_key: t.taxKey, name: t.name, year: t.year, planned_month: t.month, due_day: t.day, budget_amount: t.amount,
    actual_amount: null, is_reserved: true, monthly_amount: null, saved_opening: 0, account_id: null, repeat: 'once',
  })
  return out
}
export function potsOf(inp: HomeInput, key: string): Record<Source, Pot> {
  const manual = (k: string, s: PotAmount['source']) => inp.pots.find(p => p.period_month === k && p.source === s)?.amount
  const pick = (keys: string[], s: Source) => keys.flatMap(k => homeItems(inp, k).filter(i => i.source === s).map(item => ({ key: k, item })))
  const make = (source: Source, total: number | null, estimated: boolean, potMonth: string, items: Pot['items']): Pot =>
    ({ source, total, estimated, potMonth, items, left: total == null ? null : total - items.reduce((s, x) => s + needOf(x.item), 0) })

  const sm = manual(key, 'salary'), sal = salaryOf(inp, key)
  const bonusActs = inp.incomeActuals.filter(a => /ボーナス|賞与/.test(a.name))
  const bNow = bonusActs.filter(a => a.period_month === key)
  const bPrev = bonusActs.filter(a => keyDiff(a.period_month, key) > 0).sort((a, b) => keyDiff(a.period_month, b.period_month))[0]
  const bm = manual(key, 'bonus') ?? (bNow.length ? sumOf(bNow) : undefined)
  // 貯金：残高を入れた日より後に払うもの（1年と少し先まで）を引く。見ている月では変わらない
  // 年末調整で戻る額：明細にあればその額、無ければ見込み（低め）
  const backs = inp.incomeActuals.filter(a => a.period_month === key && a.category_id == null), back = backs.length ? sumOf(backs) : undefined
  const refund = back ?? inp.links?.refunds.find(r => r.month === key)?.amount
  const cur = periodOfDate(inp.today, inp.startDay)
  const from = inp.savings?.date ? periodOfDate(inp.savings.date, inp.startDay) : cur
  const savItems = pick(range(from, shiftKey(cur, 13)), 'savings').filter(x => !inp.savings?.date || !x.item.date || x.item.date > inp.savings.date)
  return {
    salary: make('salary', sm ?? sal.total, sm == null && sal.estimated, key, pick([key], 'salary')),
    savings: make('savings', inp.savings?.balance ?? null, false, key, savItems),
    bonus: isBonusMonth(key) ? make('bonus', bm ?? bPrev?.amount ?? null, bm == null && bPrev != null, key, pick([key], 'bonus')) : make('bonus', null, false, key, []),
    extra: make('extra', manual(key, 'extra') ?? refund ?? null, manual(key, 'extra') == null && refund != null && back == null, key, pick([key], 'extra')),
  }
}
function range(a: string, b: string): string[] {
  const out: string[] = []
  for (let k = a; keyDiff(k, b) >= 0; k = shiftKey(k, 1)) out.push(k)
  return out
}

// ---------- 円グラフ（位置と大きさはいつも同じ。左右に最大6個ずつ） ----------
export const RING = { w: 343, h: 316, cx: 171.5, cy: 152, r: 82, sw: 25, rows: 6, rowH: 52 }
export interface RingSeg {
  id: string; name: string; amount: number; icon: string; bg: string; stroke: string
  right: boolean; top: number; path: string; line: string
}
const pt = (deg: number, r: number) => [RING.cx + r * Math.cos((deg - 90) * Math.PI / 180), RING.cy + r * Math.sin((deg - 90) * Math.PI / 180)].map(n => Math.round(n * 100) / 100)
export function arcPath(from: number, sweep: number): string {
  const gap = Math.min(2, sweep * 0.35), s = Math.min(sweep - gap, 359.9)
  const [x1, y1] = pt(from + gap / 2, RING.r), [x2, y2] = pt(from + gap / 2 + s, RING.r)
  return `M${x1} ${y1}A${RING.r} ${RING.r} 0 ${s > 180 ? 1 : 0} 1 ${x2} ${y2}`
}
export type Part = { id: string; name: string; amount: number; icon: string; bg: string; row?: number }   // row＝決まった場所に出すとき（カードの使いみち）
export function ringOf(items: HomeItem[], half = false): RingSeg[] {
  const fold = (l: HomeItem[], side: string): Part[] => {
    const p = l.filter(i => i.amount > 0)
    const small = p.length > RING.rows ? [...p].sort((a, b) => a.amount - b.amount).slice(0, p.length - RING.rows + 1) : []
    const keep: Part[] = p.filter(i => !small.includes(i)).map(i => ({ id: i.id, name: i.name, amount: i.amount, icon: i.icon, bg: COLORS[i.color] ?? GRAY }))
    return small.length ? [...keep, { id: `rest-${side}`, name: `ほか${small.length}件`, amount: sumOf(small), icon: 'more', bg: GRAY }] : keep
  }
  // 特別費のページ（half）は、払う順に右と左へ半分ずつ
  const h = Math.ceil(items.length / 2), right = (i: HomeItem, n: number) => (half ? n < h : i.group === 'fixed')
  return ringParts(fold(items.filter(right), 'r'), fold(items.filter((i, n) => !right(i, n)), 'l'))
}
export function ringParts(A: Part[], B: Part[], rows = 0): RingSeg[] {
  const total = sumOf([...A, ...B])
  if (!total) return []
  let at = 90 - sumOf(A) / total * 180
  const out: RingSeg[] = []
  const put = (l: Part[], right: boolean) => l.forEach((g, i) => {
    const sweep = g.amount / total * 360, row = g.row ?? (right ? i : l.length - 1 - i)
    const y = RING.h / 2 + (row - ((rows || l.length) - 1) / 2) * RING.rowH - 7
    const [ex, ey] = pt(at + sweep / 2, RING.r + RING.sw / 2 + 3)
    out.push({ ...g, stroke: g.bg, right, top: y - 15, path: arcPath(at, sweep), line: `M${ex} ${ey}L${right ? 288 : 55} ${y}` })
    at += sweep
  })
  put(A, true); put([...B].reverse(), false)
  return out
}
// 口座ごと：口座でまとめる（口座の並び順。決まっていないものは最後）
export interface AccountSlice { id: string; name: string; color: string; amount: number; items: HomeItem[]; path: string }
export function byAccount(items: HomeItem[], accounts: (AccountLite & { color?: string | null })[]): AccountSlice[] {
  const total = sumOf(items)
  let at = 0
  return [...accounts, { id: '', name: '口座が決まっていない', color: GRAY }]
    .map(a => ({ id: a.id, name: a.name, color: a.color || GRAY, items: items.filter(i => (accounts.some(x => x.id === i.accountId) ? i.accountId : '') === a.id) }))
    .filter(a => a.items.length)
    .map(a => {
      const amount = sumOf(a.items), sweep = total ? amount / total * 360 : 0, path = sweep ? arcPath(at, sweep) : ''
      at += sweep
      return { ...a, amount, path }
    })
}

// ---------- 1行の入力（「車検 12万 9月」「ジム 8000円 27日」）を読む ----------
export interface Quick { name: string; amount: number; year: number | null; month: number | null; day: number | null }
export function parseQuick(text: string, today: string): Quick {
  let t = text.normalize('NFKC').replace(/毎月/g, ' ')
  const ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7)), td = Number(today.slice(8, 10))
  let year: number | null = null, month: number | null = null, day: number | null = null
  const cut = (m: RegExpMatchArray) => { t = t.replace(m[0], ' ') }
  let m = t.match(/(?:(20\d{2})年)?(\d{1,2})月(?:(\d{1,2})日)?/) ?? t.match(/()(\d{1,2})\/(\d{1,2})/)
  if (m) { year = m[1] ? Number(m[1]) : null; month = Number(m[2]); day = m[3] ? Number(m[3]) : null; cut(m) }
  else if ((m = t.match(/再来月|来月|今月/))) {
    const k = parseKey(shiftKey(monthKey(ty, tm), m[0] === '再来月' ? 2 : m[0] === '来月' ? 1 : 0)); year = k.y; month = k.m; cut(m)
    const d = t.match(/(\d{1,2})日/); if (d) { day = Number(d[1]); cut(d) }
  } else if ((m = t.match(/(\d{1,2})日/))) { day = Number(m[1]); cut(m) }
  if (month != null && (month < 1 || month > 12)) month = year = null
  if (day != null && (day < 1 || day > 31)) day = null
  if (month != null && year == null) year = month < tm || (month === tm && day != null && day < td) ? ty + 1 : ty
  const nums = [...t.matchAll(/([\d,]+(?:\.\d+)?)\s*(万|千)?\s*(円)?/g)].filter(x => /\d/.test(x[1]))
  const n = nums.filter(x => x[2] || x[3]).pop() ?? nums.pop()
  let amount = 0
  if (n) { amount = Math.round(Number(n[1].replace(/,/g, '')) * (n[2] === '万' ? 10000 : n[2] === '千' ? 1000 : 1)) || 0; t = t.replace(n[0], ' ') }
  return { name: t.replace(/(^|\s)[にでは、]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim(), amount, year, month, day }
}

// 給料が入る口座（印が無ければ、名前に「楽天」と「ゆうき」がある口座）
export function salaryAccount<T extends { id: string; name: string; role?: string | null }>(accounts: T[]): T | null {
  return accounts.find(a => a.role === 'salary') ?? accounts.find(a => a.name.includes('楽天') && a.name.includes('ゆうき') && a.role !== 'savings' && a.role !== 'keep') ?? null
}

// ---------- 特別費のために、毎月いくら取り置くか ----------
// これから2年の特別費を、お金が出る日の順に並べ、「どの支払いの時も足りる」一番小さい毎月の額を出す。取り置くのは毎月の給料日。
//   いまの取り置きの残り（残高が入っていれば）は先に使う。給料・賞与・臨時収入・取り置きで払うと決めたものと、「毎月の積立」を入れたものは、別に用意するので入れない。
//   ふるさと納税など、税金のページから出る項目は入れない（税金が減る分で戻るため）
export interface AsidePay { name: string; date: string; amount: number }
export interface Aside { monthly: number; until: string | null; times: number; total: number; have: number; entered: boolean; pays: AsidePay[]; level: number }   // until＝いちばんきつい支払いの日、level＝何年もならした額
export function asideOf(inp: HomeInput): Aside {
  const { today, startDay } = inp, y = Number(today.slice(0, 4)), last = `${y + 2}${today.slice(4)}`
  const left = potsOf(inp, periodOfDate(today, startDay)).savings.left
  const have = Math.max(0, (left ?? 0) - savePlans(inp, y + 1).reduce((s, p) => s + (p.pay >= periodOfDate(today, startDay) ? p.got : 0), 0))   // 「毎月の積立」で貯めている分は、別に使うので除く
  const all = occurrences(inp.bigs, y + 3).flatMap(({ big: b, virtualYear }) => {
    const v = viaOf(inp, b), amount = (b.actual_amount ?? b.budget_amount) - (left == null ? b.saved_opening ?? 0 : 0)
    const date = v ? billDate(v.card, v.key, startDay) : bigDate(b)
    if (b.tax_key || b.monthly_amount || amount <= 0 || date <= today || (!v && (b.actual_amount != null || (!virtualYear && sourceOf(inp, bigPayKey(b, startDay), 'big', b.id))))) return []
    return [{ name: b.name, date, amount, months: b.repeat === 'yearly' ? 12 : b.repeat === 'every2y' ? 24 : 0 }]
  }).sort((a, b) => cmp(a.date, b.date))
  const times = (d: string) => {   // 今日より後、その日までの給料日の回数
    let n = 0
    for (let k = today.slice(0, 7); k <= d.slice(0, 7); k = shiftKey(k, 1)) { const pay = `${k}-${String(startDay).padStart(2, '0')}`; if (pay > today && pay <= d) n++ }
    return Math.max(1, n)
  }
  let sum = 0, best = { need: 0, at: -1, times: 1, total: 0 }
  all.forEach((p, i) => {
    if (p.date > last) return
    sum += p.amount
    const t = times(p.date), need = (sum - have) / t
    if (need > 0 && need >= best.need) best = { need, at: i, times: t, total: sum }
  })
  const seen = new Set<string>()
  const level = all.reduce((s, p) => { if (!p.months || seen.has(p.name)) return s; seen.add(p.name); return s + p.amount / p.months }, 0)
  return {
    monthly: up1000(best.need), until: best.at < 0 ? null : all[best.at].date, times: best.times, total: best.total, have, entered: left != null,
    pays: all.slice(0, best.at + 1).map(({ name, date, amount }) => ({ name, date, amount })), level: up1000(level),
  }
}
