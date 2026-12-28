import { describe, expect, it } from 'vitest'
import { netIncomes, type BigPayment, type PlanLine, type PlanRule } from './allocation'
import { asideOf, byAccount, chargesOn, homeItems, nextBonusMonth, occurrences, parseQuick, potsOf, ringOf, RING, salaryOf, savePlans, sourcesIn, specialItems, subDates, subItems, subList, withTaxItems, type HomeInput } from './home'

const rule = (id: string, o: Partial<PlanRule> = {}): PlanRule => ({ id, name: id, direction: 'out', amount: 1000, due_day: 27, account_id: null, category_id: null, ...o })
const big = (id: string, o: Partial<BigPayment> = {}): BigPayment => ({ id, name: id, year: 2027, planned_month: 5, due_day: null, budget_amount: 10000, actual_amount: null, is_reserved: true, monthly_amount: null, saved_opening: 0, account_id: null, repeat: 'once', ...o })
const line = (month: string, kind: 'payment' | 'big', id: string, o: Partial<PlanLine> = {}): PlanLine => ({ period_month: month, kind, payment_id: kind === 'payment' ? id : null, special_id: kind === 'big' ? id : null, planned: null, actual: null, allocated: null, ...o })
const input = (o: Partial<HomeInput> = {}): HomeInput => ({ startDay: 25, today: '2026-12-27', rules: [], bigs: [], lines: [], funds: [], incomeActuals: [], accounts: [], divisions: {}, pots: [], savings: null, ...o })

describe('homeItems', () => {
  it('固定費→変動費→特別費の順で、毎月同じ並び', () => {
    const inp = input({ rules: [rule('食費', { category_id: 'v', due_day: null }), rule('家賃', { due_day: 4 }), rule('電気', { due_day: 27 })], bigs: [big('車検', { planned_month: 1, due_day: 20 })], divisions: { v: 'variable' } })
    expect(homeItems(inp, '2026-12').map(i => i.name)).toEqual(['電気', '家賃', '食費', '車検'])
    expect(homeItems(inp, '2027-03').map(i => i.name)).toEqual(['電気', '家賃', '食費'])
  })
  it('その月だけの額・実際の額が決まりの額より優先', () => {
    const inp = input({ rules: [rule('a')], lines: [line('2027-01', 'payment', 'a', { planned: 500 }), line('2027-02', 'payment', 'a', { planned: 500, actual: 700 })] })
    expect(['2026-12', '2027-01', '2027-02'].map(k => homeItems(inp, k)[0].amount)).toEqual([1000, 500, 700])
  })
  it('始まりと終わりの月', () => {
    const inp = input({ rules: [rule('a', { start_month: '2027-01', end_month: '2027-03' })] })
    expect(['2026-12', '2027-01', '2027-02', '2027-03'].map(k => homeItems(inp, k).length)).toEqual([0, 1, 1, 0])
  })
  it('何で払うか：毎月は給料、特別費は未定が最初。none は未定', () => {
    const inp = input({ rules: [rule('a'), rule('c')], bigs: [big('b', { planned_month: 1 })], lines: [line('2026-12', 'payment', 'c', { source: 'none' })] })
    expect(homeItems(inp, '2026-12').map(i => i.source)).toEqual(['salary', null, null])
  })
})

describe('くりかえし', () => {
  it('先の年の分を出し、次の行があればそこで引き継ぐ', () => {
    const l = occurrences([big('x', { name: 'x', year: 2026, repeat: 'yearly' }), big('x2', { name: 'x', year: 2028 })], 2030)
    expect(l.map(o => [o.big.id, o.virtualYear])).toEqual([['x', null], ['x', 2027], ['x2', null]])
  })
  it('2年ごと', () => expect(occurrences([big('x', { year: 2026, repeat: 'every2y' })], 2030).map(o => o.virtualYear)).toEqual([null, 2028, 2030]))
  it('先の年の分は実際の額・取ってある額を引き継がない', () => {
    const i = homeItems(input({ bigs: [big('x', { year: 2026, repeat: 'yearly', actual_amount: 12000, saved_opening: 3000 })] }), '2027-04')[0]
    expect([i.id, i.amount, i.saved, i.paid]).toEqual(['v:x:2027', 10000, 0, false])
  })
})

