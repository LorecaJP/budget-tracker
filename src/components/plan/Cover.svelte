<script lang="ts">
  // 手元のお金と支払い：全部のお金から、これからの大きな支払いを引いて、いくらあまるか。計算は src/lib/plan/cover.ts
  import './hm.css'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { setAccountBalance } from '../../lib/db'
  import { keyRange, parseKey, periodOfDate, shiftKey } from '../../lib/plan/allocation'
  import { coverOf, moveGuess, rowId, totalsOf } from '../../lib/plan/cover'
  import { coverPref } from '../../lib/plan/coverpref.svelte'
  import { sumOf, type HomeInput, type HomeItem } from '../../lib/plan/home'
  import { sync } from '../../lib/plan/live'
  import { amtText, comma, num, yen } from '../../lib/plan/ui'
  import type { Account } from '../../lib/types'

  let { inp, accounts, save, onclose }: { inp: HomeInput; accounts: Account[]; save: (...f: (() => PromiseLike<{ error: unknown }>)[]) => Promise<boolean>; onclose: () => void } = $props()
  const cur = $derived(periodOfDate(inp.today, inp.startDay))
  const until = $derived(coverPref.untilFrom(cur))
  const c = $derived(coverOf(inp, accounts, until))
  const t = $derived(totalsOf(c, coverPref.off, coverPref.on))
  const m = (k: string) => `${parseKey(k).m}月度`
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  const monthlyOn = $derived(c.monthly.some(i => !coverPref.off.has(rowId(i))))
  let more = $state(false)

  // お金を移す：移す元は、今日の額から引いて今日の残高にする。移す先は、残高が入っていれば足す
  let moving = $state(false), src = $state(''), dst = $state(''), sum = $state('')
  const dests = $derived(accounts.filter(a => a.id !== src))
  function guess() { const v = moveGuess(inp, dst); sum = v && !c.accounts.some(a => a.id === dst) ? comma(v) : '' }
  function start() {
    src = c.accounts.find(a => a.balance != null && a.type !== 'cash' && a.role !== 'savings')?.id ?? c.accounts.find(a => a.balance != null)?.id ?? ''
    dst = [...dests].sort((a, b) => moveGuess(inp, b.id) - moveGuess(inp, a.id))[0]?.id ?? ''
    guess(); moving = true
  }
  const okMove = $derived(!!num(sum) && !!src && !!dst && src !== dst && c.accounts.find(a => a.id === src)?.balance != null)
  async function move() {
    const v = num(sum)!, from = src, to = dst, left = c.accounts.find(a => a.id === from)!.balance! - v
    const there = c.accounts.find(a => a.id === to), raw = accounts.find(a => a.id === to)!
    const steps = [() => setAccountBalance(from, left, inp.today)]
    if (there) steps.push(() => setAccountBalance(to, (there.balance ?? 0) + v, inp.today))
    else if (raw.balance != null) steps.push(() => setAccountBalance(to, raw.balance! + v, raw.balance_date ?? inp.today))
    if (await save(...steps)) moving = false
  }
</script>

{#snippet pick(name: string, sub: string, text: string, on: boolean, tap: () => void)}
  <button class="hm-l hm-cnt" aria-pressed={on} onclick={tap}><i class="ck">{#if on}<PlanIcon icon="check" size={20} />{/if}</i><span>{name}<small>{sub}</small></span><b>{text}</b></button>
{/snippet}
{#snippet pay(i: HomeItem)}{@render pick(i.name, i.dateLabel, amtText(i), !coverPref.off.has(rowId(i)), () => coverPref.flip('off', rowId(i)))}{/snippet}

<Sheet title={moving ? 'お金を移す' : '手元のお金と支払い'} {onclose} onback={moving ? () => moving = false : undefined}>
{#if moving}
  <div class="hm-card gap">
    <div class="hm-f"><label for="mv-f">どこから</label><select id="mv-f" bind:value={src} onchange={() => { if (src === dst) { dst = dests[0]?.id ?? ''; guess() } }}>{#each c.accounts.filter(a => a.balance != null) as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
    <div class="hm-f"><label for="mv-t">どこへ</label><select id="mv-t" bind:value={dst} onchange={guess}>{#each dests as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
    <div class="hm-f"><label for="mv-v">金額</label><input id="mv-v" inputmode="numeric" autocomplete="off" placeholder="0" bind:value={sum} onchange={() => sum = comma(num(sum))} /><span>円</span></div>
  </div>
  <button class="hm-go" style="margin-top:20px !important" disabled={!okMove} onclick={move}>移す</button>
{:else}
  <div class="hm-cover" role="status">
    {#if t.entered}<span>{t.left < 0 ? '足りない' : 'あまる'}</span><strong>{yen(Math.abs(t.left))}</strong>
    {:else}<span>残高を入れてください</span><strong>―</strong>{/if}
  </div>

  <h2 class="hm-gh"><span>お金</span>{yen(t.money)}</h2>
  <div class="hm-card">
    {#each c.accounts as a (a.id)}
      <div class="hm-f"><label for="cv-{a.id}">{a.name}</label><input id="cv-{a.id}" inputmode="numeric" autocomplete="off" placeholder="0" use:sync={comma(a.balance)} onchange={e => { const v = num(e.currentTarget.value), id = a.id; save(() => setAccountBalance(id, v, v == null ? null : inp.today)) }} /><span>円</span></div>
    {/each}
    {#if t.entered}<button class="hm-l act" onclick={start}><span>お金を移す</span><span></span></button>{/if}
  </div>
  {#if c.incomes.length || c.later.length}
    <div class="hm-card gap">
      {#each c.incomes as i (i.id)}{@render pick(i.name, `${md(i.date)}に入る${i.minus ? `・おこづかい${yen(i.minus)}を引いた額` : ''}`, (i.approx ? '約' : '') + yen(i.amount), !coverPref.off.has(i.id), () => coverPref.flip('off', i.id))}{/each}
      {#each c.later as l (l.id)}{@render pick(`${m(l.key)}の給料の残り`, '毎月の支払いを引いた後', `約${yen(l.left)}`, coverPref.on.has(l.id), () => coverPref.flip('on', l.id))}{/each}
    </div>
  {/if}

  <h2 class="hm-gh"><span>支払い</span>{yen(t.pay)}{t.least ? '〜' : ''}</h2>
  <div class="hm-card">
    <div class="hm-f"><label for="cv-u">いつまで</label><select id="cv-u" value={until} onchange={e => coverPref.setUntil(e.currentTarget.value)}>{#each keyRange(cur, shiftKey(cur, 12)) as k (k)}<option value={k}>{parseKey(k).y}年{m(k)}</option>{/each}</select></div>
  </div>
  <div class="hm-card gap">
    {#each c.big as i (rowId(i))}{@render pay(i)}{/each}
    {#if c.monthly.length}
      {@render pick('毎月の支払い', `${m(cur)}のまだ払っていない${c.monthly.length}件`, yen(sumOf(c.monthly)), monthlyOn, () => coverPref.setAll(c.monthly.map(rowId), !monthlyOn))}
    {/if}
  </div>
  {#if c.monthly.length}
    <div class="hm-card gap"><button class="hm-l" aria-expanded={more} onclick={() => more = !more}><span>毎月の支払いの中身</span><i class="hm-cv" class:up={more}></i></button></div>
    {#if more}<div class="hm-card gap">{#each c.monthly as i (rowId(i))}{@render pay(i)}{/each}</div>{/if}
  {/if}
  <div class="hm-end"></div>
{/if}
</Sheet>
