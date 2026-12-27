<script lang="ts">
  // 手元のお金と支払い：全部のお金から、これからの大きな支払いを引いて、いくらあまるか。計算は src/lib/plan/cover.ts
  import './hm.css'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { setAccountBalance } from '../../lib/db'
  import { keyDiff, keyRange, parseKey, periodOfDate, shiftKey } from '../../lib/plan/allocation'
  import { coverOf, moveGuess, payBlocks, pillars, rowId, totalsOf, type Seg } from '../../lib/plan/cover'
  import { coverPref } from '../../lib/plan/coverpref.svelte'
  import { COLORS, type HomeInput, type HomeItem } from '../../lib/plan/home'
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
  // 2本の柱。押すと、お金は残高、支払いは選ぶ画面を開く
  let page = $state<'top' | 'money' | 'pay' | 'move'>('top')
  const all = $derived([...c.big, ...c.monthly].filter(i => !coverPref.off.has(rowId(i))))
  const bars = $derived(pillars([
    ...c.accounts.map(a => ({ id: a.id, name: a.name, amount: a.balance ?? 0, color: accounts.find(x => x.id === a.id)?.color || COLORS[10] })),
    ...c.incomes.filter(i => !coverPref.off.has(i.id)).map(i => ({ id: i.id, name: i.name, amount: i.amount, color: COLORS[/えみ/.test(i.name) ? 8 : 3] })),
    ...c.later.filter(l => coverPref.on.has(l.id)).map(l => ({ id: l.id, name: `${m(l.key)}の残り`, amount: l.left, color: COLORS[3] })),
  ], payBlocks(all)))
  const TITLE = { top: '手元のお金と支払い', money: '残高を直す', pay: '支払いを選ぶ', move: 'お金を移す' }
  // いつまで：その月度の最後の支払いの日
  const lastDate = (k: string) => coverOf(inp, accounts, k).big.filter(i => i.key === k && i.date).at(-1)?.date

  // お金を移す：移す元は、今日の額から引いて今日の残高にする。移す先は、残高が入っていれば足す
  let src = $state(''), dst = $state(''), sum = $state('')
  const dests = $derived(accounts.filter(a => a.id !== src))
  function guess() { const v = moveGuess(inp, dst); sum = v && !c.accounts.some(a => a.id === dst) ? comma(v) : '' }
  function start() {
    src = c.accounts.find(a => a.balance != null && a.type !== 'cash' && a.role !== 'savings')?.id ?? c.accounts.find(a => a.balance != null)?.id ?? ''
    dst = [...dests].sort((a, b) => moveGuess(inp, b.id) - moveGuess(inp, a.id))[0]?.id ?? ''
    guess(); page = 'move'
  }
  const okMove = $derived(!!num(sum) && !!src && !!dst && src !== dst && c.accounts.find(a => a.id === src)?.balance != null)
  async function move() {
    const v = num(sum)!, from = src, to = dst, left = c.accounts.find(a => a.id === from)!.balance! - v
    const there = c.accounts.find(a => a.id === to), raw = accounts.find(a => a.id === to)!
    const steps = [() => setAccountBalance(from, left, inp.today)]
    if (there) steps.push(() => setAccountBalance(to, (there.balance ?? 0) + v, inp.today))
    else if (raw.balance != null) steps.push(() => setAccountBalance(to, raw.balance! + v, raw.balance_date ?? inp.today))
    if (await save(...steps)) page = 'top'
  }
</script>