describe('枠', () => {
  const inc = (period_month: string, name: string, amount: number) => ({ period_month, category_id: name, name, amount })
  it('給料：明細があれば手取り、無い人は直近の真ん中（歩合の月に引っぱられない）', () => {
    const inp = input({ rules: [rule('a', { amount: 100 })], incomeActuals: [inc('2026-06', 'ゆうき給料', 250), inc('2026-07', 'ゆうき給料', 1200), inc('2026-08', 'ゆうき給料', 260), inc('2026-12', 'えみ給料', 90)] })
    const p = potsOf(inp, '2026-12').salary
    expect([p.total, p.estimated, p.left]).toEqual([350, true, 250])
  })
  it('賞与：入る月（3月と9月）だけの枠。ほかの月へは繰り越さない', () => {
    expect(['2026-08', '2026-09', '2026-10', '2027-03'].map(nextBonusMonth)).toEqual(['2026-09', '2026-09', '2027-03', '2027-03'])
    expect(['2027-02', '2027-03'].map(k => sourcesIn(k).length)).toEqual([3, 4])
    const inp = input({ rules: [rule('a', { amount: 100 })], incomeActuals: [inc('2026-09', 'ボーナス', 1000)], lines: ['2026-09', '2026-10', '2027-03'].map(k => line(k, 'payment', 'a', { source: 'bonus' })) })
    expect(potsOf(inp, '2026-09').bonus).toMatchObject({ total: 1000, estimated: false, left: 900 })
    expect(potsOf(inp, '2027-03').bonus).toMatchObject({ total: 1000, estimated: true, left: 900 })
    // 賞与の無い月：枠は空。前に「賞与」にしていた支払いは、給料に戻る
    expect(potsOf(inp, '2026-10').bonus).toMatchObject({ total: null, left: null, items: [] }); expect(homeItems(inp, '2026-10')[0].source).toBe('salary')
  })
  it('2027年1月度からは、毎月の支払いも最初は「まだ」。入れた分だけ給料から引く', () => {
    const inp = input({ rules: [rule('a', { amount: 100 }), rule('b', { amount: 30 })], incomeActuals: [inc('2026-12', 'えみ給料', 500)], lines: [line('2027-01', 'payment', 'a', { source: 'salary' })] })
    expect(homeItems(inp, '2026-12').map(i => i.source)).toEqual(['salary', 'salary'])
    expect(homeItems(inp, '2027-01').map(i => [i.refId, i.source]).sort()).toEqual([['a', 'salary'], ['b', null]])
    expect(potsOf(inp, '2027-01').salary.left).toBe(400); expect(potsOf(inp, '2027-02').salary.left).toBe(500)
  })
  it('貯金：残高を入れた日より後に払うものだけ引く。取ってある額は引かない', () => {
    const inp = input({ savings: { accountId: 's', balance: 1000, date: '2027-01-05' }, bigs: [big('a', { planned_month: 1, due_day: 4, budget_amount: 100 }), big('b', { planned_month: 1, due_day: 20, budget_amount: 300, saved_opening: 100 })], lines: [line('2026-12', 'big', 'a', { source: 'savings' }), line('2026-12', 'big', 'b', { source: 'savings' })], today: '2027-01-06' })
    expect(potsOf(inp, '2027-05').savings.left).toBe(800)
  })
  it('手で入れた額が優先。臨時収入は入れるまで null', () => {
    const inp = input({ pots: [{ period_month: '2026-12', source: 'salary', amount: 5 }] })
    expect(potsOf(inp, '2026-12').salary.total).toBe(5)
    expect(potsOf(inp, '2026-12').extra.left).toBe(null)
  })
})

