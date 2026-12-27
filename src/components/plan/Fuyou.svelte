<script lang="ts">
  // 扶養（えみ）。計算は src/lib/plan/fuyou.ts。月の一覧はシフトの月で並べ、押すとシフトのカレンダー
  import { onMount } from 'svelte'
  import './hm.css'
  import Del from './Del.svelte'
  import Toast from './Toast.svelte'
  import { live, place, queue, resync, sync } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { openIcs } from '../../lib/ics'
  import { deleteShift, setFuyouOverride, upsertShift, type FuyouConfig } from '../../lib/db'
  import { breakFor, calendar, cellOf, cellsOf, hoursOf, patterns, summarize, WEEK_HOURS, type FuyouCfg, type FuyouData, type PayCell } from '../../lib/plan/fuyou'
  import { monthKey, parseKey, shiftKey } from '../../lib/plan/allocation'
  import { comma, dec1, hm, num, todayIso, yen } from '../../lib/plan/ui'

  const today = todayIso(), thisYear = Number(today.slice(0, 4))
  const cfgOf = (c: FuyouConfig): FuyouCfg => ({ wage: c.hourly_wage, cap: c.year_cap, monthHours: c.month_hours })
  const was = seen.fuyou()
  let data = $state.raw<FuyouData | null>(was?.data ?? null)
  let cfg = $state.raw<FuyouCfg>(was ? cfgOf(was.cfg) : { wage: 0, cap: 0, monthHours: 0 })
  let failed = $state(false), busy = $state(false), toast = $state('')
  let year = $state(place.fuyou ? Number(place.fuyou) : parseKey(shiftKey(today.slice(0, 7), 1)).y)   // 今月のシフトが入る年（12月のシフトは翌年分）
  let open = $state<Record<string, boolean>>({})
  let sel = $state<string | null>(null)     // 開いている支給月
  let day = $state<string | null>(null)

  async function reload() {
    try { const r = await read.fuyou(); data = r.data; cfg = cfgOf(r.cfg); failed = false }
    catch (e) { console.error(e); failed = !data; if (data) flash('読み込めませんでした') }
  }
  onMount(() => live(reload))
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  const turn = queue()
  const save = (f: () => PromiseLike<{ error: unknown }>) => turn(async () => {
    busy = true
    try { const { error } = await f(); if (error) throw error } catch (e) { console.error(e); flash('保存できませんでした'); data = seen.fuyou()?.data ?? data; resync() }
    await reload(); busy = false; resync()
  })

  const firstYear = $derived(Math.min(thisYear, ...(data?.pays ?? []).map(p => Number(p.date.slice(0, 4)))))
  const cells = $derived(data ? cellsOf(data, year, cfg, today) : [])
  const sum = $derived(summarize(cells, cfg))
  const LV = [['k-g', 'まだまだ大丈夫'], ['k-a', 'そろそろ気をつけてね'], ['k-r', 'もうギリギリ'], ['k-r', '超えちゃった']]
  const add = (l: PayCell[]) => l.reduce((s, c) => ({ a: s.a + c.amount, c: s.c + c.commute, h: s.h + c.hours, d: s.d + c.days }), { a: 0, c: 0, h: 0, d: 0 })
  const has = $derived(cells.filter(c => c.amount > 0))
  const paid = $derived(has.filter(c => c.state === 'paid')), est = $derived(has.filter(c => c.state !== 'paid'))
  const work = $derived([...paid, ...est.slice(0, 2)])
  const left = (cap: number, x: number) => x > cap ? `${yen(x - cap)}超え` : `あと${yen(cap - x)}`
  const m = (k: string) => parseKey(k).m
  // 来月のシフトまでは出し、その先は折りたたむ
  const nearTo = shiftKey(today.slice(0, 7), 1)
  const near = $derived(cells.filter(c => c.workKey <= nearTo)), far = $derived(cells.filter(c => c.workKey > nearTo))
  const tail = $derived(data ? cellOf(data, monthKey(year + 1, 1), cfg, today) : null)

  const cur = $derived(data && sel ? cellOf(data, sel, cfg, today) : null)
  const weeks = $derived(data && cur ? calendar(data.shifts, cur.workKey) : [])
  const monthShifts = $derived(data && cur ? data.shifts.filter(s => s.work_date.startsWith(cur.workKey)) : [])
  const pats = $derived(data ? patterns(data.shifts) : [])
  function setShift(date: string, start: number, end: number) {
    if (end <= start) { flash('終わりの時刻を確かめてください'); return }
    const old = data!.shifts.find(x => x.work_date === date)
    if (old?.start_min === start && old.end_min === end) return
    // 押したらすぐ変わって見えるように、先に画面の方を変える
    data = { ...data!, shifts: [...data!.shifts.filter(x => x !== old), { ...old, work_date: date, start_min: start, end_min: end, break_min: breakFor(end - start) }] }
    save(() => { const s = data!.shifts.find(x => x.work_date === date && x.id) ?? old; return upsertShift({ ...(s?.id ? { id: s.id } : {}), work_date: date, start_min: start, end_min: end, break_min: breakFor(end - start) } as Parameters<typeof upsertShift>[0]) })
  }
  const toMin = (v: string) => { const [h, x] = v.split(':').map(Number); return h * 60 + x }
  let ts = $state(''), te = $state('')
  function pick(date: string) {
    day = day === date ? null : date
    const s = data!.shifts.find(x => x.work_date === day)
    ts = s ? hm(s.start_min).padStart(5, '0') : ''; te = s ? hm(s.end_min).padStart(5, '0') : ''
  }
  // 時刻は、始まりと終わりの両方から離れた時に保存する（iPhone は時刻を回している途中でも変わったと知らせてくるため）
  function setTimes(e: FocusEvent & { currentTarget: HTMLElement }) {
    const box = e.currentTarget, d = day, a = ts, b = te
    setTimeout(() => { if (d && a && b && !box.contains(document.activeElement)) setShift(d, toMin(a), toMin(b)) })
  }
  const override = (v: number | null) => { const k = cur!.workKey; return save(() => setFuyouOverride(k, v)) }
  const hoursIn = (v: string) => { const h = parseFloat(v.normalize('NFKC')); override(h > 0 ? Math.round(Math.min(300, h) * cfg.wage) : null) }
