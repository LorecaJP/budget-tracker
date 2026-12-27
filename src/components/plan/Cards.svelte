<script lang="ts">
  // カード（すべて／楽天／JCB）。請求の計算は src/lib/plan/cards.ts と home.ts の cardView。使いみちは読み込んだ明細から
  import { onMount } from 'svelte'
  import './hm.css'
  import Del from './Del.svelte'
  import Toast from './Toast.svelte'
  import { live, place, queue, resync, sync } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import PlanIcon from './PlanIcon.svelte'
  import Ring from './Ring.svelte'
  import Sheet from './Sheet.svelte'
  import Subs from './Subs.svelte'
  import Watch from './Watch.svelte'
  import { lastWatchMonth, readWatch, watchMonths, type Watch as Shop } from '../../lib/plan/watch'
  import { getMonthStartDay } from '../../lib/month'
  import { deleteInstallment, insertInstallment, insertPlanRule, saveCardMonth, updateRakutenCategoryByMerchant } from '../../lib/db'
  import type { RakutenTx } from '../../lib/types'
  import { billed, billMonth, cardOf, CARD_IDS, CARDS, extraIn, lastMonth, nextBillMonth, restOf, timesOf, usageRange, type CardId, type Installment } from '../../lib/plan/cards'
  import { cardView, chargesOn, COLORS, ringParts, salaryAccount, subList, type HomeInput, type Part } from '../../lib/plan/home'
  import { keyDiff, keyRange, parseKey, periodOfDate, shiftKey } from '../../lib/plan/allocation'
  import { amtText, comma, num, todayIso, yen } from '../../lib/plan/ui'

  // 使いみち（場所は固定）。名前は rakuten/parse.ts の RAKUTEN_CATEGORIES と同じ
  const USES = ([['食・カフェ', 'food', 1], ['娯楽・サブスク', 'tv', 7], ['レジャー・旅行', 'plane', 5], ['交通', 'train', 4], ['買い物', 'bag', 8], ['通信・公共', 'wifi', 6], ['健康・会費', 'heart', 3], ['チャージ・電子マネー', 'wallet', 9], ['その他', 'star', 10], ['分割・リボ', 'cal2', 11]] as const).map(([name, icon, color]) => ({ name, icon, color }))
  const useOf = (c: string) => USES.findIndex(u => u.name === c || (u.icon === 'wallet' && /チャージ/.test(c)))

  const startDay = getMonthStartDay(), today = todayIso(), currentKey = periodOfDate(today, startDay), lastKey = shiftKey(currentKey, 1)
  let inp = $state.raw<HomeInput | null>(seen.rakuten() ? seen.home()?.inp ?? null : null)
  let txs = $state.raw<RakutenTx[]>(seen.rakuten() ?? [])
  let failed = $state(false), busy = $state(false), toast = $state('')
  let key = $state(place.card ?? currentKey)
  let pick = $state<'all' | CardId>('all')
  let view = $state((() => { try { return localStorage.getItem('yutori_home_view') === 'grid' ? 'grid' : 'list' } catch { return 'list' } })())
  let hi = $state<string | null>(null)
  type S = { t: 'months' } | { t: 'card'; card: CardId } | { t: 'use'; n: number } | { t: 'store'; n: number; store: string } | { t: 'inst'; id: string } | { t: 'add' }
  let sheet = $state<S | null>(null)
  let subs = $state(false), watching = $state(false)
  let shops = $state.raw<Shop[]>((() => { try { return readWatch(localStorage.getItem('yutori_watch')) } catch { return readWatch(null) } })())
  function saveShops(l: Shop[]) { shops = l; try { localStorage.setItem('yutori_watch', JSON.stringify(l)) } catch { /* 保存できなくても動く */ } }
  const watchLast = $derived(lastWatchMonth(txs))
  const perMonth = $derived(inp ? subList(inp).reduce((s, r) => s + r.per, 0) : 0)

  async function reload() {
    try { const [r, t] = await Promise.all([read.home(), read.rakuten()]); inp = r.inp; txs = t; failed = false }
    catch (e) { console.error(e); failed = !inp; if (inp) flash('読み込めませんでした') }
  }
  onMount(() => live(reload))
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  const turn = queue()
  const save = (f: () => PromiseLike<{ error: unknown }>) => turn(async () => {
    busy = true
    let ok = true
    try { const { error } = await f(); if (error) throw error } catch (e) { console.error(e); ok = false; flash('保存できませんでした'); resync() }
    await reload(); busy = false; resync()
    return ok
  })

  const title = (k: string) => `${parseKey(k).y}年${parseKey(k).m}月度`
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  const data = $derived(inp?.cards ?? { totals: [], months: [], installments: [] })
  const cards = $derived(pick === 'all' ? CARD_IDS : [pick])
  const firstKey = $derived([...data.totals.map(t => billMonth(t.card, t.month, startDay) === t.month ? t.month : shiftKey(t.month, -1)), currentKey].reduce((a, b) => (a < b ? a : b)))
  const views = $derived(inp ? cards.map(c => cardView(inp!, c, key)) : [])
  const total = $derived(views.reduce((s, v) => s + (v.amount ?? 0), 0))
  const approx = $derived(views.some(v => v.approx && v.amount != null))
  const amt = amtText
  const txIn = (k: string) => txs.filter(t => { const c = t.card ?? 'rakuten'; return cards.includes(c) && t.statement_month === billMonth(c, k, startDay) })
  const used = (l: RakutenTx[]) => USES.map((u, n) => ({ ...u, n, amount: l.filter(t => (useOf(t.category) < 0 ? 8 : useOf(t.category)) === n).reduce((s, t) => s + t.amount, 0) }))
  const uses = $derived(used(txIn(key)).filter(u => u.amount > 0))
  // 選んでいるカード全部の明細がある時だけ、使いみちの円。無ければカードごとの円
  const byUse = $derived(uses.length > 0 && views.every(v => !v.amount || data.totals.some(t => t.card === v.card && t.month === v.month)))
  // 片方のカードしか明細が無い時は、見出しにカードの名前を付ける
  const useCards = $derived([...new Set(txIn(key).map(t => t.card ?? 'rakuten'))])
  const least = $derived(views.every(v => !v.approx || !v.amount || v.least))
  const ring = $derived.by(() => {
    if (byUse) {
      const P = uses.map((u): Part & { n: number } => ({ id: `u${u.n}`, name: u.name, amount: u.amount, icon: u.icon, bg: COLORS[u.color], row: u.n >> 1, n: u.n }))
      return ringParts(P.filter(p => p.n % 2 === 0), P.filter(p => p.n % 2), 5)
    }
    const P = views.filter(v => v.amount).map((v): Part => ({ id: v.card, name: CARDS[v.card].name, amount: v.amount!, icon: 'card', bg: COLORS[CARDS[v.card].color] }))
    return ringParts(P.filter(p => p.id === 'rakuten'), P.filter(p => p.id !== 'rakuten'))
  })
  const center = $derived.by(() => { const s = ring.find(x => x.id === hi); return s ? { name: s.name, amount: s.amount, approx: !byUse && !!views.find(v => v.card === s.id)?.approx } : { name: '', amount: total, approx } })
  const insts = $derived(data.installments.filter(x => cards.includes(x.card)).map(x => { const month = billMonth(x.card, key, startDay); return { x, rest: restOf(x, month), left: Math.max(0, timesOf(x) - Math.max(0, keyDiff(x.first_month, month))) } }).filter(i => i.rest > 0))
  const prev3 = $derived([0, -1, -2].map(n => shiftKey(key, n)))
  function go(k: string) { key = place.card = k; hi = null }
  function setView(v: 'list' | 'grid') { view = v; try { localStorage.setItem('yutori_home_view', v) } catch { /* 保存できなくても動く */ } }

  const stores = (n: number) => {
    const m = new Map<string, number>()
    for (const t of txIn(key)) if ((useOf(t.category) < 0 ? 8 : useOf(t.category)) === n) m.set(t.merchant, (m.get(t.merchant) ?? 0) + t.amount)
    return [...m].sort((a, b) => b[1] - a[1])
  }

  // 分割・リボを足す
  let f = $state({ name: '', total: '', monthly: '', fee: '', card: 'jcb' as CardId, first: nextBillMonth('jcb', today) })
  const draft = $derived.by((): Omit<Installment, 'id'> | null => {
    const total = num(f.total), monthly = num(f.monthly)
    if (!f.name.trim() || !total || !monthly) return null
    const x = { name: f.name.trim(), total, monthly, fee: num(f.fee) ?? 0, card: f.card, first_month: f.first }
    return timesOf(x) <= 600 ? x : null
  })
  const ym = (k: string) => `${parseKey(k).y}年${parseKey(k).m}月`
  // ホームの毎月の支払いに、このカードの行が無いときに足す。額は0（明細・分割・使った額から出す。予想は入れない）
  const toHome = (c: CardId) => save(() => insertPlanRule({ name: CARDS[c].name, amount: 0, due_day: CARDS[c].payDay, status: 'confirmed', direction: 'out', item_group: 'variable', start_month: currentKey, card_source: c, account_id: salaryAccount(inp!.accounts)?.id ?? null }))
  async function addInst() { if (draft && await save(() => insertInstallment(draft!))) { f = { ...f, name: '', total: '', monthly: '', fee: '' }; sheet = null } }
