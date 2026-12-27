<script lang="ts">
  // サブスクの一覧（カードのページから開く）。毎月のものはここで足す・直す。毎年のものは、カードで払う特別費から出す
  import { untrack } from 'svelte'
  import Del from './Del.svelte'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { resync, sync } from '../../lib/plan/live'
  import { deleteScheduledPayment, insertPlanRule, patchPlanRule } from '../../lib/db'
  import { CARD_IDS, CARDS } from '../../lib/plan/cards'
  import { keyRange, parseKey, shiftKey } from '../../lib/plan/allocation'
  import { COLORS, guessIcon, subList, subsOf, sumOf, type HomeInput, type SubRow } from '../../lib/plan/home'
  import { comma, num, yen } from '../../lib/plan/ui'

  let { inp, save, busy, start, onclose }: { inp: HomeInput; start?: string; save: (f: () => PromiseLike<{ error: unknown }>) => Promise<boolean>; busy: boolean; onclose: () => void } = $props()
  let at = $state<'list' | 'add' | { id: string }>(untrack(() => (start ? { id: start } : 'list')))   // start＝ホームで押したサブスク
  const rows = $derived(subList(inp)), monthly = $derived(rows.filter(r => r.monthly)), yearly = $derived(rows.filter(r => !r.monthly))
  const cur = $derived(typeof at === 'object' ? subsOf(inp).find(r => r.id === (at as { id: string }).id) ?? null : null)
  const now = $derived(inp.today.slice(0, 7))
  const when = (d: string) => `${d.slice(0, 4) === inp.today.slice(0, 4) ? '' : +d.slice(0, 4) + '年'}${+d.slice(5, 7)}月${+d.slice(8, 10)}日`
  const ym = (k: string) => `${parseKey(k).y}年${parseKey(k).m}月`

  let f = $state({ name: '', amount: '', day: '', card: CARDS.jcb.name as string })
  const day = (v: string) => { const n = num(v); return n && n <= 31 ? n : null }
  const ok = $derived(!!f.name.trim() && !!num(f.amount) && !!day(f.day))
  async function add() {
    const row = { name: f.name.trim(), amount: num(f.amount)!, due_day: day(f.day)!, pay_method: f.card, status: 'confirmed' as const, direction: 'out' as const, item_group: 'variable' as const, start_month: now }
    if (await save(() => insertPlanRule(row))) { f = { ...f, name: '', amount: '', day: '' }; at = 'list' }
  }
  const patch = (p: Parameters<typeof patchPlanRule>[1]) => { const id = cur!.id; return save(() => patchPlanRule(id, p)) }
</script>

{#snippet line(r: SubRow)}<PlanIcon icon={r.icon} bg={COLORS[r.color]} size={34} /><span class="t"><b>{r.name}</b><small>{when(r.next)}　{CARDS[r.card].short}</small></span><span class="a">{yen(r.amount)}</span>{/snippet}

<Sheet title={at === 'add' ? 'サブスクを足す' : 'サブスク'} {onclose} onback={at === 'list' ? undefined : () => at = 'list'}>
  {#if at === 'list'}
    <div class="hm-card"><div class="hm-l"><span>毎月</span><span>{yen(sumOf(monthly))}</span></div><div class="hm-l"><span>これから1年</span><span>{yen(rows.reduce((s, r) => s + r.year, 0))}</span></div></div>
    {#if monthly.length}<h2 class="hm-gh"><span>毎月</span></h2><div class="hm-card">{#each monthly as r (r.id)}<button class="hm-row" onclick={() => at = { id: r.id }}>{@render line(r)}</button>{/each}</div>{/if}
    <div class="hm-card" class:gap={monthly.length > 0}><button class="hm-l act" onclick={() => at = 'add'}><span>サブスクを足す</span><span></span></button></div>
    {#if yearly.length}<h2 class="hm-gh"><span>毎年（特別費から）</span></h2><div class="hm-card end">{#each yearly as r (r.id)}<div class="hm-row">{@render line(r)}</div>{/each}</div>{/if}
  {:else if at === 'add'}
    <div class="hm-card">
      <div class="hm-f"><label for="sb-n">名前</label><input id="sb-n" autocomplete="off" placeholder="iCloud+" bind:value={f.name} /></div>
      <div class="hm-f"><label for="sb-a">毎月の額</label><input id="sb-a" inputmode="numeric" autocomplete="off" placeholder="0" bind:value={f.amount} onchange={() => f.amount = comma(num(f.amount))} /><span>円</span></div>
      <div class="hm-f"><label for="sb-d">払う日</label><input id="sb-d" inputmode="numeric" autocomplete="off" placeholder="1〜31" bind:value={f.day} /><span>日</span></div>
      <div class="hm-f"><label for="sb-c">カード</label><select id="sb-c" bind:value={f.card}>{#each CARD_IDS as c (c)}<option>{CARDS[c].name}</option>{/each}</select></div>
    </div>
    <button class="hm-go" disabled={!ok || busy} onclick={add}>足す</button>
  {:else if cur}
    {@const r = cur}
    {@const g = guessIcon(r.name)}
    {@const last = r.end_month ? shiftKey(r.end_month, -1) : ''}
    {@const months = keyRange(now, shiftKey(now, 24))}
    <div class="hm-big"><PlanIcon icon={r.icon ?? g.icon} bg={COLORS[r.icon_color ?? g.color]} size={76} /><strong>{r.name}</strong></div>
    <div class="hm-card">
      <div class="hm-f"><label for="sb-n">名前</label><input id="sb-n" autocomplete="off" use:sync={r.name} onchange={e => { const v = e.currentTarget.value.trim(); if (v) patch({ name: v }); else resync() }} /></div>
      <div class="hm-f"><label for="sb-a">毎月の額</label><input id="sb-a" inputmode="numeric" autocomplete="off" use:sync={comma(r.amount)} onchange={e => { const v = num(e.currentTarget.value); if (v) patch({ amount: v }); else resync() }} /><span>円</span></div>
      <div class="hm-f"><label for="sb-d">払う日</label><input id="sb-d" inputmode="numeric" autocomplete="off" use:sync={r.due_day ?? ''} onchange={e => { const v = day(e.currentTarget.value); if (v) patch({ due_day: v }); else resync() }} /><span>日</span></div>
      <div class="hm-f"><label for="sb-c">カード</label><select id="sb-c" use:sync={r.pay_method ?? ''} onchange={e => patch({ pay_method: e.currentTarget.value })}>{#each CARD_IDS as c (c)}<option>{CARDS[c].name}</option>{/each}</select></div>
      <div class="hm-f"><label for="sb-e">最後の月</label><select id="sb-e" use:sync={last} onchange={e => { const v = e.currentTarget.value; patch({ end_month: v ? shiftKey(v, 1) : null }) }}><option value="">決まっていない</option>{#each last && !months.includes(last) ? [last, ...months] : months as k (k)}<option value={k}>{ym(k)}</option>{/each}</select></div>
    </div>
    <Del disabled={busy} onclick={async () => { const id = r.id; if (await save(() => deleteScheduledPayment(id))) at = 'list' }} />
  {/if}
</Sheet>
