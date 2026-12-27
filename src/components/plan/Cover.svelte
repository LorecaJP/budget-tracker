<script lang="ts">
  // 手元のお金と支払い：全部のお金から、これからの大きな支払いを引いて、いくらあまるか。計算は src/lib/plan/cover.ts
  import './hm.css'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { setAccountBalance } from '../../lib/db'
  import { keyDiff, keyRange, parseKey, periodOfDate, shiftKey } from '../../lib/plan/allocation'
  import { coverOf, moveGuess, stepsOf, totalsOf } from '../../lib/plan/cover'
  import { coverPref } from '../../lib/plan/coverpref.svelte'
  import type { HomeInput } from '../../lib/plan/home'
  import { sync } from '../../lib/plan/live'
  import { comma, num, yen } from '../../lib/plan/ui'
  import type { Account } from '../../lib/types'

  let { inp, accounts, save, onclose }: { inp: HomeInput; accounts: Account[]; save: (...f: (() => PromiseLike<{ error: unknown }>)[]) => Promise<boolean>; onclose: () => void } = $props()
  const cur = $derived(periodOfDate(inp.today, inp.startDay))
  const until = $derived(coverPref.untilFrom(cur))
  const c = $derived(coverOf(inp, accounts, until))
  const t = $derived(totalsOf(c, coverPref.off, coverPref.on))
  const m = (k: string) => `${parseKey(k).m}月度`
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  // 日にち順に、払った後の残りを見る。行を押すと、数えるかどうかが変わる
  let page = $state<'top' | 'money' | 'move'>('top')
  const line = $derived(stepsOf(c, coverPref.off, coverPref.on))
  const TITLE = { top: '手元のお金と支払い', money: '残高を直す', move: 'お金を移す' }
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
{:else}
  <div class="hm-now">
    <div><span>いま</span>{#if t.entered}<b>{yen(line.now)}</b>{:else}<button onclick={() => page = 'money'}>残高を入れる</button>{/if}</div>
    <div><label><select aria-label="いつまで" value={until} onchange={e => coverPref.setUntil(e.currentTarget.value)}>{#each keyRange(cur, shiftKey(cur, 12)) as k (k)}{@const d = lastDate(k)}<option value={k}>{d ? `${keyDiff(cur, k) >= 11 ? d.slice(0, 4) + '年' : ''}${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日の後` : `${parseKey(k).y}年${m(k)}の後`}</option>{/each}</select><i class="hm-cv"></i></label><b role="status">{t.entered ? yen(t.left) : '―'}</b></div>
  </div>
  <div class="hm-card">
    {#each line.steps as x (x.id)}
      <button class="hm-step" class:off={!x.counted} aria-pressed={x.counted} onclick={() => coverPref.flip(x.kind, x.id)}>
        <small>{x.when}</small><PlanIcon icon={x.icon} bg={x.color} size={32} />
        <span><b>{x.name}</b><em class:in={x.amount > 0}>{x.amount > 0 ? '＋' : ''}{x.approx ? '約' : ''}{yen(x.amount)}{x.least ? '〜' : ''}</em></span>
        {#if x.counted && t.entered}<span class="r"><b>{yen(x.after)}</b><i><i style="width:{Math.max(0, x.after / line.max * 100)}%"></i></i></span>
        {:else if !x.counted}<span class="r">数えない</span>{/if}
      </button>
    {:else}<p class="hm-msg" style="padding-bottom:40px">支払いはありません</p>{/each}
  </div>
  <div class="hm-duo"><button onclick={() => page = 'money'}>残高を直す</button><button disabled={!t.entered} onclick={start}>お金を移す</button></div>
{/if}
</Sheet>