describe('円', () => {
  it('左右は最大6個。7個からは大きい5個＋ほか。合計は変わらない', () => {
    const inp = input({ rules: Array.from({ length: 40 }, (_, n) => rule(`r${n}`, { amount: 100 + n })) })
    const items = homeItems(inp, '2026-12'), seg = ringOf(items)
    expect(seg.length).toBe(6)
    expect(seg.find(s => s.icon === 'more')?.name).toBe('ほか35件')
    expect(seg.reduce((s, x) => s + x.amount, 0)).toBe(items.reduce((s, x) => s + x.amount, 0))
    expect(seg.every(s => s.top >= 0 && s.top + 48 <= RING.h)).toBe(true)
  })
  it('1つだけ・0円でも壊れない', () => {
    expect(ringOf(homeItems(input({ rules: [rule('a')] }), '2026-12'))[0].path).not.toContain('NaN')
    expect(ringOf(homeItems(input({ rules: [rule('a', { amount: 0 })] }), '2026-12'))).toEqual([])
  })
  it('口座ごと：知らない口座は「決まっていない」に入れる', () => {
    const l = byAccount(homeItems(input({ rules: [rule('a', { account_id: 'y' }), rule('b', { account_id: 'gone' })] }), '2026-12'), [{ id: 'y', name: 'ゆうちょ' }])
    expect(l.map(a => [a.id, a.amount])).toEqual([['y', 1000], ['', 1000]])
  })
})

describe('1行の入力', () => {
  const q = (t: string) => parseQuick(t, '2026-12-27')
  it('読み取り', () => {
    expect(q('車検 12万 9月')).toEqual({ name: '車検', amount: 120000, year: 2027, month: 9, day: null })
    expect(q('ジム　８０００円　２７日')).toEqual({ name: 'ジム', amount: 8000, year: null, month: null, day: 27 })
    expect(q('Microsoft 365 21,300円 2/14')).toEqual({ name: 'Microsoft 365', amount: 21300, year: 2027, month: 2, day: 14 })
    expect(q('旅行 1.5万 来月10日')).toEqual({ name: '旅行', amount: 15000, year: 2027, month: 1, day: 10 })
    expect(q('更新料 2028年7月 25000')).toEqual({ name: '更新料', amount: 25000, year: 2028, month: 7, day: null })
    expect(q('病院 5000 12/29').year).toBe(2026)
  })
})

