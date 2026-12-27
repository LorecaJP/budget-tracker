<script lang="ts">
  // 設定。えみのログインでは、データの書き出しと古い画面は出さない
  import { onMount } from 'svelte'
  import './hm.css'
  import Toast from './Toast.svelte'
  import { queue, resync, sync } from '../../lib/plan/live'
  import { read, seen } from '../../lib/plan/load'
  import { supabase } from '../../lib/supabase'
  import { session } from '../../lib/session'
  import { getMonthStartDay } from '../../lib/month'
  import { exportAllData, saveFuyouConfig, saveSettings, type FuyouConfig } from '../../lib/db'
  import { comma, num, todayIso } from '../../lib/plan/ui'

  let { onback, emi = false }: { onback?: () => void; emi?: boolean } = $props()
  let cfg = $state<FuyouConfig | null>(seen.config() ?? null)
  let busy = $state(false), toast = $state('')
  const start = getMonthStartDay()
  const version = new Date(__BUILD_TIME__).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' })
  onMount(async () => { cfg = await read.config() })
  function flash(t: string) { toast = t; setTimeout(() => { if (toast === t) toast = '' }, 2600) }
  const turn = queue()
  const set = (k: keyof FuyouConfig, v: number | null) => turn(async () => {
    if (v && cfg) {
      busy = true
      const { error } = await saveFuyouConfig({ ...cfg, [k]: v }, $session!.user.id)
      if (error) { console.error(error); flash('保存できませんでした') }
      busy = false
    }
    cfg = await read.config(); resync()
  })
  async function setStart(d: number) {
    const { error } = await saveSettings({ month_start_day: d }, $session!.user.id)
    if (error) { console.error(error); flash('保存できませんでした'); resync() } else location.reload()
  }
  async function dump() {
    busy = true
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await exportAllData(), null, 2)], { type: 'application/json' }))
      const a = document.createElement('a'); a.href = url; a.download = `yutori-backup-${todayIso()}.json`
      document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 1500)
    } catch (e) { console.error(e); flash('書き出せませんでした') }
    busy = false
  }
  function oldUi() { try { localStorage.setItem('yutori_new_ui', '0') } catch { /* 保存できない環境では何もしない */ } location.reload() }
  const ROWS = [['hourly_wage', '時給', '円'], ['year_cap', '1年の上限', '円'], ['month_hours', '1か月の上限', '時間']] as const
</script>

<div class="hm hm-page">
  {#if onback}<button class="hm-back" onclick={onback}><i></i>その他</button>{/if}
  <header class="hm-head"><h1 class="hm-t1">設定</h1></header>
  {#if !emi}<div class="hm-card"><div class="hm-f"><label for="st-m">月の始まり</label><select id="st-m" use:sync={start} onchange={e => setStart(Number(e.currentTarget.value))}>{#each Array.from({ length: 28 }, (_, i) => i + 1) as d (d)}<option value={d}>{d}日</option>{/each}</select></div></div>{/if}
  <h2 class="hm-gh"><span>扶養</span></h2>
  <div class="hm-card">{#each ROWS as [k, l, u] (k)}<div class="hm-f"><label for="st-{k}">{l}</label><input id="st-{k}" inputmode="numeric" autocomplete="off" use:sync={comma(cfg?.[k])} onchange={e => set(k, num(e.currentTarget.value))} /><span class="w">{u}</span></div>{/each}</div>
  {#if !emi}
    <h2 class="hm-gh"><span>データ</span></h2>
    <div class="hm-card"><button class="hm-l act" disabled={busy} onclick={dump}><span>書き出す</span><span></span></button></div>
    <div class="hm-card gap"><button class="hm-l act" onclick={oldUi}><span>古い画面に戻す</span><span></span></button></div>
  {/if}
  <div class="hm-card gap"><button class="hm-l act" onclick={() => supabase.auth.signOut()}><span>サインアウト</span><span></span></button></div>
  <p class="hm-msg" style="padding-top:24px;font-size:13px;color:var(--h-sec)">{version}</p>
</div>
<Toast text={toast} />
