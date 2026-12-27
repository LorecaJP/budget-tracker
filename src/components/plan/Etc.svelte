<script lang="ts">
  // その他：明細を読み込む・口座・税金・設定・箱で見る
  import './hm.css'
  import { place } from '../../lib/plan/live'
  import PlanIcon from './PlanIcon.svelte'
  import Load from './Load.svelte'
  import Accounts from './Accounts.svelte'
  import Tax from './Tax.svelte'
  import Prefs from './Prefs.svelte'
  import HomeMonth from './HomeMonth.svelte'
  import { COLORS } from '../../lib/plan/home'
  type P = 'load' | 'acct' | 'tax' | 'set' | 'box'
  const ROWS: [P, string, string, number][] = [['load', '明細を読み込む', 'fin', 3], ['acct', '口座', 'doc', 5], ['tax', '税金', 'rcp', 2], ['set', '設定', 'gear', 10], ['box', '箱で見る', 'boxes', 7]]
  let p = $state<P | null>((place.etc as P) ?? null)
  let root = $state<HTMLElement | null>(null)
  function to(x: P | null) { p = x; place.etc = x ?? undefined; root?.closest('.content')?.scrollTo(0, 0) }
  const back = () => to(null)
</script>

<span bind:this={root} hidden></span>
{#if p === 'load'}<Load onback={back} />
{:else if p === 'acct'}<Accounts onback={back} />
{:else if p === 'tax'}<Tax onback={back} />
{:else if p === 'set'}<Prefs onback={back} />
{:else if p === 'box'}<HomeMonth box onback={back} />
{:else}
  <div class="hm hm-page">
    <header class="hm-head"><h1 class="hm-t1">その他</h1></header>
    <div class="hm-card">{#each ROWS as [id, name, icon, color] (id)}<button class="hm-row" onclick={() => to(id)}><PlanIcon {icon} bg={COLORS[color]} size={34} /><span class="t"><b>{name}</b></span><i class="hm-cv next"></i></button>{/each}</div>
  </div>
{/if}
