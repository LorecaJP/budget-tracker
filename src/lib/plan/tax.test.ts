import { describe, expect, it } from 'vitest'
import { amountOf, calc, emiRefund, incomeTax, linksOf, residentMonthly, ruleOf, usualBase, withheld, type PayMonth, type TaxData, type TaxInput } from './tax'

const inp = (kind: TaxInput['kind'], low: number | null, normal = low, high = normal, x: Partial<TaxInput> = {}): TaxInput => ({ year: 2027, kind, low, normal, high, actual: null, none: false, ...x })
const pay = (month: string, salary: number, x: Partial<PayMonth> = {}): PayMonth => ({ month, salary, bonus: 0, commute: 0, si: salary * .15, tax: 5000, resident: 0, ...x })
const base: TaxData = { yuuki: [], emi: [], inputs: [inp('base', 330000), inp('jan', 0, 300000, 500000), inp('jul', 0, 600000, 1200000), inp('mar', 350000, 450000, 500000), inp('sep', 350000, 450000, 500000), { ...inp('insurance', null), actual: 40000 }] }

describe('税金', () => {
  it('所得税の段', () => { expect(incomeTax(1_950_000).tax).toBe(97500); expect(incomeTax(3_300_000)).toEqual({ tax: 232500, rate: .1 }); expect(incomeTax(0).tax).toBe(0) })
  it('2026・2027年は基礎控除104万円。無い年は前の決まりを使う', () => {
    expect(ruleOf(2027).basic(4_000_000)).toBe(1_040_000); expect(ruleOf(2028).basic(4_000_000)).toBe(620_000); expect(ruleOf(2031)).toBe(ruleOf(2028))
  })
  it('毎月の所得税は、歩合の月に多く引かれる', () => {
    expect(withheld(2027, 330000, 49500, 380000) * 10).toBeLessThan(withheld(2027, 930000, 52500, 380000))
  })
  it('歩合があると戻り、「なし」だと戻る額が減る', () => {
    const some = calc(base, 2027, 1), none = calc({ ...base, inputs: base.inputs.map(i => (i.kind === 'jan' || i.kind === 'jul' ? { ...i, none: true } : i)) }, 2027, 1)
    expect(some.gross).toBe(330000 * 12 + 900000 + 900000)
    expect(some.diff).toBeGreaterThan(none.diff); expect(none.gross).toBe(330000 * 12 + 900000)
    expect(some.diff).toBe(some.withheld - some.tax)
  })
  it('ふるさと納税は低めほど少ない', () => {
    const f = ([0, 1, 2] as const).map(s => calc(base, 2027, s).furusato)
    expect(f[0]).toBeLessThan(f[1]); expect(f[1]).toBeLessThan(f[2]); expect(f[0] % 1000).toBe(0)
  })
  it('明細がある月は明細の額を使う', () => {
    const d: TaxData = { ...base, yuuki: [pay('2027-01', 800000, { commute: 20000, si: 50000, tax: 60000 }), pay('2027-03', 330000, { bonus: 500000, si: 120000, tax: 25000 })] }
    expect(calc(d, 2027, 0).gross).toBe(780000 + 330000 * 11 + 500000 + 350000)
    expect(amountOf(d, 2027, 'jan', 0)).toMatchObject({ amount: 450000, sure: true }); expect(amountOf(d, 2027, 'mar', 0)).toMatchObject({ amount: 500000, sure: true })
  })
  it('見込みを入れていない時は、前の明細から', () => {
    const d: TaxData = { yuuki: [pay('2026-05', 300000), pay('2026-06', 310000), pay('2026-07', 900000), pay('2026-03', 305000, { bonus: 400000 })], emi: [], inputs: [] }
    expect(usualBase(d)).toBe(305000); expect(amountOf(d, 2027, 'jul', 0).amount).toBe(0); expect(amountOf(d, 2027, 'jul', 1).amount).toBe(595000); expect(amountOf(d, 2027, 'mar', 1).amount).toBe(400000)
  })
  it('住民税は100円単位。収入が少なければ0', () => { expect(residentMonthly(2027, 6_600_000, 760000, 40000) % 100).toBe(0); expect(residentMonthly(2027, 900000, 0, 0)).toBe(0) })
  it('えみ：課税されない年収なら、引かれた分が全部戻る', () => {
    const d: TaxData = { yuuki: [], emi: [pay('2027-01', 95000, { tax: 280 })], inputs: [] }
    expect(emiRefund(d, 2027, [{ payKey: '2027-01', amount: 95000, state: 'paid' }])).toBe(300)
  })
  it('つなぐもの：戻る額は12月度、ふるさと納税は12月、12月の明細が入ったら出さない', () => {
    const d: TaxData = { ...base, yuuki: [pay('2026-08', 330000, { resident: 29800 })] }
    const l = linksOf(d, '2026-12-27')
    expect(l.items.filter(i => i.taxKey.startsWith('furusato')).map(i => [i.year, i.day])).toEqual([[2026, 31], [2027, 20]])
    expect(l.residentNow).toEqual({ month: '2026-08', amount: 29800 }); expect(l.residentSteps[0].from).toBe('2027-06')
    expect(linksOf({ ...d, yuuki: [...d.yuuki, pay('2026-12', 330000)] }, '2026-12-27').refunds.some(r => r.month === '2026-12')).toBe(false)
    expect(linksOf({ yuuki: [], emi: [], inputs: [] }, '2026-12-27').items).toEqual([])
  })
  it('1年分の明細がそろうと、年末調整の結果と1円まで同じになる（決まりどおりに手で計算した数字）', () => {
    // 年収 6,001,200円 → 4,000円の倍数で 6,000,000 → 所得 4,360,000。社会保険 720,000・基礎 1,040,000・配偶者 380,000・生命保険 40,000 → 2,180,000 × 10% − 97,500 = 120,500 × 1.021 → 123,000
    const yuuki = Array.from({ length: 12 }, (_, i) => pay(`2026-${String(i + 1).padStart(2, '0')}`, 500100 + 10000, { commute: 10000, si: 60000, tax: 20001 }))
    const r = calc({ yuuki, emi: [], inputs: [{ ...inp('insurance', null), year: 2026, actual: 40000 }] }, 2026, 0)
    expect(r).toMatchObject({ gross: 6001200, withheld: 240012, tax: 123000, diff: 117012 })
  })
})
