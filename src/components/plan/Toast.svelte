<script lang="ts">
  // お知らせ。popover にして、開いているシートの上にも見えるようにする
  import { portal } from '../../lib/portal'
  let { text }: { text: string } = $props()
  const up = (el: HTMLElement) => { try { el.showPopover?.() } catch { /* 使えない環境では、そのまま出す */ } }
</script>

{#if text}{#key text}<div class="hm hm-toast" popover="manual" role="status" use:portal use:up>{text}</div>{/key}{/if}
