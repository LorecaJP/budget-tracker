// カードの明細のCSV（楽天 e-NAVI／MyJCB）を読む。純粋関数だけ（テスト：cardcsv.test.ts）。
// amount は「その月に請求される額」（分割は今回の分・手数料こみ）＝合計が請求額と一致する。名前やカード番号は取り出さない。
import { categorize, type RakutenItem } from './rakuten/parse'

export interface ParsedCard {
  card: 'rakuten' | 'jcb'
  statement_month: string        // 引き落とされる月 'YYYY-MM'
  items: RakutenItem[]
  total: number
  stated: number | null          // 明細に書いてある請求額（確かめ用。無ければ null）
  prepaid?: number               // JCB：引き落としの前に払い終えた分（total に入っている。stated には入っていない）
  later?: { month: string; amount: number; count: number }[]   // JCB：スキップ払いに変えて、先の月に払う分（手数料こみ）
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
// 店名の前に付く「マスター国内利用　MZZ 」などを除く（請求が決まる前と後で名前が変わるため）
const shop = (s = '') => s.trim().replace(/^(マスター|ビザ|VISA|ＶＩＳＡ|JCB|ＪＣＢ)(国内|海外)利用[\s　]*([A-Z]{2,3}[\s　]+)?/, '')
const done = (card: ParsedCard['card'], statement_month: string, items: RakutenItem[], stated: number | null): ParsedCard | null =>
  items.length ? { card, statement_month, items, total: items.reduce((s, i) => s + i.amount, 0), stated } : null

export function parseCardCsv(text: string): ParsedCard | null {
  const rows = csvRows(text), col = (h: string[], re: RegExp) => h.findIndex(c => re.test(c.normalize('NFKC')))
  // ---- JCB ----
  const pay = isoDay(rows.find(r => r.some(c => c.includes('今回のお支払日')))?.at(-1))
  const j = rows.findIndex(r => r.some(c => c.includes('お支払い金額')) && r.some(c => c.includes('ご利用先')))
  if (pay && j >= 0) {
    const h = rows[j], D = col(h, /ご利用日/), M = col(h, /ご利用先/), P = col(h, /支払区分/), A = col(h, /お支払い金額/), G = col(h, /^ご利用金額/), X = col(h, /訂正サイン/), N = col(h, /摘要/)
    // 支払いの額が空で、取り消しでもスキップ払いでもない行は、引き落としの前に払い終えた買い物（オーナーに確認済み）
    const early = (r: string[]) => money(r[A]) == null && !!isoDay(r[D]) && !(r[X] ?? '').trim() && !/支払\d{4}年/.test((r[N] ?? '').normalize('NFKC'))
    let prepaid = 0
    const items = rows.slice(j + 1).flatMap((r): RakutenItem[] => {
      const paid = early(r), amount = money(r[paid ? G : A]), merchant = shop(r[M])
      if (!amount || !merchant) return []
      if (paid) prepaid += amount
      const how = (r[P] ?? '').normalize('NFKC').trim()   // 1＝1回、2＝2回、3以上＝分割、S＝スキップ払い
      return [{ use_date: isoDay(r[D]) ?? pay, merchant, amount, person: '本人', category: /リボ/.test(how) || Number(how) >= 3 ? SPLIT : categorize(merchant) }]
    })
    // 摘要の「支払２０２７年０３月…支払総額５３０円」
    const later = new Map<string, { month: string; amount: number; count: number }>()
    for (const r of rows.slice(j + 1)) {
      const m = money(r[A]) == null && (r[N] ?? '').normalize('NFKC').match(/支払(\d{4})年(\d{1,2})月[\s\S]*?支払総額([\d,]+)円/)
      if (!m) continue
      const month = `${m[1]}-${m[2].padStart(2, '0')}`, x = later.get(month) ?? { month, amount: 0, count: 0 }
      later.set(month, { month, amount: x.amount + money(m[3])!, count: x.count + 1 })
    }
    const c = done('jcb', pay.slice(0, 7), items, money(rows.find(r => r.some(c => c.includes('今回のお支払金額合計')))?.at(-1)))
    return c && { ...c, ...(prepaid ? { prepaid } : {}), ...(later.size ? { later: [...later.values()] } : {}) }
  }
  // ---- 楽天 ----
  const k = rows.findIndex(r => r.some(c => c.includes('利用店名')) && r.some(c => /月支払金額$/.test(c)))
  if (k < 0) return null
  const h = rows[k], D = col(h, /^利用日/), M = col(h, /利用店名/), W = col(h, /利用者/), P = col(h, /支払方法/), A = col(h, /^\d+月支払金額/), T = col(h, /支払総額/), B = col(h, /当月請求額/)
  const items = rows.slice(k + 1).flatMap((r): RakutenItem[] => {
    // 日付の無い行は、上の行の補足（高速の区間・海外の換算）。支払金額が空の行は支払総額を見る（ポイントで払った分など。本物の2026年6月分で、これで請求額と合った）
    const use_date = isoDay(r[D]), amount = money(r[A]) ?? money(r[T]), merchant = shop(r[M])
    return use_date && amount && merchant ? [{ use_date, merchant, amount, person: r[W] || '本人', category: /分割|リボ/.test(r[P] ?? '') ? SPLIT : categorize(merchant) }] : []
  })
  // 請求月は見出しの「12月支払金額」。年は、一番新しい利用日より後の最初のその月
  const m = Number(h.map(c => c.normalize('NFKC').match(/^(\d{1,2})月支払金額/)?.[1]).find(Boolean)), last = items.map(i => i.use_date).sort().at(-1)
  if (!m || !last) return null
  const y = Number(last.slice(0, 4)) + (m < Number(last.slice(5, 7)) ? 1 : 0)
  return done('rakuten', `${y}-${String(m).padStart(2, '0')}`, items, B < 0 ? null : rows.slice(k + 1).reduce((s, r) => s + (money(r[B]) ?? 0), 0))
}

// 前に登録した行のうち、今回の明細にもある行（1行につき1回だけ数える）。店名は PDF と CSV で空白や全角が違うので、そろえて頭の3文字で比べる
type Row = { use_date: string; amount: number; merchant: string }
export function sameRows<T extends Row>(old: T[], now: Row[]): T[] {
  const key = (r: Row) => `${r.use_date}|${r.amount}|${shop(r.merchant).normalize('NFKC').replace(/\s/g, '').slice(0, 3)}`
  const n = new Map<string, number>()
  for (const r of now) n.set(key(r), (n.get(key(r)) ?? 0) + 1)
  return old.filter(r => { const c = n.get(key(r)) ?? 0; if (c) n.set(key(r), c - 1); return c > 0 })
}