describe('カードと税金のつなぎ', () => {
  const rule = (id: string, name: string, amount: number, due_day: number) => ({ id, name, direction: 'out' as const, amount, due_day, account_id: null, category_id: null })
  const inp = (x: Partial<HomeInput> = {}): HomeInput => ({
    startDay: 25, today: '2026-12-27', rules: [rule('r', '楽天カード', 70000, 27), rule('j', 'JCBカード', 150000, 10)], bigs: [], lines: [], funds: [], incomeActuals: [], accounts: [], divisions: {}, pots: [], savings: null,
    cards: { totals: [{ card: 'rakuten', month: '2026-12', amount: 62000 }], months: [{ card: 'jcb', month: '2027-01', used: null, used_date: null, billed: 168000 }], installments: [] }, ...x,
  })
  it('決まった請求はその額、まだの月は見込み', () => {
    expect(homeItems(inp(), '2026-12').map(i => [i.card, i.amount, i.approx])).toEqual([['jcb', 168000, false], ['rakuten', 62000, false]].sort((a, b) => (a[0] === 'rakuten' ? -1 : 1)))
    expect(homeItems(inp(), '2027-01').map(i => [i.amount, i.approx])).toEqual([[70000, true], [150000, true]])
  })
  it('目安を入れていないカードは、分かっている分だけ（least）。何も無ければ 0', () => {
    const i = inp({ rules: [rule('r', '楽天カード', 0, 27), rule('j', 'JCBカード', 0, 10)] }); i.cards!.installments = [{ id: 'x', card: 'jcb', name: 'ソファ', total: 20000, monthly: 20000, fee: 500, first_month: '2027-02' }]
    expect(homeItems(i, '2027-01').map(x => [x.card, x.amount, x.approx, x.least])).toEqual([['rakuten', 0, true, true], ['jcb', 20500, true, true]])
  })
  it('分割は先の月に上乗せ', () => {
    const i = inp(); i.cards!.installments = [{ id: 'x', card: 'jcb', name: 'ソファ', total: 40000, monthly: 20000, fee: 500, first_month: '2027-02' }]
    expect(homeItems(i, '2027-01').find(x => x.card === 'jcb')!.amount).toBe(170500)
    expect(homeItems(i, '2027-03').find(x => x.card === 'jcb')!.amount).toBe(150000)
  })
  it('戻る額は臨時収入、住民税は6月から、ふるさと納税は特別費（0円の行は消したもの）', () => {
    const links = { refunds: [{ month: '2027-12', amount: 30000 }], residentNow: { month: '2026-08', amount: 29800 }, residentSteps: [{ from: '2027-06', amount: 22000 }], items: [{ taxKey: 'furusato-2027', name: 'ふるさと納税', year: 2027, month: 12, day: 20, amount: 40000 }] }
    const i = inp({ links, incomeActuals: [{ period_month: '2026-08', category_id: 'a', name: 'ゆうき給料', amount: 260000 }] })
    expect(potsOf(i, '2027-12').extra).toMatchObject({ total: 30000, estimated: true })
    expect(salaryOf(i, '2027-05').total).toBe(260000); expect(salaryOf(i, '2027-06').total).toBe(267800)
    const t = withTaxItems([], links)
    expect(homeItems({ ...i, bigs: t }, '2027-11').filter(x => x.kind === 'big').map(x => [x.name, x.amount])).toEqual([['ふるさと納税', 40000]])
    const row = { ...t[0], id: 'z', budget_amount: 0 }
    expect(withTaxItems([row], links)).toMatchObject([{ id: 'z', budget_amount: 40000 }])
    expect(homeItems({ ...i, bigs: withTaxItems([{ ...row, actual_amount: 0 }], links) }, '2027-11').filter(x => x.kind === 'big')).toEqual([])
  })
  it('年末調整で戻った額が明細にあれば、臨時収入に確定として出す', () => {
    const acts = netIncomes([{ date: '2026-12-25', type: 'income', amount: 340000, category_id: 'a', person: 'ゆうき', source: 'ocr' }, { date: '2026-12-25', type: 'income', amount: 200000, category_id: null, person: 'ゆうき', source: 'ocr' }, { date: '2026-12-25', type: 'expense', amount: 80000, category_id: 't', person: 'ゆうき', source: 'ocr' }], 25, c => (c ? 'ゆうき給料' : 'その他の収入'))
    const p = potsOf(inp({ incomeActuals: acts, links: { refunds: [{ month: '2026-12', amount: 9 }], items: [], residentNow: null, residentSteps: [] } }), '2026-12')
    expect(p.salary.total).toBe(260000); expect(p.extra).toMatchObject({ total: 200000, estimated: false })
  })
})

describe('カードで払う特別費', () => {
  const cards = [rule('r', { name: '楽天カード', amount: 0, due_day: 27 }), rule('j', { name: 'JCBカード', amount: 0, due_day: 10 })]
  const one = (pay_method: string | null, m: number, d: number, o: Partial<HomeInput> = {}, b: Partial<BigPayment> = {}) => input({ rules: cards, bigs: [big('a', { name: 'Amazon', planned_month: m, due_day: d, budget_amount: 5900, pay_method, ...b })], cards: { totals: [], months: [], installments: [] }, ...o })
  const amounts = (i: HomeInput, k: string) => homeItems(i, k).map(x => [x.name, x.amount])
  it('特別費からは外れ、引き落とされる月のカードの額に1回だけ入る。特別費のページには出る', () => {
    const i = one('楽天カード', 6, 6)
    expect(amounts(i, '2027-05')).toEqual([['楽天カード', 0], ['JCBカード', 0]]); expect(amounts(i, '2027-07')).toEqual([['楽天カード', 5900], ['JCBカード', 0]])
    expect(specialItems(i, '2027-05')[0]).toMatchObject({ amount: 5900, date: '2027-06-06', via: { card: 'rakuten', date: '2027-07-27' } })
  })
  it('JCBは15日締め・翌月10日払い', () => {
    expect(chargesOn(one('JCBカード', 6, 15), 'jcb', '2027-07').length).toBe(1); expect(chargesOn(one('JCBカード', 6, 16), 'jcb', '2027-08').length).toBe(1)
    expect(amounts(one('JCBカード', 6, 16), '2027-07')[1]).toEqual(['JCBカード', 5900])   // 8/10 は 7月度
    expect(chargesOn(one('JCBカード', 12, 29, {}, { year: 2026 }), 'jcb', '2027-02').length).toBe(1)   // 年をまたぐ
  })
  it('明細か請求額が入ったら足さない。使った額を入れた日までの分も足さない', () => {
    expect(amounts(one('楽天カード', 6, 6, { cards: { totals: [{ card: 'rakuten', month: '2027-07', amount: 80000 }], months: [], installments: [] } }), '2027-07')[0]).toEqual(['楽天カード', 80000])
    const used = (used_date: string) => amounts(one('楽天カード', 6, 6, { cards: { totals: [], months: [{ card: 'rakuten', month: '2027-07', used: 30000, used_date, billed: null }], installments: [] } }), '2027-07')[0][1]
    expect([used('2027-06-05'), used('2027-06-06')]).toEqual([35900, 30000])
  })
  it('くりかえしの先の年も同じ。カードの行が無い月と、カード以外は、特別費のまま数える', () => {
    expect(amounts(one('JCBカード', 6, 6, {}, { repeat: 'yearly' }), '2028-06')).toEqual([['楽天カード', 0], ['JCBカード', 5900]])
    expect(amounts(one('楽天カード', 6, 6, { rules: [] }), '2027-05')).toEqual([['Amazon', 5900]]); expect(amounts(one('現金', 6, 6), '2027-05').length).toBe(3)
  })
})

