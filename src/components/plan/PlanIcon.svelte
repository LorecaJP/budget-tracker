<script lang="ts">
  // 支払いの色つきアイコン。ring＝何で払うか（色の線・未定は点線）
  import { ICONS } from '../../lib/plan/icons'
  let { icon, bg = '', size = 34, ring = undefined }: { icon: string; bg?: string; size?: number; ring?: string | null } = $props()
</script>

<span class="pi" class:plain={!bg} class:ring={ring !== undefined} class:open={ring === null}
  style:--c={bg} style:--r={ring ?? ''} style:--s="{size}px">
  <!-- eslint-disable-next-line svelte/no-at-html-tags （icons.ts の固定の文字列だけ） -->
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html ICONS[icon] ?? ICONS.star}</svg>
</span>

<style>
  .pi { flex: none; width: var(--s); height: var(--s); border-radius: calc(var(--s) * .26); background: var(--c); color: #fff; display: grid; place-items: center; box-shadow: 0 0 0 1px light-dark(transparent, #ffffff2e); }
  .pi svg { width: 62%; height: 62%; }
  .plain { background: none; color: inherit; box-shadow: none; }
  .plain svg { width: 100%; height: 100%; }
  .ring { outline: 2.5px solid var(--r); outline-offset: 2px; }
  .open { outline: 2px dashed #8b8b92; }
</style>
