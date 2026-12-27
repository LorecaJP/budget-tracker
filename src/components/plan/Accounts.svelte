<script lang="ts">
  // 口座：残高（手で入れる）と、給料から移す額（給料が入る口座のほかに、その月の給料で払うものの合計）
  import { onMount } from 'svelte'
  import './hm.css'
  import Toast from './Toast.svelte'
  import { live, queue, resync, sync } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { getMonthStartDay } from '../../lib/month'
  import { setAccountBalance, setAccountRole, setSavingsAccount, upsertAccount } from '../../lib/db'
  import { homeItems, needOf, salaryAccount, sumOf, type HomeInput } from '../../lib/plan/home'
  import { parseKey, periodOfDate } from '../../lib/plan/allocation'
  import type { Account, AccountRole } from '../../lib/types'
  import { amtText, comma, num, todayIso, yen } from '../../lib/plan/ui'

  let { onback }: { onback: () => void } = $props()
  const startDay = getMonthStartDay(), today = todayIso(), key = periodOfDate(today, startDay)
  let inp = $state.raw<HomeInput | null>(seen.home()?.inp ?? null)
  let accounts = $state.raw<Account[]>(seen.home()?.accounts ?? [])
  let failed = $state(false), busy = $state(false), toast = $state('')
  let cur = $state<string | null>(null)
  async function reload() {
    try { const r = await read.home(); inp = r.inp; accounts = r.accounts; failed = false } catch (e) { console.error(e); failed = !inp; if (inp) flash('読み込めませんでした') }
  }
  onMount(() => live(reload))
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  const turn = queue()
  const save = (f: () => PromiseLike<{ error: unknown }>) => turn(async () => {
    busy = true
    try { const { error } = await f(); if (error) throw error } catch (e) { console.error(e); flash('保存できませんでした'); resync() }
    await reload(); busy = false; resync()
  })
  const items = $derived(inp ? homeItems(inp, key) : [])
  const salary = $derived(salaryAccount(accounts))
  const roleOf = (a: Account): AccountRole => (a.id === salary?.id ? 'salary' : a.role === 'savings' || a.role === 'keep' ? a.role : 'normal')
  const ROLE: Record<AccountRole, string> = { salary: '給料が入る', savings: '取り置き', normal: '支払い', keep: '貯金（使わない）' }
  // 本来の貯金は、支払いに使う口座と分けて下に出す
  const pays = $derived(accounts.filter(a => roleOf(a) !== 'keep')), keeps = $derived(accounts.filter(a => roleOf(a) === 'keep'))
  let adding = $state(false), name = $state(''), role = $state<'keep' | 'normal'>('keep')
  const add = () => save(async () => {
    const r = await upsertAccount({ name: name.trim(), type: 'bank', role, sort_order: Math.max(0, ...accounts.map(a => a.sort_order)) + 1 })
    if (!r.error) { adding = false; name = '' }
    return r
  })
  const moveTo = (id: string) => items.filter(i => i.accountId === id && i.source === 'salary').reduce((s, i) => s + needOf(i), 0)
  const moves = $derived(accounts.filter(a => a.id !== salary?.id).map(a => ({ a, v: moveTo(a.id) })).filter(m => m.v > 0))
  const title = `${parseKey(key).y}年${parseKey(key).m}月度`
  const setRole = (a: Account, r: AccountRole) => save(async () => {
    if (r === 'savings') return setSavingsAccount(a.id)
    if (r === 'salary') for (const o of accounts) if (o.id !== a.id && o.role === 'salary') { const e = await setAccountRole(o.id, 'normal'); if (e.error) return e }
    return setAccountRole(a.id, r)
  })
</script>

{#snippet row(a: Account)}<button class="hm-row" onclick={() => cur = a.id}><PlanIcon icon="doc" bg={a.color || '#5F6670'} size={34} /><span class="t"><b>{a.name}</b><small>{ROLE[roleOf(a)]}</small></span><span class="a">{a.balance == null ? '―' : yen(a.balance)}</span></button>{/snippet}

<div class="hm hm-page">
  <button class="hm-back" onclick={onback}><i></i>その他</button>
  <header class="hm-head"><h1 class="hm-t1">口座</h1></header>
  {#if failed}<p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !inp}<p class="hm-msg">読み込み中…</p>
  {:else}
    <div class="hm-card">{#each pays as a (a.id)}{@render row(a)}{/each}</div>
    {#if keeps.length}
      <h2 class="hm-gh"><span>貯金（使わない）</span>{yen(keeps.reduce((s, a) => s + (a.balance ?? 0), 0))}</h2>
      <div class="hm-card">{#each keeps as a (a.id)}{@render row(a)}{/each}</div>
    {/if}
    <div class="hm-card gap"><button class="hm-l act" onclick={() => adding = true}><span>口座を足す</span><span></span></button></div>
    {#if moves.length}
      <h2 class="hm-gh"><span>給料から移す額（{parseKey(key).m}月度）</span>{yen(moves.reduce((s, m) => s + m.v, 0))}</h2>
      <div class="hm-card">{#each moves as m (m.a.id)}<div class="hm-l"><span>{m.a.name}</span><span>{yen(m.v)}</span></div>{/each}</div>
    {/if}
  {/if}
</div>
<Toast text={toast} />

{#if adding}
  <Sheet title="口座を足す" onclose={() => adding = false}>
    <div class="hm-card">
      <div class="hm-f"><label for="ac-nn">名前</label><input id="ac-nn" autocomplete="off" placeholder="銀行の名前" bind:value={name} /></div>
      <div class="hm-f"><label for="ac-nr">使い方</label><select id="ac-nr" bind:value={role}><option value="keep">{ROLE.keep}</option><option value="normal">{ROLE.normal}</option></select></div>
    </div>
    <button class="hm-go" style="margin-top:20px !important" disabled={!name.trim() || busy} onclick={add}>足す</button>
    <div class="hm-end"></div>
  </Sheet>
{/if}

{#if cur}
  {@const a = accounts.find(a => a.id === cur)!}
  {@const l = items.filter(i => i.accountId === a.id)}
  <Sheet title={a.name} onclose={() => cur = null}>
    <div class="hm-card">
      <div class="hm-f"><label for="ac-b">残高</label><input id="ac-b" inputmode="numeric" autocomplete="off" placeholder="0" use:sync={comma(a.balance)} onchange={e => { const v = num(e.currentTarget.value), id = a.id; save(() => setAccountBalance(id, v, v == null ? null : today)) }} /><span>円</span></div>
      <div class="hm-f"><label for="ac-r">使い方</label><select id="ac-r" use:sync={roleOf(a)} onchange={e => setRole(a, e.currentTarget.value as AccountRole)}>{#each Object.entries(ROLE) as [k, n] (k)}<option value={k}>{n}</option>{/each}</select></div>
      <div class="hm-f"><label for="ac-n">名前</label><input id="ac-n" autocomplete="off" use:sync={a.name} onchange={e => { const v = e.currentTarget.value.trim(); const id = a.id; if (v) save(() => upsertAccount({ id, name: v })); else resync() }} /></div>
    </div>
    {#if l.length}
      <h2 class="hm-gh"><span>{title}</span>{yen(sumOf(l))}</h2>
      <div class="hm-card">{#each l as i (i.id)}<div class="hm-l"><span>{i.name}<small>{i.dateLabel}</small></span><span>{amtText(i)}</span></div>{/each}</div>
    {/if}
    <div class="hm-end"></div>
  </Sheet>
{/if}
