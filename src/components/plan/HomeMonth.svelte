<script lang="ts">
  // 新しいホーム（CLAUDE.md §12「画面の設計の決定版」）。その月に払うものと、何で払うか。
  // 計算は src/lib/plan/home.ts（純粋関数）、保存は db.ts。長押しで持ち上げて、下の枠（何で払うか／口座）に入れる。
  import { onMount } from 'svelte'
  import PlanIcon from './PlanIcon.svelte'
  import { portal } from '../../lib/portal'
  import { ICONS } from '../../lib/plan/icons'
  import { getMonthStartDay } from '../../lib/month'
  import {
    loadHomeInput, patchPlanLine, changeRuleAmountFrom, insertPlanRule, patchPlanRule, deleteScheduledPayment,
    insertBig, patchBig, deleteSpecialExpense, savePot, setSavingsAccount, setAccountBalance,
  } from '../../lib/db'
  import { keyDiff, keyRange, parseKey, periodOfDate, shiftKey, type Repeat } from '../../lib/plan/allocation'
  import {
    byAccount, COLORS, GROUPS, guessIcon, homeItems, needOf, parseQuick, potsOf, RING, ringOf, SOURCES, sumOf,
    type Group, type HomeInput, type HomeItem, type Source,
  } from '../../lib/plan/home'
  import type { Account } from '../../lib/types'

  const startDay = getMonthStartDay()
  const d0 = new Date()
  const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`
  const currentKey = periodOfDate(today, startDay)
  const lastKey = shiftKey(currentKey, 12)
  const PAY = ['口座振替', 'カード払い', '現金']
  const yen = (n: number) => (n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('ja-JP') + '円'
  const num = (v: string) => { const d = v.normalize('NFKC').replace(/[^0-9]/g, ''); return d ? Math.min(Number(d), 99_999_999) : null }
  const title = (k: string) => `${parseKey(k).y}年${parseKey(k).m}月度`
  const pref = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
  const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* 保存できなくても動く */ } }

  let inp = $state.raw<HomeInput | null>(null)
  let accounts = $state.raw<Account[]>([])
  let failed = $state(false)
  let toast = $state('')
  let busy = $state(false)
  let key = $state(currentKey)
  let view = $state(pref('yutori_home_view', 'list'))
  let axis = $state(pref('yutori_home_axis', 'kind'))
  let hi = $state<string | null>(null)

  async function reload() {
    try { const r = await loadHomeInput(startDay, today); inp = r.inp; accounts = r.accounts; failed = false }
    catch (e) { console.error(e); failed = !inp; if (inp) flash('読み込めませんでした') }
  }
  onMount(reload)
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  // 保存して読み直す。失敗したら知らせて元の内容に戻す
  async function save(...steps: (() => PromiseLike<{ error: unknown }>)[]): Promise<boolean> {
    if (busy) return false
    busy = true
    let ok = true
    try { for (const s of steps) { const { error } = await s(); if (error) throw error } }
    catch (e) { console.error(e); ok = false; flash('保存できませんでした') }
    await reload()
    busy = false
    return ok
  }

  const items = $derived(inp ? homeItems(inp, key) : [])
  const pots = $derived(inp ? potsOf(inp, key) : null)
  const ring = $derived(ringOf(items))
  const slices = $derived(byAccount(items, accounts))
  const groups = $derived(axis === 'account'
    ? slices.map(s => ({ id: s.id || 'none', name: s.name, items: s.items }))
    : GROUPS.map(g => ({ id: g.id as string, name: g.name, items: items.filter(i => i.group === g.id) })).filter(g => g.items.length))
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
  const subOf = (i: HomeItem) => [i.dateLabel, axis === 'account' ? (i.payMethod === '口座振替' ? '' : i.payMethod) : accName(i.accountId)].filter(Boolean).join('　')
  const amt = (i: HomeItem) => (i.approx ? '約' : '') + yen(i.amount)

  function go(k: string) { key = k; hi = null }
  function setView(v: string) { view = v; setPref('yutori_home_view', v) }
  function setAxis(v: string) { axis = v; hi = null; setPref('yutori_home_axis', v) }

  // ---------- くりかえしの先の年の分を、DBの行にする（直す時だけ） ----------
  async function bigRow(i: HomeItem): Promise<{ id: string | null; error: unknown }> {
    if (!i.virtualYear) return { id: i.refId, error: null }
    const b = inp!.bigs.find(x => x.id === i.refId)!
    const { data, error } = await insertBig({
      name: b.name, year: i.virtualYear, planned_month: b.planned_month, due_day: b.due_day, budget_amount: b.budget_amount, actual_amount: null,
      is_reserved: b.is_reserved, repeat: b.repeat, account_id: b.account_id,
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
  const setSource = (i: HomeItem, s: Source | null) => save(() => i.kind === 'payment'
    ? patchPlanLine(key, 'payment', i.refId, { source: s ?? 'none' })
    : onBig(i, id => patchPlanLine(key, 'big', id, { source: s ?? 'none' })))
  const setAccount = (i: HomeItem, id: string | null) => save(() => i.kind === 'payment'
    ? patchPlanRule(i.refId, { account_id: id }) : onBig(i, b => patchBig(b, { account_id: id })))
  function setAmount(i: HomeItem, v: number) {
    if (i.kind === 'payment') {
      const l = inp!.lines.find(l => l.period_month === key && l.payment_id === i.refId)
      const r = inp!.rules.find(r => r.id === i.refId)!
      return save(() => patchPlanLine(key, 'payment', i.refId, l?.actual != null || r.card_source ? { actual: v } : { planned: v }))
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
  const setSaved = (i: HomeItem, v: number) => save(() => onBig(i, id => patchBig(id, { saved_opening: Math.min(v, i.amount) })))
  // 日にち：毎月の項目は日だけ、特別費は年月日
  const setDay = (i: HomeItem, v: string) => {
    const d = num(v); if (d != null && (d < 1 || d > 31)) { flash('1〜31で入れてください'); return }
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
      return r.error || !i.source || to === key ? r : patchPlanLine(to, 'big', id, { source: i.source })
    }))
    if (!ok || to === key) return
    if (keyDiff(firstKey, to) >= 0 && keyDiff(to, lastKey) >= 0) go(to)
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
  type Sheet = 'item' | 'icon' | 'months' | 'add' | 'pot' | null
  let sheet = $state<Sheet>(null)
  let cur = $state('')
  let potId = $state<Source>('salary')
  let dlg = $state<HTMLDialogElement | null>(null)
  const item = $derived(items.find(i => i.id === cur) ?? null)
  function open(s: Exclude<Sheet, null>) { sheet = s; if (dlg && !dlg.open) dlg.showModal(); document.body.classList.add('modal-open'); if (dlg) dlg.scrollTop = 0 }
  function closeSheet() { dlg?.close() }
  function onClosed() { sheet = null; document.body.classList.remove('modal-open') }
  onMount(() => () => document.body.classList.remove('modal-open'))
  function openItem(i: HomeItem) { if (suppress) return; cur = i.id; open('item') }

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
      const r = await insertPlanRule({ name: quick.name, amount: quick.amount, due_day: quick.day, status: 'confirmed', direction: 'out', item_group: kind, start_month: key })
      id = `p:${r.data?.id}`
      return r
    })
    if (!ok) return
    text = ''
    if (keyDiff(firstKey, to) >= 0 && keyDiff(to, lastKey) >= 0) { go(to); cur = id; open('item') }
    else { closeSheet(); flash(`${title(to)}に足しました`) }
  }

  // 枠の額
  const pot = $derived(pots?.[potId] ?? null)
  const potName = (s: Source) => (s === 'bonus' && pots ? `${parseKey(pots.bonus.potMonth).m}月の賞与` : SOURCES.find(x => x.id === s)!.name)
  function openPot(s: Source) { potId = s; open('pot') }
  const savingsAcc = $derived(accounts.find(a => a.role === 'savings') ?? null)

  // ---------- 長押しで動かす ----------
  interface Drag { item: HomeItem; x: number; y: number; sx: number; sy: number; pid: number; on: boolean; over: string | null }
  let drag = $state<Drag | null>(null)
  let suppress = false, timer = 0
  const targets = $derived.by(() => {
    if (axis !== 'account') return SOURCES.map(s => ({ id: s.id as string, name: s.id === 'bonus' ? potName('bonus') : s.name, color: s.color, text: leftText(s.id) }))
    const used = accounts.filter(a => inp?.rules.some(r => r.account_id === a.id) || inp?.bigs.some(b => b.account_id === a.id))
    return (used.length ? used : accounts).map(a => ({ id: a.id, name: a.name, color: a.color || '#8b8b92', text: yen(sumOf(items.filter(i => i.accountId === a.id))) }))
  })
  function leftText(s: Source) { const l = pots?.[s].left; return l == null ? (s === 'extra' ? 'いつでも' : '―') : yen(l) }
  function down(e: PointerEvent, i: HomeItem) {
    if (e.button || busy || drag?.on) return
    suppress = false
    drag = { item: i, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pid: e.pointerId, on: false, over: null }
    clearTimeout(timer)
    timer = window.setTimeout(() => { if (drag && !drag.on) drag.on = true }, 320)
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
    suppress = true; setTimeout(() => { suppress = false }, 80)
    if (!ok || !g.over) return
    if (axis === 'account') { if (g.over !== g.item.accountId) setAccount(g.item, g.over) }
    else if (g.over !== g.item.source) setSource(g.item, g.over as Source)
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
  {#if axis === 'account'}<PlanIcon icon={i.icon} bg={COLORS[i.color]} {size} />{:else}<PlanIcon icon={i.icon} bg={COLORS[i.color]} {size} ring={colorOf(i.source)} />{/if}
{/snippet}

<div class="hm">
  <header class="hm-head">
    <button class="hm-title" onclick={() => open('months')} aria-label="{title(key)} 月を選ぶ"><h1>{title(key)}</h1><i class="hm-cv"></i></button>
    <button class="hm-ib" aria-label="前の月" disabled={keyDiff(firstKey, key) <= 0} onclick={() => go(shiftKey(key, -1))}>{@render svg('M15 4l-8 8 8 8')}</button>
    <button class="hm-ib" aria-label="次の月" disabled={keyDiff(key, lastKey) <= 0} onclick={() => go(shiftKey(key, 1))}>{@render svg('M9 4l8 8-8 8')}</button>
    <button class="hm-ib" aria-label="支払いを足す" onclick={() => open('add')}>{@render svg('M12 3v18M3 12h18')}</button>
  </header>

  {#if failed}
    <p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !inp}
    <p class="hm-msg">読み込み中…</p>
  {:else}
    {#snippet mid()}<div class="hm-mid">{#if center.name}<span>{center.name}</span>{/if}<b class:long={center.amount >= 1000000}>{yen(center.amount)}</b></div>{/snippet}
    {#if axis === 'account'}
      <div class="hm-acc" style:height="{RING.h}px">
        <div class="hm-donut">
          <svg viewBox="77 57.5 189 189" width="189" height="189" aria-hidden="true">
            <circle class="hm-base" cx={RING.cx} cy={RING.cy} r={RING.r} stroke-width={RING.sw} />
            {#each slices as s (s.id)}<path d={s.path} stroke={s.color} stroke-width={RING.sw} class:dim={hi && hi !== (s.id || 'none')} />{/each}
          </svg>{@render mid()}
        </div>
        <div class="hm-leg">
          {#each slices as s (s.id)}
            {@const id = s.id || 'none'}
            <button class:dim={hi && hi !== id} style:--r={s.color} onclick={() => hi = hi === id ? null : id}><i></i><span>{s.name}</span><b>{yen(s.amount)}</b></button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="hm-ring" style:height="{RING.h}px">
        <svg viewBox="0 0 {RING.w} {RING.h}" width={RING.w} height={RING.h} aria-hidden="true">
          <circle class="hm-base" cx={RING.cx} cy={RING.cy} r={RING.r} stroke-width={RING.sw} />
          {#each ring as s (s.id)}
            {#if hi === s.id}<path d={s.line} stroke={s.stroke} stroke-width="2" />{/if}
            <path d={s.path} stroke={s.stroke} stroke-width={RING.sw} class:dim={hi && hi !== s.id} />
          {/each}
        </svg>
        {#each ring as s (s.id)}
          <button class="hm-seg" class:right={s.right} class:dim={hi && hi !== s.id} style:top="{s.top}px" aria-label="{s.name} {yen(s.amount)}" onclick={() => hi = hi === s.id ? null : s.id}>
            <PlanIcon icon={s.icon} bg={s.bg} size={29} />{yen(s.amount)}
          </button>
        {/each}
        {@render mid()}
      </div>
    {/if}

    <div class="hm-pots">
      {#each SOURCES as s (s.id)}
        {@const p = pots![s.id]}
        <button style:--r={s.color} onclick={() => openPot(s.id)}>
          <span>{s.name}</span><b>{leftText(s.id)}</b>
          <em><i style:width="{p.left == null ? (s.id === 'extra' ? 100 : 0) : p.total ? Math.max(0, Math.min(1, p.left / p.total)) * 100 : 0}%"></i></em>
        </button>
      {/each}
    </div>

    <div class="hm-ctl">
      <div class="hm-sw grow" role="group" aria-label="並べ方">
        <button aria-pressed={axis !== 'account'} onclick={() => setAxis('kind')}>種類ごと</button><button aria-pressed={axis === 'account'} onclick={() => setAxis('account')}>口座ごと</button>
      </div>
      <div class="hm-sw icons" role="group" aria-label="見せ方">
        <button aria-label="一覧" aria-pressed={view !== 'grid'} onclick={() => setView('list')}><PlanIcon icon="list" size={22} /></button><button aria-label="アイコン" aria-pressed={view === 'grid'} onclick={() => setView('grid')}><PlanIcon icon="grid" size={22} /></button>
      </div>
    </div>

    {#each groups as g (g.id)}
      <h2 class="hm-gh"><span>{g.name}</span>{yen(sumOf(g.items))}</h2>
      <div class={view === 'grid' ? 'hm-grid' : 'hm-card'}>
        {#each g.items as i (i.id)}
          <button class={view === 'grid' ? 'hm-cell' : 'hm-row'} class:paid={i.paid} class:gone={drag?.on && drag.item.id === i.id}
            aria-label="{i.name} {amt(i)} {i.dateLabel} {i.source ? potName(i.source) : 'まだ決めていない'}"
            onpointerdown={e => down(e, i)} oncontextmenu={e => e.preventDefault()} onclick={() => openItem(i)}>
            {#if view === 'grid'}
              {@render mark(i, 62)}<span class="n">{i.name.replace(/（.*/, '')}</span><b>{amt(i)}</b><small>{i.dateLabel}</small>
            {:else}
              {@render mark(i, 34)}<span class="t"><b>{i.name}</b><small>{subOf(i)}</small>{#if i.saved}<span class="bar" style:--c={COLORS[i.color]}><i style:width="{i.saved / i.amount * 100}%"></i></span>{/if}</span><span class="a">{amt(i)}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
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
{#if toast}<div class="hm hm-toast" use:portal role="status">{toast}</div>{/if}

<!-- 下から出る画面 -->
<dialog class="hm hm-dlg" bind:this={dlg} onclose={onClosed} onclick={e => { if (e.target === dlg && e.clientY < dlg!.getBoundingClientRect().top) closeSheet() }}>
  {#snippet top(t: string, back = false)}<div class="hm-top"><button onclick={() => back ? sheet = 'item' : closeSheet()}>{back ? '戻る' : '閉じる'}</button><b>{t}</b><span></span></div>{/snippet}
  {#snippet money(id: string, label: string, value: number | null, set: (v: number | null) => unknown, hint = '0')}
    <div class="hm-f"><label for={id}>{label}</label><input {id} inputmode="numeric" autocomplete="off" placeholder={hint} value={value == null ? '' : value.toLocaleString('ja-JP')} onchange={e => set(num(e.currentTarget.value))} /><span>円</span></div>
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
    <div class="hm-sw pad" role="group" aria-label="種類">{#each GROUPS as g (g.id)}<button aria-pressed={kind === g.id} onclick={() => kind = g.id}>{g.name}</button>{/each}</div>
    <div class="hm-big"><PlanIcon icon={guessIcon(quick.name).icon} bg={COLORS[guessIcon(quick.name).color]} size={76} /><strong>{quick.name || '―'}</strong><span>{quick.amount ? yen(quick.amount) : '金額'}・{quickWhen}</span></div>
    <button class="hm-go" disabled={!quickOk || busy} onclick={add}>足す</button>
  {:else if sheet === 'pot' && pot}
    {@render top(potName(potId))}
    <div class="hm-big"><strong class="v">{leftText(potId)}</strong>{#if pot.left != null}<span>残り</span>{/if}</div>
    <div class="hm-card">
      {#if potId === 'savings'}
        <div class="hm-f"><label for="hm-sa">口座</label><select id="hm-sa" value={savingsAcc?.id ?? ''} onchange={e => { const v = e.currentTarget.value; if (v) save(() => setSavingsAccount(v)) }}>{#if !savingsAcc}<option value="">選ぶ</option>{/if}{#each accounts as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
        {#if savingsAcc}{@render money('hm-sb', '残高', savingsAcc.balance ?? null, v => save(() => setAccountBalance(savingsAcc!.id, v, v == null ? null : today)))}{/if}
      {:else}
        {@const p = potId}
        {@render money('hm-pa', '入る額', pot.estimated ? null : pot.total, v => save(() => savePot(pot!.potMonth, p, v)), pot.total?.toLocaleString('ja-JP') ?? '0')}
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
        {@render money('hm-a', monthly ? `${parseKey(key).m}月度の金額` : '金額', it.amount, v => { if (v != null) setAmount(it, v) })}
        {#if !monthly}{@render money('hm-s', '取ってある額', it.saved || null, v => setSaved(it, v ?? 0))}{/if}
      </div>
      {#if monthly && rule && !rule.card_source && it.amount !== rule.amount}<button class="hm-link left" disabled={busy} onclick={() => amountForAll(it)}>この金額を先の月にも使う</button>{/if}
      <div class="hm-card gap">
        {#if monthly}
          <div class="hm-f"><label for="hm-g">種類</label><select id="hm-g" value={it.group} onchange={e => setGroup(it, e.currentTarget.value)}><option value="fixed">固定費</option><option value="variable">変動費</option></select></div>
        {:else if big}
          <div class="hm-f"><label for="hm-m">月</label><select id="hm-m" value={`${it.virtualYear ?? big.year}-${String(big.planned_month).padStart(2, '0')}`} onchange={e => setMonth(it, e.currentTarget.value)}>{#each keyRange(keyDiff(firstKey, `${big.year}-01`) < 0 ? `${big.year}-01` : firstKey, `${Math.max(big.year, parseKey(lastKey).y) + 1}-12`) as k (k)}<option value={k}>{parseKey(k).y}年{parseKey(k).m}月</option>{/each}</select></div>
          <div class="hm-f"><label for="hm-r">くりかえし</label><select id="hm-r" value={it.repeat ?? 'once'} onchange={e => setRepeat(it, e.currentTarget.value)}><option value="once">1回だけ</option><option value="yearly">毎年</option><option value="every2y">2年ごと</option></select></div>
        {/if}
        <div class="hm-f"><label for="hm-d">日</label><input id="hm-d" inputmode="numeric" autocomplete="off" placeholder="未定" value={(monthly ? rule?.due_day : big?.due_day) ?? ''} onchange={e => setDay(it, e.currentTarget.value)} /><span>日</span></div>
        <div class="hm-f"><label for="hm-ac">どこから</label><select id="hm-ac" value={it.accountId ?? ''} onchange={e => setAccount(it, e.currentTarget.value || null)}><option value="">決まっていない</option>{#each accounts as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
        <div class="hm-f"><label for="hm-p">払い方</label><select id="hm-p" value={it.payMethod} onchange={e => patchItem(it, { pay_method: e.currentTarget.value || null })}><option value="">決まっていない</option>{#each PAY as p (p)}<option>{p}</option>{/each}</select></div>
      </div>
      <div class="hm-card gap">
        {#each SOURCES as s (s.id)}
          <button class="hm-l src" aria-pressed={it.source === s.id} disabled={busy} onclick={() => setSource(it, it.source === s.id ? null : s.id)}><span>{potName(s.id)}</span><em>{pots?.[s.id].left != null ? '残り ' : ''}{leftText(s.id)}</em><i style:color={s.color}>{#if it.source === s.id}<PlanIcon icon="check" size={20} />{/if}</i></button>
        {/each}
      </div>
      <button class="hm-del" disabled={busy} onclick={() => remove(it)}>{monthly ? `${parseKey(key).m}月度から先を消す` : it.virtualYear ? 'この年から先を消す' : 'この支払いを消す'}</button>
    {/key}
  {/if}
</dialog>

<style>
  .hm {
    color-scheme: light dark;
    --h-bg: light-dark(#F2F2F7, #000); --h-card: light-dark(#fff, #1C1C1E); --h-ink: light-dark(#000, #fff); --h-sec: light-dark(#66666c, #a1a1a8);
    --h-line: light-dark(#d8d8dd, #38383A); --h-act: light-dark(#2F6B3C, #7fc48c); --h-fill: #2F6B3C; --h-seg: light-dark(#e3e3e8, #2c2c2e); --h-on: light-dark(#fff, #636366);
    color: var(--h-ink); font: 17px/1.35 -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif; font-variant-numeric: tabular-nums;
  }
  :global(.content:has(> .hm)) { background: light-dark(#F2F2F7, #000); color-scheme: light dark; }   /* 上の余白（ノッチの所）も同じ色に */
  div.hm:first-child { margin: 0 -16px; min-height: 100%; background: var(--h-bg); padding-bottom: 24px; }
  .hm :is(button, input, select) { font: inherit; color: inherit; outline: none; -webkit-tap-highlight-color: transparent; letter-spacing: inherit; }
  .hm button { appearance: none; border: 0; background: none; padding: 0; margin: 0; cursor: pointer; text-align: left; }
  .hm button:disabled { cursor: default; }
  .hm-msg { text-align: center; padding: 48px 20px 8px; margin: 0; }
  .hm-head { display: flex; align-items: center; min-height: 52px; padding: 4px 8px 0 20px; }
  .hm-title { display: flex; align-items: center; gap: 10px; min-height: 44px; margin-right: auto !important; }
  .hm-title h1 { margin: 0; font-size: 21px; font-weight: 700; letter-spacing: -.01em; line-height: 1.15; }
  .hm-cv { width: 8px; height: 8px; border: solid var(--h-act); border-width: 0 2.4px 2.4px 0; transform: rotate(45deg); margin-top: -5px; }
  .hm-ib { width: 44px; height: 44px; display: grid; place-items: center; color: var(--h-act) !important; }
  .hm-ib:disabled { opacity: .25; }
  .dim { opacity: .22; }
  .hm-base { fill: none; stroke: var(--h-seg); }
  .hm-ring path, .hm-donut path { fill: none; transition: opacity .2s; }
  .hm-ring { position: relative; width: 343px; margin: 0 auto 14px; }
  .hm-ring > svg { position: absolute; inset: 0; }
  .hm-seg { position: absolute; left: 0; width: 62px; height: 48px; display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 13px !important; font-weight: 600 !important; letter-spacing: -.03em !important; line-height: 1.35; white-space: nowrap; transition: opacity .2s; }
  .hm-seg.right { left: auto; right: 0; }
  .hm-mid { position: absolute; left: 50%; top: 152px; transform: translate(-50%, -50%); text-align: center; width: 128px; pointer-events: none; }
  .hm-mid span { display: block; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hm-mid b { font-size: 24px; letter-spacing: -.035em; white-space: nowrap; } .hm-mid b.long { font-size: 21px; }
  .hm-acc { display: grid; grid-template-columns: 189px minmax(0, 1fr); gap: 14px; align-items: center; padding: 0 0 0 16px; margin-bottom: 14px; box-sizing: border-box; }
  .hm-donut { position: relative; height: 189px; } .hm-donut .hm-mid { top: 50%; }
  .hm-leg { display: grid; gap: 5px; }
  .hm-leg button { display: grid; grid-template-columns: 14px minmax(0, 1fr); column-gap: 7px; align-items: center; min-height: 44px; transition: opacity .2s; }
  .hm-leg i { width: 14px; height: 14px; border-radius: 5px; background: var(--r); } .hm-leg span { font-size: 15px; line-height: 1.2; }
  .hm-leg b { grid-column: 2; font-size: 19px; letter-spacing: -.035em; line-height: 1.15; }
  .hm-pots { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; padding: 0 12px 14px; }
  .hm-pots button { background: var(--h-card); border-radius: 12px; padding: 9px 8px 10px; min-width: 0; }
  .hm-pots span { font-size: 13px; letter-spacing: -.05em; white-space: nowrap; display: flex; align-items: center; gap: 5px; }
  .hm-pots span::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 3px; background: var(--r); }
  .hm-pots b { display: block; font-size: clamp(13px, 3.8vw, 15px); letter-spacing: -.03em; white-space: nowrap; margin-top: 2px; }
  .hm-pots em { display: block; height: 4px; border-radius: 2px; background: var(--h-seg); margin-top: 6px; overflow: hidden; } .hm-pots em i { display: block; height: 100%; background: var(--r); }
  .hm-ctl { display: flex; gap: 10px; padding: 0 16px 12px; }
  .hm-sw { display: flex; background: var(--h-seg); border-radius: 10px; padding: 2px; }
  .hm-sw.grow { flex: 1; } .hm-sw.pad { margin: 12px 16px 0; }
  .hm-sw button { flex: 1; min-height: 40px; border-radius: 8px; text-align: center; font-size: 15px; color: var(--h-sec); display: grid; place-items: center; }
  .hm-sw.icons button { width: 44px; flex: none; }
  .hm-sw button[aria-pressed=true] { background: var(--h-on); color: var(--h-ink); font-weight: 600; }
  .hm-gh { display: flex; margin: 0; padding: 14px 20px 8px; font-size: 17px; font-weight: 600; line-height: 1.35; } .hm-gh span { flex: 1; }
  .hm-card { margin: 0 16px; background: var(--h-card); border-radius: 14px; overflow: hidden; } .hm-card.gap { margin-top: 16px; } .hm-card.end { margin-bottom: 32px; }
  .hm-card + .hm-gh { padding-top: 24px; }
  :is(.hm-row, .hm-cell) { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: pan-y; }
  .hm-row { position: relative; display: flex; align-items: center; gap: 15px; width: 100%; min-height: 58px; padding-left: 18px !important; }
  .hm-row::after { content: ''; position: absolute; left: 67px; right: 0; bottom: 0; height: 1px; background: var(--h-line); } .hm-row:last-child::after { display: none; }
  .hm-row .t { flex: 1; min-width: 0; padding: 7px 0; } .hm-row .t b { display: block; font-weight: 400; line-height: 1.3; overflow-wrap: anywhere; }
  .hm-row small { display: block; font-size: 13px; color: var(--h-sec); } .hm-row .a { white-space: nowrap; padding-right: 16px; }
  .bar { display: block; height: 4px; border-radius: 2px; background: var(--h-seg); margin-top: 5px; overflow: hidden; } .bar i { display: block; height: 100%; background: var(--c); }
  .hm-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px 4px; padding: 6px 12px 0; }
  .hm-grid + .hm-gh { padding-top: 26px; }
  .hm-cell { display: flex; flex-direction: column; align-items: center; min-width: 0; padding: 4px 0 !important; }
  .hm-cell .n { font-size: 13px; margin-top: 9px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .hm-cell b { font-size: 14px; font-weight: 600; } .hm-cell small { font-size: 13px; color: var(--h-sec); }
  .paid :global(.pi) { opacity: .38; } .paid :is(b, .a, .n) { color: var(--h-sec); } .gone { opacity: .25; }

  .hm-dock { position: fixed; inset: auto 0 0; z-index: 60; display: grid; gap: 8px; padding: 12px 12px calc(12px + env(safe-area-inset-bottom, 0px)); background: light-dark(#fbfbfdf2, #161617f2); border-top: 1px solid var(--h-line); }
  .hm-dock > div { border: 2px solid var(--r); border-radius: 14px; padding: 22px 2px; text-align: center; background: color-mix(in srgb, var(--r) 12%, transparent); min-width: 0; overflow: hidden; }
  .hm-dock small { display: block; font-size: 13px; white-space: nowrap; } .hm-dock b { display: block; font-size: clamp(13px, 3.75vw, 15px); font-weight: 600; white-space: nowrap; letter-spacing: -.02em; }
  .hm-dock .hot { background: var(--r); color: #fff; }
  .hm-fly { position: fixed; z-index: 61; pointer-events: none; display: flex; gap: 14px; align-items: center; max-width: 220px; box-sizing: border-box; background: var(--h-card); border-radius: 16px; padding: 12px 16px 12px 14px; box-shadow: 0 14px 36px #0006; font-size: 14px; } .hm-fly b { display: block; font-size: 19px; }
  .hm-toast { position: fixed; left: 50%; bottom: calc(80px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 70; background: light-dark(#1c1c1e, #e5e5ea); color: light-dark(#fff, #000); border-radius: 22px; padding: 10px 18px; font-size: 15px; white-space: nowrap; }

  .hm-dlg { border: 0; padding: 0; margin: auto auto 0; width: 100%; max-width: 560px; max-height: 92%; overflow-y: auto; overscroll-behavior: contain; border-radius: 14px 14px 0 0; background: var(--h-bg); outline: none; }
  .hm-dlg::backdrop { background: #0007; }
  .hm-top { position: sticky; top: 0; z-index: 2; background: var(--h-bg); display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 6px 16px; } .hm-top button { min-height: 44px; color: var(--h-act); } .hm-top b { font-weight: 600; }
  .hm-big { display: flex; flex-direction: column; align-items: center; padding: 10px 20px 14px; text-align: center; } .hm-big strong { font-size: 22px; margin-top: 10px; line-height: 1.3; } .hm-big strong.v { font-size: 34px; margin-top: 0; }
  .hm-link { display: block; min-height: 44px; font-size: 15px !important; color: var(--h-act) !important; margin: 0 auto !important; } .hm-link.left { margin: 0 20px !important; }
  .hm-f { display: flex; align-items: center; padding: 0 16px; min-height: 50px; } .hm-f + .hm-f, .hm-l + .hm-l { border-top: 1px solid var(--h-line) !important; }
  .hm-f label { flex: none; padding-right: 12px; } .hm-f > span { flex: none; }
  .hm-f :is(input, select) { flex: 1; width: 100%; min-width: 0; min-height: 48px; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; appearance: none; -webkit-appearance: none; text-align: right; text-align-last: right; line-height: 24px; }
  .hm-f input::placeholder { color: var(--h-sec); opacity: 1; } .hm-f option { color: #000; background: #fff; }
  .hm-l { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 50px; padding: 0 16px !important; box-sizing: border-box; } .hm-l small { display: block; font-size: 13px; color: var(--h-sec); } .hm-l > :last-child { white-space: nowrap; }
  .hm-l[aria-current=true] { color: var(--h-act); font-weight: 600; }
  .src span { flex: 1; } .src em { font-style: normal; font-size: 14px; color: var(--h-sec); } .src i { width: 20px; height: 20px; }
  .hm-pick { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; padding: 12px; } .hm-pick button { aspect-ratio: 1; border-radius: 12px; display: grid; place-items: center; } .hm-pick button[aria-pressed=true] { background: var(--k); color: #fff; }
  .hm-pick .c { padding: 7px; border-radius: 50%; } .hm-pick .c::before { content: ''; width: 100%; height: 100%; border-radius: 50%; background: var(--k); } .hm-pick .c[aria-pressed=true] { background: none; box-shadow: inset 0 0 0 3px var(--k); }
  .hm-q { display: block; box-sizing: border-box; width: calc(100% - 32px); margin: 4px 16px 0; font-size: 22px !important; border: 0; border-radius: 12px; background: var(--h-card); padding: 14px 16px; }
  .hm-go { display: block; width: calc(100% - 32px); margin: 4px 16px 32px !important; min-height: 50px; border-radius: 12px; background: var(--h-fill) !important; color: #fff !important; font-weight: 600 !important; text-align: center !important; } .hm-go:disabled { opacity: .35; }
  .hm-del { display: block; width: 100%; min-height: 50px; text-align: center !important; color: light-dark(#c4281c, #ff7a70) !important; margin: 16px 0 24px !important; }
  .hm-end { height: 32px; }
</style>