{#snippet pick(name: string, sub: string, text: string, on: boolean, tap: () => void)}
  <button class="hm-l hm-cnt" aria-pressed={on} onclick={tap}><i class="ck">{#if on}<PlanIcon icon="check" size={20} />{/if}</i><span>{name}<small>{sub}</small></span><b>{text}</b></button>
{/snippet}
{#snippet pay(i: HomeItem)}{@render pick(i.name, i.dateLabel, amtText(i), !coverPref.off.has(rowId(i)), () => coverPref.flip('off', rowId(i)))}{/snippet}

{#snippet col(name: string, total: string, l: Seg[], to: 'money' | 'pay')}
  <div>
    <h2>{name}<b>{total}</b></h2>
    <button class="hm-pil" aria-label="{TITLE[to]}" onclick={() => page = to}>
      {#each l as x (x.id)}<span class:gap={x.gap} class:one={x.h < 42} style:height="{x.h}px" style:--r={x.color}>{#if x.gap && !t.entered}<b>残高がまだ</b>{:else}<b>{x.name}</b><em>{yen(x.amount)}</em>{/if}</span>{/each}
    </button>
  </div>
{/snippet}

<Sheet title={TITLE[page]} {onclose} onback={page === 'top' ? undefined : () => page = 'top'}>
{#if page === 'move'}
  <div class="hm-card gap">
    <div class="hm-f"><label for="mv-f">どこから</label><select id="mv-f" bind:value={src} onchange={() => { if (src === dst) { dst = dests[0]?.id ?? ''; guess() } }}>{#each c.accounts.filter(a => a.balance != null) as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
    <div class="hm-f"><label for="mv-t">どこへ</label><select id="mv-t" bind:value={dst} onchange={guess}>{#each dests as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
    <div class="hm-f"><label for="mv-v">金額</label><input id="mv-v" inputmode="numeric" autocomplete="off" placeholder="0" bind:value={sum} onchange={() => sum = comma(num(sum))} /><span>円</span></div>
  </div>
  <button class="hm-go" style="margin-top:20px !important" disabled={!okMove} onclick={move}>移す</button>
{:else if page === 'money'}
  <div class="hm-card gap">
    {#each c.accounts as a (a.id)}
      <div class="hm-f"><label for="cv-{a.id}">{a.name}</label><input id="cv-{a.id}" inputmode="numeric" autocomplete="off" placeholder="0" use:sync={comma(a.balance)} onchange={e => { const v = num(e.currentTarget.value), id = a.id; save(() => setAccountBalance(id, v, v == null ? null : inp.today)) }} /><span>円</span></div>
    {/each}
  </div>
  {#if c.incomes.length || c.later.length}
    <div class="hm-card gap">
      {#each c.incomes as i (i.id)}{@render pick(i.name, `${md(i.date)}に入る${i.minus ? `・おこづかい${yen(i.minus)}を引いた額` : ''}`, (i.approx ? '約' : '') + yen(i.amount), !coverPref.off.has(i.id), () => coverPref.flip('off', i.id))}{/each}
      {#each c.later as l (l.id)}{@render pick(`${m(l.key)}の給料の残り`, '毎月の支払いを引いた後', `約${yen(l.left)}`, coverPref.on.has(l.id), () => coverPref.flip('on', l.id))}{/each}
    </div>
  {/if}
  <div class="hm-end"></div>
{:else if page === 'pay'}
  <div class="hm-card gap">{#each c.big as i (rowId(i))}{@render pay(i)}{/each}{#each c.monthly as i (rowId(i))}{@render pay(i)}{/each}</div>
  <div class="hm-end"></div>
{:else}
  <div class="hm-cover" role="status">
    {#if t.entered}<span>{t.left < 0 ? '足りない' : 'あまる'}</span><strong>{yen(Math.abs(t.left))}</strong>
    {:else}<button class="hm-link" onclick={() => page = 'money'}>残高を入れる</button>{/if}
  </div>
  <div class="hm-until"><select aria-label="いつまで" value={until} onchange={e => coverPref.setUntil(e.currentTarget.value)}>{#each keyRange(cur, shiftKey(cur, 12)) as k (k)}{@const d = lastDate(k)}<option value={k}>{d ? `${keyDiff(cur, k) >= 11 ? d.slice(0, 4) + '年' : ''}${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日の支払いまで` : `${parseKey(k).y}年${m(k)}まで`}</option>{/each}</select><i class="hm-cv"></i></div>
  <div class="hm-pils">{@render col('お金', yen(t.money), bars.money, 'money')}{@render col('支払い', yen(t.pay) + (t.least ? '〜' : ''), bars.pays, 'pay')}</div>
  <div class="hm-trio"><button onclick={() => page = 'money'}>残高を直す</button><button disabled={!t.entered} onclick={start}>お金を移す</button><button onclick={() => page = 'pay'}>支払いを選ぶ</button></div>
{/if}
</Sheet>
