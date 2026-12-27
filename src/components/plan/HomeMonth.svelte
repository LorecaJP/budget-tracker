<script lang="ts">
  // 新しいホーム（CLAUDE.md §12「画面の設計の決定版」）。その月に払うものと、何で払うか。
  // 計算は src/lib/plan/home.ts（純粋関数）、保存は db.ts。長押しで持ち上げて、下の枠（何で払うか／口座）に入れる。
  import { onMount, tick, untrack } from 'svelte'
  import './hm.css'
  import Del from './Del.svelte'
  import Toast from './Toast.svelte'
  import { commit, holdBack, live, place, queue, resync, sync } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import Cover from './Cover.svelte'
  import Subs from './Subs.svelte'
  import { coverOf, totalsOf } from '../../lib/plan/cover'
  import { coverPref } from '../../lib/plan/coverpref.svelte'
  import PlanIcon from './PlanIcon.svelte'
  import Ring from './Ring.svelte'
  import { portal } from '../../lib/portal'
  import { ICONS } from '../../lib/plan/icons'
  import { getMonthStartDay } from '../../lib/month'
  import {
    patchPlanLine, changeRuleAmountFrom, insertPlanRule, patchPlanRule, deleteScheduledPayment,
    insertBig, patchBig, deleteSpecialExpense, savePot, setSavingsAccount, setAccountBalance,
  } from '../../lib/db'
  import { keyDiff, keyRange, parseKey, periodOfDate, shiftKey, type Repeat } from '../../lib/plan/allocation'
  import { billMonth, cardOf, CARD_IDS, CARDS } from '../../lib/plan/cards'
  import { amtText } from '../../lib/plan/ui'
  import {
    asideOf, byAccount, COLORS, GROUPS, guessIcon, homeItems, needOf, nextBonusMonth, parseQuick, potsOf, RING, ringOf, SOURCES, sourcesIn, specialItems, subItems, sumOf, chargesOn,
    type Group, type HomeInput, type HomeItem, type Source,
  } from '../../lib/plan/home'
  import type { Account } from '../../lib/types'

  // page='special'：特別費のページ（これから1年の分を、払う月ごとに並べる）。box：「箱で見る」で開いた
  let { page = 'home', box = false, onback }: { page?: 'home' | 'special'; box?: boolean; onback?: () => void } = $props()
  const special = $derived(page === 'special')

  const startDay = getMonthStartDay()
  const d0 = new Date()
  const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`
  const currentKey = periodOfDate(today, startDay)
  const lastKey = shiftKey(currentKey, 12)
  const PAY = ['口座振替', 'カード払い', '現金']
  const PAY_BIG = ['口座振替', ...CARD_IDS.map(c => CARDS[c].name), '現金']   // カードを選ぶと、額はカードの請求の方で数える
  const yen = (n: number) => (n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('ja-JP') + '円'
  const num = (v: string) => { const d = v.normalize('NFKC').replace(/[^0-9]/g, ''); return d ? Math.min(Number(d), 99_999_999) : null }
  const ymd = (d: string) => `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8, 10)}日`
  const title = (k: string) => `${parseKey(k).y}年${parseKey(k).m}月度`
  const pref = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
  const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* 保存できなくても動く */ } }

  let inp = $state.raw<HomeInput | null>(seen.home()?.inp ?? null)
  let accounts = $state.raw<Account[]>(seen.home()?.accounts ?? [])
  let failed = $state(false)
  let toast = $state('')
  let busy = $state(false)
  const back = untrack(() => page === 'home') ? place.home : undefined
  let key = $state(back ?? currentKey)
  let view = $state(untrack(() => box) ? 'box' : pref('yutori_home_view', 'list'))
  let axis = $state(untrack(() => box || page === 'special') ? 'kind' : pref('yutori_home_axis', 'kind'))
  let hi = $state<string | null>(null)

  async function reload() {
    try { const r = await read.home(); inp = r.inp; accounts = r.accounts; failed = false }
    catch (e) { console.error(e); failed = !inp; if (inp) flash('読み込めませんでした') }
  }
  onMount(() => live(reload))
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  // 保存して読み直す。失敗したら知らせて元の内容に戻す
  const turn = queue()
  const save = (...steps: (() => PromiseLike<{ error: unknown }>)[]): Promise<boolean> => turn(async () => {
    busy = true
    let ok = true
    try { for (const s of steps) { const { error } = await s(); if (error) throw error } }
    catch (e) { console.error(e); ok = false; flash('保存できませんでした'); inp = seen.home()?.inp ?? inp; resync() }
    await reload()
    busy = false
    resync()
    return ok
  })

  const items = $derived(!inp ? [] : special
    ? keyRange(currentKey, lastKey).flatMap(k => specialItems(inp!, k))
    : homeItems(inp, key))
  // ホームに見せるサブスクと特別費。カードで払うもの（via）は、カードの請求の中に入っているので、円グラフと合計には入れない
  const subs = $derived(inp && !special ? subItems(inp, key) : [])
  const yearly = $derived(inp && !special ? specialItems(inp, key) : [])
  let subAt = $state<string | null>(null)
  // 特別費のページ：過ぎた1年の分（くりかえしを決めたり、額を直したりする）
  const past = $derived(!inp || !special ? [] : keyRange(shiftKey(currentKey, -12), shiftKey(currentKey, -1)).reverse().flatMap(k => specialItems(inp!, k)))
  let showPast = $state(false)
  // 手元のお金と支払い
  let cover = $state(false)
  const left = $derived(inp && !special ? totalsOf(coverOf(inp, accounts, coverPref.untilFrom(currentKey)), coverPref.off, coverPref.on) : null)
  const aside = $derived(inp && special ? asideOf(inp) : null)
  const monthOf = (i: HomeItem) => i.date ? i.date.slice(0, 7) : shiftKey(i.key, 1)   // 日にち未定は、その月度の後半の月
  let potAt = $state<string | null>(null)
  const potKey = $derived(potAt ?? key)
  const pots = $derived(inp ? potsOf(inp, potKey) : null)
  const ring = $derived(ringOf(items, special))
  const slices = $derived(byAccount(items, accounts))
  const byMonth = $derived([...new Set(items.map(monthOf))].sort())
  const groups = $derived(view === 'box'
    ? [{ id: 'none', name: 'まだ', items: items.filter(i => !i.source) }, ...sourcesIn(key).map(s => ({ id: s.id as string, name: potName(s.id), items: items.filter(i => i.source === s.id) }))].filter(g => g.id !== 'none' || g.items.length)
    : special ? byMonth.map((k, n) => ({ id: k, name: `${n && parseKey(byMonth[n - 1]).y === parseKey(k).y ? '' : parseKey(k).y + '年'}${parseKey(k).m}月`, items: items.filter(i => monthOf(i) === k) }))
    : axis === 'account'
    ? slices.map(s => ({ id: s.id || 'none', name: s.name, items: s.items }))
    : [...GROUPS.slice(0, 2).map(g => ({ id: g.id as string, name: g.name, items: items.filter(i => i.group === g.id) })), { id: 'sub', name: 'サブスク', items: subs }, { id: 'special', name: '特別費・サブスク（年払い）', items: yearly }].filter(g => g.items.length))
  const firstKey = $derived.by(() => {
    if (!inp) return currentKey
    const ks = [...inp.lines.map(l => l.period_month), ...(inp.cardTotals ?? []).map(c => c.month), ...inp.bigs.map(b => `${b.year}-${String(b.planned_month).padStart(2, '0')}`), currentKey]
    return ks.reduce((a, b) => (keyDiff(a, b) < 0 ? b : a))
  })
  const center = $derived.by(() => {
    const s = axis === 'account' ? slices.find(x => (x.id || 'none') === hi) : ring.find(x => x.id === hi)
    return s ? { name: s.name, amount: s.amount } : { name: '', amount: sumOf(items) }
  })
  const colorOf = (s: Source | null) => (s ? SOURCES.find(x => x.id === s)!.color : null)
  const accName = (id: string | null) => accounts.find(a => a.id === id)?.name ?? ''
  const subOf = (i: HomeItem) => i.via ? `${i.dateLabel}　${CARDS[i.via.card].name}` : [i.dateLabel, axis === 'account' ? (i.payMethod === '口座振替' ? '' : i.payMethod) : accName(i.accountId)].filter(Boolean).join('　')
  const amt = amtText

  function go(k: string) { key = k; hi = null; if (!special) place.home = k }
  function setView(v: string) { view = v; if (v !== 'box') setPref('yutori_home_view', v) }
  function setAxis(v: string) { axis = v; hi = null; setPref('yutori_home_axis', v) }

  // ---------- くりかえしの先の年の分を、DBの行にする（直す時だけ） ----------
  async function bigRow(i: HomeItem): Promise<{ id: string | null; error: unknown }> {
    // 先に入れた保存で、もう行ができていることがある
    const made = i.refId.startsWith('tax:') ? inp!.bigs.find(x => x.tax_key === i.refId.slice(4)) : null
    if (made && !made.id.startsWith('tax:')) return { id: made.id, error: null }
    const b = inp!.bigs.find(x => x.id === i.refId)!
    const same = i.virtualYear ? inp!.bigs.find(x => x.name === b.name && x.year === i.virtualYear && x.planned_month === b.planned_month) : null
    if (same) return { id: same.id, error: null }
    // 税金のページから出る項目：金額 0 の行を作る（0 の間は、計算した額を使い続ける）
    if (b.id.startsWith('tax:')) {
      const { data, error } = await insertBig({ name: b.name, year: b.year, planned_month: b.planned_month, due_day: b.due_day, budget_amount: 0, is_reserved: true, repeat: 'once', tax_key: b.tax_key })
      if (data && cur === i.id) cur = `b:${data.id}`
      return { id: data?.id ?? null, error }
    }
    if (!i.virtualYear) return { id: i.refId, error: null }
    const { data, error } = await insertBig({
      name: b.name, year: i.virtualYear, planned_month: b.planned_month, due_day: b.due_day, budget_amount: b.budget_amount, actual_amount: null,
      is_reserved: b.is_reserved, repeat: b.repeat, account_id: b.account_id, ...(b.monthly_amount ? { monthly_amount: b.monthly_amount } : {}),
      ...(b.icon != null ? { icon: b.icon } : {}), ...(b.icon_color != null ? { icon_color: b.icon_color } : {}), ...(b.pay_method ? { pay_method: b.pay_method } : {}),
    })
    if (data && cur === i.id) cur = `b:${data.id}`
    return { id: data?.id ?? null, error }
  }
  async function onBig(i: HomeItem, f: (id: string) => PromiseLike<{ error: unknown }>) {
    const r = await bigRow(i)
    return r.id ? f(r.id) : { error: r.error ?? new Error('no row') }
  }

  // ---------- 直す ----------
  const setSource = (i: HomeItem, s: Source | null) => {
    // 押したらすぐ変わって見えるように、先に画面の方を変える（保存に失敗したら、読み直しで戻る）
    if (inp && !i.virtualYear && !i.refId.startsWith('tax:')) {
      const col = i.kind === 'payment' ? 'payment_id' : 'special_id', at = inp.lines.findIndex(l => l.period_month === i.key && l[col] === i.refId), lines = [...inp.lines], source = s ?? 'none'
      if (at >= 0) lines[at] = { ...lines[at], source }
      else lines.push({ period_month: i.key, kind: i.kind, payment_id: null, special_id: null, [col]: i.refId, planned: null, actual: null, allocated: null, source })
      inp = { ...inp, lines }
    }
    return save(() => i.kind === 'payment'
    ? patchPlanLine(i.key, 'payment', i.refId, { source: s ?? 'none' })
    : onBig(i, id => patchPlanLine(i.key, 'big', id, { source: s ?? 'none' })))
  }
  const setAccount = (i: HomeItem, id: string | null) => save(() => i.kind === 'payment'
    ? patchPlanRule(i.refId, { account_id: id }) : onBig(i, b => patchBig(b, { account_id: id })))
  function setAmount(i: HomeItem, v: number) {
    if (i.saving) return save(() => patchPlanLine(i.key, 'big', i.refId, { planned: v }))   // その月だけの積立の額
    if (i.kind === 'payment') {
      const l = inp!.lines.find(l => l.period_month === key && l.payment_id === i.refId)
      return save(() => patchPlanLine(key, 'payment', i.refId, l?.actual != null || (i.card && !i.approx) ? { actual: v } : { planned: v }))
    }
    const b = inp!.bigs.find(b => b.id === i.refId)!
    return save(() => onBig(i, id => patchBig(id, !i.virtualYear && b.actual_amount != null ? { actual_amount: v } : { budget_amount: v })))
  }
  async function amountForAll(i: HomeItem) {
    const r = inp!.rules.find(r => r.id === i.refId)!
    if (await save(() => changeRuleAmountFrom(r.id, key, i.amount, r.amount, keyRange(r.start_month && keyDiff(firstKey, r.start_month) > 0 ? r.start_month : firstKey, key)))) flash('先の月にも入れました')
  }
  const patchItem = (i: HomeItem, p: { pay_method?: string | null; icon?: string; icon_color?: number }) => save(() => i.kind === 'payment'
    ? patchPlanRule(i.refId, p) : onBig(i, id => patchBig(id, p)))
  const setGroup = (i: HomeItem, g: string) => save(() => patchPlanRule(i.refId, { item_group: g as 'fixed' | 'variable' }))
  const setRepeat = (i: HomeItem, r: string) => save(() => onBig(i, id => patchBig(id, { repeat: r as Repeat })))
  const setMonthly = (i: HomeItem, v: number | null) => save(() => onBig(i, id => patchBig(id, { monthly_amount: v || null })))
  const setSaved = (i: HomeItem, v: number) => save(() => onBig(i, id => patchBig(id, { saved_opening: Math.min(v, i.amount) })))
  // 日にち：毎月の項目は日だけ、特別費は年月日
  const setDay = (i: HomeItem, v: string) => {
    const d = num(v); if (d != null && (d < 1 || d > 31)) { flash('1〜31で入れてください'); resync(); return }
    if (i.kind === 'payment') return save(() => patchPlanRule(i.refId, { due_day: d }))
    const b = inp!.bigs.find(b => b.id === i.refId)!
    return moveBig(i, i.virtualYear ?? b.year, b.planned_month, d)
  }
  const setMonth = (i: HomeItem, v: string) => {
    const b = inp!.bigs.find(b => b.id === i.refId)!
    return moveBig(i, parseKey(v).y, parseKey(v).m, b.due_day)
  }
  // 特別費の払う日を変える。月度が変わるときは、何で払うかも持っていき、その月度を開く
  async function moveBig(i: HomeItem, year: number, month: number, day: number | null) {
    const to = periodOfDate(`${year}-${String(month).padStart(2, '0')}-${String(day ?? 1).padStart(2, '0')}`, startDay)
    const ok = await save(() => onBig(i, async id => {
      const r = await patchBig(id, { year, planned_month: month, due_day: day })
      return r.error || !i.source || to === i.key ? r : patchPlanLine(to, 'big', id, { source: i.source })
    }))
    if (!ok || to === i.key || (special && keyDiff(shiftKey(currentKey, -12), to) >= 0 && keyDiff(to, lastKey) >= 0)) return
    if (!special && keyDiff(firstKey, to) >= 0 && keyDiff(to, lastKey) >= 0) go(to)
    else { closeSheet(); flash(`${title(to)}へ移しました`) }
  }
  async function remove(i: HomeItem) {
    const ok = i.kind === 'payment'
      ? await save(() => {
          const r = inp!.rules.find(r => r.id === i.refId)!
          // 前の月に出ていないものは行ごと消す。出ているものは、この月から先だけ出さない
          return r.start_month && keyDiff(r.start_month, key) <= 0 ? deleteScheduledPayment(r.id) : patchPlanRule(r.id, { end_month: key })
        })
      : await save(async () => {
          const b = inp!.bigs.find(b => b.id === i.refId)!
          if (b.tax_key) return onBig(i, id => patchBig(id, { actual_amount: 0 }))
          if (i.virtualYear) return patchBig(b.id, { repeat: 'once' })
          // くりかえしの途中の行を消すときは、前の行のくりかえしも止める（止めないとまた出てくる）
          for (const p of inp!.bigs.filter(p => p.name === b.name && p.year < b.year && p.repeat !== 'once')) {
            const r = await patchBig(p.id, { repeat: 'once' }); if (r.error) return r
          }
          return deleteSpecialExpense(b.id)
        })
    if (ok) closeSheet()
  }

  // ---------- シート ----------
  type Sheet = 'aside' | 'item' | 'icon' | 'months' | 'add' | 'pot' | null
  let sheet = $state<Sheet>(null)
  let cur = $state('')
  let potId = $state<Source>('salary')
  let dlg = $state<HTMLDialogElement | null>(null)
  const item = $derived([...items, ...yearly, ...past].find(i => i.id === cur) ?? null)
  function open(s: Exclude<Sheet, null>) { sheet = s; if (dlg && !dlg.open) dlg.showModal(); document.body.classList.add('modal-open'); if (dlg) dlg.scrollTop = 0
    if (s === 'months') tick().then(() => dlg?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'center' })) }
  function closeSheet() { commit(); dlg?.close() }
  function onClosed() { sheet = null; potAt = null; document.body.classList.remove('modal-open') }
  onMount(() => { const free = holdBack(() => dlg); return () => { free(); document.body.classList.remove('modal-open') } })
  function openItem(i: HomeItem) { if (suppress) return; if (i.id.startsWith('u:')) { subAt = i.refId; return } cur = i.id; open('item') }
  $effect(() => { if (sheet === 'item' && item) potAt = item.key })

  // 足す
  let kind = $state<Group>('special')
  let text = $state('')
  const quick = $derived(parseQuick(text, today))
  const quickOk = $derived(!!quick.name && quick.amount > 0)
  const quickWhen = $derived.by(() => {
    if (kind !== 'special') return `${title(key)}から毎月${quick.day ? quick.day + '日' : ''}`
    const w = bigWhen(); return `${w.year}年${w.month}月${w.day ? w.day + '日' : ''}`
  })
  // 特別費で月を書かなかったとき：日があれば見ている月度の中のその日、無ければ月度の後半の月（1日扱いで同じ月度に入る）
  function bigWhen() {
    if (quick.month && quick.year) return { year: quick.year, month: quick.month, day: quick.day }
    const k = parseKey(quick.day && quick.day >= startDay ? key : shiftKey(key, 1))
    return { year: k.y, month: k.m, day: quick.day }
  }
  async function add() {
    if (!quickOk) return
    let id = '', to = key
    const ok = await save(async () => {
      if (kind === 'special') {
        const w = bigWhen()
        const r = await insertBig({ name: quick.name, year: w.year, planned_month: w.month, due_day: w.day, budget_amount: quick.amount, is_reserved: true, repeat: 'once' })
        id = `b:${r.data?.id}`; to = periodOfDate(`${w.year}-${String(w.month).padStart(2, '0')}-${String(w.day ?? 1).padStart(2, '0')}`, startDay)
        return r
      }
      const r = await insertPlanRule({ name: quick.name, amount: quick.amount, due_day: quick.day, status: 'confirmed', direction: 'out', item_group: kind, start_month: key, card_source: cardOf(quick) })
      id = `p:${r.data?.id}`
      return r
    })
    if (!ok) return
    text = ''
    if (keyDiff(special ? currentKey : firstKey, to) >= 0 && keyDiff(to, lastKey) >= 0) { go(to); cur = id; open('item') }
    else { closeSheet(); flash(`${title(to)}に足しました`) }
  }

  // 枠の額
  const pot = $derived(pots?.[potId] ?? null)
  const potName = (s: Source, k = potKey) => (s === 'bonus' ? `${parseKey(k).m}月の賞与` : SOURCES.find(x => x.id === s)!.name)
  // 特別費のページは月度が項目ごとに違うので、開いている・持ち上げている項目の月度の枠を見る
  // 枠の並び：特別費のページは、貯金とこれからの賞与2回
  const potList = $derived(special
    ? [{ ...SOURCES[1], k: currentKey }, ...[nextBonusMonth(currentKey), shiftKey(nextBonusMonth(currentKey), 6)].map(k => ({ ...SOURCES[2], name: `${parseKey(k).m}月の賞与`, k }))]
    : sourcesIn(key).map(s => ({ ...s, k: key })))
  function openPot(s: Source, k: string) { potId = s; potAt = k; open('pot') }
  const usable = $derived(accounts.filter(a => a.role !== 'keep'))   // 本来の貯金（使わない口座）は、支払いに選べない
  const savingsAcc = $derived(accounts.find(a => a.role === 'savings') ?? null)

  // ---------- 長押しで動かす ----------
  interface Drag { item: HomeItem; x: number; y: number; sx: number; sy: number; pid: number; on: boolean; over: string | null }
  let drag = $state<Drag | null>(null)
  let suppress = false, timer = 0
  const targets = $derived.by(() => {
    if (axis !== 'account' || view === 'box') return sourcesIn(potKey).map(s => ({ id: s.id as string, name: s.id === 'bonus' ? potName('bonus') : s.name, color: s.color, text: leftText(s.id) })).filter(s => !special || s.id !== 'salary')
    const used = accounts.filter(a => inp?.rules.some(r => r.account_id === a.id) || inp?.bigs.some(b => b.account_id === a.id))
    return (used.length ? used : usable).map(a => ({ id: a.id, name: a.name, color: a.color || '#8b8b92', text: yen(sumOf(items.filter(i => i.accountId === a.id))) }))
  })
  function leftText(s: Source, p = pots) { const l = p?.[s].left; return l == null ? (s === 'extra' ? 'いつでも' : '―') : yen(l) }
  function down(e: PointerEvent, i: HomeItem) {
    if (e.button || busy || drag?.on) return
    suppress = false
    if (i.via) return   // カードで払うものは、カードの行の方で何で払うかを決める
    drag = { item: i, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pid: e.pointerId, on: false, over: null }
    clearTimeout(timer)
    timer = window.setTimeout(() => { if (drag && !drag.on) { potAt = drag.item.key; drag.on = true } }, 320)
  }
  function moveTo(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pid) return
    if (!drag.on) { if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) >= 8) { clearTimeout(timer); drag = null } return }
    drag.x = e.clientX; drag.y = e.clientY
    drag.over = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest<HTMLElement>('[data-drop]')).find(Boolean)?.dataset.drop ?? null
  }
  function drop(e: PointerEvent, ok: boolean) {
    if (!drag || e.pointerId !== drag.pid) return
    clearTimeout(timer)
    const g = drag; drag = null
    if (!g.on) return
    potAt = null
    suppress = true; setTimeout(() => { suppress = false }, 80)
    if (!ok || !g.over) return
    if (axis === 'account' && view !== 'box') { if (g.over !== g.item.accountId) setAccount(g.item, g.over) }
    else if (g.over !== g.item.source && !(g.item.saving && g.over === 'savings')) setSource(g.item, g.over as Source)
  }
  // 持ち上げている間は画面を動かさない（iOS は passive:false の touchmove で止める）
  onMount(() => {
    const stop = (e: TouchEvent) => { if (drag?.on || (dlg?.open && e.target === dlg)) e.preventDefault() }
    document.addEventListener('touchmove', stop, { passive: false })
    return () => { document.removeEventListener('touchmove', stop); clearTimeout(timer) }
  })
</script>

<svelte:window onpointermove={moveTo} onpointerup={e => drop(e, true)} onpointercancel={e => drop(e, false)} />

{#snippet svg(d: string)}<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}
{#snippet mark(i: HomeItem, size: number)}
  {#if axis === 'account' || i.via}<PlanIcon icon={i.icon} bg={COLORS[i.color]} {size} />{:else}<PlanIcon icon={i.icon} bg={COLORS[i.color]} {size} ring={colorOf(i.source)} />{/if}
{/snippet}

<div class="hm hm-page">
  {#if onback}<button class="hm-back" onclick={onback}><i></i>その他</button>{/if}
  <header class="hm-head">
    {#if special}<h1 class="hm-t1">特別費</h1>{:else}
    <button class="hm-title" onclick={() => open('months')} aria-label="{title(key)} 月を選ぶ"><h1>{title(key)}</h1><i class="hm-cv"></i></button>
    <button class="hm-ib" aria-label="前の月" disabled={keyDiff(firstKey, key) <= 0} onclick={() => go(shiftKey(key, -1))}>{@render svg('M15 4l-8 8 8 8')}</button>
    <button class="hm-ib" aria-label="次の月" disabled={keyDiff(key, lastKey) <= 0} onclick={() => go(shiftKey(key, 1))}>{@render svg('M9 4l8 8-8 8')}</button>
    {/if}
    <button class="hm-ib" aria-label="支払いを足す" onclick={() => open('add')}>{@render svg('M12 3v18M3 12h18')}</button>
  </header>

  {#if failed}
    <p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !inp}
    <p class="hm-msg">読み込み中…</p>
  {:else}
    {#snippet mid()}<div class="hm-mid">{#if center.name}<span>{center.name}</span>{/if}<b class:long={center.amount >= 1000000}>{yen(center.amount)}</b></div>{/snippet}
    {#if axis === 'account' && view !== 'box'}
      <div class="hm-acc" style:height="{RING.h}px">
        <div class="hm-donut">
          <svg viewBox="77 57.5 189 189" width="189" height="189" aria-hidden="true">
            <circle class="hm-base" cx={RING.cx} cy={RING.cy} r={RING.r} stroke-width={RING.sw} />
            {#each slices as s (s.id)}<path d={s.path} stroke={s.color} stroke-width={RING.sw} class:hm-dim={hi && hi !== (s.id || 'none')} />{/each}
          </svg>{@render mid()}
        </div>
        <div class="hm-leg">
          {#each slices as s (s.id)}
            {@const id = s.id || 'none'}
            <button class:hm-dim={hi && hi !== id} style:--r={s.color} onclick={() => hi = hi === id ? null : id}><i></i><span>{s.name}</span><b>{yen(s.amount)}</b></button>
          {/each}
        </div>
      </div>
    {:else}
      <Ring segs={ring} bind:hi name={center.name} amount={center.amount} />
    {/if}

    <div class="hm-pots" style:grid-template-columns="repeat({potList.length}, minmax(0, 1fr))">
      {#each potList as s (s.id + s.k)}
        {@const all = potsOf(inp, s.k)}
        {@const p = all[s.id]}
        <button style:--r={s.color} onclick={() => openPot(s.id, s.k)}>
          <span>{s.name}</span><b>{leftText(s.id, all)}</b>
          <em><i style:width="{p.left == null ? (s.id === 'extra' ? 100 : 0) : p.total ? Math.max(0, Math.min(1, p.left / p.total)) * 100 : 0}%"></i></em>
        </button>
      {/each}
    </div>

    {#if left && view !== 'box' && key === currentKey}
      <button class="hm-cvb" onclick={() => cover = true}><span>手元のお金と支払い</span><b>{left.entered ? `${left.left < 0 ? '足りない' : 'あまる'} ${yen(Math.abs(left.left))}` : '残高を入れる'}</b><i class="hm-cv next"></i></button>
    {/if}

    {#if aside && (aside.until || aside.level)}
      <button class="hm-cvb" onclick={() => open('aside')}><span>毎月取り置く額</span><b>{yen(aside.monthly)}</b><i class="hm-cv next"></i></button>
    {/if}

    <div class="hm-ctl">
      {#if !special}
      <div class="hm-sw grow" role="group" aria-label="並べ方">
        <button aria-pressed={axis !== 'account' && view !== 'box'} onclick={() => setAxis('kind')}>種類ごと</button><button aria-pressed={axis === 'account' && view !== 'box'} onclick={() => setAxis('account')}>口座ごと</button>
      </div>
      {:else}<span class="hm-sp"></span>{/if}
      <div class="hm-sw icons" role="group" aria-label="見せ方">
        <button aria-label="一覧" aria-pressed={view === 'list'} onclick={() => setView('list')}><PlanIcon icon="list" size={22} /></button><button aria-label="アイコン" aria-pressed={view === 'grid'} onclick={() => setView('grid')}><PlanIcon icon="grid" size={22} /></button>
      </div>
    </div>

    {#snippet entry(i: HomeItem, grid: boolean)}
      <button class={grid ? 'hm-cell' : 'hm-row'} class:hm-paid={i.paid} class:hm-gone={drag?.on && drag.item.id === i.id}
        aria-label="{i.name} {amt(i)} {i.dateLabel} {i.via ? CARDS[i.via.card].name : i.source ? potName(i.source, i.key) : 'まだ決めていない'}"
        onpointerdown={e => down(e, i)} oncontextmenu={e => e.preventDefault()} onclick={() => openItem(i)}>
        {#if grid}
          {@render mark(i, 62)}<span class="n">{i.name.replace(/（.*/, '')}</span><b>{amt(i)}</b><small>{i.dateLabel}</small>
        {:else}
          {@render mark(i, 34)}<span class="t"><b>{i.name}</b><small>{subOf(i)}</small>{#if i.got && !i.saving || i.kind === 'big' && inp?.bigs.find(b => b.id === i.refId)?.monthly_amount && !i.saving}<span class="hm-bar" style:--c={COLORS[i.color]}><i style:width="{i.got / i.amount * 100}%"></i></span>{/if}</span><span class="a">{amt(i)}</span>
        {/if}
      </button>
    {/snippet}
    {#if view === 'box'}
      <div class="hm-boxes">
        {#each groups as g (g.id)}
          {@const s = SOURCES.find(x => x.id === g.id)}
          <section class:open={!s} class:hot={drag?.on && drag.over === g.id} style:--r={s?.color ?? '#8b8b92'} data-drop={s?.id}>
            <h2><span>{g.name}</span>{s ? (pots?.[s.id].left == null ? '' : '残り ') + leftText(s.id) : yen(sumOf(g.items))}</h2>
            {#if g.items.length}<div class="hm-grid">{#each g.items as i (i.id)}{@render entry(i, true)}{/each}</div>{/if}
          </section>
        {/each}
      </div>
    {:else}
      {#each groups as g (g.id)}
        <h2 class="hm-gh"><span>{g.name}</span>{yen(sumOf(g.items))}</h2>
        <div class={view === 'grid' ? 'hm-grid' : 'hm-card'}>{#each g.items as i (i.id)}{@render entry(i, view === 'grid')}{/each}</div>
      {/each}
    {/if}
    {#if past.length}
      <div class="hm-card gap"><button class="hm-l" aria-expanded={showPast} onclick={() => showPast = !showPast}><span>過ぎた分</span><i class="hm-cv" class:up={showPast}></i></button></div>
      {#if showPast}<div class="{view === 'grid' ? 'hm-grid' : 'hm-card'} gap">{#each past as i (i.id)}{@render entry(i, view === 'grid')}{/each}</div>{/if}
    {/if}
  {/if}
</div>

{#if drag?.on}
  <div class="hm hm-dock" use:portal style:grid-template-columns="repeat({Math.min(4, targets.length)}, minmax(0, 1fr))">
    {#each targets as t (t.id)}<div data-drop={t.id} class:hot={drag.over === t.id} style:--r={t.color}><small>{t.name}</small><b>{t.text}</b></div>{/each}
  </div>
  <div class="hm hm-fly" use:portal style:left="{Math.max(8, Math.min(window.innerWidth - 228, drag.x - 110))}px" style:top="{drag.y - 76}px">
    {@render mark(drag.item, 34)}<span>{drag.item.name}<b>{yen(drag.item.amount)}</b></span>
  </div>
{/if}
<Toast text={toast} />
{#if subAt && inp}<Subs {inp} {save} {busy} start={subAt} onclose={() => subAt = null} />{/if}
{#if cover && inp}<Cover {inp} {accounts} {save} onclose={() => cover = false} />{/if}

<!-- 下から出る画面 -->
<dialog class="hm hm-dlg" bind:this={dlg} oncancel={commit} onclose={onClosed} onclick={e => { if (e.target === dlg && e.clientY < dlg!.getBoundingClientRect().top) closeSheet() }}>
  {#snippet top(t: string, back = false)}<div class="hm-top"><button onclick={() => { if (back) sheet = 'item'; else closeSheet() }}>{back ? '戻る' : '閉じる'}</button><b>{t}</b><span></span></div>{/snippet}
  {#snippet money(id: string, label: string, value: number | null, set: (v: number | null) => unknown, hint = '0')}
    <div class="hm-f"><label for={id}>{label}</label><input {id} inputmode="numeric" autocomplete="off" placeholder={hint} use:sync={value == null ? '' : value.toLocaleString('ja-JP')} onchange={e => set(num(e.currentTarget.value))} /><span>円</span></div>
  {/snippet}

  {#if sheet === 'months'}
    {@render top('月を選ぶ')}
    <div class="hm-card end">
      {#each keyRange(firstKey, lastKey) as k (k)}
        <button class="hm-l" aria-current={k === key} onclick={() => { go(k); closeSheet() }}><span>{title(k)}</span><span>{inp ? yen(sumOf(homeItems(inp, k))) : ''}</span></button>
      {/each}
    </div>
  {:else if sheet === 'add'}
    {@render top('支払いを足す')}
    <!-- svelte-ignore a11y_autofocus -->
    <input class="hm-q" bind:value={text} autofocus autocomplete="off" aria-label="支払い" placeholder={kind === 'special' ? '車検 12万 9月' : 'ジム 8000円 27日'} onkeydown={e => { if (e.key === 'Enter' && !e.isComposing) add() }} />
    {#if !special}<div class="hm-sw pad" role="group" aria-label="種類">{#each GROUPS as g (g.id)}<button aria-pressed={kind === g.id} onclick={() => kind = g.id}>{g.name}</button>{/each}</div>{/if}
    <div class="hm-big"><PlanIcon icon={guessIcon(quick.name).icon} bg={COLORS[guessIcon(quick.name).color]} size={76} /><strong>{quick.name || '―'}</strong><span>{quick.amount ? yen(quick.amount) : '金額'}・{quickWhen}</span></div>
    <button class="hm-go" disabled={!quickOk || busy} onclick={add}>足す</button>
  {:else if sheet === 'aside' && aside}
    {@const a = aside}
    {@render top('毎月取り置く額')}
    <div class="hm-big"><strong class="v">{yen(a.monthly)}</strong>{#if a.until}<span>{ymd(a.until)}まで</span>{/if}</div>
    <div class="hm-card">
      {#if a.until}<div class="hm-l"><span>それまでに払う額</span><span>{yen(a.total)}</span></div>{/if}
      <button class="hm-l" onclick={() => openPot('savings', currentKey)}><span>いまの取り置き</span><span>{a.entered ? yen(a.have) : '残高を入れる'}</span></button>
      {#if a.until}<div class="hm-l"><span>それまでの給料日</span><span>{a.times}回</span></div>{/if}
      <div class="hm-l"><span>何年もならした額</span><span>{yen(a.level)}</span></div>
    </div>
    {#if a.pays.length}
      <h2 class="hm-gh"><span>それまでに払うもの</span></h2>
      <div class="hm-card">{#each a.pays as p (p.name + p.date)}<div class="hm-l"><span>{p.name}<small>{ymd(p.date)}</small></span><span>{yen(p.amount)}</span></div>{/each}</div>
    {/if}
    <div class="hm-end"></div>
  {:else if sheet === 'pot' && pot}
    {@render top(potName(potId))}
    <div class="hm-big"><strong class="v">{leftText(potId)}</strong>{#if pot.left != null}<span>残り</span>{/if}</div>
    <div class="hm-card">
      {#if potId === 'savings'}
        <div class="hm-f"><label for="hm-sa">口座</label><select id="hm-sa" use:sync={savingsAcc?.id ?? ''} onchange={e => { const v = e.currentTarget.value; if (v) save(() => setSavingsAccount(v)) }}>{#if !savingsAcc}<option value="">選ぶ</option>{/if}{#each usable as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
        {#if savingsAcc}{@render money('hm-sb', '残高', savingsAcc.balance ?? null, v => { const id = savingsAcc!.id; return save(() => setAccountBalance(id, v, v == null ? null : today)) })}{/if}
      {:else}
        {@const p = potId}
        {@const pm = pot.potMonth}
        {@render money('hm-pa', '入る額', pot.estimated ? null : pot.total, v => { const month = pm, id = p; return save(() => savePot(month, id, v)) }, pot.total?.toLocaleString('ja-JP') ?? '0')}
      {/if}
    </div>
    {#if pot.items.length}
      <h2 class="hm-gh"><span>支払い</span>{yen(pot.items.reduce((s, x) => s + needOf(x.item), 0))}</h2>
      <div class="hm-card">{#each pot.items as x (x.key + x.item.id)}<div class="hm-l"><span>{x.item.name}{#if potId === 'savings' || potId === 'bonus'}<small>{title(x.key)}</small>{/if}</span><span>{yen(needOf(x.item))}</span></div>{/each}</div>
    {/if}
    <div class="hm-end"></div>
  {:else if sheet === 'icon' && item}
    {@const it = item}
    {@render top('アイコンと色', true)}
    <div class="hm-big"><PlanIcon icon={it.icon} bg={COLORS[it.color]} size={76} /><strong>{it.name}</strong></div>
    <div class="hm-card hm-pick" role="group" aria-label="色">{#each COLORS as c, n (c)}<button class="c" style:--k={c} aria-label="色{n + 1}" aria-pressed={it.color === n} onclick={() => patchItem(it, { icon_color: n, icon: it.icon })}></button>{/each}</div>
    <div class="hm-card hm-pick gap" style:--k={COLORS[it.color]} role="group" aria-label="アイコン">{#each Object.keys(ICONS).filter(k => !['cal', 'cal2', 'clock', 'more', 'check', 'list', 'grid', 'boxes'].includes(k)) as k (k)}<button aria-label={k} aria-pressed={it.icon === k} onclick={() => patchItem(it, { icon: k, icon_color: it.color })}><PlanIcon icon={k} size={26} /></button>{/each}</div>
    <div class="hm-end"></div>
  {:else if sheet === 'item' && item}
    {@const it = item}
    {@const monthly = it.kind === 'payment'}
    {@const rule = monthly ? inp?.rules.find(r => r.id === it.refId) : null}
    {@const big = monthly ? null : inp?.bigs.find(b => b.id === it.refId)}
    {@render top(it.dateLabel)}
    {#key it.id}
      <div class="hm-big"><PlanIcon icon={it.icon} bg={COLORS[it.color]} size={76} /><strong>{it.name}</strong><button class="hm-link" onclick={() => sheet = 'icon'}>アイコンと色を変える</button></div>
      <div class="hm-card">
        {@render money('hm-a', monthly || it.saving ? `${parseKey(it.key).m}月度の金額` : '金額', it.approx && !it.amount ? null : it.amount, v => { if (v != null) setAmount(it, v); else resync() })}
        {#if !monthly && big && !it.saving}
          {#if it.group === 'special' && !big.tax_key}{@render money('hm-ms', '毎月の積立', big.monthly_amount || null, v => setMonthly(it, v), 'なし')}{/if}
          {#if big.monthly_amount || !it.via}{@render money('hm-s', big.monthly_amount ? 'ほかに足した額' : '取ってある額', (it.virtualYear ? 0 : big.saved_opening) || null, v => setSaved(it, v ?? 0))}{/if}
          {#if big.monthly_amount}<div class="hm-l"><span>今までに貯まった額</span><span>{yen(it.got)}</span></div><div class="hm-l"><span>払う時までに貯まる額</span><span>{yen(it.saved)}</span></div>{/if}
        {/if}
        {#if it.saving}<div class="hm-l"><span>今までに貯まった額</span><span>{yen(it.got)}</span></div>{/if}
      </div>
      {#if monthly && rule && (!it.card || (it.approx && !it.least)) && it.amount !== rule.amount}<button class="hm-link left" disabled={busy} onclick={() => amountForAll(it)}>この金額を先の月にも使う</button>{/if}
      {#if !it.saving}<div class="hm-card gap">
        {#if monthly}
          <div class="hm-f"><label for="hm-g">種類</label><select id="hm-g" use:sync={it.group} onchange={e => setGroup(it, e.currentTarget.value)}><option value="fixed">固定費</option><option value="variable">変動費</option></select></div>
        {:else if big}
          <div class="hm-f"><label for="hm-m">月</label><select id="hm-m" use:sync={`${it.virtualYear ?? big.year}-${String(big.planned_month).padStart(2, '0')}`} onchange={e => setMonth(it, e.currentTarget.value)}>{#each keyRange(keyDiff(firstKey, `${big.year}-01`) < 0 ? `${big.year}-01` : firstKey, `${Math.max(big.year, parseKey(lastKey).y) + 1}-12`) as k (k)}<option value={k}>{parseKey(k).y}年{parseKey(k).m}月</option>{/each}</select></div>
          <div class="hm-f"><label for="hm-r">くりかえし</label><select id="hm-r" use:sync={it.repeat ?? 'once'} onchange={e => setRepeat(it, e.currentTarget.value)}><option value="once">1回だけ</option><option value="yearly">毎年</option><option value="every2y">2年ごと</option></select></div>
        {/if}
        <div class="hm-f"><label for="hm-d">日</label><input id="hm-d" inputmode="numeric" autocomplete="off" placeholder="未定" use:sync={(monthly ? rule?.due_day : big?.due_day) ?? ''} onchange={e => setDay(it, e.currentTarget.value)} /><span>日</span></div>
        {#if !it.via}<div class="hm-f"><label for="hm-ac">どこから</label><select id="hm-ac" use:sync={it.accountId ?? ''} onchange={e => setAccount(it, e.currentTarget.value || null)}><option value="">決まっていない</option>{#each usable as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>{/if}
        <div class="hm-f"><label for="hm-p">払い方</label><select id="hm-p" use:sync={it.payMethod} onchange={e => patchItem(it, { pay_method: e.currentTarget.value || null })}><option value="">決まっていない</option>{#each monthly ? PAY : PAY_BIG.includes(it.payMethod) || !it.payMethod ? PAY_BIG : [...PAY_BIG, it.payMethod] as p (p)}<option>{p}</option>{/each}</select></div>
        {#if it.via}<div class="hm-l"><span>引き落とし</span><span>{ymd(it.via.date)}</span></div>{/if}
      </div>{/if}
      {#if it.card && inp && it.approx}
        {@const on = chargesOn(inp, it.card, billMonth(it.card, it.key, startDay))}
        {#if on.length}<h2 class="hm-gh"><span>うち決まっている支払い</span>{yen(sumOf(on))}</h2><div class="hm-card">{#each on as b (b.name + b.date)}<div class="hm-l"><span>{b.name}<small>{ymd(b.date)}</small></span><span>{yen(b.amount)}</span></div>{/each}</div>{/if}
      {/if}
      {#if !it.via}<div class="hm-card gap">
        {#each sourcesIn(potKey).filter(s => !it.saving || s.id !== 'savings') as s (s.id)}
          <button class="hm-l src" aria-pressed={it.source === s.id} disabled={busy} onclick={() => setSource(it, it.source === s.id ? null : s.id)}><span>{potName(s.id)}</span><em>{pots?.[s.id].left != null ? '残り ' : ''}{leftText(s.id)}</em><i style:color={s.color}>{#if it.source === s.id}<PlanIcon icon="check" size={20} />{/if}</i></button>
        {/each}
      </div>{/if}
      {#if !it.saving}<Del text={monthly ? `${parseKey(key).m}月度から先を消す` : it.virtualYear ? 'この年から先を消す' : 'この支払いを消す'} disabled={busy} onclick={() => remove(it)} />{:else}<div class="hm-end"></div>{/if}
    {/key}
  {/if}
</dialog>
