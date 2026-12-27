// 「手元のお金と支払い」：いまある全部のお金で、これからの支払いにどれだけ備えられるか（純粋関数。テスト cover.test.ts）
//   お金   = 給料が入る口座・取り置き・現金の残高 ＋ これから入る今の月度の給料（予定でも、最初から手元のお金に数える）
//     残高は、入れた日のあとに出入りしたはずのもの（給料・引き落とし）を足し引きして、今日の額にして出す
//     えみの給料は、おこづかいを引いた額が、給料が入る口座（ゆうき楽天）に振り込まれる（オーナーに確認済み）
//     その額は手で入れられる：えみ楽天の残高に入れ、その月度の間だけ使う。入れていなければ、前の給料からの見込み
//   「支払い」に使う口座（ゆうちょなど）は、もう分けてあるお金なので出さない。そこから出る毎月の支払いも出さない（オーナーの決定）
//   支払い = 明日から先に払うもの。先の月度は、カードと特別費だけ（毎月の支払いは、その月の給料で払うため）
import { keyDiff, keyRange, periodOfDate, shiftKey } from './allocation'
import { COLORS, homeItems, salaryAccount, salaryParts, salaryOf, sumOf, type HomeInput, type HomeItem } from './home'
import type { Account } from '../types'

type Acc = Pick<Account, 'id' | 'name' | 'type'> & Partial<Pick<Account, 'role' | 'balance' | 'balance_date'>>
export interface Income { id: string; name: string; date: string; amount: number; approx: boolean; minus: number; typed: boolean; her: boolean }   // minus＝引いたおこづかい、typed＝手で入れた額、her＝えみ
export interface Later { id: string; key: string; salary: number; monthly: number; left: number }
export interface Cover { accounts: Acc[]; incomes: Income[]; big: HomeItem[]; monthly: HomeItem[]; later: Later[] }   // accounts の balance は今日の額

export const rowId = (i: HomeItem) => `${i.id}|${i.key}`
// 毎月の積立（ディズニー貯金など）は、手元のお金の中で移るだけなので、支払いに数えない
const payItems = (inp: HomeInput, k: string) => homeItems(inp, k).filter(i => !i.saving)
const lastDay = (key: string) => `${key}-${String(new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate()).padStart(2, '0')}`
const isBig = (i: HomeItem) => i.group === 'special' || !!i.card

export const emiAccount = <T extends Pick<Acc, 'name' | 'role'>>(l: T[]) => l.find(a => a.role !== 'keep' && a.name.includes('えみ'))

export function coverOf(inp: HomeInput, accounts: Acc[], until: string): Cover {
  const { today, startDay } = inp, cur = periodOfDate(today, startDay)
  const live = accounts.filter(a => a.role !== 'keep'), salaryId = salaryAccount(live as Account[])?.id
  const shown = live.filter(a => a.type === 'cash' || a.role === 'savings' || a.id === salaryId)
  const apart = (id: string | null) => live.some(a => a.id === id) && !shown.some(a => a.id === id)   // もう分けてある口座
  const dates = shown.map(a => (a.balance != null ? a.balance_date : null)).filter((d): d is string => !!d).sort()
  const from = [periodOfDate(dates[0] ?? today, startDay), cur].sort()[0]
  const due = keyRange(from, until).flatMap(k => payItems(inp, k)).filter(i => !(i.kind === 'big' && settled(inp, i)))
  const emiAcc = emiAccount(live), emi = emiAcc?.id
  const typed = emiAcc?.balance != null && emiAcc.balance_date && periodOfDate(emiAcc.balance_date, startDay) === cur ? emiAcc.balance : null
  const pays: Income[] = keyRange(from, cur).flatMap(k => salaryParts(inp, k).map(p => {
    const her = /えみ/.test(p.name), minus = her && emi ? sumOf(homeItems(inp, k).filter(i => !isBig(i) && i.accountId === emi)) : 0
    const own = her && k === cur ? typed : null
    return { id: `in:${p.name}|${k}`, name: p.name, date: her ? lastDay(k) : `${k}-25`, amount: own ?? p.amount - minus, approx: own == null && p.estimated, minus, typed: own != null, her }
  }))
  // 残高を今日の額にする
  const now = shown.map(a => {
    if (a.balance == null) return a
    const past = (d: string | null) => !!d && d > (a.balance_date || today) && d <= today
    return { ...a, balance: a.balance + (a.id === salaryId ? sumOf(pays.filter(p => past(p.date))) : 0) - sumOf(due.filter(i => i.accountId === a.id && past(i.date))) }
  })
  // 口座を決めていない特別費は、日が過ぎても、払ったと入れるまで残す
  const ahead = due.filter(i => (i.date && i.date > today) || (keyDiff(cur, i.key) >= 0 && (!i.date || (i.kind === 'big' && !i.accountId))))
  const later = keyDiff(cur, until) > 0 ? keyRange(shiftKey(cur, 1), until).flatMap(k => {
    const salary = salaryOf(inp, k).total
    if (salary == null) return []
    const monthly = sumOf(payItems(inp, k).filter(i => !isBig(i)))
    return [{ id: `later|${k}`, key: k, salary, monthly, left: salary - monthly }]
  }) : []
  const byDate = (a: HomeItem, b: HomeItem) => ((a.date ?? a.key) < (b.date ?? b.key) ? -1 : 1)
  return {
    accounts: now, incomes: pays.filter(p => p.date > today), big: ahead.filter(isBig).sort(byDate),
    monthly: ahead.filter(i => i.key === cur && !isBig(i) && i.amount > 0 && !apart(i.accountId)).sort(byDate), later,
  }
}
// 移す額の初めの値：その口座から出る、今の月度の毎月の支払いの合計
export function moveGuess(inp: HomeInput, to: string): number {
  return sumOf(homeItems(inp, periodOfDate(inp.today, inp.startDay)).filter(i => !isBig(i) && i.accountId === to))
}
// 払い終えた特別費（実際の額が入っている）
const settled = (inp: HomeInput, i: HomeItem) => !i.virtualYear && inp.bigs.find(b => b.id === i.refId)?.actual_amount != null

