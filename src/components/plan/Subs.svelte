<script lang="ts">
  // サブスクの一覧（カードのページから開く）。毎月のものはここで足す・直す。毎年のものは、カードで払う特別費から出す
  import { untrack } from 'svelte'
  import Del from './Del.svelte'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { resync, sync } from '../../lib/plan/live'
  import { deleteScheduledPayment, insertPlanRule, patchPlanRule } from '../../lib/db'
  import { CARD_IDS, CARDS } from '../../lib/plan/cards'
  import { keyRange, parseKey, shiftKey, type PlanRule } from '../../lib/plan/allocation'
  import { COLORS, guessIcon, subDates, subList, subsOf, type HomeInput, type SubRow } from '../../lib/plan/home'
  import { comma, num, yen } from '../../lib/plan/ui'

  let { inp, save, busy, start, onclose }: { inp: HomeInput; start?: string; save: (f: () => PromiseLike<{ error: unknown }>) => Promise<boolean>; busy: boolean; onclose: () => void } = $props()
  let at = $state<'list' | 'add' | { id: string }>(untrack(() => (start ? { id: start } : 'list')))   // start＝ホームで押したサブスク
  const rows = $derived(subList(inp)), monthly = $derived(rows.filter(r => r.monthly && !r.cycle)), cycles = $derived(rows.filter(r => r.cycle)), yearly = $derived(rows.filter(r => !r.monthly))
  const cur = $derived(typeof at === 'object' ? subsOf(inp).find(r => r.id === (at as { id: string }).id) ?? null : null)
  const now = $derived(inp.today.slice(0, 7))
  const when = (d: string) => `${d < `${+inp.today.slice(0, 4) + 1}${inp.today.slice(4)}` ? '' : +d.slice(0, 4) + '年'}${+d.slice(5, 7)}月${+d.slice(8, 10)}日`
  const ym = (k: string) => `${parseKey(k).y}年${parseKey(k).m}月`

  // 周期：''＝毎月、'2'〜'12'＝何か月ごと、'd'＝何日ごと
  const MONTHS = [2, 3, 4, 6]
  const DAY = /^\d{4}-\d{2}-\d{2}$/
  let f = $state({ name: '', amount: '', day: '', cycle: '', days: '', date: '', card: CARDS.jcb.name as string })
  const day = (v: string) => { const n = num(v); return n && n <= 31 ? n : null }
  const days = (v: string) => { const n = num(v); return n && n >= 2 && n <= 730 ? n : null }
  const ok = $derived(!!f.name.trim() && !!num(f.amount) && (f.cycle ? DAY.test(f.date) && (f.cycle !== 'd' || days(f.days) != null) : !!day(f.day)))
  async function add() {
    const row = { name: f.name.trim(), amount: num(f.amount)!, pay_method: f.card, status: 'confirmed' as const, direction: 'out' as const, item_group: 'variable' as const, start_month: f.cycle && f.date.slice(0, 7) < now ? f.date.slice(0, 7) : now,
      ...(f.cycle ? { due_date: f.date, ...(f.cycle === 'd' ? { every_days: days(f.days)! } : { every_months: Number(f.cycle) }) } : { due_day: day(f.day)! }) }
    if (await save(() => insertPlanRule(row))) { f = { ...f, name: '', amount: '', day: '', cycle: '', days: '', date: '' }; at = 'list' }
  }
  const nextOf = (r: PlanRule) => subDates(r, inp.today, `${+inp.today.slice(0, 4) + 3}-12-31`)[0] ?? inp.today
  // 周期を変える時は、次に払う日から数え直す
  function setCycle(r: PlanRule, v: string) {
    const next = nextOf(r)
    if (!v) return patch({ every_months: null, every_days: null, due_date: null, due_day: Number(next.slice(8)) })
    return patch({ due_date: next, due_day: null, every_months: v === 'd' ? null : Number(v), every_days: v === 'd' ? r.every_days ?? 30 : null })
  }
  const patch = (p: Parameters<typeof patchPlanRule>[1]) => { const id = cur!.id; return save(() => patchPlanRule(id, p)) }
</script>

