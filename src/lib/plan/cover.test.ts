import { describe, expect, it } from 'vitest'
import { coverOf, rowId, totalsOf } from './cover'
import type { HomeInput } from './home'

const rule = (id: string, name: string, amount: number, due_day: number, account_id = 'y', x = {}) => ({ id, name, direction: 'out' as const, amount, due_day, account_id, category_id: null, ...x })
const big = (id: string, name: string, planned_month: number, due_day: number, budget_amount: number, x = {}) => ({ id, name, year: 2027, planned_month, due_day, budget_amount, actual_amount: null, is_reserved: false, monthly_amount: null, saved_opening: 0, account_id: null, repeat: 'once' as const, ...x })
const pay = (period_month: string, name: string, amount: number) => ({ period_month, category_id: name, name, amount })
const inp = (x: Partial<HomeInput> = {}): HomeInput => ({
  startDay: 25, today: '2026-12-28', lines: [], funds: [], accounts: [], divisions: {}, pots: [], savings: null,
  rules: [rule('w', 'Wi-Fi代', 5000, 25), rule('h', '家賃', 70000, 1), rule('o', 'おこづかい', 30000, 5, 'r'), rule('j', 'JCBカード', 0, 10, 'r', { card_source: 'jcb' })],
  bigs: [big('s', '車検', 2, 9, 100000), big('z', '済んだもの', 2, 11, 9000, { actual_amount: 9000 })],
  incomeActuals: [pay('2026-11', 'えみ給料', 90000), pay('2026-12', 'ゆうき給料', 250000)],
  cards: { totals: [{ card: 'jcb', month: '2027-01', amount: 120000 }], months: [], installments: [{ id: 'k', card: 'jcb', name: 'スキップ', total: 150000, monthly: 150000, fee: 0, first_month: '2027-03' }] }, ...x,
})
const acc = (id: string, name: string, balance: number | null, x = {}) => ({ id, name, type: 'bank' as const, role: 'normal' as const, balance, balance_date: balance == null ? null : '2026-12-28', ...x })
const accounts = [acc('r', 'ゆうき楽天', 200000), acc('e', 'えみ楽天', null), acc('y', 'ゆうちょ', 80000), acc('g', '現金', 10000, { type: 'cash' }), acc('k', '本来の貯金', 900000, { role: 'keep' }), acc('n', '使っていない銀行', null)]

describe('手元のお金と支払い', () => {
  it('残高とまだ入っていない給料を足し、これから払うものを引く。貯金（使わない）は入れない', () => {
    const c = coverOf(inp(), accounts, '2027-02')
    expect(c.accounts.map(a => a.id)).toEqual(['r', 'g'])
    expect(c.incomes).toMatchObject([{ name: 'えみ給料', date: '2026-12-31', amount: 90000, approx: true }])   // ゆうきの給料は、もう残高に入っている
    expect(c.big.map(i => [i.name, i.key, i.amount])).toEqual([['JCBカード', '2026-12', 120000], ['車検', '2027-01', 100000], ['JCBカード', '2027-01', 0], ['JCBカード', '2027-02', 150000]])
    expect(c.monthly.map(i => i.name)).toEqual(['おこづかい'])   // ゆうちょの家賃は、もう分けてあるので出さない
    expect(totalsOf(c, new Set(), new Set())).toMatchObject({ money: 300000, pay: 400000, left: -100000, least: true, entered: true })
  })
  it('印を外すと数えない。先の月の給料の残りは、印を付けた時だけ足す', () => {
    const c = coverOf(inp(), accounts, '2027-02'), car = c.big.find(i => i.name === '車検')!
    expect(totalsOf(c, new Set([rowId(car)]), new Set()).left).toBe(0)
    expect(c.later.map(l => [l.key, l.salary, l.monthly])).toEqual([['2027-01', 340000, 105000], ['2027-02', 340000, 105000]])
    expect(totalsOf(c, new Set(), new Set(['later|2027-01'])).left).toBe(-100000 + 235000)
  })
  it('えみの給料は、入った後もその月度の間は数える（口座を出さないため）', () => {
    const at = (today: string) => coverOf(inp({ today, incomeActuals: [pay('2026-12', 'えみ給料', 95000), pay('2026-12', 'ゆうき給料', 250000)] }), accounts, '2027-02').incomes.map(i => [i.name, i.amount, i.approx])
    expect(at('2027-01-05')).toEqual([['えみ給料', 95000, false]])
  })
  it('いつまで、で先の支払いが変わる', () => {
    expect(coverOf(inp(), accounts, '2026-12').big.map(i => i.name)).toEqual(['JCBカード']); expect(coverOf(inp(), accounts, '2026-12').later).toEqual([])
  })
  it('残高が古い時は、その後に出入りしたものも数える', () => {
    const old = accounts.map(a => (a.balance == null ? a : { ...a, balance_date: '2026-12-24' }))
    const c = coverOf(inp(), old, '2026-12')
    expect(c.incomes.map(i => i.name).sort()).toEqual(['えみ給料', 'ゆうき給料'].sort()); expect(c.monthly.map(i => i.name)).toEqual(['おこづかい'])
  })
})
