import { describe, expect, it } from 'vitest'
import { average, billMonth, billed, cardOf, extraIn, lastMonth, nextBillMonth, payIn, restOf, usageRange, usedForecast, type CardData } from './cards'

const d: CardData = {
  totals: [{ card: 'rakuten', month: '2026-10', amount: 40000 }, { card: 'rakuten', month: '2026-11', amount: 50000 }, { card: 'rakuten', month: '2026-12', amount: 60000 }],
  months: [{ card: 'rakuten', month: '2027-01', used: 30000, used_date: '2026-12-15', billed: null }, { card: 'jcb', month: '2027-01', used: null, used_date: null, billed: 168000 }],
  installments: [{ id: 'a', card: 'jcb', name: 'ソファ', total: 50000, monthly: 20000, fee: 500, first_month: '2027-02' }],
}
describe('カード', () => {
  it('月度とカードの請求月：楽天は同じ月、JCB は次の月', () => {
    expect(billMonth('rakuten', '2026-12', 25)).toBe('2026-12')
    expect(billMonth('jcb', '2026-12', 25)).toBe('2027-01')
  })
  it('買い物の期間：楽天は前の月、JCB は16日〜15日', () => {
    expect(usageRange('rakuten', '2027-01')).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(usageRange('jcb', '2027-02')).toEqual({ start: '2026-12-16', end: '2027-01-15' })
    expect(nextBillMonth('jcb', '2026-12-27')).toBe('2027-02')
    expect(nextBillMonth('jcb', '2026-12-15')).toBe('2027-01')
    expect(nextBillMonth('rakuten', '2026-12-31')).toBe('2027-01')
  })
  it('請求額は明細、無ければ手入力。平均は直近3回', () => {
    expect(billed(d, 'rakuten', '2026-12')).toBe(60000)
    expect(billed(d, 'jcb', '2027-01')).toBe(168000)
    expect(billed(d, 'jcb', '2027-02')).toBeNull()
    expect(average(d, 'rakuten', '2027-01')).toBe(50000)
    // 明細の中の分割・リボは除く（先の月には別に足すため）
    expect(average({ ...d, totals: [{ card: 'jcb', month: '2026-12', amount: 100000, split: 30000 }], months: [] }, 'jcb', '2027-01')).toBe(70000)
  })
  it('見込み＝使った額＋残りの日数ぶんの平均', () => {
    expect(usedForecast(d, 'rakuten', '2027-01', 50000)).toBe(56000)   // 30000 + 50000×16/31
    expect(usedForecast(d, 'rakuten', '2027-02', 50000)).toBeNull()
  })
  it('分割：最後の回は残りだけ。手数料は毎回', () => {
    const x = d.installments[0]
    expect(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05'].map(m => payIn(x, m))).toEqual([0, 20500, 20500, 10500, 0])
    expect(restOf(x, '2027-01')).toBe(50000); expect(restOf(x, '2027-04')).toBe(10000); expect(restOf(x, '2027-06')).toBe(0)
    expect(lastMonth(x)).toBe('2027-04'); expect(extraIn(d, 'jcb', '2027-02')).toBe(20500)
  })
  it('名前からカードを見分ける', () => {
    expect(cardOf({ name: 'JCBカード' })).toBe('jcb'); expect(cardOf({ name: '楽天カード' })).toBe('rakuten'); expect(cardOf({ name: '電気代' })).toBeNull()
  })
})