describe('サブスク', () => {
  const cards = [rule('r', { name: '楽天カード', amount: 0, due_day: 27 }), rule('j', { name: 'JCBカード', amount: 0, due_day: 10 })]
  const sub = (id: string, amount: number, due_day: number, pay_method: string, o: Partial<PlanRule> = {}) => rule(id, { amount, due_day, pay_method, ...o })
  const inp = (subs: PlanRule[], o: Partial<HomeInput> = {}) => input({ rules: [...cards, ...subs], cards: { totals: [], months: [], installments: [] }, ...o })
  it('ホームの毎月の支払いには出ず、引き落とされるカードの額に入る', () => {
    const i = inp([sub('iCloud+', 1800, 24, 'JCBカード', { start_month: '2026-12' }), sub('Claude', 3000, 23, '楽天カード', { start_month: '2026-12' })])
    expect(homeItems(i, '2027-01').map(x => [x.name, x.amount])).toEqual([['楽天カード', 3000], ['JCBカード', 1800]])
    expect(chargesOn(i, 'jcb', '2027-02')).toEqual([{ name: 'iCloud+', date: '2026-12-24', amount: 1800 }]); expect(chargesOn(i, 'jcb', '2027-01')).toEqual([])
  })
  it('JCBの締め日をまたぐ、月末の日、最後の月', () => {
    expect(chargesOn(inp([sub('a', 100, 15, 'JCBカード')]), 'jcb', '2027-02')[0].date).toBe('2027-01-15'); expect(chargesOn(inp([sub('a', 100, 16, 'JCBカード')]), 'jcb', '2027-02')[0].date).toBe('2026-12-16')
    expect(subDates(sub('a', 100, 31, 'JCBカード'), '2027-02-01', '2027-03-31')).toEqual(['2027-02-28', '2027-03-31'])
    expect(subDates(sub('a', 100, 5, '楽天カード', { end_month: '2027-05' }), '2027-03-01', '2027-08-31')).toEqual(['2027-03-05', '2027-04-05'])
  })
  it('名前に「楽天カード」とあっても、カードの請求の行と間違えない', () => {
    expect(homeItems(inp([sub('楽天カードの保険', 500, 5, 'JCBカード')]), '2027-01').map(x => [x.name, x.amount])).toEqual([['楽天カード', 0], ['JCBカード', 500]])
  })
  it('何か月ごと・何日ごとは、最初の日から数える。月末は、その月の最後の日', () => {
    const q = sub('痩せ茶', 3694, 0, 'JCBカード', { due_day: null, due_date: '2027-02-05', every_months: 3 }), y = sub('yunth', 3964, 0, 'JCBカード', { due_day: null, due_date: '2027-03-05', every_days: 84 })
    expect(subDates(q, '2026-12-27', '2027-12-31')).toEqual(['2027-02-05', '2027-05-05', '2027-08-05', '2027-11-05'])
    expect(subDates(y, '2026-12-27', '2027-12-31')).toEqual(['2027-03-05', '2027-05-28', '2027-08-20', '2027-11-12']); expect(subDates(y, '2027-05-29', '2027-08-20')).toEqual(['2027-08-20'])
    expect(subDates({ ...q, due_date: '2027-01-31', every_months: 1 }, '2027-02-01', '2027-03-31')).toEqual(['2027-02-28', '2027-03-31'])
    const i = inp([q, y]); expect(homeItems(i, '2027-02').map(x => x.amount)).toEqual([0, 3694]); expect(homeItems(i, '2027-03').map(x => x.amount)).toEqual([0, 3964])
    expect(subList(i).map(r => [r.name, r.cycle, r.per, r.year])).toEqual([['痩せ茶', '3か月ごと', 1231, 14776], ['yunth', '84日ごと', 1435, 15856]])
  })
  it('ホームに見せる分：その月度に払うもの。合計に入る方（homeItems）には出ない', () => {
    const i = inp([sub('iCloud+', 1800, 24, 'JCBカード'), sub('YouTube', 700, 27, 'JCBカード'), sub('Claude', 3000, 23, '楽天カード', { start_month: '2027-02' })])
    expect(subItems(i, '2026-12').map(x => [x.name, x.date, x.via!.date])).toEqual([['YouTube', '2026-12-27', '2027-02-10'], ['iCloud+', '2027-01-24', '2027-03-10']])
    expect(homeItems(i, '2026-12').map(x => x.name)).toEqual(['楽天カード', 'JCBカード'])
  })
  it('一覧：次に払う日の順。毎年のものは特別費から次の1回だけ。1年の合計は終わる月までで数える', () => {
    const bigs = [big('p', { name: 'PS', year: 2025, planned_month: 12, due_day: 29, budget_amount: 13900, repeat: 'yearly', pay_method: 'JCBカード' }), big('q', { name: '税金', repeat: 'yearly' }), big('w', { name: '旅行', repeat: 'yearly', pay_method: 'JCBカード', monthly_amount: 5000 }), big('t', { name: '2年ごと', year: 2026, planned_month: 6, due_day: 1, repeat: 'every2y', pay_method: 'JCBカード' })]
    const l = subList(inp([sub('iCloud+', 1800, 24, 'JCBカード'), sub('アシェット', 4596, 5, '楽天カード', { end_month: '2027-05' }), sub('終わった', 9, 5, '楽天カード', { end_month: '2026-12' })], { bigs }))
    expect(l.map(r => [r.name, r.monthly, r.next, r.year])).toEqual([['PS', false, '2026-12-29', 13900], ['アシェット', true, '2027-01-05', 4596 * 4], ['iCloud+', true, '2027-01-24', 21600], ['2年ごと', false, '2028-06-01', 0]])
  })
})

