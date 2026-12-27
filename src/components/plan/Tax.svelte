<script lang="ts">
  // 税金：年末調整（2人分）・ふるさと納税・住民税。計算は src/lib/plan/tax.ts。戻る額・ふるさと納税は低めの額をホームと特別費へつなぐ
  import { onMount } from 'svelte'
  import './hm.css'
  import Toast from './Toast.svelte'
  import { live, queue, resync, sync } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { saveTaxInput, type FuyouConfig } from '../../lib/db'
  import { amountOf, calc, emiRefund, linksOf, valuesOf, type Scenario, type TaxData, type TaxKind } from '../../lib/plan/tax'
  import { cellsOf, type FuyouCfg, type FuyouData } from '../../lib/plan/fuyou'
  import { monthKey, parseKey } from '../../lib/plan/allocation'
  import { comma, num, todayIso, yen } from '../../lib/plan/ui'

  let { onback }: { onback: () => void } = $props()
  const today = todayIso(), Y = Number(today.slice(0, 4))
  const fuOf = (f: { data: FuyouData; cfg: FuyouConfig }): { data: FuyouData; cfg: FuyouCfg } => ({ data: f.data, cfg: { wage: f.cfg.hourly_wage, cap: f.cfg.year_cap, monthHours: f.cfg.month_hours } })
  const was = seen.fuyou()
  let d = $state.raw<TaxData | null>(was ? seen.tax() ?? null : null)
  let fu = $state.raw<{ data: FuyouData; cfg: FuyouCfg } | null>(was ? fuOf(was) : null)
  let failed = $state(false), busy = $state(false), toast = $state('')
  let year = $state(today.slice(5, 7) === '12' ? Y + 1 : Y)
  let sc = $state<Scenario>(1)
  let open = $state(false)
  let cur = $state<TaxKind | null>(null)
  async function reload() {
    try { const [t, f] = await Promise.all([read.tax(), read.fuyou()]); d = t; fu = fuOf(f); failed = false }
    catch (e) { console.error(e); failed = !d; if (d) flash('読み込めませんでした') }
  }
  onMount(() => live(reload))
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  const turn = queue()
  const save = (kind: TaxKind, patch: Parameters<typeof saveTaxInput>[2], y = year) => turn(async () => {
    busy = true
    try { const { error } = await saveTaxInput(y, kind, patch); if (error) throw error } catch (e) { console.error(e); flash('保存できませんでした'); resync() }
    await reload(); busy = false; resync()
  })
  const SC = ['低め', 'いつも通り', '高め']
  const ROWS: { k: TaxKind; name: string; day: string }[] = [
    { k: 'base', name: '毎月の給料', day: '毎月25日' }, { k: 'jan', name: '1月の歩合', day: '1月25日' }, { k: 'mar', name: '3月のボーナス', day: '3月25日' },
    { k: 'jul', name: '7月の歩合', day: '7月25日' }, { k: 'sep', name: '9月のボーナス', day: '9月25日' }]
  const c = $derived(d ? calc(d, year, sc) : null), lo = $derived(d ? calc(d, year, 0) : null)
  const emi = $derived(d && fu ? emiRefund(d, year, cellsOf(fu.data, year, fu.cfg, today)) : 0)
  const links = $derived(d ? linksOf(d, today) : null)
  const input = (k: TaxKind, y = year) => d?.inputs.find(i => i.year === y && i.kind === k)
  // 住民税：一番新しい明細の額 → 6月から変わる額。この年の収入で決まる次の年の額は、選んでいる見込みで出す
  const resident = $derived.by(() => {
    if (!links || !c) return []
    const l = links.residentNow ? [{ t: `${parseKey(links.residentNow.month).y}年${parseKey(links.residentNow.month).m}月の明細`, v: links.residentNow.amount, sure: true }] : []
    const steps = links.residentSteps.filter(s => s.from > (links.residentNow?.month ?? '') && s.from !== monthKey(year + 1, 6))
    return [...l, ...steps.map(s => ({ t: `${parseKey(s.from).y}年6月から`, v: s.amount, sure: false })), { t: `${year + 1}年6月から`, v: c.resident, sure: false }]
  })
  const label = (r: { amount: number; sure: boolean; none: boolean }) => r.none ? 'なし' : (r.sure ? '' : '約') + yen(r.amount)
</script>

