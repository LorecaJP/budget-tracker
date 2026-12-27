// 「明細を読み込む」：PDF 1つから、給与明細（2人分・賞与）か楽天カードの明細かを見分けて読む。
import type { ParsedPayslip } from './payslip/types'
import type { ParsedRakuten } from './rakuten/parse'

export type Read = { kind: 'pay'; pay: ParsedPayslip } | { kind: 'rakuten'; card: ParsedRakuten } | { kind: 'jcb' } | { kind: 'unknown' }

// 文字の中身から種類を見分ける。JCB の明細に出る「楽天」の店と間違えないよう、カードの名前で見る
export function kindOf(text: string): 'rakuten' | 'jcb' | 'pay' | null {
  const t = text.normalize('NFKC').replace(/\s/g, '')
  if (/楽天カード|楽天e-NAVI/i.test(t)) return 'rakuten'
  if (/給与|給料|賞与|支給合計|差引支給|振込支給/.test(t)) return 'pay'
  if (/JCB|ジェーシービー/i.test(t)) return 'jcb'
  if (/ご請求/.test(t)) return 'rakuten'
  return null
}
export async function readStatement(file: File): Promise<Read> {
  const pdf = await import('./payslip/extract')
  const { text, hasTextLayer } = await pdf.extractPdfText(file)
  if (!hasTextLayer) {   // 文字が入っていない＝紙をスキャンした給与明細
    const { ocrPayslipImage } = await import('./payslip/ocr')
    const pay = await ocrPayslipImage(await pdf.renderPdfFirstPage(file))
    return pay.gross ? { kind: 'pay', pay } : { kind: 'unknown' }
  }
  const kind = kindOf(text)
  if (kind === 'jcb') return { kind }
  if (kind !== 'pay') {
    const { parseRakuten } = await import('./rakuten/parse')
    const r = await pdf.extractPdfRows(file), card = parseRakuten(r.rows, r.text)
    if (card.items.length && card.statement_month) return { kind: 'rakuten', card }
  }
  const { parsePayslipText } = await import('./payslip/parse')
  const pay = parsePayslipText(text)
  return pay.gross ? { kind: 'pay', pay } : { kind: 'unknown' }
}
// 25日払いが休みで前の平日（22〜24日）になった給料と、賞与は、その月の25日に入れる（同じ月度にするため）
export function payday(iso: string, kind: 'salary' | 'bonus'): string {
  const d = Number(iso.slice(8, 10))
  return kind === 'bonus' || (d >= 22 && d <= 24) ? `${iso.slice(0, 7)}-25` : iso
}