describe('毎月取り置く額', () => {
  const car = big('car', { name: '車検', planned_month: 8, due_day: 31, budget_amount: 80000, repeat: 'every2y' }), small = big('s', { name: '会費', planned_month: 2, due_day: 3, budget_amount: 6000, repeat: 'yearly' })
  it('いちばんきつい支払いに間に合う額。1,000円の位に切り上げる', () => {
    const a = asideOf(input({ bigs: [car, small] }))   // 8/31 までに 86,000円、給料日は 1〜8月の8回
    expect(a).toMatchObject({ monthly: 11000, until: '2027-08-31', times: 8, total: 86000, have: 0, entered: false, level: 4000 }); expect(a.pays.map(p => p.name)).toEqual(['会費', '車検'])
  })
  it('すぐ来る支払いがきつければ、そちらに合わせる', () => expect(asideOf(input({ bigs: [car, { ...small, budget_amount: 30000 }] }))).toMatchObject({ monthly: 30000, until: '2027-02-03', times: 1 }))
  it('取り置きの残高があれば先に使う。足りていれば0円', () => {
    const at = (balance: number) => asideOf(input({ bigs: [car], savings: { accountId: 'n', balance, date: '2026-12-27' } }))
    expect(at(40000)).toMatchObject({ monthly: 5000, have: 40000, entered: true }); expect(at(900000)).toMatchObject({ monthly: 0, until: null })
  })
  it('税金の項目、払い終えたもの、何で払うか決めたものは入れない。残高が無い時は、取ってある額を引く', () => {
    expect(asideOf(input({ bigs: [{ ...car, tax_key: 'x' }, big('d', { actual_amount: 5000 })] })).until).toBeNull()
    expect(asideOf(input({ bigs: [car], lines: [line('2027-08', 'big', 'car', { source: 'extra' })] })).until).toBe(null)
    expect(asideOf(input({ bigs: [{ ...car, saved_opening: 40000 }] })).monthly).toBe(5000)
  })
  it('カードで払うものは、引き落としの日まで', () => {
    const a = asideOf(input({ rules: [rule('j', { name: 'JCBカード', amount: 0, due_day: 10 })], bigs: [big('p', { name: 'PS', year: 2026, planned_month: 12, due_day: 29, budget_amount: 12000, pay_method: 'JCBカード' })] }))
    expect(a).toMatchObject({ monthly: 12000, until: '2027-02-10', times: 1 })
  })
})