// 印を外したもの（off）は数えない。先の月の給料の残りは、印を付けたもの（on）だけ数える
export function totalsOf(c: Cover, off: Set<string>, on: Set<string>) {
  const have = c.accounts.reduce((s, a) => s + (a.balance ?? 0), 0)
  const money = have + sumOf(c.incomes) + c.later.filter(l => on.has(l.id)).reduce((s, l) => s + l.left, 0)
  const pays = [...c.big, ...c.monthly].filter(i => !off.has(rowId(i)))
  return { money, pay: sumOf(pays), left: money - sumOf(pays), least: pays.some(i => i.least), entered: c.accounts.some(a => a.balance != null) }
}

// ---------- 日にち順に、残りを見る ----------
export interface Step {
  id: string; kind: 'off' | 'on'          // 押した時に、どちらの印を変えるか
  when: string; name: string; amount: number   // ＋は入る、−は払う
  approx: boolean; least: boolean; icon: string; color: string
  counted: boolean; after: number         // after＝その後の残り。数えていない行は、前の行と同じ
}
// 決まっていない支払い（0円）は出さない。同じ日は、入るものを先にする
export function stepsOf(c: Cover, off: Set<string>, on: Set<string>): { now: number; steps: Step[]; max: number } {
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  const base = { approx: false, least: false, counted: true, after: 0 }
  const rows: (Step & { at: string })[] = [
    ...c.later.filter(l => on.has(l.id)).map(l => ({ ...base, id: l.id, kind: 'on' as const, at: `${l.key}-25`, when: md(`${l.key}-25`), name: `${Number(l.key.slice(5))}月の給料残り`, amount: l.left, approx: true, icon: 'wallet', color: COLORS[3] })),
    ...[...c.big, ...c.monthly].filter(i => i.amount > 0).map(i => ({ ...base, id: rowId(i), kind: 'off' as const, at: i.date ?? `${shiftKey(i.key, 1)}-01`, when: i.dateLabel, name: i.name, amount: -i.amount, approx: i.approx && !i.least, least: i.least, icon: i.icon, color: COLORS[i.color], counted: !off.has(rowId(i)) })),
  ].sort((a, b) => (a.at === b.at ? b.amount - a.amount : a.at < b.at ? -1 : 1))
  const now = c.accounts.reduce((s, a) => s + (a.balance ?? 0), 0) + sumOf(c.incomes)
  let left = now
  const steps = rows.map(({ at: _, ...r }) => ({ ...r, after: left += r.counted ? r.amount : 0 }))
  return { now, steps, max: Math.max(now, ...steps.map(s => s.after), 1) }
}
