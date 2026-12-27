// 新しい画面で共通に使う、表示と入力の小さな関数
export const yen = (n: number) => (n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('ja-JP') + '円'
// 全角や「円」が混ざっていても数字だけ読む。空なら null
export const num = (v: string) => { const d = v.normalize('NFKC').replace(/[^0-9]/g, ''); return d ? Math.min(Number(d), 99_999_999) : null }
export const comma = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('ja-JP'))
export const dec1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ja-JP')
export function todayIso(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const hm = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
// 金額の文字：まだ何も分からない＝まだ、いま分かっている分だけ＝「11,216円〜」、自分で入れた目安＝「約」
export const amtText = (v: { amount: number | null; approx: boolean; least?: boolean }) =>
  !v.approx ? (v.amount == null ? '―' : yen(v.amount)) : !v.amount ? 'まだ' : v.least ? `${yen(v.amount)}〜` : `約${yen(v.amount)}`