describe('毎月の積立', () => {
  const dis = big('d', { name: 'ディズニー', planned_month: 10, due_day: 5, budget_amount: 250000, monthly_amount: 10000, repeat: 'yearly', created_at: '2026-12-27T00:00:00Z' })
  const inp = (o: Partial<HomeInput> = {}) => input({ bigs: [dis], accounts: [{ id: 'sbi', name: '住信SBI', role: 'savings' }], ...o })
  const row = (i: HomeInput, k: string) => homeItems(i, k).find(x => x.saving)
  it('作った次の月度から、払う月度の前まで、給料から払う行が出る', () => {
    expect(row(inp(), '2026-12')).toBeUndefined(); expect(row(inp(), '2027-09')).toBeUndefined()
    expect(row(inp(), '2027-01')).toMatchObject({ name: 'ディズニー貯金', amount: 10000, source: 'salary', date: '2027-01-25', accountId: 'sbi', group: 'fixed' })
    expect(row(inp(), '2027-10')).toMatchObject({ amount: 10000 })   // 来年の分は、払った次の月度から
  })
  it('貯まった額は今日まで。払う時に要る額は、これから貯まる分も引く。その月だけ多くできる', () => {
    const i = inp({ today: '2027-03-26', lines: [line('2027-03', 'big', 'd', { planned: 50000 })] }), p = homeItems(i, '2027-09').find(x => x.refId === 'd')!
    expect(p.got).toBe(70000); expect(p.saved).toBe(70000 + 50000)   // 1・2月 1万円、3月 5万円、4〜8月 1万円
    expect(savePlans(i, 2028).map(x => [x.start, x.pay])).toEqual([['2027-01', '2027-09'], ['2027-10', '2028-09']])
  })
  it('カードで払うなら、引き落としの月度の前まで', () => {
    const i = inp({ rules: [rule('j', { name: 'JCBカード', amount: 0, due_day: 10 })], bigs: [{ ...dis, pay_method: 'JCBカード' }] })
    expect(savePlans(i, 2027)[0]).toMatchObject({ pay: '2027-10', all: 90000 })
  })
  it('「毎月取り置く額」には入れず、取り置きの残高からも除く。貯金という名前の毎月の支払いは最初から給料', () => {
    expect(asideOf(inp()).until).toBeNull()
    const i = inp({ today: '2027-02-26', savings: { accountId: 'sbi', balance: 50000, date: '2027-02-26' } }); expect(asideOf(i).have).toBe(30000)
    expect(homeItems(input({ rules: [rule('k', { name: '貯金（使わない）' }), rule('f', { name: '食費', due_day: null }), rule('x')] }), '2027-01').map(x => [x.name, x.source]).sort()).toEqual([['x', null], ['貯金（使わない）', 'salary'], ['食費', 'salary']])
  })
})
