// 「手元のお金と支払い」：いまある全部のお金で、これからの支払いにどれだけ備えられるか（純粋関数。テスト cover.test.ts）
//   お金   = 給料が入る口座・取り置き・現金の残高 ＋ これから入る今の月度の給料
//     残高は、入れた日のあとに出入りしたはずのもの（給料・引き落とし）を足し引きして、今日の額にして出す
//     えみの給料は、おこづかいを引いた額が、給料が入る口座（ゆうき楽天）に振り込まれる（オーナーに確認済み）
//   「支払い」に使う口座（ゆうちょなど）は、もう分けてあるお金なので出さない。そこから出る毎月の支払いも出さない（オーナーの決定）
//   支払い = 明日から先に払うもの。先の月度は、カードと特別費だけ（毎月の支払いは、その月の給料で払うため）
import { keyDiff, keyRange, periodOfDate, shiftKey } from './allocation'
import { COLORS, homeItems, salaryAccount, salaryParts, salaryOf, sumOf, type HomeInput, type HomeItem } from './home'
import type { Account } from '../types'

type Acc = Pick<Account, 'id' | 'name' | 'type'> & Partial<Pick<Account, 'role' | 'balance' | 'balance_date'>>
export interface Income { id: string; name: string; date: string; amount: number; approx: boolean; minus: number }   // minus＝引いたおこづかい
export interface Later { id: string; key: string; salary: number; monthly: number; left: number }
export interface Cover { accounts: Acc[]; incomes: Income[]; big: HomeItem[]; monthly: HomeItem[]; later: Later[] }   // accounts の balance は今日の額

export const rowId = (i: HomeItem) => `${i.id}|${i.key}`
const lastDay = (key: string) => `${key}-${String(new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate()).padStart(2, '0')}`
const isBig = (i: HomeItem) => i.group === 'special' || !!i.card

export function coverOf(inp: HomeInput, accounts: Acc[], until: string): Cover {
  const { today, startDay } = inp, cur = periodOfDate(today, startDay)
  const live = accounts.filter(a => a.role !== 'keep'), salaryId = salaryAccount(live as Account[])?.id
  const shown = live.filter(a => a.type === 'cash' || a.role === 'savings' || a.id === salaryId)
  const apart = (id: string | null) => live.some(a => a.id === id) && !shown.some(a => a.id === id)   // もう分けてある口座
  const dates = shown.map(a => (a.balance != null ? a.balance_date : null)).filter((d): d is string => !!d).sort()
  const from = [periodOfDate(dates[0] ?? today, startDay), cur].sort()[0]
  const due = keyRange(from, until).flatMap(k => homeItems(inp, k)).filter(i => !(i.kind === 'big' && settled(inp, i)))
  const emi = live.find(a => a.name.includes('えみ'))?.id
  const pays: Income[] = keyRange(from, cur).flatMap(k => salaryParts(inp, k).map(p => {
    const her = /えみ/.test(p.name), minus = her && emi ? sumOf(homeItems(inp, k).filter(i => !isBig(i) && i.accountId === emi)) : 0
    return { id: `in:${p.name}|${k}`, name: p.name, date: her ? lastDay(k) : `${k}-25`, amount: p.amount - minus, approx: p.estimated, minus }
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
    const monthly = sumOf(homeItems(inp, k).filter(i => !isBig(i)))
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
  const money = have + sumOf(c.incomes.filter(i => !off.has(i.id))) + c.later.filter(l => on.has(l.id)).reduce((s, l) => s + l.left, 0)
  const pays = [...c.big, ...c.monthly].filter(i => !off.has(rowId(i)))
  return { money, pay: sumOf(pays), left: money - sumOf(pays), least: pays.some(i => i.least), entered: c.accounts.some(a => a.balance != null) }
}

// ---------- 2本の柱（お金と支払いを、同じ高さでくらべる） ----------
export interface Block { id: string; name: string; amount: number; color: string }
export interface Seg extends Block { h: number; gap: boolean }   // gap＝あまる（支払いの柱）か足りない（お金の柱）の分
export const PILLAR = { h: 330, space: 2, min: 25, max: 6 }
const GRAY = '#5F6670'
export function pillars(money: Block[], pays: Block[]): { money: Seg[]; pays: Seg[] } {
  const fold = (l: Block[]) => {
    const p = l.filter(b => b.amount > 0).sort((a, b) => b.amount - a.amount)
    if (p.length <= PILLAR.max) return p
    const rest = p.slice(PILLAR.max - 1)
    return [...p.slice(0, PILLAR.max - 1), { id: 'more', name: `ほか${rest.length}件`, amount: sumOf(rest), color: GRAY }]
  }
  const m = fold(money), p = fold(pays), diff = sumOf(m) - sumOf(p)
  // 小さいものは文字が読める高さにし、残りの高さを金額の割合で分ける
  const build = (l: Block[], extra: number, name: string): Seg[] => {
    const all: Seg[] = [...(extra > 0 ? [{ id: 'gap', name, amount: extra, color: '', h: 0, gap: true }] : []), ...l.map(b => ({ ...b, h: 0, gap: false }))]
    let room = PILLAR.h - PILLAR.space * Math.max(0, all.length - 1), rest = [...all]
    for (;;) {
      const sum = sumOf(rest), small = rest.filter(s => s.amount / sum * room < PILLAR.min)
      if (!small.length || small.length === rest.length) { for (const s of rest) s.h = Math.round(s.amount / sum * room * 10) / 10; return all }
      for (const s of small) { s.h = PILLAR.min; room -= PILLAR.min }
      rest = rest.filter(s => !small.includes(s))
    }
  }
  return { money: build(m, -diff, '足りない'), pays: build(p, diff, 'あまる') }
}
// 支払いの柱の中身：カードはカードごとにまとめる
export function payBlocks(items: HomeItem[]): Block[] {
  const out = new Map<string, Block>()
  for (const i of items) {
    const id = i.card ?? (isBig(i) ? rowId(i) : 'monthly'), b = out.get(id)
    if (b) b.amount += i.amount
    else out.set(id, { id, name: id === 'monthly' ? '毎月の支払い' : i.name, amount: i.amount, color: id === 'monthly' ? GRAY : COLORS[i.color] ?? GRAY })
  }
  return [...out.values()]
}