</script>

{#snippet svg(d: string)}<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}
{#snippet row(icon: string, color: number, name: string, sub: string, value: string, onclick: () => void)}
  {#if view === 'grid'}
    <button class="hm-cell" {onclick}><PlanIcon {icon} bg={COLORS[color]} size={62} /><span class="n">{name}</span><b>{value}</b>{#if sub}<small>{sub}</small>{/if}</button>
  {:else}
    <button class="hm-row" {onclick}><PlanIcon {icon} bg={COLORS[color]} size={34} /><span class="t"><b>{name}</b>{#if sub}<small>{sub}</small>{/if}</span><span class="a">{value}</span></button>
  {/if}
{/snippet}
{#snippet line(k: string, v: string)}<div class="hm-l"><span>{k}</span><span>{v}</span></div>{/snippet}

<div class="hm hm-page">
  <header class="hm-head">
    <button class="hm-title" onclick={() => sheet = { t: 'months' }} aria-label="{title(key)} 月を選ぶ"><h1>{title(key)}</h1><i class="hm-cv"></i></button>
    <button class="hm-ib" aria-label="前の月" disabled={keyDiff(firstKey, key) <= 0} onclick={() => go(shiftKey(key, -1))}>{@render svg('M15 4l-8 8 8 8')}</button>
    <button class="hm-ib" aria-label="次の月" disabled={keyDiff(key, lastKey) <= 0} onclick={() => go(shiftKey(key, 1))}>{@render svg('M9 4l8 8-8 8')}</button>
  </header>
  {#if failed}
    <p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !inp}
    <p class="hm-msg">読み込み中…</p>
  {:else}
    <Ring segs={ring} bind:hi name={center.name} amount={center.amount} approx={center.approx} {least} />
    <div class="hm-ctl">
      <div class="hm-sw grow" role="group" aria-label="カード">
        <button aria-pressed={pick === 'all'} onclick={() => { pick = 'all'; hi = null }}>すべて</button>{#each CARD_IDS as c (c)}<button aria-pressed={pick === c} onclick={() => { pick = c; hi = null }}>{CARDS[c].short}</button>{/each}
      </div>
      <div class="hm-sw icons" role="group" aria-label="見せ方">
        <button aria-label="一覧" aria-pressed={view === 'list'} onclick={() => setView('list')}><PlanIcon icon="list" size={22} /></button><button aria-label="アイコン" aria-pressed={view === 'grid'} onclick={() => setView('grid')}><PlanIcon icon="grid" size={22} /></button>
      </div>
    </div>
    {@const box = view === 'grid' ? 'hm-grid' : 'hm-card'}
    <div class={box}>{#each views as v (v.card)}{@render row('card', CARDS[v.card].color, CARDS[v.card].name, md(v.date), amt(v), () => sheet = { t: 'card', card: v.card })}{/each}</div>
    <div class="hm-card gap"><button class="hm-l" onclick={() => subs = true}><span>サブスク</span><span>毎月 {yen(perMonth)}</span></button><button class="hm-l" onclick={() => watching = true}><span>減らしたい店</span><span>{watchLast ? `${+watchLast.slice(5)}月 ${yen(shops.reduce((s, w) => s + (watchMonths(w, txs, 1)[0]?.amount ?? 0), 0))}` : ''}</span></button></div>
    {#if uses.length}
      <h2 class="hm-gh"><span>使いみち{pick === 'all' && useCards.length === 1 ? `（${CARDS[useCards[0]].short}）` : ''}</span>{yen(uses.reduce((s, u) => s + u.amount, 0))}</h2>
      <div class={box}>{#each [...uses].sort((a, b) => b.amount - a.amount) as u (u.n)}{@render row(u.icon, u.color, u.name, '', yen(u.amount), () => sheet = { t: 'use', n: u.n })}{/each}</div>
    {/if}
    <h2 class="hm-gh"><span>分割・リボ</span>{yen(insts.reduce((s, i) => s + i.rest, 0))}</h2>
    {#if insts.length}<div class={box}>{#each insts as i (i.x.id)}{@render row('cal2', CARDS[i.x.card].color, i.x.name, `あと${i.left}回`, yen(i.rest), () => sheet = { t: 'inst', id: i.x.id })}{/each}</div>{/if}
    <div class="hm-card" class:gap={insts.length > 0}><button class="hm-l act" onclick={() => sheet = { t: 'add' }}><span>分割・リボを足す</span><span></span></button></div>
  {/if}
</div>
<Toast text={toast} />
{#if watching}<Watch list={shops} {txs} onsave={saveShops} onclose={() => watching = false} />{/if}
{#if subs && inp}<Subs {inp} {save} {busy} onclose={() => subs = false} />{/if}

{#if sheet && inp}
  {@const s = sheet}
  <Sheet title={s.t === 'months' ? '月を選ぶ' : s.t === 'add' ? '分割・リボを足す' : s.t === 'inst' ? '分割・リボ' : s.t === 'card' ? md(cardView(inp, s.card, key).date) : `${parseKey(key).m}月度`} onclose={() => sheet = null} onback={s.t === 'store' ? () => sheet = { t: 'use', n: s.n } : undefined}>
    {#if s.t === 'months'}
      <div class="hm-card end">{#each keyRange(firstKey, lastKey) as k (k)}<button class="hm-l" aria-current={k === key} onclick={() => { go(k); sheet = null }}><span>{title(k)}</span><span>{yen(cards.reduce((t, c) => t + (cardView(inp!, c, k).amount ?? 0), 0))}</span></button>{/each}</div>
    {:else if s.t === 'card'}
      {@const v = cardView(inp, s.card, key)}
      {@const row = data.months.find(m => m.card === s.card && m.month === v.month)}
      {@const r = usageRange(s.card, v.month)}
      {@const fromPdf = data.totals.some(t => t.card === s.card && t.month === v.month)}
      <div class="hm-big"><PlanIcon icon="card" bg={COLORS[CARDS[s.card].color]} size={76} /><strong>{CARDS[s.card].name}</strong><strong class="v">{amt(v)}</strong></div>
      {#if !fromPdf}
        <div class="hm-card">
          {#if today >= r.start && v.approx}<div class="hm-f"><label for="cd-u">今日までに使った額</label><input id="cd-u" inputmode="numeric" autocomplete="off" placeholder="0" use:sync={comma(row?.used)} onchange={e => { const n = num(e.currentTarget.value), c = s.card, m = v.month; save(() => saveCardMonth(c, m, { used: n, used_date: n == null ? null : today })) }} /><span>円</span></div>{/if}
          <div class="hm-f"><label for="cd-b">決まった請求額</label><input id="cd-b" inputmode="numeric" autocomplete="off" placeholder="まだ" use:sync={comma(row?.billed)} onchange={e => { const n = num(e.currentTarget.value), c = s.card, m = v.month; save(() => saveCardMonth(c, m, { billed: n })) }} /><span>円</span></div>
        </div>
      {/if}
      {#if !inp.rules.some(x => cardOf(x) === s.card)}<div class="hm-card" class:gap={!fromPdf}><button class="hm-l act" disabled={busy} onclick={() => toHome(s.card)}><span>ホームの毎月の支払いに足す</span><span></span></button></div>{/if}
      <div class="hm-card end gap">{#each prev3 as k (k)}{@const p = cardView(inp, s.card, k)}{@render line(title(k), amt(p))}{/each}</div>
      {#if extraIn(data, s.card, v.month) && billed(data, s.card, v.month) == null}<div class="hm-card end">{@render line('うち分割・リボ', yen(extraIn(data, s.card, v.month)))}</div>{/if}
      {#if v.approx}{@const on = chargesOn(inp, s.card, v.month)}{#if on.length}<h2 class="hm-gh"><span>うち決まっている支払い</span>{yen(on.reduce((t, b) => t + b.amount, 0))}</h2><div class="hm-card end">{#each on as b (b.name + b.date)}{@render line(`${b.name}（${md(b.date)}）`, yen(b.amount))}{/each}</div>{/if}{/if}
    {:else if s.t === 'use'}
      {@const u = USES[s.n]}
      <div class="hm-big"><PlanIcon icon={u.icon} bg={COLORS[u.color]} size={76} /><strong>{u.name}</strong><strong class="v">{yen(uses.find(x => x.n === s.n)?.amount ?? 0)}</strong></div>
      <div class="hm-card">{#each stores(s.n) as [name, a] (name)}<button class="hm-l" onclick={() => sheet = { t: 'store', n: s.n, store: name }}><span>{name}</span><span>{yen(a)}</span></button>{/each}</div>
      <div class="hm-card gap end">{#each prev3 as k (k)}{@render line(title(k), txIn(k).length ? yen(used(txIn(k))[s.n].amount) : '―')}{/each}</div>
    {:else if s.t === 'store'}
      <div class="hm-big"><strong>{s.store}</strong></div>
      <div class="hm-card end">{#each USES.slice(0, 9) as u, n (u.name)}<button class="hm-l src" aria-pressed={s.n === n} disabled={busy} onclick={async () => { if (await save(() => updateRakutenCategoryByMerchant(s.store, u.icon === 'wallet' ? 'チャージ・電子マネー' : u.name))) sheet = { t: 'store', n, store: s.store } }}><PlanIcon icon={u.icon} bg={COLORS[u.color]} size={30} /><span>{u.name}</span><i>{#if s.n === n}<PlanIcon icon="check" size={20} />{/if}</i></button>{/each}</div>
    {:else if s.t === 'inst'}
      {@const i = insts.find(i => i.x.id === s.id)}
      {#if i}
        <div class="hm-big"><PlanIcon icon="cal2" bg={COLORS[CARDS[i.x.card].color]} size={76} /><strong>{i.x.name}</strong></div>
        <div class="hm-card">{@render line('カード', CARDS[i.x.card].name)}{@render line('残り', yen(i.rest))}{@render line('毎月', yen(i.x.monthly))}{@render line('手数料（毎月）', yen(i.x.fee))}{@render line('終わり', ym(lastMonth(i.x)))}{@render line('これから払う合計', yen(i.rest + i.x.fee * i.left))}</div>
        <Del disabled={busy} onclick={async () => { const id = s.id; if (await save(() => deleteInstallment(id))) sheet = null }} />
      {/if}
    {:else}
      <div class="hm-card">
        <div class="hm-f"><label for="in-n">何の分</label><input id="in-n" autocomplete="off" placeholder="冷蔵庫" bind:value={f.name} /></div>
        {#each [['total', '残りの額'], ['monthly', '毎月の額'], ['fee', '手数料（毎月）']] as const as [k, l] (k)}<div class="hm-f"><label for="in-{k}">{l}</label><input id="in-{k}" inputmode="numeric" autocomplete="off" placeholder="0" bind:value={f[k]} onchange={() => f[k] = comma(num(f[k]))} /><span>円</span></div>{/each}
        <div class="hm-f"><label for="in-c">カード</label><select id="in-c" bind:value={f.card} onchange={() => f.first = nextBillMonth(f.card, today)}>{#each CARD_IDS as c (c)}<option value={c}>{CARDS[c].name}</option>{/each}</select></div>
        <div class="hm-f"><label for="in-f">次の支払い</label><select id="in-f" bind:value={f.first}>{#each keyRange(today.slice(0, 7), shiftKey(today.slice(0, 7), 6)) as k (k)}<option value={k}>{ym(k)}</option>{/each}</select></div>
      </div>
      <p class="hm-msg" style="padding:14px 20px;min-height:24px">{draft ? `あと${timesOf(draft)}回、${ym(lastMonth({ ...draft, id: '' }))}まで` : ''}</p>
      <button class="hm-go" disabled={!draft || busy} onclick={addInst}>足す</button>
    {/if}
  </Sheet>
{/if}
