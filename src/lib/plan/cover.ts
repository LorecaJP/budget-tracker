// 「手元のお金と支払い」：いまある全部のお金で、これからの支払いにどれだけ備えられるか（純粋関数。テスト cover.test.ts）
//   お金   = 給料が入る口座・取り置き・現金の残高 ＋ 今の月度のえみの給料（口座を出さないので、入った後も数える）＋ まだ残高に入っていないゆうきの給料
//   「支払い」に使う口座（ゆうちょなど）は、もう分けてあるお金なので出さない。そこから出る毎月の支払いも出さない（オーナーの決定）
//   支払い = 残高を入れた日より後に払うもの。先の月度は、カードと特別費だけ（毎月の支払いは、その月の給料で払うため）
import { keyDiff, keyRange, periodOfDate, shiftKey } from './allocation'
import { homeItems, salaryAccount, salaryParts, salaryOf, sumOf, type HomeInput, type HomeItem } from './home'
import type { Account } from '../types'

type Acc = Pick<Account, 'id' | 'name' | 'type'> & Partial<Pick<Account, 'role' | 'balance' | 'balance_date'>>
export interface Income { id: string; name: string; date: string; amount: number; approx: boolean }
export interface Later { id: string; key: string; salary: number; monthly: number; left: number }
export interface Cover { accounts: Acc[]; incomes: Income[]; big: HomeItem[]; monthly: HomeItem[]; later: Later[] }

export const rowId = (i: HomeItem) => `${i.id}|${i.key}`
const lastDay = (key: string) => `${key}-${String(new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate()).padStart(2, '0')}`

export function coverOf(inp: HomeInput, accounts: Acc[], until: string): Cover {
  const { today, startDay } = inp, cur = periodOfDate(today, startDay)
  const live = accounts.filter(a => a.role !== 'keep'), salaryId = salaryAccount(live as Account[])?.id
  const shown = live.filter(a => a.type === 'cash' || a.role === 'savings' || a.id === salaryId)
  const apart = (id: string | null) => live.some(a => a.id === id) && !shown.some(a => a.id === id)   // もう分けてある口座
  // 残高にはその日までの出入りが入っているとみなす。残高が無い口座は今日まで
  const dates = shown.map(a => (a.balance != null ? a.balance_date : null)).filter((d): d is string => !!d).sort()
  const since = (id: string | null) => {
    const a = shown.find(a => a.id === id)
    return a ? (a.balance != null && a.balance_date) || today : dates.at(-1) ?? today
  }
  const from = [periodOfDate(dates[0] ?? today, startDay), cur].sort()[0]
  const due = keyRange(from, until).flatMap(k => homeItems(inp, k)).filter(i =>
    (keyDiff(i.key, cur) >= 0 || i.group === 'special' || i.card) && (i.date ? i.date > since(i.accountId) : keyDiff(cur, i.key) >= 0) && (i.kind !== 'big' || !settled(inp, i)))
  const isBig = (i: HomeItem) => i.group === 'special' || !!i.card
  const incomes = keyRange(from, cur).flatMap(k => salaryParts(inp, k).map(p => ({
    id: `in:${p.name}|${k}`, name: p.name, date: /えみ/.test(p.name) ? lastDay(k) : `${k}-25`, amount: p.amount, approx: p.estimated,
    emi: /えみ/.test(p.name), key: k,
  }))).filter(i => (i.emi ? i.key === cur : i.date > since(salaryId ?? null))).map(({ emi: _, key: __, ...i }) => i)
  const later = keyDiff(cur, until) > 0 ? keyRange(shiftKey(cur, 1), until).flatMap(k => {
    const salary = salaryOf(inp, k).total
    if (salary == null) return []
    const monthly = sumOf(homeItems(inp, k).filter(i => !isBig(i)))
    return [{ id: `later|${k}`, key: k, salary, monthly, left: salary - monthly }]
  }) : []
  const byDate = (a: HomeItem, b: HomeItem) => ((a.date ?? a.key) < (b.date ?? b.key) ? -1 : 1)
  return { accounts: shown, incomes, big: due.filter(isBig).sort(byDate), monthly: due.filter(i => !isBig(i) && i.amount > 0 && !apart(i.accountId)).sort(byDate), later }
}
// 払い終えた特別費（実際の額が入っている）
const settled = (inp: HomeInput, i: HomeItem) => !i.virtualYear && inp.bigs.find(b => b.id === i.refId)?.actual_amount != null

// 印を外したもの（off）は数えない。先の月の給料の残りは、印を付けたもの（on）だけ数える
export function totalsOf(c: Cover, off: Set<string>, on: Set<string>) {
  const have = c.accounts.reduce((s, a) => s + (a.balance ?? 0), 0)
  const money = have + sumOf(c.incomes.filter(i => !off.has(i.id))) + c.later.filter(l => on.has(l.id)).reduce((s, l) => s + l.left, 0)
  const pays = [...c.big, ...c.monthly].filter(i => !off.has(rowId(i)))
  return { money, pay: sumOf(pays), left: money - sumOf(pays), least: pays.some(i => i.least), entered: c.accounts.some(a => a.balance != null) }
}
