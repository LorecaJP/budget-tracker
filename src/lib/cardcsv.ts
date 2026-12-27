// カードの明細のCSV（楽天 e-NAVI／MyJCB）を読む。純粋関数だけ（テスト：cardcsv.test.ts）。
// amount は「その月に請求される額」（分割は今回の分・手数料こみ）＝合計が請求額と一致する。名前やカード番号は取り出さない。
import { categorize, type RakutenItem } from './rakuten/parse'

export interface ParsedCard {
  card: 'rakuten' | 'jcb'
  statement_month: string        // 引き落とされる月 'YYYY-MM'
  items: RakutenItem[]
  total: number
  stated: number | null          // 明細に書いてある請求額（確かめ用。無ければ null）
}
export const SPLIT = '分割・リボ'

// 楽天は UTF-8、JCB は Shift_JIS
export function decodeCsv(bytes: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('shift_jis').decode(bytes) }
}
export function csvRows(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = [], cell = '', q = false
  const t = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) { row.push(cell); out.push(row) }
  return out
}
const money = (s = '') => { const t = s.normalize('NFKC').replace(/[,\s円¥]/g, ''); return /^[-−▲△]?\d+$/.test(t) ? Number(t.replace(/^[−▲△]/, '-')) : null }
const isoDay = (s = '') => { const m = s.trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null }
const done = (card: ParsedCard['card'], statement_month: string, items: RakutenItem[], stated: number | null): ParsedCard | null =>
  items.length ? { card, statement_month, items, total: items.reduce((s, i) => s + i.amount, 0), stated } : null

export function parseCardCsv(text: string): ParsedCard | null {
  const rows = csvRows(text), col = (h: string[], re: RegExp) => h.findIndex(c => re.test(c.normalize('NFKC')))
  // ---- JCB ----
  const pay = isoDay(rows.find(r => r.some(c => c.includes('今回のお支払日')))?.at(-1))
  const j = rows.findIndex(r => r.some(c => c.includes('お支払い金額')) && r.some(c => c.includes('ご利用先')))
  if (pay && j >= 0) {
    const h = rows[j], D = col(h, /ご利用日/), M = col(h, /ご利用先/), P = col(h, /支払区分/), A = col(h, /お支払い金額/)
    const items = rows.slice(j + 1).flatMap((r): RakutenItem[] => {
      const amount = money(r[A]), merchant = (r[M] ?? '').trim()
      if (!amount || !merchant) return []
      const how = (r[P] ?? '').normalize('NFKC').trim()   // 1＝1回、2＝2回、3以上＝分割、S＝スキップ払い
      return [{ use_date: isoDay(r[D]) ?? pay, merchant, amount, person: '本人', category: /リボ/.test(how) || Number(how) >= 3 ? SPLIT : categorize(merchant) }]
    })
    return done('jcb', pay.slice(0, 7), items, money(rows.find(r => r.some(c => c.includes('今回のお支払金額合計')))?.at(-1)))
  }
  // ---- 楽天 ----
  const k = rows.findIndex(r => r.some(c => c.includes('利用店名')) && r.some(c => c.includes('当月請求額')))
  if (k < 0) return null
  const h = rows[k], D = col(h, /^利用日/), M = col(h, /利用店名/), W = col(h, /利用者/), P = col(h, /支払方法/), A = col(h, /当月請求額/)
  const items = rows.slice(k + 1).flatMap((r): RakutenItem[] => {
    const use_date = isoDay(r[D]), amount = money(r[A]), merchant = (r[M] ?? '').trim()   // 日付の無い行は、上の行の補足（高速の区間・海外の換算）
    return use_date && amount && merchant ? [{ use_date, merchant, amount, person: r[W] || '本人', category: /分割|リボ/.test(r[P] ?? '') ? SPLIT : categorize(merchant) }] : []
  })
  // 請求月は見出しの「12月支払金額」。年は、一番新しい利用日より後の最初のその月
  const m = Number(h.map(c => c.normalize('NFKC').match(/^(\d{1,2})月支払金額/)?.[1]).find(Boolean)), last = items.map(i => i.use_date).sort().at(-1)
  if (!m || !last) return null
  const y = Number(last.slice(0, 4)) + (m < Number(last.slice(5, 7)) ? 1 : 0)
  return done('rakuten', `${y}-${String(m).padStart(2, '0')}`, items, null)
}
