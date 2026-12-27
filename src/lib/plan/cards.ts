// カードの請求（CLAUDE.md §12「画面の設計の決定版」カード）。純粋関数だけ（テスト：cards.test.ts）。
//   month : 引き落とされる月 'YYYY-MM'（楽天の明細の「○月ご請求」と同じ）
//   key   : 25日始まりの月度。楽天は27日なので同じ月、JCB は10日なので次の月の請求が入る
import { dueDateIn, keyDiff, monthKey, parseKey, shiftKey } from './allocation'

export type CardId = 'rakuten' | 'jcb'
export const CARD_IDS: CardId[] = ['rakuten', 'jcb']
// close＝締め日（31＝月末）。JCB は15日締め・翌月10日払い
export const CARDS: Record<CardId, { name: string; short: string; color: number; payDay: number; close: number }> = {
  rakuten: { name: '楽天カード', short: '楽天', color: 0, payDay: 27, close: 31 },
  jcb: { name: 'JCBカード', short: 'JCB', color: 5, payDay: 10, close: 15 },
}
export interface CardMonth { card: CardId; month: string; used: number | null; used_date: string | null; billed: number | null }
export interface Installment { id: string; card: CardId; name: string; total: number; monthly: number; fee: number; first_month: string }
export interface CardData {
  totals: { card: CardId; month: string; amount: number }[]   // 読み込んだ明細の合計
  months: CardMonth[]
  installments: Installment[]
}
export const NO_CARDS: CardData = { totals: [], months: [], installments: [] }

// 毎月の項目がどのカードか（印が無ければ名前で見分ける）
export function cardOf(r: { name: string; card_source?: string | null; pay_method?: string | null }): CardId | null {
  if (cardPaid(r.pay_method)) return null   // カードで払うもの（サブスク）。カードの請求の行ではない
  if (r.card_source === 'rakuten' || r.card_source === 'jcb') return r.card_source
  return /JCB/i.test(r.name) ? 'jcb' : /楽天カード/.test(r.name) ? 'rakuten' : null
}
export const billMonth = (card: CardId, key: string, startDay: number) => (CARDS[card].payDay >= startDay ? key : shiftKey(key, 1))
export const billDate = (card: CardId, key: string, startDay: number) => dueDateIn(key, CARDS[card].payDay, startDay, 'out').date

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate()
// その請求に入る買い物の期間
export function usageRange(card: CardId, month: string): { start: string; end: string } {
  const p = parseKey(shiftKey(month, -1))
  if (CARDS[card].close >= 31) return { start: iso(p.y, p.m, 1), end: iso(p.y, p.m, daysIn(p.y, p.m)) }
  const q = parseKey(shiftKey(month, -2))
  return { start: iso(q.y, q.m, CARDS[card].close + 1), end: iso(p.y, p.m, CARDS[card].close) }
}

// ---------- 分割・リボ ----------
export const timesOf = (x: Pick<Installment, 'total' | 'monthly'>) => Math.ceil(x.total / x.monthly)
export const lastMonth = (x: Installment) => shiftKey(x.first_month, timesOf(x) - 1)
// その月の請求に乗る額（手数料こみ）
export function payIn(x: Installment, month: string): number {
  const n = keyDiff(x.first_month, month)
  return n < 0 || n >= timesOf(x) ? 0 : Math.min(x.monthly, x.total - x.monthly * n) + x.fee
}
// その月の引き落としの前に残っている額
export function restOf(x: Installment, month: string): number {
  return Math.max(0, x.total - x.monthly * Math.max(0, keyDiff(x.first_month, month)))
}
export const extraIn = (d: CardData, card: CardId, month: string) => d.installments.filter(x => x.card === card).reduce((s, x) => s + payIn(x, month), 0)

// ---------- 請求額 ----------
export function billed(d: CardData, card: CardId, month: string): number | null {
  return d.totals.find(t => t.card === card && t.month === month)?.amount ?? d.months.find(m => m.card === card && m.month === month)?.billed ?? null
}
// まだ請求が決まっていない月に、いま分かっている額：今日までに使った額 ＋ 分割・リボ・スキップ払い。
// 買い物の予想（平均）は入れない（オーナーの希望）。何も分からなければ null
export function known(d: CardData, card: CardId, month: string): number | null {
  const used = d.months.find(x => x.card === card && x.month === month)?.used ?? 0
  return used + extraIn(d, card, month) || null
}
// 「払い方」で、カードを選んでいるか（特別費・サブスク）
export const cardPaid = (payMethod: string | null | undefined): CardId | null => CARD_IDS.find(c => CARDS[c].name === payMethod) ?? null
export const billKey = (card: CardId, month: string, startDay: number) => (CARDS[card].payDay >= startDay ? month : shiftKey(month, -1))   // billMonth の逆
export const nextBillMonth = (card: CardId, today: string) => {   // 今日の買い物が入る請求の月
  const y = +today.slice(0, 4), m = +today.slice(5, 7), dd = +today.slice(8, 10)
  return shiftKey(monthKey(y, m), dd > CARDS[card].close ? 2 : 1)
}
