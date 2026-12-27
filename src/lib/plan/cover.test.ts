import { describe, expect, it } from 'vitest'
import { coverOf, moveGuess, rowId, stepsOf, totalsOf } from './cover'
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
  it('いつまで、で先の支払いが変わる', () => {
    expect(coverOf(inp(), accounts, '2026-12').big.map(i => i.name)).toEqual(['JCBカード']); expect(coverOf(inp(), accounts, '2026-12').later).toEqual([])
  })
  it('残高は、入れた日のあとに出入りしたものを足し引きして、今日の額にする', () => {
    const old = accounts.map(a => (a.balance == null ? a : { ...a, balance_date: '2026-12-24' }))
    // ゆうき楽天 200,000 ＋ 25日の給料 250,000。家賃やWi-Fiはゆうちょなので変わらない
    expect(coverOf(inp(), old, '2026-12').accounts.map(a => [a.id, a.balance])).toEqual([['r', 450000], ['g', 10000]])
  })
  it('えみの給料は、おこづかいを引いた額。入る日が過ぎたら、ゆうき楽天の残高に足す。払ったカードは残高から引いて、並べない', () => {
    const at = (today: string) => coverOf(inp({ today, rules: [...inp().rules, rule('eo', 'えみおこづかい', 20000, 25, 'e')] }), accounts, '2027-02')
    expect(at('2026-12-28').incomes).toMatchObject([{ name: 'えみ給料', amount: 70000, minus: 20000 }])
    const jan = at('2027-01-13')
    expect(jan.incomes).toEqual([]); expect(jan.accounts[0].balance).toBe(200000 + 70000 - 30000 - 120000); expect(jan.big.map(i => i.key)).toEqual(['2027-01', '2027-01', '2027-02'])
    // 残高を入れ直したら、それまでの出入りは入っているとみなす
    const again = accounts.map(a => (a.id === 'r' ? { ...a, balance: 99, balance_date: '2027-01-13' } : a))
    expect(coverOf(inp({ today: '2027-01-13' }), again, '2027-02').accounts[0].balance).toBe(99)
  })
  it('えみの給料は手で入れられる。使うのはその月度の間だけ', () => {
    const put = (date: string) => accounts.map(a => (a.id === 'e' ? { ...a, balance: 55000, balance_date: date } : a))
    expect(coverOf(inp(), put('2026-12-28'), '2026-12').incomes).toMatchObject([{ amount: 55000, approx: false, typed: true }])
    expect(coverOf(inp(), put('2026-12-20'), '2026-12').incomes).toMatchObject([{ amount: 90000, approx: true, typed: false }])
    expect(coverOf(inp({ today: '2027-01-02' }), put('2026-12-28'), '2026-12').accounts[0].balance).toBe(255000)   // 入る日が過ぎたら、ゆうき楽天に足す
  })
  it('口座を決めていない特別費は、日が過ぎても残す。移す額の初めの値は、その口座の毎月の支払い', () => {
    expect(coverOf(inp({ today: '2027-02-12' }), accounts, '2027-02').big.map(i => i.name)).toContain('車検'); expect(moveGuess(inp(), 'y')).toBe(75000)
  })
  it('いつまで、で先の支払いが変わる', () => {
    expect(coverOf(inp(), accounts, '2026-12').big.map(i => i.name)).toEqual(['JCBカード']); expect(coverOf(inp(), accounts, '2026-12').later).toEqual([])
  })
})

describe('日にち順の残り', () => {
  const c = coverOf(inp(), accounts, '2027-02'), none = new Set<string>()
  it('日にち順に足し引きする。0円は出さない。最後の残りは、全体の計算と同じ', () => {
    const r = stepsOf(c, none, none)
    expect(r.now).toBe(300000)   // えみの給料（予定）も、最初から手元のお金
    expect(r.steps.map(s => [s.when, s.name, s.amount, s.after])).toEqual([['1/5', 'おこづかい', -30000, 270000], ['1/12', 'JCBカード', -120000, 150000], ['2/9', '車検', -100000, 50000], ['3/10', 'JCBカード', -150000, -100000]])
    expect(r.steps.at(-1)!.after).toBe(totalsOf(c, none, none).left); expect(r.max).toBe(300000)
  })
  it('外した行は残るが、残りは変わらない。先の月の給料の残りは、選んだ時だけ', () => {
    const car = rowId(c.big.find(i => i.name === '車検')!), r = stepsOf(c, new Set([car]), new Set(['later|2027-01']))
    expect(r.steps.map(s => [s.name, s.counted, s.after]).slice(2)).toEqual([['1月の給料残り', true, 385000], ['車検', false, 385000], ['JCBカード', true, 235000]])
  })
  it('毎月の積立は、手元のお金の中で移るだけなので数えない', () => {
    const d = big('d', 'ディズニー', 10, 5, 250000, { monthly_amount: 10000, created_at: '2026-10-27' })
    const a = coverOf(inp(), accounts, '2027-02'), b = coverOf(inp({ bigs: [...inp().bigs, d] }), accounts, '2027-02')
    expect(b).toEqual(a)
  })
})