{#snippet kv(k: string, v: string)}<div class="hm-kv"><span>{k}</span><b>{v}</b></div>{/snippet}
{#snippet svg(p: string)}<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={p} /></svg>{/snippet}

<div class="hm hm-page">
  <button class="hm-back" onclick={onback}><i></i>その他</button>
  <header class="hm-head">
    <h1 class="hm-t1">{year}年 税金</h1>
    <button class="hm-ib" aria-label="前の年" disabled={year <= Math.max(2026, Y - 1)} onclick={() => year--}>{@render svg('M15 4l-8 8 8 8')}</button>
    <button class="hm-ib" aria-label="次の年" disabled={year > Y} onclick={() => year++}>{@render svg('M9 4l8 8-8 8')}</button>
  </header>
  {#if failed}<p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !d || !c || !lo}<p class="hm-msg">読み込み中…</p>
  {:else}
    <div class="hm-sw hm-seg3" role="group" aria-label="収入の見込み">{#each SC as n, i (n)}<button aria-pressed={sc === i} onclick={() => sc = i as Scenario}>{n}</button>{/each}</div>
    <section class="hm-panel">
      <h3>年末調整</h3>
      <div class="hm-tiles two"><div class={c.diff >= 0 ? 'k-g' : 'k-a'}><p>ゆうき　{c.diff >= 0 ? '戻る' : '払う'}</p><span>約{yen(Math.abs(c.diff))}</span></div><div class="k-g"><p>えみ　戻る</p><span>{emi ? '約' : ''}{yen(emi)}</span></div></div>
      <h3>ふるさと納税（ゆうき）</h3>
      <div class="hm-tiles two"><div class="k-b"><p>いま寄付できる額</p><span>{yen(lo.furusato)}</span></div><div class="k-b"><p>{SC[sc]}なら</p><span>{yen(c.furusato)}</span></div></div>
      <button class="hm-fold" aria-expanded={open} onclick={() => open = !open}><span>内訳</span><i class="hm-cv" class:up={open}></i></button>
      {#if open}
        <div class="hm-in"><h4>ゆうきの年末調整</h4>
          {@render kv('年収（交通費除く）', yen(c.gross))}{@render kv('社会保険料', yen(c.si))}{@render kv('引かれる所得税', yen(c.withheld))}{@render kv('1年分の所得税', yen(c.tax))}{@render kv(c.diff >= 0 ? '戻る額' : '払う額', yen(Math.abs(c.diff)))}
          {@render kv(lo.diff >= 0 ? 'ホームに入れる額（低め）' : '特別費に入れる額（低め）', yen(Math.abs(lo.diff)))}
        </div>
      {/if}
    </section>
    <h2 class="hm-gh"><span>ゆうきの収入</span></h2>
    <div class="hm-card">{#each ROWS as r (r.k)}<button class="hm-row plain" onclick={() => cur = r.k}><span class="t"><b>{r.name}</b><small>{r.day}</small></span><span class="a">{label(amountOf(d, year, r.k, sc))}</span></button>{/each}</div>
    <h2 class="hm-gh"><span>住民税（毎月）</span></h2>
    <div class="hm-card">
      {#each resident as r (r.t)}<div class="hm-l"><span>{r.t}</span><span>{r.sure ? '' : '約'}{yen(r.v)}</span></div>{/each}
      <div class="hm-f"><label for="tx-t">{year - 1}年の年収</label><input id="tx-t" inputmode="numeric" autocomplete="off" placeholder={comma(calc(d, year - 1, 1).gross)} use:sync={comma(input('total', year - 1)?.actual)} onchange={e => save('total', { actual: num(e.currentTarget.value) }, year - 1)} /><span>円</span></div>
    </div>
    <h2 class="hm-gh"><span>控除</span></h2>
    <div class="hm-card">
      <div class="hm-l"><span>配偶者控除</span><span>380,000円</span></div>
      <div class="hm-f"><label for="tx-i">生命保険料控除</label><input id="tx-i" inputmode="numeric" autocomplete="off" placeholder="0" use:sync={comma(input('insurance')?.actual)} onchange={e => save('insurance', { actual: num(e.currentTarget.value) })} /><span>円</span></div>
    </div>
  {/if}
</div>
<Toast text={toast} />

{#if cur && d}
  {@const k = cur}
  {@const r = ROWS.find(r => r.k === k)!}
  {@const v = valuesOf(d, year, k)}
  {@const now = amountOf(d, year, k, sc)}
  {@const i = input(k)}
  <Sheet title={r.name} onclose={() => cur = null}>
    <div class="hm-card">{#each ['low', 'normal', 'high'] as const as f, n (f)}<div class="hm-f"><label for="tv-{f}">{SC[n]}</label><input id="tv-{f}" inputmode="numeric" autocomplete="off" placeholder={comma(v[n])} use:sync={comma(i?.[f])} onchange={e => save(k, { [f]: num(e.currentTarget.value) })} /><span>円</span></div>{/each}</div>
    {#if k !== 'base'}<div class="hm-card gap"><div class="hm-f"><label for="tv-ok">支給額</label><input id="tv-ok" inputmode="numeric" autocomplete="off" disabled={now.sure && !now.none && i?.actual == null} placeholder="まだ" use:sync={now.sure && !now.none ? comma(now.amount) : ''} onchange={e => save(k, { actual: num(e.currentTarget.value) })} /><span>円</span></div></div>{/if}
    {#if k === 'jan' || k === 'jul'}<div class="hm-card gap"><button class="hm-l src" aria-pressed={!!i?.none} disabled={busy} onclick={() => save(k, { none: !i?.none })}><span>なし</span><i>{#if i?.none}<PlanIcon icon="check" size={20} />{/if}</i></button></div>{/if}
    <div class="hm-end"></div>
  </Sheet>
{/if}
