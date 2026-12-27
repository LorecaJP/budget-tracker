<script lang="ts">
  // 円グラフ（位置と大きさはいつも同じ）。左右のアイコンを押すと、中央に名前と金額
  import PlanIcon from './PlanIcon.svelte'
  import { RING, type RingSeg } from '../../lib/plan/home'
  let { segs, hi = $bindable(null), name = '', amount, approx = false, least = false }: { segs: RingSeg[]; hi?: string | null; name?: string; amount: number; approx?: boolean; least?: boolean } = $props()
  const yen = (n: number) => Math.round(n).toLocaleString('ja-JP') + '円'
</script>

<div class="hm-ring" style:height="{RING.h}px">
  <svg viewBox="0 0 {RING.w} {RING.h}" width={RING.w} height={RING.h} aria-hidden="true">
    <circle class="hm-base" cx={RING.cx} cy={RING.cy} r={RING.r} stroke-width={RING.sw} />
    {#each segs as s (s.id)}
      {#if hi === s.id}<path d={s.line} stroke={s.stroke} stroke-width="2" />{/if}
      <path d={s.path} stroke={s.stroke} stroke-width={RING.sw} class:hm-dim={hi && hi !== s.id} />
    {/each}
  </svg>
  {#each segs as s (s.id)}
    <button class="hm-seg" class:right={s.right} class:hm-dim={hi && hi !== s.id} style:top="{s.top}px" aria-label="{s.name} {yen(s.amount)}" onclick={() => hi = hi === s.id ? null : s.id}>
      <PlanIcon icon={s.icon} bg={s.bg} size={29} />{yen(s.amount)}
    </button>
  {/each}
  <div class="hm-mid">{#if name}<span>{name}</span>{/if}<b class:long={approx || amount >= 1000000}>{approx && !least ? '約' : ''}{yen(amount)}{approx && least ? '〜' : ''}</b></div>
</div>