</script>

{#snippet row(c: PayCell)}
  <button class="hm-row plain" class:quiet={c.state === 'none'} onclick={() => { day = null; sel = c.payKey }}>
    <span class="t"><b>{parseKey(c.workKey).y !== year ? parseKey(c.workKey).y + '年' : ''}{m(c.workKey)}月</b>{#if c.hours}<small>{dec1(c.hours)}時間</small>{/if}</span>
    <span class="a">{c.amount ? (c.state === 'paid' ? '' : '約') + yen(c.amount) : '―'}<small>{m(c.payKey)}月末{c.state === 'paid' ? ' 支給済み' : ''}</small></span>
  </button>
{/snippet}
{#snippet kv(k: string, v: string, sub = false)}<div class="hm-kv" class:sub><span>{k}</span><b>{v}</b></div>{/snippet}
{#snippet fold(id: string, k: string, v: string, head = false)}<button class="hm-kv" class:head aria-expanded={!!open[id]} onclick={() => open[id] = !open[id]}><span>{k}</span><b>{v}</b><i class="hm-cv" class:up={open[id]}></i></button>{/snippet}

<div class="hm hm-page">
  <header class="hm-head">
    <h1 class="hm-t1">{year}年</h1>
    <button class="hm-ib" aria-label="前の年" disabled={year <= firstYear} onclick={() => place.fuyou = String(--year)}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4l-8 8 8 8" /></svg></button>
    <button class="hm-ib" aria-label="次の年" disabled={year > thisYear} onclick={() => place.fuyou = String(++year)}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4l8 8-8 8" /></svg></button>
  </header>
  {#if failed}
    <p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !data}
    <p class="hm-msg">読み込み中…</p>
  {:else}
    {@const [k, msg] = LV[sum.level]}
    <section class="hm-panel">
      <div class="hm-sig {k}"><div aria-hidden="true"><i class="k-g" class:lit={sum.level === 0}></i><i class="k-a" class:lit={sum.level === 1}></i><i class="k-r" class:lit={sum.level > 1}></i></div><b>{msg}</b></div>
      {#each [['今年あと', sum.yearHours, sum.yearYen], ['月あたり', sum.monthHours, sum.monthYen]] as [t, h, a] (t)}
        <h3>{t}</h3>
        <div class="hm-tiles"><div class="k-g"><PlanIcon icon="clock" size={19} /><span>{comma(h as number)}<small>時間</small></span></div><div class="k-b"><PlanIcon icon="money" size={19} /><span>{yen(a as number)}</span></div></div>
      {/each}
      <div class="hm-gauge {k}"><i style:width="{Math.min(100, sum.ratio * 100)}%"></i><b>{yen(sum.total)}</b><span>{dec1(cfg.cap / 10000)}万円まで<strong>{Math.round(sum.ratio * 100)}%</strong></span></div>
      <button class="hm-fold" aria-expanded={!!open.d} onclick={() => open.d = !open.d}><span>内訳</span><i class="hm-cv" class:up={open.d}></i></button>
      {#if open.d}
        {@const all = add(has)}
        <div class="hm-in">
          <h4>給料と交通費</h4>
          {#each [['p', '支給済み', add(paid)], ['e', '見込み', add(est)], ['a', '合計', all]] as const as [id, t, x] (id)}
            {@render fold(id, t, yen(x.a + x.c))}
            {#if open[id]}{@render kv('給料', yen(x.a), true)}{@render kv('交通費', yen(x.c), true)}{/if}
          {/each}
          {#if work.length}
            {@const w = add(work)}{@const p = add(paid)}
            <table class="hm-tb top"><tbody>
              <tr><th>勤務</th><th>出勤日数</th><th>勤務時間</th></tr>
              {#if paid.length}<tr><th>{paid.length > 1 ? `${m(paid[0].payKey)}月〜` : ''}{m(paid[paid.length - 1].payKey)}月支給分</th><td>{dec1(p.d)}日</td><td>{dec1(p.h)}時間</td></tr>{/if}
              {#each est.slice(0, 2) as c (c.payKey)}<tr><th>{m(c.payKey)}月支給分（見込み）</th><td>{c.days}日</td><td>{dec1(c.hours)}時間</td></tr>{/each}
              <tr class="sum"><th>合計</th><td>{dec1(w.d)}日</td><td>{dec1(w.h)}時間</td></tr>
              <tr><th>月平均</th><td>{dec1(w.d / work.length)}日</td><td>{dec1(w.h / work.length)}時間</td></tr>
            </tbody></table>
          {/if}
          <h4>上限</h4>
          {@render kv(`${dec1(cfg.cap / 10000)}万円（交通費除く）`, left(cfg.cap, all.a))}
          {@render kv('130万円（交通費込み）', left(1_300_000, all.a + all.c))}
          {@render fold('m', '月ごと', '', true)}
          {#if open.m}
            <table class="hm-tb small"><tbody>
              <tr><th>支給月</th><th>日数</th><th>時間</th><th>給料</th><th>交通費</th></tr>
              {#each has as c (c.payKey)}<tr><th>{m(c.payKey)}月</th><td>{c.days}</td><td>{dec1(c.hours)}</td><td>{comma(c.amount)}</td><td>{comma(c.commute)}</td></tr>{/each}
            </tbody></table>
          {/if}
        </div>
      {/if}
    </section>

    <h2 class="hm-gh"><span>{year}年分</span></h2>
    {#if near.length}<div class="hm-card">{#each near as c (c.payKey)}{@render row(c)}{/each}</div>{/if}
    {#if far.length}
      <div class="hm-card" class:gap={near.length}><button class="hm-l" aria-expanded={!!open.f} onclick={() => open.f = !open.f}><span>{m(far[0].workKey)}月から先</span><i class="hm-cv" class:up={open.f}></i></button></div>
      {#if open.f}<div class="hm-card gap">{#each far as c (c.payKey)}{@render row(c)}{/each}</div>{/if}
    {/if}
    {#if tail && (!far.length || open.f)}<h2 class="hm-gh"><span>{year + 1}年分</span></h2><div class="hm-card">{@render row(tail)}</div>{/if}
  {/if}
</div>
<Toast text={toast} />

{#if cur}
  {@const c = cur}
  <Sheet title="{parseKey(c.workKey).y}年{m(c.workKey)}月" onclose={() => sel = null}>
    <div class="hm-big"><span>{m(c.payKey)}月末の給料</span><strong class="v">{c.amount ? (c.state === 'paid' ? '' : '約') + yen(c.amount) : '―'}</strong></div>
    <div class="hm-card">
      <div class="hm-f"><label for="fu-h">シフト合計</label><input id="fu-h" inputmode="decimal" autocomplete="off" disabled={c.state === 'paid'} placeholder="0" use:sync={c.hours ? dec1(c.hours) : ''} onchange={e => hoursIn(e.currentTarget.value)} /><span class="w">時間</span></div>
      <div class="hm-f"><label for="fu-a">給料</label><input id="fu-a" inputmode="numeric" autocomplete="off" disabled={c.state === 'paid'} placeholder={comma(c.amount) || '0'} use:sync={c.state === 'paid' || c.state === 'manual' ? comma(c.amount) : ''} onchange={e => override(num(e.currentTarget.value))} /><span class="w">円</span></div>
      <div class="hm-f"><label for="fu-c">交通費</label><input id="fu-c" disabled value={comma(c.commute)} /><span class="w">円</span></div>
    </div>
    <div class="hm-cal">
      {#each '月火水木金土日週' as d (d)}<span>{d}</span>{/each}
      {#each weeks as w (w.days[0].date)}
        {#each w.days as d (d.date)}
          <button class:has={!!d.shift} class:we={d.weekend} class:sel={d.inMonth && day === d.date} disabled={!d.inMonth} aria-label="{Number(d.date.slice(5, 7))}月{d.day}日{d.shift ? ` ${hm(d.shift.start_min)}から${hm(d.shift.end_min)}` : ''}" onclick={() => pick(d.date)}>{d.day}{#if d.shift}<small>{hm(d.shift.start_min)}<br />{hm(d.shift.end_min)}</small>{/if}</button>
        {/each}
        <span class="hm-wk" class:over={w.hours >= WEEK_HOURS} aria-label="この週 {w.hours}時間">{w.hours}<small>時間</small></span>
        {#if day && w.days.some(d => d.inMonth && d.date === day)}
          {@const s = w.days.find(d => d.date === day)!.shift}
          <div class="hm-day">
            <b>{Number(day.slice(5, 7))}月{Number(day.slice(8))}日{s ? `　${hoursOf(s)}時間` : ''}</b>
            <div class="hm-pat">{#each pats as p (`${p.start}-${p.end}`)}<button aria-pressed={s?.start_min === p.start && s?.end_min === p.end} disabled={busy} onclick={() => { ts = hm(p.start).padStart(5, '0'); te = hm(p.end).padStart(5, '0'); setShift(day!, p.start, p.end) }}><span>{hm(p.start)}〜{hm(p.end)}</span><em>{dec1(p.hours)}時間</em></button>{/each}</div>
            <div class="hm-tms" onfocusout={setTimes}><input type="time" step="900" aria-label="始まり" bind:value={ts} /><span>〜</span><input type="time" step="900" aria-label="終わり" bind:value={te} /></div>
            {#if s?.id}<Del text="削除" disabled={busy} onclick={() => { const id = s.id!; ts = te = ''; save(() => deleteShift(id)) }} />{/if}
          </div>
        {/if}
      {/each}
    </div>
    {#if monthShifts.some(s => s.id)}<button class="hm-link" onclick={() => openIcs(monthShifts.filter(s => s.id).map(s => ({ ...s, id: s.id! })), `yutori-${c.workKey}.ics`)}>この月をiPhoneのカレンダーに入れる</button>{/if}
    <div class="hm-end"></div>
  </Sheet>
{/if}
