<script lang="ts">
  // 減らしたい店（カードのページから開く）。店と目安は、この端末にだけ覚えておく
  import Del from './Del.svelte'
  import Sheet from './Sheet.svelte'
  import { resync, sync } from '../../lib/plan/live'
  import { watchMonths, type Watch } from '../../lib/plan/watch'
  import { comma, num, yen } from '../../lib/plan/ui'
  import type { RakutenTx } from '../../lib/types'

  let { list, txs, onsave, onclose }: { list: Watch[]; txs: RakutenTx[]; onsave: (l: Watch[]) => void; onclose: () => void } = $props()
  let at = $state<'list' | 'add' | number>('list')
  let f = $state({ name: '', limit: '' })
  const rows = $derived(list.map(w => ({ w, m: watchMonths(w, txs) })))
  const cur = $derived(typeof at === 'number' ? rows[at] ?? null : null)
  const month = (k: string) => `${+k.slice(5)}月`
  const compare = (amount: number, limit: number) => (amount > limit ? `${yen(amount - limit)}多い` : `あと${yen(limit - amount)}`)
  const patch = (p: Partial<Watch>) => { const n = at as number; onsave(list.map((w, i) => (i === n ? { ...w, ...p } : w))); resync() }
  function add() { const name = f.name.trim(); if (!name) return; onsave([...list, { name, keys: [name], limit: num(f.limit) ?? 0 }]); f = { name: '', limit: '' }; at = 'list' }
</script>

<Sheet title={at === 'add' ? '店を足す' : cur ? cur.w.name : '減らしたい店'} {onclose} onback={at === 'list' ? undefined : () => at = 'list'}>
  {#if at === 'list'}
    {#if rows.length}
      <h2 class="hm-gh"><span>{rows[0].m[0] ? `${month(rows[0].m[0].month)}に使った額` : 'まだ明細がありません'}</span>{yen(rows.reduce((s, r) => s + (r.m[0]?.amount ?? 0), 0))}</h2>
      <div class="hm-card">{#each rows as r, n (n)}<button class="hm-row plain" onclick={() => at = n}><span class="t"><b>{r.w.name}</b><small>目安 {yen(r.w.limit)}{r.m[1] ? `　${month(r.m[1].month)} ${yen(r.m[1].amount)}` : ''}</small></span><span class="a">{yen(r.m[0]?.amount ?? 0)}<small>{compare(r.m[0]?.amount ?? 0, r.w.limit)}</small></span></button>{/each}</div>
    {/if}
    <div class="hm-card gap end"><button class="hm-l act" onclick={() => at = 'add'}><span>店を足す</span><span></span></button></div>
  {:else if at === 'add'}
    <div class="hm-card">
      <div class="hm-f"><label for="wt-n">店の名前</label><input id="wt-n" autocomplete="off" placeholder="マクドナルド" bind:value={f.name} /></div>
      <div class="hm-f"><label for="wt-l">1か月の目安</label><input id="wt-l" inputmode="numeric" autocomplete="off" placeholder="0" bind:value={f.limit} onchange={() => f.limit = comma(num(f.limit))} /><span>円</span></div>
    </div>
    <button class="hm-go" disabled={!f.name.trim()} onclick={add}>足す</button>
  {:else if cur}
    <div class="hm-card">
      <div class="hm-f"><label for="wt-l">1か月の目安</label><input id="wt-l" inputmode="numeric" autocomplete="off" use:sync={comma(cur.w.limit)} onchange={e => patch({ limit: num(e.currentTarget.value) ?? 0 })} /><span>円</span></div>
      <div class="hm-f"><label for="wt-k">明細の名前</label><input id="wt-k" autocomplete="off" use:sync={cur.w.keys.join('、')} onchange={e => { const k = e.currentTarget.value.split(/[、,，]/).map(s => s.trim()).filter(Boolean); if (k.length) patch({ keys: k }); else resync() }} /></div>
    </div>
    <div class="hm-card gap">{#each cur.m as m (m.month)}<div class="hm-l"><span>{+m.month.slice(0, 4)}年{month(m.month)}<small>{m.count}回</small></span><span>{yen(m.amount)}</span></div>{/each}</div>
    <Del onclick={() => { const n = at as number; at = 'list'; onsave(list.filter((_, i) => i !== n)) }} />
  {/if}
</Sheet>
