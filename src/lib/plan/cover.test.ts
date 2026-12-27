import { describe, expect, it } from 'vitest'
import { coverOf, moveGuess, payBlocks, PILLAR, pillars, rowId, totalsOf } from './cover'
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
  it('口座を決めていない特別費は、日が過ぎても残す。移す額の初めの値は、その口座の毎月の支払い', () => {
    expect(coverOf(inp({ today: '2027-02-12' }), accounts, '2027-02').big.map(i => i.name)).toContain('車検'); expect(moveGuess(inp(), 'y')).toBe(75000)
  })
  it('いつまで、で先の支払いが変わる', () => {
    expect(coverOf(inp(), accounts, '2026-12').big.map(i => i.name)).toEqual(['JCBカード']); expect(coverOf(inp(), accounts, '2026-12').later).toEqual([])
  })
})

describe('2本の柱', () => {
  const b = (id: string, amount: number) => ({ id, name: id, amount, color: '#000' })
  const high = (l: { h: number }[]) => Math.round(l.reduce((s, x) => s + x.h, 0) + PILLAR.space * (l.length - 1))
  it('2本は同じ高さ。差は、足りない方の柱に出す', () => {
    const p = pillars([b('a', 300), b('b', 200)], [b('c', 400)])
    expect(p.pays.map(s => [s.name, s.amount])).toEqual([['あまる', 100], ['c', 400]]); expect(p.money.every(s => !s.gap)).toBe(true)
    expect([high(p.money), high(p.pays)]).toEqual([PILLAR.h, PILLAR.h])
    expect(pillars([b('a', 100)], [b('c', 400)]).money[0]).toMatchObject({ name: '足りない', amount: 300, gap: true })
  })
  it('小さい額も読める高さ。7件からは大きい5件とほか。0円は出さない', () => {
    const p = pillars([b('a', 1000000), b('z', 1), b('0', 0)], Array.from({ length: 9 }, (_, n) => b(`p${n}`, 1000 * (n + 1))))
    expect(p.money.map(s => s.h)).toEqual([PILLAR.h - PILLAR.space - PILLAR.min, PILLAR.min])
    expect(p.pays.filter(s => !s.gap).map(s => s.name)).toEqual(['p8', 'p7', 'p6', 'p5', 'p4', 'ほか4件']); expect(high(p.pays)).toBe(PILLAR.h)
    expect(pillars([], [])).toEqual({ money: [], pays: [] })
  })
  it('カードはまとめる', () => {
    const c = coverOf(inp(), accounts, '2027-02')
    expect(payBlocks([...c.big, ...c.monthly]).map(x => [x.name, x.amount])).toEqual([['JCBカード', 270000], ['車検', 100000], ['毎月の支払い', 30000]])
  })
})