{#snippet line(r: SubRow)}<PlanIcon icon={r.icon} bg={COLORS[r.color]} size={34} /><span class="t"><b>{r.name}</b><small>{when(r.next)}　{CARDS[r.card].short}{r.cycle ? `　${r.cycle}` : ''}</small></span><span class="a">{yen(r.amount)}</span>{/snippet}

<Sheet title={at === 'add' ? 'サブスクを足す' : 'サブスク'} {onclose} onback={at === 'list' ? undefined : () => at = 'list'}>
  {#if at === 'list'}
    <div class="hm-card"><div class="hm-l"><span>毎月</span><span>{yen(rows.reduce((s, r) => s + r.per, 0))}</span></div><div class="hm-l"><span>これから1年</span><span>{yen(rows.reduce((s, r) => s + r.year, 0))}</span></div></div>
    {#if monthly.length}<h2 class="hm-gh"><span>毎月</span></h2><div class="hm-card">{#each monthly as r (r.id)}<button class="hm-row" onclick={() => at = { id: r.id }}>{@render line(r)}</button>{/each}</div>{/if}
    {#if cycles.length}<h2 class="hm-gh"><span>数か月ごと</span></h2><div class="hm-card">{#each cycles as r (r.id)}<button class="hm-row" onclick={() => at = { id: r.id }}>{@render line(r)}</button>{/each}</div>{/if}
    <div class="hm-card" class:gap={monthly.length + cycles.length > 0}><button class="hm-l act" onclick={() => at = 'add'}><span>サブスクを足す</span><span></span></button></div>
    {#if yearly.length}<h2 class="hm-gh"><span>毎年（特別費から）</span></h2><div class="hm-card end">{#each yearly as r (r.id)}<div class="hm-row">{@render line(r)}</div>{/each}</div>{/if}
  {:else if at === 'add'}
    <div class="hm-card">
      <div class="hm-f"><label for="sb-n">名前</label><input id="sb-n" autocomplete="off" placeholder="iCloud+" bind:value={f.name} /></div>
      <div class="hm-f"><label for="sb-a">1回の額</label><input id="sb-a" inputmode="numeric" autocomplete="off" placeholder="0" bind:value={f.amount} onchange={() => f.amount = comma(num(f.amount))} /><span>円</span></div>
      <div class="hm-f"><label for="sb-y">周期</label><select id="sb-y" bind:value={f.cycle}><option value="">毎月</option>{#each MONTHS as m (m)}<option value={String(m)}>{m}か月ごと</option>{/each}<option value="d">日数で決める</option></select></div>
      {#if f.cycle === 'd'}<div class="hm-f"><label for="sb-w">何日ごと</label><input id="sb-w" inputmode="numeric" autocomplete="off" placeholder="84" bind:value={f.days} /><span>日</span></div>{/if}
      {#if f.cycle}<div class="hm-f"><label for="sb-t">次に払う日</label><input id="sb-t" type="date" bind:value={f.date} /></div>
      {:else}<div class="hm-f"><label for="sb-d">払う日</label><input id="sb-d" inputmode="numeric" autocomplete="off" placeholder="1〜31" bind:value={f.day} /><span>日</span></div>{/if}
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
      <div class="hm-f"><label for="sb-a">1回の額</label><input id="sb-a" inputmode="numeric" autocomplete="off" use:sync={comma(r.amount)} onchange={e => { const v = num(e.currentTarget.value); if (v) patch({ amount: v }); else resync() }} /><span>円</span></div>
      <div class="hm-f"><label for="sb-y">周期</label><select id="sb-y" use:sync={r.every_days ? 'd' : r.every_months ? String(r.every_months) : ''} onchange={e => setCycle(r, e.currentTarget.value)}><option value="">毎月</option>{#each r.every_months && !MONTHS.includes(r.every_months) ? [...MONTHS, r.every_months] : MONTHS as m (m)}<option value={String(m)}>{m}か月ごと</option>{/each}<option value="d">日数で決める</option></select></div>
      {#if r.every_days}<div class="hm-f"><label for="sb-w">何日ごと</label><input id="sb-w" inputmode="numeric" autocomplete="off" use:sync={r.every_days} onchange={e => { const v = days(e.currentTarget.value); if (v) patch({ every_days: v, due_date: nextOf(r) }); else resync() }} /><span>日</span></div>{/if}
      {#if r.every_days || r.every_months}<div class="hm-f"><label for="sb-t">次に払う日</label><input id="sb-t" type="date" use:sync={nextOf(r)} onblur={e => { const v = e.currentTarget.value; if (!DAY.test(v)) resync(); else if (v !== nextOf(r)) patch({ due_date: v }) }} /></div>
      {:else}<div class="hm-f"><label for="sb-d">払う日</label><input id="sb-d" inputmode="numeric" autocomplete="off" use:sync={r.due_day ?? ''} onchange={e => { const v = day(e.currentTarget.value); if (v) patch({ due_day: v }); else resync() }} /><span>日</span></div>{/if}
      <div class="hm-f"><label for="sb-c">カード</label><select id="sb-c" use:sync={r.pay_method ?? ''} onchange={e => patch({ pay_method: e.currentTarget.value })}>{#each CARD_IDS as c (c)}<option>{CARDS[c].name}</option>{/each}</select></div>
      <div class="hm-f"><label for="sb-e">最後の月</label><select id="sb-e" use:sync={last} onchange={e => { const v = e.currentTarget.value; patch({ end_month: v ? shiftKey(v, 1) : null }) }}><option value="">決まっていない</option>{#each last && !months.includes(last) ? [last, ...months] : months as k (k)}<option value={k}>{ym(k)}</option>{/each}</select></div>
    </div>
    <Del disabled={busy} onclick={async () => { const id = r.id; if (await save(() => deleteScheduledPayment(id))) at = 'list' }} />
  {/if}
</Sheet>
