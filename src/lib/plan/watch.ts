// 減らしたい店：カードの明細から、店ごとに月の額を数える（純粋関数。テスト watch.test.ts）
//   月は買った日で数える。明細がある一番新しい月まで（それより先は、まだ分からないので出さない）
import { keyRange, shiftKey } from './allocation'

export interface Watch { name: string; keys: string[]; limit: number }   // keys＝店の名前の一部、limit＝1か月の目安（円）
export interface WatchMonth { month: string; count: number; amount: number }
export const WATCH_DEFAULT: Watch[] = [
  { name: 'DMM', keys: ['DMM', 'ディーエムエム'], limit: 0 },
  { name: 'スタバ', keys: ['スターバックス', 'スタバ'], limit: 3000 },
]
// 明細の書き方の違い（半角カナ・小さい字・長音）をそろえる。例：「ｽﾀ-ﾊﾞﾂｸｽ」と「スターバックス」が同じになる
const BIG: Record<string, string> = { ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ッ: 'ツ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ' }
export const flatShop = (s: string) => s.normalize('NFKC').toLowerCase()
  .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/[ァィゥェォッャュョヮ]/g, c => BIG[c]).replace(/[\s\-‐−ー・.,]/g, '')
export const hits = (w: Watch, merchant: string) => { const m = flatShop(merchant); return w.keys.some(k => { const f = flatShop(k); return !!f && m.includes(f) }) }

type Tx = { use_date: string; merchant: string; amount: number }
export const lastWatchMonth = (txs: Tx[]) => txs.reduce((m, t) => (t.use_date.slice(0, 7) > m ? t.use_date.slice(0, 7) : m), '')
// 新しい月から順に n か月分
export function watchMonths(w: Watch, txs: Tx[], n = 12): WatchMonth[] {
  const last = lastWatchMonth(txs)
  if (!last) return []
  const mine = txs.filter(t => hits(w, t.merchant)), first = txs.reduce((m, t) => (t.use_date.slice(0, 7) < m ? t.use_date.slice(0, 7) : m), last)
  const from = shiftKey(last, 1 - n)
  return keyRange(from > first ? from : first, last).reverse().map(month => {
    const l = mine.filter(t => t.use_date.startsWith(month))
    return { month, count: l.length, amount: l.reduce((s, t) => s + t.amount, 0) }
  })
}
export function readWatch(raw: string | null): Watch[] {
  try {
    const v = JSON.parse(raw ?? 'null')
    if (Array.isArray(v)) return v.filter(w => typeof w?.name === 'string' && Array.isArray(w.keys)).map(w => ({ name: w.name, keys: w.keys.map(String), limit: Math.max(0, Number(w.limit) || 0) }))
  } catch { /* 読めない時は初めの形 */ }
  return WATCH_DEFAULT
}
