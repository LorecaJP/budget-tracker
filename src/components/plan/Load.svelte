<script lang="ts">
  // 明細を読み込む。PDF か CSV を1つ選ぶと種類を見分けて、確かめてから登録する
  import { onMount } from 'svelte'
  import './hm.css'
  import Toast from './Toast.svelte'
  import { live } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import PlanIcon from './PlanIcon.svelte'
  import Sheet from './Sheet.svelte'
  import { session } from '../../lib/session'
  import { replaceRakutenStatement, saveLater, savePayslip } from '../../lib/db'
  import { payday, readStatement } from '../../lib/statement'
  import { COLORS } from '../../lib/plan/home'
  import { sameRows, type ParsedCard } from '../../lib/cardcsv'
  import { CARDS, type CardId } from '../../lib/plan/cards'
  import type { RakutenTx } from '../../lib/types'
  import type { Account } from '../../lib/types'
  import { comma, dec1, num, yen } from '../../lib/plan/ui'

  let { onback }: { onback: () => void } = $props()
  const monthsOf = (t: RakutenTx[]): Record<CardId, string[]> => { const f = (c: CardId) => [...new Set(t.filter(x => (x.card ?? 'rakuten') === c).map(x => x.statement_month))].sort().reverse(); return { rakuten: f('rakuten'), jcb: f('jcb') } }
  let dates = $state.raw<{ person: string; date: string }[]>(seen.payslips() ?? [])
  let months = $state.raw(monthsOf(seen.rakuten() ?? []))
  let txs = $state.raw<RakutenTx[]>(seen.rakuten() ?? [])
  let accounts = $state.raw<Account[]>(seen.accounts() ?? [])
  let ready = $state(!!(seen.payslips() && seen.rakuten() && seen.accounts())), failed = $state(false), busy = $state(false), toast = $state(''), msg = $state('')
  let list = $state<string | null>(null)
  let card = $state.raw<ParsedCard | null>(null)
  let recat = $state(false)
  interface Pay { person: string; kind: 'salary' | 'bonus'; date: string; gross: number | null; net: number | null; ded: { label: string; amount: number }[]; commute: number | null; minutes: number | null; memo: string; accountId: string }
  let pay = $state<Pay | null>(null)

  async function reload() {
    try {
      const [d, t, a] = await Promise.all([read.payslips(), read.rakuten(), read.accounts()])
      dates = d; txs = t; months = monthsOf(t); accounts = a; failed = false; ready = true
    } catch (e) { console.error(e); failed = !ready; if (ready) flash('読み込めませんでした') }
  }
  onMount(() => live(reload))
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  const day = (d: string) => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`
  const ym = (m: string) => `${Number(m.slice(0, 4))}年${Number(m.slice(5, 7))}月`
  const KINDS = $derived([
    { id: 'ゆうき', name: 'ゆうき 給料', icon: 'wallet', color: 3, have: dates.filter(d => d.person === 'ゆうき').map(d => day(d.date)) },
    { id: 'えみ', name: 'えみ 給料', icon: 'wallet', color: 8, have: dates.filter(d => d.person === 'えみ').map(d => day(d.date)) },
    { id: 'rakuten', name: '楽天カード', icon: 'card', color: 0, have: months.rakuten.map(ym) },
    { id: 'jcb', name: 'JCBカード', icon: 'card', color: 5, have: months.jcb.map(ym) },
  ])
  // その人の楽天銀行の口座
  const bankOf = (person: string) => (accounts.find(a => a.name.includes('楽天') && a.name.includes(person)) ?? accounts.find(a => a.type === 'bank' && a.role !== 'keep'))?.id ?? ''

  async function choose(e: Event & { currentTarget: HTMLInputElement }) {
    const el = e.currentTarget, file = el.files?.[0]
    if (!file || busy) return
    busy = true; msg = '読み取っています…'
    try {
      const r = await readStatement(file)
      msg = ''
      if (r.kind === 'card') { recat = false; card = r.card }
      else if (r.kind === 'jcb') msg = 'JCBはCSVの明細を選んでください'
      else if (r.kind === 'unknown') msg = '読み取れませんでした'
      else {
        const p = r.pay
        pay = {
          person: p.person ?? '', kind: p.kind, date: p.payDate ? payday(p.payDate, p.kind) : '', gross: p.gross, net: p.net, ded: p.deductions.map(d => ({ ...d })), commute: p.commute, minutes: p.workMinutes,
          memo: [p.periodLabel, p.base ? `基本給${comma(p.base)}` : '', p.commute ? `通勤手当${comma(p.commute)}` : ''].filter(Boolean).join(' / '), accountId: bankOf(p.person ?? ''),
        }
      }
    } catch (err) { console.error(err); msg = '読み取れませんでした。通信を確かめて、もう一度選んでください' }
    busy = false; el.value = ''
  }
  const net = $derived(pay ? (pay.gross ?? 0) - pay.ded.reduce((s, d) => s + d.amount, 0) : 0)
  const again = $derived(!!pay && dates.some(d => d.person === pay!.person && d.date === pay!.date))
  const payOk = $derived(!!pay && !!pay.person && !!pay.gross && /^\d{4}-\d\d-\d\d$/.test(pay.date))
  async function store(f: () => PromiseLike<{ error: unknown }>, done: () => void) {
    if (busy) return
    busy = true
    try { const { error } = await f(); if (error) throw error; done(); flash('登録しました') }
    catch (e) { console.error(e); flash('登録できませんでした') }
    await reload(); busy = false
  }
  const savePay = () => store(() => savePayslip({ person: pay!.person, payDate: pay!.date, kind: pay!.kind, gross: pay!.gross!, deductions: pay!.ded.map(d => ({ label: d.label || '控除', amount: d.amount })), commute: pay!.commute, workMinutes: pay!.minutes, memo: pay!.memo, accountId: pay!.accountId || null }, $session!.user.id), () => pay = null)
  const saveCard = () => store(async () => {
    const c = card!, r = await replaceRakutenStatement(c.statement_month, c.items, recat, c.card)
    return r.error || !c.later ? r : saveLater(c.card, c.statement_month, c.later)
  }, () => card = null)
</script>

<div class="hm hm-page" data-stay>
  <button class="hm-back" onclick={onback}><i></i>その他</button>
  <header class="hm-head"><h1 class="hm-t1">明細を読み込む</h1></header>
  {#if failed}<p class="hm-msg">読み込めませんでした</p><button class="hm-link" onclick={reload}>もう一度</button>
  {:else if !ready}<p class="hm-msg">読み込み中…</p>
  {:else}
    <label class="hm-go hm-file" class:busy>明細を選ぶ<input type="file" accept="application/pdf,text/csv,text/comma-separated-values,application/vnd.ms-excel,.csv,.pdf" disabled={busy} onchange={choose} /></label>
    {#if msg}<p class="hm-msg" style="padding-top:0" role="status">{msg}</p>{/if}
    <h2 class="hm-gh"><span>読み込んだ明細</span></h2>
    <div class="hm-card">
      {#each KINDS as k (k.id)}<button class="hm-row" onclick={() => list = k.id}><PlanIcon icon={k.icon} bg={COLORS[k.color]} size={34} /><span class="t"><b>{k.name}</b><small>{k.have.length ? `${k.have[0]}まで` : 'まだ'}</small></span><i class="hm-cv next"></i></button>{/each}
    </div>
  {/if}
</div>
<Toast text={toast} />

{#if list}
  {@const k = KINDS.find(k => k.id === list)!}
  <Sheet title={k.name} onclose={() => list = null}>
    {#if k.have.length}<div class="hm-card end">{#each k.have as d (d)}<div class="hm-l"><span>{d}</span><PlanIcon icon="check" size={20} /></div>{/each}</div>
    {:else}<p class="hm-msg" style="padding-bottom:48px">まだありません</p>{/if}
  </Sheet>
{/if}

{#if card}
  {@const c = card}
  {@const has = months[c.card].includes(c.statement_month)}
  {@const same = has && sameRows(txs.filter(t => (t.card ?? 'rakuten') === c.card && t.statement_month === c.statement_month), c.items).length > 0}
  {@const by = Object.entries(c.items.reduce<Record<string, number>>((m, i) => { m[i.category] = (m[i.category] ?? 0) + i.amount; return m }, {})).sort((a, b) => b[1] - a[1])}
  <Sheet title="{ym(c.statement_month)}の請求" onclose={() => card = null}>
    <div class="hm-big"><PlanIcon icon="card" bg={COLORS[CARDS[c.card].color]} size={76} /><strong>{CARDS[c.card].name}</strong><strong class="v">{yen(c.total)}</strong><span>{c.items.length}件</span>{#if c.stated != null && c.stated !== c.total - (c.prepaid ?? 0)}<span>明細の請求額は {yen(c.stated)}</span>{/if}</div>
    <div class="hm-card">{#each by as [n, v] (n)}<div class="hm-l"><span>{n}</span><span>{yen(v)}</span></div>{/each}</div>
    {#if c.prepaid}<div class="hm-card gap"><div class="hm-l"><span>先に払った分</span><span>{yen(c.prepaid)}</span></div><div class="hm-l"><span>引き落とし</span><span>{yen(c.total - c.prepaid)}</span></div></div>{/if}
    {#if c.later}<div class="hm-card gap">{#each c.later as l (l.month)}<div class="hm-l"><span>{ym(l.month)}に払う分</span><span>{yen(l.amount)}</span></div>{/each}</div>{/if}
    {#if same}<div class="hm-card gap"><button class="hm-l src" aria-pressed={recat} onclick={() => recat = !recat}><span>使いみちを自動で決め直す</span><i>{#if recat}<PlanIcon icon="check" size={20} />{/if}</i></button></div>{/if}
    <button class="hm-go" style="margin-top:20px !important" disabled={busy} onclick={saveCard}>{same ? '入れ替える' : has ? 'この月に足す' : '登録する'}</button>
  </Sheet>
{/if}

{#if pay}
  {@const p = pay}
  <Sheet title={p.kind === 'bonus' ? '賞与' : '給料'} onclose={() => pay = null}>
    <div class="hm-big"><PlanIcon icon="wallet" bg={COLORS[p.person === 'えみ' ? 8 : 3]} size={76} /><strong>手取り</strong><strong class="v">{yen(net)}</strong>{#if p.net != null && p.net !== net}<span>明細の手取りは {yen(p.net)}</span>{/if}</div>
    <div class="hm-card">
      <div class="hm-f"><label for="ld-p">だれ</label><select id="ld-p" bind:value={p.person} onchange={() => p.accountId = bankOf(p.person)}>{#if !p.person}<option value="">選ぶ</option>{/if}<option>ゆうき</option><option>えみ</option></select></div>
      <div class="hm-f"><label for="ld-k">種類</label><select id="ld-k" bind:value={p.kind}><option value="salary">給料</option><option value="bonus">賞与</option></select></div>
      <div class="hm-f"><label for="ld-d">日</label><input id="ld-d" type="date" bind:value={p.date} /></div>
      <div class="hm-f"><label for="ld-a">入る口座</label><select id="ld-a" bind:value={p.accountId}><option value="">決まっていない</option>{#each accounts.filter(a => a.role !== 'keep') as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select></div>
    </div>
    <div class="hm-card gap">
      <div class="hm-f"><label for="ld-g">総支給</label><input id="ld-g" inputmode="numeric" autocomplete="off" value={comma(p.gross)} onchange={e => p.gross = num(e.currentTarget.value)} /><span>円</span></div>
      {#each p.ded as d, n (n)}
        <div class="hm-f"><input class="name" aria-label="引かれるものの名前" autocomplete="off" bind:value={d.label} /><input aria-label="{d.label}の額" autocomplete="off" value={d.amount < 0 ? `−${comma(-d.amount)}` : comma(d.amount)} onchange={e => { const v = e.currentTarget.value, a = num(v) ?? 0; d.amount = /^[-−▲△－]/.test(v.trim()) ? -a : a }} /><span>円</span></div>
      {/each}
      <button class="hm-l act" onclick={() => p.ded.push({ label: '', amount: 0 })}><span>引かれるものを足す</span><span></span></button>
    </div>
    {#if p.kind === 'salary'}
      <div class="hm-card gap">
        <div class="hm-f"><label for="ld-c">総支給のうち交通費</label><input id="ld-c" inputmode="numeric" autocomplete="off" placeholder="0" value={comma(p.commute)} onchange={e => p.commute = num(e.currentTarget.value)} /><span class="w">円</span></div>
        <div class="hm-f"><label for="ld-w">働いた時間</label><input id="ld-w" inputmode="decimal" autocomplete="off" placeholder="0" value={p.minutes ? dec1(p.minutes / 60) : ''} onchange={e => { const h = parseFloat(e.currentTarget.value.normalize('NFKC')); p.minutes = h > 0 ? Math.round(h * 60) : null }} /><span class="w">時間</span></div>
      </div>
    {/if}
    <button class="hm-go" style="margin-top:20px !important" disabled={!payOk || busy} onclick={savePay}>{again ? '入れ替える' : '登録する'}</button>
  </Sheet>
{/if}
